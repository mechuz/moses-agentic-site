// Family Concierge provisioning: onboarding JSON -> idempotent SQL.
//
//   deno run --allow-read tools/provision.ts onboarding/example.json                > provision.sql
//   deno run --allow-read --allow-write tools/provision.ts onboarding/example.json -o provision.sql
//   deno run --allow-read tools/provision.ts --check onboarding/example.json        (validate only)
//
// Reads one onboarding file (org, facilities with care type / time zone / beds / units / line number,
// departments and their contacts, on-call ladder with escalation minutes, business hours, knowledge base,
// staff with roles and building scopes, reputation settings), checks it, and prints SQL that creates or
// updates exactly those rows. Row ids are derived from the slugs (UUID v5), every write is an upsert that
// only fires when something differs, and nothing is deleted, so running the same file twice changes nothing.
// Apply it as the database owner (Supabase SQL editor or `psql "$DB_URL" -v ON_ERROR_STOP=1 -f provision.sql`);
// audit rows record the actor "svc:provision". onboarding/README.md documents the file and the go-live plan.
//
// Plain TypeScript, no network imports: the only imports are the shared care rules in this repository.
import { isAllegationCategory, PACK_DEPARTMENTS, PACK_LEADERS } from "../supabase/functions/_shared/care-rules.ts";
import type { CareType } from "../supabase/functions/_shared/types.ts";

// ----------------------------------------------------------------------------------------------- input shape

/** A person to page or alert: a staff slug, or an object (optionally based on a staff slug). */
export type ResponderRef = string | { staff?: string; name?: string; role?: string; phone?: string; email?: string };

export interface OnboardingStaff {
  slug: string;
  name: string;
  email?: string;
  phone?: string;
  /** Console role. Leave out for people who only need to be paged or offered shifts. */
  role?: "owner" | "admin" | "director" | "staff" | "oncall";
  /** Facility slugs this person works in, or "all". */
  facilities?: string[] | "all";
  /** Departments this person owns (case routing + visibility for directors and staff). */
  departments?: string[];
  /** Job role for call-off replacement lists (CNA, LPN, RN, Cook, ...). */
  staff_role?: string;
}

export interface OnboardingFacility {
  slug: string;
  /** Adopt an existing facility row instead of deriving the id from the slug. */
  id?: string;
  name: string;
  care_type: CareType;
  timezone: string;
  beds?: number | null;
  units?: Record<string, unknown>[];
  /** The Line's number (Twilio), E.164. */
  phone: string;
  address?: string;
  console_url?: string;
  business_hours: Record<string, [string, string] | null>;
  /** Department -> who gets its new-case alerts. Keys must be pack departments or listed in extra_departments. */
  departments?: Record<string, ResponderRef[]>;
  extra_departments?: string[];
  routing?: Record<string, string>;
  on_call: {
    charge_nurse: ResponderRef;
    administrator: ResponderRef;
    clinical_lead: ResponderRef;
    abuse_coordinator?: ResponderRef;
    transfer_number?: string;
    /** Lowest rung first: a slot name ("charge_nurse", "clinical_lead", ...) or { role, staff | name/phone/email }. */
    ladder: ResponderRef[];
    escalation_minutes: { P1: number; P2: number; P3: number; P4: number };
  };
  knowledge?: { slug?: string; topic: string; category: string; answer: string; share_with?: "public" | "verified"; language?: string; active?: boolean }[];
  reputation?: { review_url?: string; ask_all?: boolean; min_rating?: unknown };
  staffing?: { scheduler?: ResponderRef; wave_size?: number; wave_minutes?: number; replacement_lists?: Record<string, string[]> };
  ai?: Record<string, unknown>;
  tours?: Record<string, unknown>;
  chat?: Record<string, unknown>;
  overnight_partner?: Record<string, unknown>;
}

export interface Onboarding {
  version: 1;
  /** Demo / test data: every phone must be NXX-555-0100..0199 and every email at example.com. */
  fictional?: boolean;
  org: { slug: string; id?: string; name: string; plan: "line" | "growth" | "portfolio"; settings?: Record<string, unknown> };
  staff: OnboardingStaff[];
  facilities: OnboardingFacility[];
}

export class ProvisionError extends Error {
  constructor(public readonly errors: string[]) {
    super(`onboarding file has ${errors.length} problem${errors.length === 1 ? "" : "s"}:\n  - ${errors.join("\n  - ")}`);
    this.name = "ProvisionError";
  }
}

// ----------------------------------------------------------------------------------------------- constants

const CARE_TYPES: CareType[] = ["snf", "alf", "mc", "ccrc", "home", "hospice", "adc"];
const PLANS = ["line", "growth", "portfolio"];
const MEMBER_ROLES = ["owner", "admin", "director", "staff", "oncall"];
const KB_CATEGORIES = ["faq", "visiting", "dining", "activities", "pricing", "amenities", "care", "policy", "directions", "other"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const SLOTS = ["charge_nurse", "administrator", "clinical_lead", "abuse_coordinator"] as const;
type Slot = typeof SLOTS[number];
const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const E164 = /^\+[1-9][0-9]{6,14}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
// Reserved fictional block: NXX-555-0100 … NXX-555-0199.
const FICTIONAL_PHONE = /^\+1[2-9][0-9]{2}55501[0-9]{2}$/;
const FICTIONAL_EMAIL = /@([a-z0-9-]+\.)*example\.com$/i;
// Characters that have no place in a name or an answer (keeps the SQL and the console clean).
// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Namespace for row ids (UUID v5). Never change it: ids of already-provisioned rows derive from it. */
const NAMESPACE = "0b6c3f9e-4a57-4d1e-9c8f-2e7a5d13b640";

// ----------------------------------------------------------------------------------------------- ids

/** RFC 4122 version 5 (SHA-1, name-based) UUID. */
export async function uuidv5(name: string, namespace = NAMESPACE): Promise<string> {
  const ns = namespace.replace(/-/g, "").match(/../g)!.map((h) => parseInt(h, 16));
  const bytes = new Uint8Array([...ns, ...new TextEncoder().encode(name)]);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);

// ----------------------------------------------------------------------------------------------- validation

interface Responder {
  name?: string;
  role?: string;
  phone?: string;
  email?: string;
}

interface Checked {
  org: Onboarding["org"];
  staff: Map<string, OnboardingStaff>;
  facilities: OnboardingFacility[];
  /** Resolved settings.oncall / department_contacts / staffing per facility slug. */
  resolved: Map<
    string,
    {
      oncall: Record<string, unknown>;
      departmentContacts: Record<string, Responder[]>;
      staffing?: Record<string, unknown>;
      departments: string[];
      extras: string[];
    }
  >;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

function check(raw: unknown): Checked {
  const errors: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
  if (!isObj(raw)) throw new ProvisionError(["the file must hold one JSON object"]);
  const input = raw as unknown as Onboarding;
  const fictional = input.fictional === true;

  const text = (path: string, v: unknown, max: number, required = true): v is string => {
    if (v === undefined || v === null || v === "") {
      if (required) err(path, "is required");
      return false;
    }
    if (typeof v !== "string") return err(path, "must be text"), false;
    if (!v.trim()) return err(path, "must not be blank"), false;
    if (v.length > max) return err(path, `is longer than ${max} characters`), false;
    if (CONTROL.test(v)) return err(path, "contains control characters"), false;
    return true;
  };
  const phone = (path: string, v: unknown, required = false): v is string => {
    if (v === undefined || v === null || v === "") {
      if (required) err(path, "is required (E.164, e.g. +14235550100)");
      return false;
    }
    if (typeof v !== "string" || !E164.test(v)) return err(path, `"${v}" is not an E.164 number like +14235550100`), false;
    if (fictional && !FICTIONAL_PHONE.test(v)) {
      return err(path, `${v} is outside the fictional block NXX-555-0100..0199 (this file is marked fictional)`), false;
    }
    return true;
  };
  const email = (path: string, v: unknown, required = false): v is string => {
    if (v === undefined || v === null || v === "") {
      if (required) err(path, "is required");
      return false;
    }
    if (typeof v !== "string" || !EMAIL.test(v)) return err(path, `"${v}" is not an email address`), false;
    if (fictional && !FICTIONAL_EMAIL.test(v)) return err(path, `${v} is not an example.com address (this file is marked fictional)`), false;
    return true;
  };
  const slug = (path: string, v: unknown): v is string => {
    if (!str(v)) return err(path, "is required"), false;
    if (!SLUG.test(v) || v.length > 64) return err(path, `"${v}" must be lowercase letters, digits and single dashes (max 64)`), false;
    return true;
  };

  if (input.version !== 1) err("version", "must be 1");

  // ---- org
  const org = input.org;
  if (!isObj(org)) err("org", "is required");
  else {
    slug("org.slug", org.slug);
    text("org.name", org.name, 200);
    if (!PLANS.includes(org.plan)) err("org.plan", `must be one of ${PLANS.join(", ")}`);
    if (org.id !== undefined && !(typeof org.id === "string" && UUID.test(org.id))) err("org.id", "must be a UUID (only to adopt an existing org)");
    if (org.settings !== undefined && !isObj(org.settings)) err("org.settings", "must be an object");
  }

  // ---- facilities (slugs first: staff scopes refer to them)
  const facilities = Array.isArray(input.facilities) ? input.facilities : [];
  if (!facilities.length) err("facilities", "add at least one facility");
  const facSlugs = new Set<string>();
  const facPhones = new Set<string>();
  facilities.forEach((f, i) => {
    if (!isObj(f)) return;
    if (slug(`facilities[${i}].slug`, f.slug)) {
      if (facSlugs.has(f.slug)) err(`facilities[${i}].slug`, `"${f.slug}" is used twice`);
      facSlugs.add(f.slug);
    }
  });

  // ---- staff
  const staff = new Map<string, OnboardingStaff>();
  const emails = new Set<string>();
  const list = Array.isArray(input.staff) ? input.staff : [];
  if (!Array.isArray(input.staff)) err("staff", "is required (an array, at least the owner)");
  list.forEach((s, i) => {
    const p = `staff[${i}]`;
    if (!isObj(s)) return err(p, "must be an object");
    if (slug(`${p}.slug`, s.slug)) {
      if (staff.has(s.slug)) err(`${p}.slug`, `"${s.slug}" is used twice`);
      staff.set(s.slug, s);
    }
    text(`${p}.name`, s.name, 200);
    phone(`${p}.phone`, s.phone);
    if (email(`${p}.email`, s.email, !!s.role)) {
      const k = s.email!.toLowerCase();
      if (emails.has(k)) err(`${p}.email`, `${s.email} is used twice`);
      emails.add(k);
    }
    if (s.role !== undefined) {
      if (s.role === ("family" as string)) err(`${p}.role`, "families join from the family app with their passcode, not through provisioning");
      else if (!MEMBER_ROLES.includes(s.role)) err(`${p}.role`, `must be one of ${MEMBER_ROLES.join(", ")}`);
    }
    if (s.facilities !== undefined && s.facilities !== "all") {
      if (!Array.isArray(s.facilities)) err(`${p}.facilities`, `must be "all" or a list of facility slugs`);
      else s.facilities.forEach((x, j) => !facSlugs.has(x) && err(`${p}.facilities[${j}]`, `unknown facility "${x}"`));
    }
    if (s.role && ["director", "staff", "oncall"].includes(s.role) && (s.facilities === undefined || (Array.isArray(s.facilities) && !s.facilities.length))) {
      err(`${p}.facilities`, `a ${s.role} needs at least one facility (or "all")`);
    }
    if (s.departments !== undefined && !(Array.isArray(s.departments) && s.departments.every(str))) {
      err(`${p}.departments`, "must be a list of department names");
    }
    if (s.staff_role !== undefined) text(`${p}.staff_role`, s.staff_role, 60);
  });
  if (!list.some((s) => isObj(s) && s.role === "owner")) err("staff", 'needs at least one person with role "owner"');

  const scopeOf = (s: OnboardingStaff): string[] => (s.facilities === "all" ? [...facSlugs] : Array.isArray(s.facilities) ? s.facilities : []);

  // ---- facilities, in detail
  const resolved: Checked["resolved"] = new Map();
  facilities.forEach((f, i) => {
    const p = `facilities[${i}]`;
    if (!isObj(f)) return err(p, "must be an object");
    text(`${p}.name`, f.name, 200);
    if (f.id !== undefined && !(typeof f.id === "string" && UUID.test(f.id))) err(`${p}.id`, "must be a UUID (only to adopt an existing facility)");
    const careOk = CARE_TYPES.includes(f.care_type);
    if (!careOk) err(`${p}.care_type`, `must be one of ${CARE_TYPES.join(", ")}`);
    if (!str(f.timezone)) err(`${p}.timezone`, "is required (IANA name, e.g. America/New_York)");
    else {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: f.timezone });
        if (!f.timezone.includes("/") && f.timezone !== "UTC") err(`${p}.timezone`, `use a region name like America/Chicago, not "${f.timezone}"`);
      } catch {
        err(`${p}.timezone`, `"${f.timezone}" is not a known IANA time zone`);
      }
    }
    if (f.beds !== undefined && f.beds !== null && !(Number.isInteger(f.beds) && f.beds >= 0 && f.beds <= 5000)) {
      err(`${p}.beds`, "must be a whole number from 0 to 5000");
    }
    if (f.units !== undefined && !(Array.isArray(f.units) && f.units.every(isObj))) {
      err(`${p}.units`, 'must be a list of objects, e.g. {"name": "East Wing", "beds": 40}');
    }
    if (phone(`${p}.phone`, f.phone, true)) {
      if (facPhones.has(f.phone)) err(`${p}.phone`, `${f.phone} is the line number of another facility in this file`);
      facPhones.add(f.phone);
    }
    if (f.address !== undefined) text(`${p}.address`, f.address, 300);
    if (f.console_url !== undefined && !(typeof f.console_url === "string" && /^https:\/\/\S+$/.test(f.console_url))) {
      err(`${p}.console_url`, "must be an https:// URL");
    }

    // business hours
    if (!isObj(f.business_hours)) err(`${p}.business_hours`, 'is required: {"mon": ["08:00", "17:00"], ..., "sun": null}');
    else {
      for (const [d, v] of Object.entries(f.business_hours)) {
        if (!DAYS.includes(d)) err(`${p}.business_hours.${d}`, `unknown day (use ${DAYS.join(", ")})`);
        else if (v !== null && !(Array.isArray(v) && v.length === 2 && HHMM.test(v[0]) && HHMM.test(v[1]) && v[0] < v[1])) {
          err(`${p}.business_hours.${d}`, 'must be null (closed) or ["HH:MM", "HH:MM"] with opening before closing');
        }
      }
      if (!Object.values(f.business_hours).some((v) => v)) err(`${p}.business_hours`, "is closed every day");
    }

    // departments
    const pack = careOk ? [...PACK_DEPARTMENTS[f.care_type]] : [];
    const extras: string[] = [];
    if (f.extra_departments !== undefined) {
      if (!Array.isArray(f.extra_departments)) err(`${p}.extra_departments`, "must be a list of names");
      else {
        f.extra_departments.forEach((d, j) => {
          if (!text(`${p}.extra_departments[${j}]`, d, 60)) return;
          if (pack.some((x) => x.toLowerCase() === d.toLowerCase())) err(`${p}.extra_departments[${j}]`, `"${d}" is already a ${f.care_type} department`);
          else extras.push(d);
        });
      }
    }
    const allDeps = [...pack, ...extras];
    const knownDep = (d: string) => allDeps.find((x) => x.toLowerCase() === d.toLowerCase());

    // responders
    const resolve = (path: string, ref: unknown, defaultRole: string | undefined, need: "phone" | "contact"): Responder | null => {
      let base: Responder = {};
      let o: Exclude<ResponderRef, string> = {};
      if (typeof ref === "string") {
        if (!staff.has(ref)) return err(path, `unknown staff "${ref}"`), null;
        o = { staff: ref };
      } else if (isObj(ref)) o = ref as Exclude<ResponderRef, string>;
      else return err(path, "must be a staff slug or an object with name / phone / email"), null;
      if (o.staff !== undefined) {
        const s = staff.get(o.staff);
        if (!s) return err(path, `unknown staff "${o.staff}"`), null;
        if (careOk && f.slug && !scopeOf(s).includes(f.slug)) {
          err(path, `staff "${o.staff}" does not work at facility "${f.slug}" (add it to their facilities)`);
        }
        base = { name: s.name, phone: s.phone, email: s.email };
      }
      const r: Responder = {
        name: o.name ?? base.name,
        role: o.role ?? defaultRole,
        phone: o.phone ?? base.phone,
        email: o.email ?? base.email,
      };
      if (o.name !== undefined) text(`${path}.name`, o.name, 200);
      if (o.role !== undefined && !(typeof o.role === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(o.role))) {
        err(`${path}.role`, "must be a lowercase role key like charge_nurse or don");
      }
      if (o.phone !== undefined) phone(`${path}.phone`, o.phone);
      if (o.email !== undefined) email(`${path}.email`, o.email);
      if (need === "phone" && !r.phone) err(path, "needs a phone number (pages are texts and calls)");
      if (need === "contact" && !r.phone && !r.email) err(path, "needs a phone number or an email");
      return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as Responder;
    };

    const departmentContacts: Record<string, Responder[]> = {};
    if (f.departments !== undefined) {
      if (!isObj(f.departments)) err(`${p}.departments`, "must map department names to lists of contacts");
      else {
        for (const [d, refs] of Object.entries(f.departments)) {
          const dp = `${p}.departments.${d}`;
          const name = knownDep(d);
          if (!name) {
            err(dp, `"${d}" is not a ${f.care_type ?? "pack"} department (${allDeps.join(", ")}); add it to extra_departments to create it`);
            continue;
          }
          if (!Array.isArray(refs)) {
            err(dp, "must be a list of contacts");
            continue;
          }
          departmentContacts[name] = refs.map((r, j) => resolve(`${dp}[${j}]`, r, undefined, "contact")).filter((r): r is Responder => !!r);
        }
      }
    }
    if (f.routing !== undefined) {
      if (!isObj(f.routing)) err(`${p}.routing`, "must map intents to departments");
      else {
        for (const [intent, d] of Object.entries(f.routing)) {
          if (isAllegationCategory(intent)) {
            err(`${p}.routing.${intent}`, "allegations always route to Administration and page the administrator and clinical lead; remove this line");
          } else if (typeof d !== "string" || !knownDep(d)) {
            err(`${p}.routing.${intent}`, `"${d}" is not a department of this facility (${allDeps.join(", ")})`);
          }
        }
      }
    }

    // on call
    const oncall: Record<string, unknown> = {};
    const oc = f.on_call;
    if (!isObj(oc)) err(`${p}.on_call`, "is required (charge_nurse, administrator, clinical_lead, ladder, escalation_minutes)");
    else {
      const leaders = careOk ? PACK_LEADERS[f.care_type] : undefined;
      const slotRole: Record<Slot, string> = {
        charge_nurse: "charge_nurse",
        administrator: "administrator",
        clinical_lead: leaders?.clinical_lead_role ?? "clinical_lead",
        abuse_coordinator: "abuse_coordinator",
      };
      const slots: Partial<Record<Slot, Responder>> = {};
      for (const s of SLOTS) {
        const ref = oc[s];
        if (ref === undefined) {
          if (s !== "abuse_coordinator") {
            err(
              `${p}.on_call.${s}`,
              s === "clinical_lead"
                ? `is required: the ${leaders?.clinical_lead_title ?? "clinical lead"} is paged with the administrator for every allegation`
                : "is required",
            );
          }
          continue;
        }
        const r = resolve(`${p}.on_call.${s}`, ref, slotRole[s], s === "abuse_coordinator" ? "contact" : "phone");
        if (r) {
          slots[s] = r;
          oncall[s] = r;
        }
      }
      if (oc.transfer_number !== undefined) {
        if (phone(`${p}.on_call.transfer_number`, oc.transfer_number)) oncall.transfer_number = oc.transfer_number;
      } else if (slots.charge_nurse?.phone) oncall.transfer_number = slots.charge_nurse.phone;
      if (!Array.isArray(oc.ladder) || !oc.ladder.length) err(`${p}.on_call.ladder`, "is required: who to page next when a case is overdue, lowest rung first");
      else {
        oncall.ladder = oc.ladder.map((rung, j) => {
          const rp = `${p}.on_call.ladder[${j}]`;
          if (typeof rung === "string") {
            if (!(SLOTS as readonly string[]).includes(rung)) {
              err(rp, `use a slot name (${SLOTS.join(", ")}) or an object like {"role": "don", "staff": "slug"}`);
              return null;
            }
            const r = slots[rung as Slot];
            if (!r) err(rp, `on_call.${rung} is not set`);
            return r ?? null;
          }
          if (!isObj(rung) || !str((rung as { role?: unknown }).role)) {
            err(rp, 'needs a role, e.g. {"role": "don", "staff": "slug"}');
            return null;
          }
          return resolve(rp, rung, undefined, "phone");
        }).filter(Boolean);
      }
      const em = oc.escalation_minutes;
      if (!isObj(em)) err(`${p}.on_call.escalation_minutes`, 'is required: {"P1": 5, "P2": 15, "P3": 60, "P4": 240}');
      else {
        let prev = 0;
        for (const k of PRIORITIES) {
          const v = em[k];
          if (!(Number.isInteger(v) && v >= 1 && v <= 1440)) {
            err(`${p}.on_call.escalation_minutes.${k}`, "must be a whole number of minutes from 1 to 1440");
            continue;
          }
          if (k === "P1" && v > 15) err(`${p}.on_call.escalation_minutes.P1`, "must be 15 minutes or less (the P1 SLA is 15 minutes)");
          if (v < prev) err(`${p}.on_call.escalation_minutes.${k}`, "must not be shorter than the step for a more urgent priority");
          prev = v;
        }
        for (const k of Object.keys(em)) {
          if (!(PRIORITIES as readonly string[]).includes(k)) err(`${p}.on_call.escalation_minutes.${k}`, "unknown priority (P1..P4)");
        }
        oncall.escalation_minutes = { P1: em.P1, P2: em.P2, P3: em.P3, P4: em.P4 };
      }
    }

    // knowledge base
    const kbSlugs = new Set<string>();
    if (f.knowledge !== undefined && !Array.isArray(f.knowledge)) err(`${p}.knowledge`, "must be a list");
    (Array.isArray(f.knowledge) ? f.knowledge : []).forEach((k, j) => {
      const kp = `${p}.knowledge[${j}]`;
      if (!isObj(k)) return err(kp, "must be an object");
      text(`${kp}.topic`, k.topic, 200);
      text(`${kp}.answer`, k.answer, 4000);
      const ks = k.slug ?? (typeof k.topic === "string" ? slugify(k.topic) : "");
      if (k.slug !== undefined) slug(`${kp}.slug`, k.slug);
      if (ks && kbSlugs.has(ks)) err(kp, `two answers share the slug "${ks}" (give one a "slug")`);
      kbSlugs.add(ks);
      if (!KB_CATEGORIES.includes(k.category)) err(`${kp}.category`, `must be one of ${KB_CATEGORIES.join(", ")}`);
      if (k.share_with !== undefined && !["public", "verified"].includes(k.share_with)) err(`${kp}.share_with`, "must be public or verified");
      if (k.language !== undefined && !(typeof k.language === "string" && LANG.test(k.language))) {
        err(`${kp}.language`, "must be a language code like en or es");
      }
      if (k.active !== undefined && typeof k.active !== "boolean") err(`${kp}.active`, "must be true or false");
    });

    // reputation: no gating, ever
    if (f.reputation !== undefined) {
      const r = f.reputation;
      if (!isObj(r)) err(`${p}.reputation`, "must be an object");
      else {
        if (r.review_url !== undefined && !(typeof r.review_url === "string" && /^https:\/\/\S+$/.test(r.review_url))) {
          err(`${p}.reputation.review_url`, "must be an https:// URL");
        }
        if (r.ask_all !== undefined && r.ask_all !== true) {
          err(`${p}.reputation.ask_all`, "must be true or left out: every family that rates gets the same review request (no review gating)");
        }
        if ("min_rating" in r) err(`${p}.reputation.min_rating`, "is not supported: the score never decides who is asked for a review; remove it");
        for (const k of Object.keys(r)) if (!["review_url", "ask_all", "min_rating"].includes(k)) err(`${p}.reputation.${k}`, "unknown setting");
      }
    }

    // staffing (call-off replacement lists hold staff contact ids)
    let staffing: Record<string, unknown> | undefined;
    if (f.staffing !== undefined) {
      const st = f.staffing;
      if (!isObj(st)) err(`${p}.staffing`, "must be an object");
      else {
        staffing = {};
        if (st.scheduler !== undefined) {
          const r = resolve(`${p}.staffing.scheduler`, st.scheduler, "scheduler", "phone");
          if (r) staffing.scheduler = r;
        }
        if (st.wave_size !== undefined) {
          if (!(Number.isInteger(st.wave_size) && st.wave_size >= 1 && st.wave_size <= 10)) err(`${p}.staffing.wave_size`, "must be 1 to 10");
          else staffing.wave_size = st.wave_size;
        }
        if (st.wave_minutes !== undefined) {
          if (!(Number.isInteger(st.wave_minutes) && st.wave_minutes >= 5 && st.wave_minutes <= 120)) err(`${p}.staffing.wave_minutes`, "must be 5 to 120");
          else staffing.wave_minutes = st.wave_minutes;
        }
        if (st.replacement_lists !== undefined) {
          if (!isObj(st.replacement_lists)) err(`${p}.staffing.replacement_lists`, "must map job roles to lists of staff slugs");
          else {
            for (const [role, slugs] of Object.entries(st.replacement_lists)) {
              const rp = `${p}.staffing.replacement_lists.${role}`;
              if (!Array.isArray(slugs)) {
                err(rp, "must be a list of staff slugs");
                continue;
              }
              slugs.forEach((x, j) => {
                const s = staff.get(x);
                if (!s) return err(`${rp}[${j}]`, `unknown staff "${x}"`);
                if (!s.phone) err(`${rp}[${j}]`, `staff "${x}" has no phone; shift offers go out by text`);
                if (f.slug && !scopeOf(s).includes(f.slug)) err(`${rp}[${j}]`, `staff "${x}" does not work at facility "${f.slug}"`);
              });
            }
          }
        }
      }
    }
    for (const k of ["ai", "tours", "chat", "overnight_partner"] as const) {
      if (f[k] !== undefined && !isObj(f[k])) err(`${p}.${k}`, "must be an object");
    }
    if (isObj(f.tours) && f.tours.days !== undefined && !(Array.isArray(f.tours.days) && f.tours.days.every((d) => DAYS.includes(d as string)))) {
      err(`${p}.tours.days`, `must be a list of ${DAYS.join(", ")}`);
    }
    if (isObj(f.overnight_partner) && f.overnight_partner.phone !== undefined) phone(`${p}.overnight_partner.phone`, f.overnight_partner.phone);

    if (f.slug) resolved.set(f.slug, { oncall, departmentContacts, staffing, departments: allDeps, extras });
  });

  // staff departments must exist in one of their facilities
  list.forEach((s, i) => {
    if (!isObj(s) || !Array.isArray(s.departments)) return;
    const scope = scopeOf(s);
    s.departments.forEach((d, j) => {
      if (typeof d !== "string") return;
      const ok = scope.some((fs) => resolved.get(fs)?.departments.some((x) => x.toLowerCase() === d.toLowerCase()));
      if (!ok) err(`staff[${i}].departments[${j}]`, `"${d}" is not a department of any of their facilities`);
    });
  });

  if (errors.length) throw new ProvisionError(errors);
  return { org: input.org, staff, facilities, resolved };
}

/** Validates the onboarding object; returns the list of problems (empty when the file is good). */
export function validate(raw: unknown): string[] {
  try {
    check(raw);
    return [];
  } catch (e) {
    if (e instanceof ProvisionError) return e.errors;
    throw e;
  }
}

// ----------------------------------------------------------------------------------------------- SQL

const lit = (v: string | null | undefined) => (v === null || v === undefined ? "null" : `'${v.replace(/'/g, "''")}'`);
const json = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;
/** Readable JSON: short values on one line, longer objects and arrays broken over lines. */
function oneLine(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(oneLine).join(", ")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`).join(", ")}}`;
  }
  return JSON.stringify(v);
}
function pretty(v: unknown, pad = ""): string {
  const flat = oneLine(v);
  if (flat.length + pad.length <= 140 || v === null || typeof v !== "object") return flat;
  const inner = pad + "  ";
  if (Array.isArray(v)) return `[\n${v.map((x) => inner + pretty(x, inner)).join(",\n")}\n${pad}]`;
  const items = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${inner}${JSON.stringify(k)}: ${pretty(x, inner)}`);
  return `{\n${items.join(",\n")}\n${pad}}`;
}
/** Multi-line JSON for the larger values (settings), indented to sit under the VALUES row. */
const jsonBlock = (v: unknown, pad = "   ") => `${lit(pretty(v, pad))}::jsonb`;
const textArr = (xs: string[]) => (xs.length ? `array[${xs.map(lit).join(", ")}]::text[]` : `'{}'::text[]`);
const uuidArr = (xs: string[]) => (xs.length ? `array[${xs.map(lit).join(", ")}]::uuid[]` : `'{}'::uuid[]`);
const num = (v: number | null | undefined) => (v === null || v === undefined ? "null" : String(v));

/** Removes undefined values (keeps the JSON stable and minimal). */
function clean<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

export interface ProvisionOptions {
  /** Shown in the header comment (e.g. the JSON file name). */
  source?: string;
}

/** Onboarding object -> SQL text (throws ProvisionError listing every problem). */
export async function provision(raw: unknown, opts: ProvisionOptions = {}): Promise<string> {
  const c = check(raw);
  const orgSlug = c.org.slug;
  const orgId = c.org.id ?? await uuidv5(`org:${orgSlug}`);
  const facIds = new Map<string, string>();
  for (const f of c.facilities) facIds.set(f.slug, f.id ?? await uuidv5(`facility:${orgSlug}/${f.slug}`));
  const contactId = (fac: string, s: string) => uuidv5(`staff-contact:${orgSlug}/${fac}/${s}`);
  const scope = (s: OnboardingStaff) => (s.facilities === "all" ? c.facilities.map((f) => f.slug) : s.facilities ?? []);

  const out: string[] = [];
  const line = (s = "") => out.push(s);
  line(`-- Family Concierge provisioning for ${c.org.name} (${orgSlug}).`);
  line(`-- Generated by tools/provision.ts${opts.source ? ` from ${opts.source}` : ""}. Do not edit by hand: change the JSON and generate again.`);
  line("-- Safe to re-run: ids derive from the slugs, every write is an upsert that only fires when something differs,");
  line("-- and nothing is deleted. Settings keys the file leaves out are kept as they are.");
  line("begin;");
  line("");
  line("-- Audit rows written by this file name the actor svc:provision.");
  line(`select set_config('request.jwt.claims', '{"role": "service_role"}', true),`);
  line(`       set_config('request.headers', '{"x-evenline-actor": "provision"}', true);`);
  line("");

  // ---- preflight: refuse to take over somebody else's rows
  line("-- Preflight: stop before writing anything if a slug or a line number already belongs to another row.");
  line("do $$");
  line("begin");
  line(`  if exists (select 1 from public.orgs where slug = ${lit(orgSlug)} and id <> ${lit(orgId)}) then`);
  line(`    raise exception 'provision: org slug "${orgSlug}" already belongs to another org' using errcode = 'unique_violation';`);
  line("  end if;");
  for (const f of c.facilities) {
    const id = facIds.get(f.slug)!;
    line(`  if exists (select 1 from public.facilities where phone = ${lit(f.phone)} and id <> ${lit(id)}) then`);
    line(`    raise exception 'provision: ${f.phone} is already the line number of another facility (not "${f.slug}")' using errcode = 'unique_violation';`);
    line("  end if;");
    line(`  if exists (select 1 from public.facilities where id = ${lit(id)} and org_id <> ${lit(orgId)}) then`);
    line(`    raise exception 'provision: facility "${f.slug}" exists in another org' using errcode = 'check_violation';`);
    line("  end if;");
  }
  line("end");
  line("$$;");
  line("");

  // ---- org
  const orgSettings = clean(c.org.settings ?? {});
  line("-- Org");
  line("insert into public.orgs as o (id, slug, name, plan, settings) values");
  line(`  (${lit(orgId)}, ${lit(orgSlug)}, ${lit(c.org.name)}, ${lit(c.org.plan)}, ${json(orgSettings)})`);
  line("on conflict (id) do update");
  line("   set slug = excluded.slug, name = excluded.name, plan = excluded.plan, settings = o.settings || excluded.settings");
  line(" where (o.slug, o.name, o.plan) is distinct from (excluded.slug, excluded.name, excluded.plan)");
  line("    or (o.settings || excluded.settings) is distinct from o.settings;");
  line("");

  // ---- facilities
  for (const f of c.facilities) {
    const id = facIds.get(f.slug)!;
    const r = c.resolved.get(f.slug)!;
    const settings: Record<string, unknown> = {};
    if (f.console_url) settings.console_url = f.console_url;
    settings.business_hours = Object.fromEntries(DAYS.filter((d) => d in f.business_hours).map((d) => [d, f.business_hours[d]]));
    settings.oncall = r.oncall;
    settings.department_contacts = r.departmentContacts;
    if (r.extras.length) settings.departments = r.departments;
    if (f.routing && Object.keys(f.routing).length) {
      const known = (d: string) => r.departments.find((x) => x.toLowerCase() === d.toLowerCase())!;
      settings.routing = Object.fromEntries(Object.entries(f.routing).map(([k, d]) => [k, known(d)]));
    }
    if (r.staffing) {
      const s = { ...r.staffing };
      const lists = f.staffing?.replacement_lists;
      if (lists) {
        const ids: Record<string, string[]> = {};
        for (const [role, slugs] of Object.entries(lists)) ids[role] = await Promise.all(slugs.map((x) => contactId(f.slug, x)));
        s.replacement_lists = ids;
      }
      settings.staffing = s;
    }
    if (f.tours) settings.tours = f.tours;
    if (f.ai) settings.ai = f.ai;
    if (f.chat) settings.chat = f.chat;
    if (f.overnight_partner) settings.overnight_partner = f.overnight_partner;
    // Every family that rates is asked (ask_all is always true; the database refuses false).
    if (f.reputation) settings.reputation = clean({ review_url: f.reputation.review_url, ask_all: true });

    const leaders = PACK_LEADERS[f.care_type];
    line(`-- Facility ${f.slug}: ${f.care_type}; allegations page the ${leaders.administrator_title} and the ${leaders.clinical_lead_title}`);
    line("insert into public.facilities as f (id, org_id, slug, name, care_type, beds, units, timezone, phone, address, settings) values");
    line(
      `  (${lit(id)}, ${lit(orgId)}, ${lit(f.slug)}, ${lit(f.name)}, ${lit(f.care_type)}, ${num(f.beds)}, ${json(f.units ?? [])}, ${lit(f.timezone)}, ${
        lit(f.phone)
      }, ${lit(f.address)},`,
    );
    line(`   ${jsonBlock(clean(settings))})`);
    const merged = "f.settings || excluded.settings";
    line("on conflict (id) do update");
    line("   set slug = excluded.slug, name = excluded.name, care_type = excluded.care_type, beds = excluded.beds, units = excluded.units,");
    line(`       timezone = excluded.timezone, phone = excluded.phone, address = excluded.address, settings = ${merged}`);
    line(" where (f.slug, f.name, f.care_type, f.beds, f.units, f.timezone, f.phone, f.address)");
    line(
      "       is distinct from (excluded.slug, excluded.name, excluded.care_type, excluded.beds, excluded.units, excluded.timezone, excluded.phone, excluded.address)",
    );
    line(`    or (${merged}) is distinct from f.settings;`);
    line("");
  }

  // ---- knowledge
  const kbRows: string[] = [];
  for (const f of c.facilities) {
    for (const k of f.knowledge ?? []) {
      const ks = k.slug ?? slugify(k.topic);
      const id = await uuidv5(`knowledge:${orgSlug}/${f.slug}/${ks}`);
      kbRows.push(
        `  (${lit(id)}, ${lit(orgId)}, ${lit(facIds.get(f.slug)!)}, ${lit(k.topic)}, ${lit(k.category)}, ${lit(k.answer)}, ${lit(k.share_with ?? "public")}, ${
          lit(k.language ?? "en")
        }, ${k.active === false ? "false" : "true"})`,
      );
    }
  }
  if (kbRows.length) {
    line(`-- Knowledge base (${kbRows.length} answers). Taking an answer out of the file does not delete it: set "active": false.`);
    line("insert into public.knowledge as k (id, org_id, facility_id, topic, category, answer, share_with, language, active) values");
    line(kbRows.join(",\n"));
    line("on conflict (id) do update");
    line("   set topic = excluded.topic, category = excluded.category, answer = excluded.answer, share_with = excluded.share_with,");
    line("       language = excluded.language, active = excluded.active");
    line(" where (k.topic, k.category, k.answer, k.share_with, k.language, k.active)");
    line("       is distinct from (excluded.topic, excluded.category, excluded.answer, excluded.share_with, excluded.language, excluded.active);");
    line("");
  }

  // ---- staff contacts (recognised on the line; call-off replacement lists)
  const contactRows: string[] = [];
  for (const s of c.staff.values()) {
    if (!s.phone) continue;
    for (const fs of scope(s)) {
      contactRows.push(
        `  (${lit(await contactId(fs, s.slug))}, ${lit(orgId)}, ${lit(facIds.get(fs)!)}, 'staff', ${lit(s.name)}, ${lit(s.phone)}, ${lit(s.email)}, ${
          lit(s.staff_role)
        })`,
      );
    }
  }
  if (contactRows.length) {
    line(`-- Staff contacts (${contactRows.length}): the line recognises their numbers; shift offers go to them.`);
    line("insert into public.contacts as c (id, org_id, facility_id, kind, name, phone, email, staff_role) values");
    line(contactRows.join(",\n"));
    line("on conflict (id) do update");
    line("   set kind = excluded.kind, name = excluded.name, phone = excluded.phone, email = excluded.email, staff_role = excluded.staff_role");
    line(
      " where (c.kind, c.name, c.phone, c.email, c.staff_role) is distinct from (excluded.kind, excluded.name, excluded.phone, excluded.email, excluded.staff_role);",
    );
    line("");
  }

  // ---- console members (only for people who already have a login)
  const members = [...c.staff.values()].filter((s) => s.role && s.email);
  if (members.length) {
    line(`-- Console access (${members.length} people). A membership is added once the person has signed in (or been invited);`);
    line("-- re-run this file after inviting them. Owners and admins see every facility; the others see their own.");
    line("insert into public.members as m (user_id, org_id, role, facility_ids, departments, display_name, phone)");
    line("select u.id, v.org_id, v.role::public.member_role, v.facility_ids, v.departments, v.display_name, v.phone");
    line("  from (values");
    const rows: string[] = [];
    for (const s of members) {
      const fids = [...new Set(scope(s).map((x) => facIds.get(x)!))].sort();
      const deps = [...new Set(s.departments ?? [])];
      rows.push(
        `    (${lit(s.email!.toLowerCase())}, ${lit(orgId)}::uuid, ${lit(s.role!)}, ${uuidArr(fids)}, ${textArr(deps)}, ${lit(s.name)}, ${lit(s.phone)})`,
      );
    }
    line(rows.join(",\n"));
    line("       ) as v(email, org_id, role, facility_ids, departments, display_name, phone)");
    line("  join auth.users u on lower(u.email) = v.email");
    line("on conflict (user_id, org_id) do update");
    line("   set role = excluded.role, facility_ids = excluded.facility_ids, departments = excluded.departments,");
    line("       display_name = excluded.display_name, phone = excluded.phone");
    line(" where (m.role, m.facility_ids, m.departments, m.display_name, m.phone)");
    line("       is distinct from (excluded.role, excluded.facility_ids, excluded.departments, excluded.display_name, excluded.phone);");
    line("");
    line("do $$");
    line("declare v text;");
    line("begin");
    line(`  for v in select e from unnest(${textArr(members.map((s) => s.email!.toLowerCase()))}) as e`);
    line("           where not exists (select 1 from auth.users u where lower(u.email) = e) loop");
    line("    raise notice 'provision: % has no Family Concierge login yet; invite them, then run this file again to give them access', v;");
    line("  end loop;");
    line("end");
    line("$$;");
    line("");
  }

  line("commit;");
  line(
    `-- ${c.facilities.length} facilit${
      c.facilities.length === 1 ? "y" : "ies"
    }, ${kbRows.length} knowledge answers, ${contactRows.length} staff contacts, ${members.length} console members.`,
  );
  return out.join("\n") + "\n";
}

// ----------------------------------------------------------------------------------------------- CLI

async function main(args: string[]): Promise<number> {
  const usage = "usage: deno run --allow-read [--allow-write] tools/provision.ts [--check] <onboarding.json> [-o out.sql]";
  let file: string | undefined;
  let outFile: string | undefined;
  let checkOnly = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--check") checkOnly = true;
    else if (a === "-o" || a === "--out") outFile = args[++i];
    else if (a === "-h" || a === "--help") {
      console.log(usage);
      return 0;
    } else if (!file) file = a;
    else {
      console.error(usage);
      return 2;
    }
  }
  if (!file) {
    console.error(usage);
    return 2;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await Deno.readTextFile(file));
  } catch (e) {
    console.error(`${file}: ${e instanceof SyntaxError ? `not valid JSON (${e.message})` : e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  try {
    if (checkOnly) {
      check(raw);
      console.error(`${file}: ok`);
      return 0;
    }
    const sql = await provision(raw, { source: file.split("/").pop() });
    if (outFile) await Deno.writeTextFile(outFile, sql);
    else await Deno.stdout.write(new TextEncoder().encode(sql));
    return 0;
  } catch (e) {
    if (e instanceof ProvisionError) {
      console.error(`${file}: ${e.message}`);
      return 1;
    }
    throw e;
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
