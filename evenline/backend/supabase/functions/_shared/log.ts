// PHI-safe structured logging.
//
// HIPAA: edge-function logs are not a PHI store. We log event names, ids, statuses and counts only —
// never message bodies, speech transcripts, names, or full phone numbers / emails. Anything that
// looks like a phone number or email address in a logged value is masked defensively.

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/g;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** "+12025550111" -> "+1•••••0111". */
export function maskPhone(v: string | null | undefined): string {
  if (!v) return "";
  const d = v.replace(/[^\d+]/g, "");
  return d.length <= 4 ? "••••" : d.slice(0, 2) + "•".repeat(Math.max(0, d.length - 6)) + d.slice(-4);
}

function scrub(v: unknown, depth = 0): unknown {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.length > 300 ? v.slice(0, 300) + "…" : v;
    return s.replace(EMAIL_RE, "[email]").replace(PHONE_RE, (m) => maskPhone(m));
  }
  if (v instanceof Error) return { name: v.name, message: scrub(v.message, depth + 1) };
  if (depth > 3) return "[depth]";
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => scrub(x, depth + 1));
  if (typeof v === "object") {
    const out: Fields = {};
    for (const [k, x] of Object.entries(v as Fields)) {
      // Keys that would carry free text are dropped outright rather than masked.
      if (/^(body|text|reply|speech|transcript|message|content|prompt|name|email|phone|to|from|passcode)$/i.test(k)) {
        out[k] = "[redacted]";
      } else {
        out[k] = scrub(x, depth + 1);
      }
    }
    return out;
  }
  return String(v);
}

function emit(level: Level, fn: string, event: string, fields?: Fields) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, fn, event, ...(scrub(fields ?? {}) as Fields) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function logger(fn: string) {
  return {
    debug: (event: string, f?: Fields) => emit("debug", fn, event, f),
    info: (event: string, f?: Fields) => emit("info", fn, event, f),
    warn: (event: string, f?: Fields) => emit("warn", fn, event, f),
    error: (event: string, f?: Fields) => emit("error", fn, event, f),
  };
}
export type Logger = ReturnType<typeof logger>;
