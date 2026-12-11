// Tours on the line (SPEC 3.8), server side: open times from public.open_tour_slots, offers spread with pickOffer,
// the live tour of a contact (cancel / reschedule by text), the confirmation text with the signed .ics link, and the
// sales alert when someone with a booked tour opts out of texts. Texts are tourText (same words as concierge.js).
import {
  type Connection,
  CONNECTION_COLS,
  liveFree,
  type SyncEnv,
} from "./calendar.ts";
import { must, routeIntent } from "./db.ts";
import { functionsBaseUrl, optEnv } from "./env.ts";
import { icsLink } from "./ics.ts";
import {
  type Ctx,
  departmentResponders,
  sendEmailLogged,
  sendSmsLogged,
} from "./notify-core.ts";
import {
  firstAndInitial,
  offerList,
  optOutBy,
  pickOffer,
  slotLabel,
  tourDateLabel,
  tourText,
} from "./tours.ts";
import type { CarePack, Contact, Facility } from "./types.ts";

export interface OpenSlot {
  at: number;
  end: number;
  hostId: string | null;
  hostName: string;
}

export interface LiveTour {
  id: string;
  lead_id: string;
  at: string;
  host_id: string | null;
  status: string;
  type: string;
}
export const LIVE_TOUR_COLS = "id, lead_id, at, host_id, status, type";

/** True when the building schedules tours from its tour hosts (otherwise the old settings.tours window). */
export async function hasTourHosts(
  ctx: Ctx,
  facilityId: string,
): Promise<boolean> {
  const r = must(
    await ctx.db.from("tour_hosts").select("id").eq("facility_id", facilityId)
      .eq("active", true).limit(1),
    "tour hosts",
  ) as unknown[];
  return r.length > 0;
}

/** Open times (earliest first) from the database, which applies availability, bookings, busy blocks and the lead time. */
export async function openTourSlots(
  ctx: Ctx,
  f: Facility,
  hostId: string | null = null,
): Promise<OpenSlot[]> {
  const r = await ctx.db.rpc("open_tour_slots", {
    p_facility: f.id,
    p_from: new Date().toISOString(),
    p_days: null,
    p_host: hostId,
  });
  if (r.error) {
    ctx.log.warn("open_tour_slots_failed", { code: r.error.code });
    return [];
  }
  return ((r.data ?? []) as {
    starts_at: string;
    ends_at: string;
    host_id: string | null;
    host_name: string | null;
  }[])
    .map((x) => ({
      at: Date.parse(x.starts_at),
      end: Date.parse(x.ends_at),
      hostId: x.host_id,
      hostName: x.host_name ?? "",
    }))
    .sort((a, b) => a.at - b.at);
}

/** Three spread-out offers and their "A, B or C" list in the caller's language. */
export function offerOf(
  slots: OpenSlot[],
  f: Facility,
  lang: string,
  now = Date.now(),
): { offer: OpenSlot[]; list: string } {
  const offer = pickOffer(slots, 3, f.timezone);
  return {
    offer,
    list: offerList(
      offer.map((s) => slotLabel(s.at, lang, now, f.timezone)),
      lang,
    ),
  };
}

/** How long the live calendar read before a booking may take before the booking goes ahead on the stored times. */
const LIVE_CHECK_MS = 4000;

/**
 * Live free/busy read of the chosen host's own calendar right before a booking (SPEC 6.4.7): the stored busy times
 * can be up to 10 minutes old. false = the host is busy now; true = free; null = no active calendar connection, no
 * credentials configured, or the read failed or was slow (the booking then goes ahead on the stored times; logged).
 */
export async function hostLiveFree(
  ctx: Ctx,
  hostId: string,
  start: Date,
  end: Date,
  e?: SyncEnv,
): Promise<boolean | null> {
  const r = await ctx.db.from("oauth_connections").select(CONNECTION_COLS).eq(
    "host_id",
    hostId,
  ).in("provider", ["google_calendar", "microsoft_calendar"]).eq(
    "status",
    "active",
  ).limit(1);
  const c = (r.data ?? [])[0] as Connection | undefined;
  if (r.error || !c) return null;
  const se: SyncEnv = e ?? {
    googleClientId: optEnv("GOOGLE_CLIENT_ID") ?? "",
    googleClientSecret: optEnv("GOOGLE_CLIENT_SECRET") ?? "",
    msClientId: optEnv("MS_CLIENT_ID") ?? "",
    msClientSecret: optEnv("MS_CLIENT_SECRET") ?? "",
    tokenKey: optEnv("CALENDAR_TOKEN_KEY") ?? "",
  };
  const ms = c.provider === "microsoft_calendar";
  if (
    !se.tokenKey ||
    !(ms
      ? se.msClientId && se.msClientSecret
      : se.googleClientId && se.googleClientSecret)
  ) {
    ctx.log.warn("live_freebusy_skipped", {
      connection_id: c.id,
      reason: "not configured",
    });
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((res) => {
    timer = setTimeout(() => {
      ctx.log.warn("live_freebusy_slow", { connection_id: c.id });
      res(null);
    }, LIVE_CHECK_MS);
  });
  try {
    return await Promise.race([
      liveFree(ctx.db, c, se, start, end, ctx.log),
      slow,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function tourNoun(pack: CarePack): string {
  return pack.emergency_rules.tour_label ?? "tour";
}

/** The contact's next booked tour (requested / scheduled, in the future), if any. */
export async function liveTourFor(
  ctx: Ctx,
  f: Facility,
  contactId: string | null | undefined,
): Promise<LiveTour | null> {
  if (!contactId) return null;
  const leads = must(
    await ctx.db.from("leads").select("id").eq("facility_id", f.id).eq(
      "contact_id",
      contactId,
    ).limit(20),
    "contact leads",
  ) as {
    id: string;
  }[];
  if (!leads.length) return null;
  const tours = must(
    await ctx.db.from("tours").select(LIVE_TOUR_COLS).in(
      "lead_id",
      leads.map((l) => l.id),
    ).in("status", ["requested", "scheduled"])
      .gte("at", new Date().toISOString()).order("at").limit(5),
    "live tours",
  ) as LiveTour[];
  return tours.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? null;
}

/**
 * The confirmation text with the signed .ics link (SMS only: needs a phone that has not opted out, and the
 * TOUR_ICS_SECRET). Stamps tours.confirmation_sent_at. Returns whether it was sent.
 */
export async function sendTourConfirmation(
  ctx: Ctx,
  f: Facility,
  pack: CarePack,
  o: {
    tourId: string;
    at: number;
    contact: Contact | null;
    lang: string;
    rescheduled?: boolean;
  },
): Promise<boolean> {
  const c = o.contact;
  if (!c?.phone || c.sms_opted_out_at) return false;
  const secret = optEnv("TOUR_ICS_SECRET");
  if (!secret) {
    ctx.log.warn("tour_ics_secret_missing", { tour_id: o.tourId });
    return false;
  }
  const link = await icsLink(functionsBaseUrl(), o.tourId, o.at, secret);
  const body = tourText.confirmation({
    noun: tourNoun(pack),
    facility: f.name,
    label: slotLabel(o.at, o.lang, Date.now(), f.timezone),
    ics: link,
    lang: o.lang,
  });
  const st = await sendSmsLogged(ctx, {
    facility: f,
    to: c.phone,
    body,
    contact: c,
    purpose: "tour_confirmation",
    related: { entity: "tours", id: o.tourId },
  });
  if (st === "sent") {
    await ctx.db.from("tours").update({
      confirmation_sent_at: new Date().toISOString(),
    }).eq("id", o.tourId);
  }
  return st === "sent";
}

/** Someone with a booked tour opted out of texts: tell the sales team (SMS + email), once per opt-out. */
export async function alertOptOutWithTour(
  ctx: Ctx,
  f: Facility,
  pack: CarePack,
  contact: Contact,
  /** What they sent, and whether it was an exact carrier keyword ("CANCEL"): the note says how they opted out. */
  how: { body: string; exact: boolean } = { body: "STOP", exact: true },
): Promise<boolean> {
  const t = await liveTourFor(ctx, f, contact.id);
  if (!t) return false;
  const lead = must(
    await ctx.db.from("leads").select("name").eq("id", t.lead_id).maybeSingle(),
    "opt-out lead",
  ) as { name: string } | null;
  // The tour stays booked; staff see why the reminder will not go out, in the same words as the demo's lead note,
  // with the date itself (the note is read on later days): the lead's next step, the tour's notes, and the alert.
  const note = tourText.optedOutNote({
    by: optOutBy(how.body, how.exact),
    date: tourDateLabel(Date.parse(t.at), f.timezone),
  });
  await ctx.db.from("leads").update({
    next_step: note,
    next_step_at: new Date().toISOString(),
  }).eq("id", t.lead_id);
  const prev = must(
    await ctx.db.from("tours").select("notes").eq("id", t.id).maybeSingle(),
    "opt-out tour notes",
  ) as { notes: string | null } | null;
  await ctx.db.from("tours").update({
    notes: prev?.notes ? `${prev.notes}\n${note}` : note,
  }).eq("id", t.id);
  const body = `${firstAndInitial(lead?.name ?? contact.name)}: ${note}`;
  const rs = departmentResponders(
    f,
    pack,
    routeIntent(f, pack, "tour_request"),
  );
  const related = { entity: "tours", id: t.id };
  await Promise.allSettled([
    ...rs.filter((r) => r.phone).map((r) =>
      sendSmsLogged(ctx, {
        facility: f,
        to: r.phone,
        body: `${f.name}: ${body}`,
        purpose: "lead_alert",
        related,
      })
    ),
    ...rs.filter((r) => r.email).map((r) =>
      sendEmailLogged(ctx, {
        facility: f,
        to: r.email,
        toName: r.name,
        subject: `Opted out with a tour booked — ${f.name}`,
        text: body,
        purpose: "lead_alert",
        related,
      })
    ),
  ]);
  return true;
}
