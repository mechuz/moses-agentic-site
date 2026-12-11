// iCalendar (RFC 5545) for tours: CRLF line endings, lines folded at 75 octets without ever splitting a UTF-8
// character, TEXT escaping of backslash, semicolon, comma and newlines. Same output as concierge.js EVC.ics.
// Also the signed tour-ics link the confirmation text carries.
import { hex, hmacSha256, sameText } from "./oauth.ts";

export interface IcsEvent {
  /** "tour-{uuid}@mosesagentic.com", stable for the tour's life. */
  uid: string;
  /** Incremented on every reschedule or cancel. */
  sequence?: number;
  /** Last change (UTC); defaults to now. */
  dtstamp?: number | Date;
  start: number | Date;
  end: number | Date;
  summary: string;
  location?: string | null;
  description?: string | null;
  status?: "CONFIRMED" | "CANCELLED" | "confirmed" | "cancelled" | string;
}

export interface IcsOptions {
  /** METHOD:PUBLISH only for a single-event confirmation file, never in a subscription feed. */
  method?: "PUBLISH";
  /** X-WR-CALNAME for feeds. */
  calname?: string;
  /** Subscription feed: refresh hints (REFRESH-INTERVAL / X-PUBLISHED-TTL, one hour). */
  feed?: boolean;
}

export const icsText = (s: unknown): string =>
  String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(
    /,/g,
    "\\,",
  ).replace(/\r\n|\r|\n/g, "\\n");

const toMs = (v: number | Date) => (typeof v === "number" ? v : v.getTime());
export const icsUtc = (v: number | Date): string =>
  new Date(toMs(v)).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const utf8Len = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
};

/** Fold one content line at 75 octets (continuation lines start with one space, which counts). */
export function icsFold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let n = 0;
  for (const ch of line) {
    const b = utf8Len(ch);
    if (n + b > 75) {
      out.push(cur);
      cur = " ";
      n = 1;
    }
    cur += ch;
    n += b;
  }
  out.push(cur);
  return out.join("\r\n");
}

export function buildIcs(events: IcsEvent[], opts: IcsOptions = {}): string {
  const L = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Moses Agentic//Family Concierge//EN",
    "CALSCALE:GREGORIAN",
  ];
  if (opts.method) L.push("METHOD:" + opts.method);
  if (opts.calname) L.push("X-WR-CALNAME:" + icsText(opts.calname));
  if (opts.feed) {
    L.push("REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  }
  for (const e of events) {
    L.push(
      "BEGIN:VEVENT",
      "UID:" + e.uid,
      "SEQUENCE:" + (Number(e.sequence) || 0),
      "DTSTAMP:" + icsUtc(e.dtstamp ?? Date.now()),
      "DTSTART:" + icsUtc(e.start),
      "DTEND:" + icsUtc(e.end),
      "SUMMARY:" + icsText(e.summary),
    );
    if (e.location) L.push("LOCATION:" + icsText(e.location));
    if (e.description) L.push("DESCRIPTION:" + icsText(e.description));
    L.push(
      "STATUS:" +
        (String(e.status).toUpperCase() === "CANCELLED"
          ? "CANCELLED"
          : "CONFIRMED"),
      "END:VEVENT",
    );
  }
  L.push("END:VCALENDAR");
  return L.map(icsFold).join("\r\n") + "\r\n";
}

/** Prospect confirmation: "{Noun} at {facility}", hosted by the host's first name, change/cancel by text. */
export function prospectEvent(o: {
  uid: string;
  sequence?: number;
  dtstamp?: number | Date;
  start: number | Date;
  end: number | Date;
  noun: string;
  facility: string;
  address?: string | null;
  hostFirst: string;
  linePhone: string;
  cancelled?: boolean;
}): IcsEvent {
  const noun = o.noun.charAt(0).toUpperCase() + o.noun.slice(1);
  return {
    uid: o.uid,
    sequence: o.sequence,
    dtstamp: o.dtstamp,
    start: o.start,
    end: o.end,
    summary: `${noun} at ${o.facility}`,
    location: o.address || o.facility,
    description:
      `Hosted by ${o.hostFirst}. To change or cancel, text ${o.linePhone}.`,
    status: o.cancelled ? "CANCELLED" : "CONFIRMED",
  };
}

/** Staff feed entry: "Tour: Pat D.", no phone numbers, no health details, no notes. */
export function feedEvent(o: {
  uid: string;
  sequence?: number;
  dtstamp?: number | Date;
  start: number | Date;
  end: number | Date;
  leadLabel: string;
  facility: string;
  virtual?: boolean;
  consoleUrl: string;
  cancelled?: boolean;
}): IcsEvent {
  return {
    uid: o.uid,
    sequence: o.sequence,
    dtstamp: o.dtstamp,
    start: o.start,
    end: o.end,
    summary: `Tour: ${o.leadLabel}`,
    location: o.virtual ? "Virtual tour" : o.facility,
    description: `Booked by Family Concierge. Details: ${
      o.consoleUrl.replace(/\/+$/, "")
    }/#/tours`,
    status: o.cancelled ? "CANCELLED" : "CONFIRMED",
  };
}

// ---------------------------------------------------------------------------------------------- signed links
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed tour-ics link put in the confirmation SMS (exp = tour start + 7 days). */
export async function icsLink(
  base: string,
  tourId: string,
  tourAt: number,
  secret: string,
): Promise<string> {
  const exp = Math.floor(tourAt / 1000) + 7 * 86400;
  const sig = hex(await hmacSha256(secret, `${tourId}.${exp}`));
  return `${
    base.replace(/\/+$/, "")
  }/tour-ics?id=${tourId}&exp=${exp}&sig=${sig}`;
}

/** The tour id of a valid, unexpired tour-ics link, else null. */
export async function verifyIcsLink(
  url: URL,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string | null> {
  const id = url.searchParams.get("id") ?? "";
  const exp = Number(url.searchParams.get("exp"));
  // The signature exactly as icsLink writes it (lower-case hex); no secret configured means no link is valid.
  const sig = url.searchParams.get("sig") ?? "";
  if (
    !secret || !UUID.test(id) || !Number.isInteger(exp) || exp < nowSec ||
    !/^[0-9a-f]{64}$/.test(sig)
  ) return null;
  return sameText(sig, hex(await hmacSha256(secret, `${id}.${exp}`)))
    ? id
    : null;
}
