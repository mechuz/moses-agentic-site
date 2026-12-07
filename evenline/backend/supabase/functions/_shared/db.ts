// Supabase clients.
//
// serviceClient(actor): service-role client (bypasses RLS) used by webhooks and jobs. Every request carries
// `x-evenline-actor`, which public.current_actor() reads from PostgREST's request.headers so that trigger-written
// audit rows and case events name the function that made the change (e.g. "svc:ai:concierge").
//
// userClient(jwt): anon-key client that forwards a signed-in user's JWT, so RLS decides what they may touch.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { env } from "./env.ts";
import type { CarePack, Facility } from "./types.ts";
import { FACILITY_COLS } from "./types.ts";
import { allegationDepartment, isAllegationCategory } from "./care-rules.ts";

export type Db = SupabaseClient;

export function serviceClient(actor: string): Db {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    // current_actor() prefixes "svc:" itself, so "svc:ai:concierge" is sent as "ai:concierge".
    global: { headers: { "x-evenline-actor": actor.replace(/^svc:/, "") } },
  });
}

export function userClient(jwt: string): Db {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}

/** Throws on a PostgREST error so call sites stay linear. */
export function must<T>(res: { data: T | null; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) throw new DbError(what, res.error.message, res.error.code);
  return res.data as T;
}

export class DbError extends Error {
  constructor(public what: string, detail: string, public code?: string) {
    super(`${what}: ${detail}`);
    this.name = "DbError";
  }
}

export async function loadFacility(db: Db, id: string): Promise<Facility | null> {
  const r = await db.from("facilities").select(FACILITY_COLS).eq("id", id).maybeSingle();
  return must(r, "load facility") as Facility | null;
}

export async function loadFacilityByPhone(db: Db, phone: string): Promise<Facility | null> {
  const r = await db.from("facilities").select(FACILITY_COLS).eq("phone", phone).eq("active", true).maybeSingle();
  return must(r, "facility by phone") as Facility | null;
}

const packCache = new Map<string, { pack: CarePack; at: number }>();

/** Care packs are reference data; cache per isolate for 10 minutes. */
export async function loadCarePack(db: Db, careType: string): Promise<CarePack> {
  const hit = packCache.get(careType);
  if (hit && Date.now() - hit.at < 600_000) return hit.pack;
  const r = await db
    .from("care_packs")
    .select("care_type, name, vocabulary, departments, stages, intents, levels_of_care, payers, compliance, emergency_rules")
    .eq("care_type", careType)
    .single();
  const pack = must(r, "load care pack") as CarePack;
  packCache.set(careType, { pack, at: Date.now() });
  return pack;
}

/**
 * Department list for a facility: settings.departments overrides the pack, and the pack's allegation department
 * ("Administration") is always present (mirrors public.facility_departments, migration 0004).
 */
export function facilityDepartments(f: Facility, pack: CarePack): string[] {
  const d = f.settings.departments;
  const deps = Array.isArray(d) && d.length ? d : pack.departments;
  const a = pack.emergency_rules?.allegation_department;
  return a && !deps.includes(a) ? [...deps, a] : deps;
}

/**
 * intent -> department (mirrors public.route_intent): allegations always go to the pack's allegation department
 * (no facility override, never Business Office / Billing); otherwise settings.routing, then the pack, then "other".
 */
export function routeIntent(f: Facility, pack: CarePack, intent: string): string {
  if (isAllegationCategory(intent)) return allegationDepartment(pack);
  const deps = facilityDepartments(f, pack);
  const pick = (d?: string) => (d && deps.some((x) => x.toLowerCase() === d.toLowerCase()) ? d : undefined);
  return pick(f.settings.routing?.[intent]) ?? pick(pack.intents[intent]) ?? pick(pack.intents["other"]) ?? deps[0];
}
