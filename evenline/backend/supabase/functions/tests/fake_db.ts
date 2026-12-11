// In-memory stand-in for the parts of the Supabase query builder the outbound engine uses, so notify-core can
// be tested end to end without a database. Supports select (with { count, head }) / insert / upsert / update / delete with eq, neq,
// is, in, ilike, gte, gt, lte, lt, not(col, "is", null), order (by one or more columns), limit, single and maybeSingle, and rpc(name, args)
// through per-test handlers (`rpcs`; every call is recorded in `rpcCalls`). Rows are plain objects per table.
// Optional `guards` run before an insert or update and may return an error message (to mimic a database
// trigger refusing the write).
import type { Db } from "../_shared/db.ts";
import type { Logger } from "../_shared/log.ts";

type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;
export type Guard = (
  table: string,
  op: "insert" | "update",
  row: Row,
  before?: Row,
) => string | null;

interface Result {
  data: unknown;
  error: { message: string; code?: string } | null;
  count?: number;
}

let seq = 0;
const nextId = () =>
  `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

class Query implements PromiseLike<Result> {
  private filters: Filter[] = [];
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private conflict: string[] = ["id"];
  private ignoreDuplicates = false;
  private returning = false;
  private one: "single" | "maybe" | null = null;
  private max = Infinity;
  private sorts: { col: string; asc: boolean }[] = [];
  private counted: { head: boolean } | null = null;

  constructor(private db: FakeDb, private table: string) {}

  /** select(cols, { count: "exact", head: true }) answers { count } (and no rows with head). */
  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op !== "select") this.returning = true;
    if (opts?.count) this.counted = { head: !!opts.head };
    return this;
  }
  insert(row: Row | Row[]) {
    this.op = "insert";
    this.payload = row;
    return this;
  }
  /** Insert, or update the row with the same `onConflict` columns (skip it with `ignoreDuplicates`). */
  upsert(
    row: Row | Row[],
    opts: { onConflict?: string; ignoreDuplicates?: boolean } = {},
  ) {
    this.op = "upsert";
    this.payload = row;
    this.conflict = (opts.onConflict ?? "id").split(",").map((c) => c.trim());
    this.ignoreDuplicates = !!opts.ignoreDuplicates;
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v);
    return this;
  }
  neq(col: string, v: unknown) {
    this.filters.push((r) => r[col] !== v);
    return this;
  }
  is(col: string, v: unknown) {
    this.filters.push((r) => (r[col] ?? null) === v);
    return this;
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]));
    return this;
  }
  /** SQL ILIKE: % and _ wildcards, case-insensitive. */
  ilike(col: string, pattern: string) {
    const re = new RegExp(
      "^" +
        pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")
          .replace(/_/g, ".") +
        "$",
      "i",
    );
    this.filters.push((r) => {
      const v = r[col];
      return typeof v === "string" && re.test(v);
    });
    return this;
  }
  gte(col: string, v: string | number) {
    this.filters.push((r) =>
      r[col] != null && (r[col] as string | number) >= v
    );
    return this;
  }
  lte(col: string, v: string | number) {
    this.filters.push((r) =>
      r[col] != null && (r[col] as string | number) <= v
    );
    return this;
  }
  gt(col: string, v: string | number) {
    this.filters.push((r) => r[col] != null && (r[col] as string | number) > v);
    return this;
  }
  lt(col: string, v: string | number) {
    this.filters.push((r) => r[col] != null && (r[col] as string | number) < v);
    return this;
  }
  not(col: string, op: string, v: unknown) {
    if (op === "is" && v === null) this.filters.push((r) => r[col] != null);
    return this;
  }
  /** Sorted by col (ascending unless { ascending: false }); ties keep the order the rows were added in. */
  order(col: string, o?: { ascending?: boolean }) {
    this.sorts.push({ col, asc: o?.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }

  private run(): Result {
    const rows = this.db.rows(this.table);
    const cmp = (a: Row, b: Row): number => {
      for (const { col, asc } of this.sorts) {
        const x = a[col] as string | number | null | undefined;
        const y = b[col] as string | number | null | undefined;
        if (x === y || (x == null && y == null)) continue;
        if (x == null) return 1;
        if (y == null) return -1;
        return (x < y ? -1 : 1) * (asc ? 1 : -1);
      }
      return 0;
    };
    const match = () => {
      const m = rows.filter((r) => this.filters.every((f) => f(r)));
      return (this.sorts.length ? m.sort(cmp) : m).slice(0, this.max);
    };
    let out: Row[] = [];
    if (this.op === "select") out = match();
    else if (this.op === "insert") {
      const list = Array.isArray(this.payload)
        ? this.payload
        : [this.payload as Row];
      for (const r of list) {
        const row: Row = {
          id: nextId(),
          ...this.db.defaults[this.table],
          ...r,
        };
        const err = this.db.guard(this.table, "insert", row);
        if (err) return { data: null, error: { message: err, code: "P0001" } };
        rows.push(row);
        out.push(row);
      }
    } else if (this.op === "upsert") {
      const list = Array.isArray(this.payload)
        ? this.payload
        : [this.payload as Row];
      for (const r of list) {
        const existing = rows.find((x) =>
          this.conflict.every((c) => x[c] === r[c])
        );
        if (existing) {
          if (this.ignoreDuplicates) continue;
          const err = this.db.guard(
            this.table,
            "update",
            { ...existing, ...r },
            existing,
          );
          if (err) {
            return { data: null, error: { message: err, code: "P0001" } };
          }
          Object.assign(existing, r);
          out.push(existing);
          continue;
        }
        const row: Row = {
          id: nextId(),
          ...this.db.defaults[this.table],
          ...r,
        };
        const err = this.db.guard(this.table, "insert", row);
        if (err) return { data: null, error: { message: err, code: "P0001" } };
        rows.push(row);
        out.push(row);
      }
    } else if (this.op === "update") {
      const hit = match();
      for (const r of hit) {
        const after = { ...r, ...(this.payload as Row) };
        const err = this.db.guard(this.table, "update", after, r);
        if (err) return { data: null, error: { message: err, code: "P0001" } };
      }
      for (const r of hit) Object.assign(r, this.payload);
      out = hit;
    } else {
      const hit = new Set(match());
      this.db.tables.set(this.table, rows.filter((r) => !hit.has(r)));
      out = [...hit];
    }
    const data = this.op === "select" || this.returning
      ? out.map((r) => ({ ...r }))
      : null;
    if (this.counted && this.op === "select") {
      return {
        data: this.counted.head ? null : data,
        error: null,
        count: out.length,
      };
    }
    if (this.one) {
      const list = (data ?? []) as Row[];
      if (this.one === "single" && list.length !== 1) {
        return {
          data: null,
          error: {
            message: `expected one row, got ${list.length}`,
            code: "PGRST116",
          },
        };
      }
      return { data: list[0] ?? null, error: null };
    }
    return { data, error: null };
  }

  then<A = Result, B = never>(
    ok?: ((v: Result) => A | PromiseLike<A>) | null,
    fail?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, fail);
  }
}

export class FakeDb {
  tables = new Map<string, Row[]>();
  guards: Guard[] = [];
  /** Column defaults per table, applied on insert (like the database's DEFAULT clauses). */
  defaults: Record<string, Row> = {};
  /** rpc handlers by function name: return the data, or throw to answer with an error. */
  rpcs: Record<string, (args: Row, db: FakeDb) => unknown> = {};
  rpcCalls: { name: string; args: Row }[] = [];

  constructor(seed: Record<string, Row[]> = {}) {
    for (const [t, rs] of Object.entries(seed)) {
      this.tables.set(t, rs.map((r) => ({ ...r })));
    }
  }
  rows(table: string): Row[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }
  guard(
    table: string,
    op: "insert" | "update",
    row: Row,
    before?: Row,
  ): string | null {
    for (const g of this.guards) {
      const e = g(table, op, row, before);
      if (e) return e;
    }
    return null;
  }
  from(table: string) {
    return new Query(this, table);
  }
  rpc(name: string, args: Row = {}): Promise<Result> {
    this.rpcCalls.push({ name, args });
    const h = this.rpcs[name];
    if (!h) {
      return Promise.resolve({
        data: null,
        error: { message: `function ${name} does not exist`, code: "42883" },
      });
    }
    try {
      return Promise.resolve({ data: h(args, this) ?? null, error: null });
    } catch (e) {
      return Promise.resolve({
        data: null,
        error: {
          message: e instanceof Error ? e.message : String(e),
          code: "P0001",
        },
      });
    }
  }
  /** The fake, typed as the real client (only the methods above exist). */
  get client(): Db {
    return this as unknown as Db;
  }
}

/** Collects every Twilio / Brevo request; returns success for each. Restore with `restore()`. */
export function mockProviders(): {
  calls: { url: string; body: string }[];
  restore: () => void;
} {
  const calls: { url: string; body: string }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    const body = init?.body instanceof URLSearchParams
      ? init.body.toString()
      : String(init?.body ?? "");
    calls.push({ url, body });
    const json = url.includes("brevo")
      ? { messageId: `<m${calls.length}@test>` }
      : { sid: `SM${calls.length}`, status: "queued" };
    return Promise.resolve(
      new Response(JSON.stringify(json), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

/** Provider settings the send helpers require (fake values; requests never leave the process). */
export function setProviderEnv() {
  Deno.env.set("TWILIO_ACCOUNT_SID", "ACtest");
  Deno.env.set("TWILIO_AUTH_TOKEN", "test-token");
  Deno.env.set(
    "PUBLIC_FUNCTIONS_URL",
    "https://functions.example.test/functions/v1",
  );
  Deno.env.set("BREVO_API_KEY", "test-key");
  Deno.env.set("BREVO_SENDER_EMAIL", "line@example.com");
}

/** An IANA zone where it is early afternoon right now, so TCPA quiet hours never defer a test send. */
export function daytimeZone(now = new Date()): string {
  const offset = 13 - now.getUTCHours(); // -10 … +13
  if (offset === 0) return "Etc/GMT";
  return offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}

/** A logger that records events instead of printing them. */
export function testLog(): {
  log: Logger;
  events: { level: string; event: string }[];
} {
  const events: { level: string; event: string }[] = [];
  const at = (level: string) => (event: string) =>
    void events.push({ level, event });
  return {
    log: {
      debug: at("debug"),
      info: at("info"),
      warn: at("warn"),
      error: at("error"),
    },
    events,
  };
}
