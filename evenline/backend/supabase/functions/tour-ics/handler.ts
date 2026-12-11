// tour-ics: GET ?id={tour uuid}&exp={unix}&sig={hex hmac-sha256(id + "." + exp, TOUR_ICS_SECRET)} — the single
// event the prospect adds to their calendar from the confirmation text. The link expires 7 days after the tour
// starts; a bad or expired signature gets 403. The file carries the tour's stable UID and SEQUENCE, so a calendar
// that imported it updates the same event after a reschedule or cancel.
import { type Db, serviceClient } from "../_shared/db.ts";
import { env } from "../_shared/env.ts";
import { buildIcs, prospectEvent, verifyIcsLink } from "../_shared/ics.ts";

export { icsLink, verifyIcsLink } from "../_shared/ics.ts";

const forbidden = () =>
  new Response("This link has expired or is not valid.\n", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

export async function handle(
  req: Request,
  deps: { db?: Db; secret?: string; now?: number } = {},
): Promise<Response> {
  if (req.method !== "GET") {
    return new Response("Method not allowed\n", { status: 405 });
  }
  const secret = deps.secret ?? env("TOUR_ICS_SECRET");
  const id = await verifyIcsLink(new URL(req.url), secret, deps.now);
  if (!id) return forbidden();
  const db = deps.db ?? serviceClient("svc:tour-ics");
  const t = await db.from("tours").select(
    "id, facility_id, host_id, at, duration_minutes, type, status, ical_uid, ical_sequence, updated_at",
  )
    .eq("id", id).maybeSingle();
  if (t.error || !t.data) return forbidden();
  const tour = t.data as {
    facility_id: string;
    host_id: string | null;
    at: string;
    duration_minutes: number;
    type: string;
    status: string;
    ical_uid: string;
    ical_sequence: number;
    updated_at: string;
  };
  const f = await db.from("facilities").select("name, phone, address").eq(
    "id",
    tour.facility_id,
  ).maybeSingle();
  const h = tour.host_id
    ? await db.from("tour_hosts").select("name").eq("id", tour.host_id)
      .maybeSingle()
    : { data: null };
  const fac = (f.data ?? { name: "", phone: "", address: null }) as {
    name: string;
    phone: string | null;
    address: string | null;
  };
  const start = Date.parse(tour.at);
  const ics = buildIcs([
    prospectEvent({
      uid: tour.ical_uid,
      sequence: tour.ical_sequence,
      dtstamp: Date.parse(tour.updated_at),
      start,
      end: start + tour.duration_minutes * 60000,
      noun: tour.type === "virtual" ? "virtual tour" : "tour",
      facility: fac.name,
      address: fac.address,
      hostFirst:
        String((h.data as { name?: string } | null)?.name ?? "our team").split(
          " ",
        )[0],
      linePhone: fac.phone ?? "",
      cancelled: tour.status === "cancelled",
    }),
  ], { method: "PUBLISH" });
  return new Response(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8; method=PUBLISH",
      "Content-Disposition": 'attachment; filename="tour.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
