// Tours (SPEC 3.8): open times from the admissions team's own availability, bookings and calendar busy blocks.
// openSlots / pickOffer / slotLabel follow concierge.js and SQL public.open_tour_slots exactly (local times in
// the facility's zone). The database is the source of truth when booking (book_tour_slot re-checks under a lock).
import {
  DAY_EN,
  DAY_ES_FULL,
  hm,
  isEs,
  localAt,
  localDayDiff,
  localDayStart,
  localDow,
  localNextDay,
  localYmd,
  MON_EN,
  MON_ES,
  US_HOLIDAYS,
} from "./records.ts";
import { zonedParts, zonedToUtc } from "./time.ts";

export interface TourHost {
  id: string;
  name: string;
  active?: boolean;
  tour_minutes?: number | null;
  buffer_minutes?: number | null;
  tours_per_slot?: number | null;
  /** Weekly windows, local "HH:MM", dow 0 = Sunday. */
  windows?: { dow: number; start_time: string; end_time: string }[];
  exceptions?: {
    on_date: string;
    kind: "time_off" | "extra";
    start_time?: string | null;
    end_time?: string | null;
  }[];
}
export interface BusyBlock {
  host_id: string;
  starts_at: string | number;
  ends_at: string | number;
}
export interface TourBooking {
  host_id: string | null;
  at: string | number;
  duration_minutes?: number | null;
  status?: string | null;
}
export interface Slot {
  at: number;
  end: number;
  minutes: number;
  hostId: string;
  hostName: string;
  hostFirst: string;
  label: string;
  labelEs: string;
}

const ms = (v: string | number) => (typeof v === "number" ? v : Date.parse(v));
const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  a0 < b1 && b0 < a1;
const live = (s?: string | null) =>
  s == null || s === "requested" || s === "scheduled";

/** Open tour times (SPEC 3.8). horizonDays 1-60 (default 14), leadMinutes default 120, holidays default US list. */
export function openSlots(i: {
  tz: string;
  now?: number;
  hosts: TourHost[];
  tours?: TourBooking[];
  busy?: BusyBlock[];
  horizonDays?: number | null;
  leadMinutes?: number | null;
  holidays?: readonly string[] | null;
  hostId?: string | null;
}): Slot[] {
  const tz = i.tz;
  const now = i.now ?? Date.now();
  const holidays = Array.isArray(i.holidays) ? i.holidays : US_HOLIDAYS;
  const horizon = Math.min(
    60,
    Math.max(1, Math.round(Number(i.horizonDays)) || 14),
  );
  const lead = i.leadMinutes == null
    ? 120
    : Math.max(0, Number(i.leadMinutes) || 0);
  const tours = (i.tours ?? []).filter((x) => live(x.status));
  const busy = i.busy ?? [];
  const hosts = i.hosts.filter((h) =>
    h && h.active !== false && (!i.hostId || h.id === i.hostId)
  );
  const byStart = new Map<
    number,
    {
      t: number;
      end: number;
      minutes: number;
      h: TourHost;
      load: number;
      order: number;
    }
  >();
  hosts.forEach((h, order) => {
    const minutes = Number(h.tour_minutes) || 45;
    const buffer = h.buffer_minutes == null ? 15 : Number(h.buffer_minutes);
    const per = Math.max(1, Number(h.tours_per_slot) || 1);
    const exc = h.exceptions ?? [];
    const mine = tours.filter((x) => x.host_id === h.id);
    const myBusy = busy.filter((b) => b.host_id === h.id);
    let day = localDayStart(now, tz);
    for (let off = 0; off < horizon; off++, day = localNextDay(day, tz)) {
      const ds = localYmd(day, tz);
      if (holidays.includes(ds)) continue;
      const todays = exc.filter((e) => e.on_date === ds);
      if (
        todays.some((e) =>
          e.kind === "time_off" && !e.start_time && !e.end_time
        )
      ) continue;
      const offs = todays.filter((e) =>
        e.kind === "time_off" && e.start_time && e.end_time
      )
        .map((e) =>
          [
            localAt(day, e.start_time!, tz),
            localAt(day, e.end_time!, tz),
          ] as const
        );
      const dow = localDow(day, tz);
      const wins = (h.windows ?? []).filter((w) => Number(w.dow) === dow).map((
        w,
      ) => [w.start_time, w.end_time] as const)
        .concat(
          todays.filter((e) => e.kind === "extra" && e.start_time && e.end_time)
            .map((e) => [e.start_time!, e.end_time!] as const),
        );
      for (const [ws, we0] of wins) {
        const we = localAt(day, we0, tz);
        let t = localAt(day, ws, tz);
        for (
          let g = 0;
          t + minutes * 60000 <= we && g < 200;
          g++, t += (minutes + buffer) * 60000
        ) {
          const end = t + minutes * 60000;
          const b0 = t - buffer * 60000;
          const b1 = end + buffer * 60000;
          if (t < now + lead * 60000) continue;
          if (offs.some(([a, b]) => overlap(t, end, a, b))) continue;
          if (
            myBusy.some((b) => overlap(b0, b1, ms(b.starts_at), ms(b.ends_at)))
          ) continue;
          if (
            mine.filter((x) =>
              overlap(
                b0,
                b1,
                ms(x.at),
                ms(x.at) + (Number(x.duration_minutes) || minutes) * 60000,
              )
            ).length >= per
          ) continue;
          const load = mine.filter((x) =>
            localDayStart(ms(x.at), tz) === day
          ).length;
          const prev = byStart.get(t);
          if (
            !prev || load < prev.load ||
            (load === prev.load && order < prev.order)
          ) byStart.set(t, { t, end, minutes, h, load, order });
        }
      }
    }
  });
  return [...byStart.values()].sort((a, b) => a.t - b.t).map((
    { t, end, minutes, h },
  ) => ({
    at: t,
    end,
    minutes,
    hostId: h.id,
    hostName: h.name ?? "",
    hostFirst: String(h.name ?? "").split(" ")[0],
    label: slotLabel(t, "en", now, tz),
    labelEs: slotLabel(t, "es", now, tz),
  }));
}

/** Up to n slots spread out: one per local day, or 3+ hours after the last one taken that day; then the earliest left. */
export function pickOffer<T extends { at: number }>(
  slots: T[],
  n = 3,
  tz = "UTC",
): T[] {
  const taken: T[] = [];
  for (const s of slots) {
    if (taken.length >= n) break;
    const same = taken.filter((x) =>
      localDayStart(x.at, tz) === localDayStart(s.at, tz)
    );
    if (!same.length || s.at >= same[same.length - 1].at + 180 * 60000) {
      taken.push(s);
    }
  }
  for (const s of slots) {
    if (taken.length >= n) break;
    if (!taken.includes(s)) taken.push(s);
  }
  return taken.sort((a, b) => a.at - b.at);
}

// A tour preference in the prospect's words ("any morning next week", "afternoons are best", "el sábado por la tarde"):
// the offer shows open times that fit it. Same as tourPref() / slotsFor() / offerFor() in concierge.js.
export interface TourPref {
  dows: number[];
  part: "am" | "pm" | "eve" | null;
  week: "this" | "next" | null;
  rel: "today" | "tomorrow" | null;
  /** Minutes after local midnight. */
  min: number | null;
}
const PREF_DOW: [string, number][] = [
  ["sundays?|domingos?", 0],
  ["mondays?|lunes", 1],
  ["tuesdays?|tues|martes", 2],
  ["wednesdays?|miercoles", 3],
  ["thursdays?|thurs|jueves", 4],
  ["fridays?|fri|viernes", 5],
  ["saturdays?|sabados?", 6],
];
const PREF_MORNING_ES =
  /\b(por|en|de) la manana\b|\b(las|en las|por las) mananas\b|\btemprano\b/g;
const foldText = (t: string) =>
  String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** The stated days and times, or null when nothing is stated. */
export function tourPref(text: string): TourPref | null {
  let s = foldText(text);
  const p: TourPref = {
    dows: [],
    part: null,
    week: null,
    rel: null,
    min: null,
  };
  if (
    /\bmornings?\b|\bearly\b|\bbefore (noon|lunch)\b/.test(s) ||
    s.search(PREF_MORNING_ES) >= 0
  ) p.part = "am";
  else if (
    /\bafternoons?\b|\bafter (lunch|noon)\b|\b(por|en|de) la tarde\b|\b(las|en las|por las) tardes\b|\bdespues de(l)? (almuerzo|mediodia|comer)\b/
      .test(s)
  ) p.part = "pm";
  else if (
    /\bevenings?\b|\bafter work\b|\b(por|en|de) la noche\b|\bdespues del trabajo\b/
      .test(s)
  ) p.part = "eve";
  s = s.replace(PREF_MORNING_ES, " ");
  if (/\btoday\b|\bhoy\b/.test(s)) p.rel = "today";
  else if (/\btomorrow\b|\bmanana\b/.test(s)) p.rel = "tomorrow";
  for (const [w, i] of PREF_DOW) {
    if (new RegExp("\\b(" + w + ")\\b").test(s)) p.dows.push(i);
  }
  if (/\bweekends?\b|\bfin(es)? de semana\b/.test(s)) p.dows.push(0, 6);
  if (/\bweekdays?\b|\bentre semana\b/.test(s)) p.dows.push(1, 2, 3, 4, 5);
  if (/\bnext week\b|\bproxima semana\b|\bsemana que viene\b/.test(s)) {
    p.week = "next";
  } else if (/\bthis week\b|\besta semana\b/.test(s)) p.week = "this";
  let h: number | null = null;
  let mm = 0;
  let ap = "";
  let m: RegExpMatchArray | null;
  if (
    (m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)/))
  ) {
    h = +m[1];
    mm = +(m[2] || 0);
    ap = m[3][0];
  } else if (
    (m = s.match(
      /\b(?:at|around|about|by|a las|como a las)\s+(\d{1,2})(?::(\d{2}))?\b/,
    ) ?? s.match(/\b(\d{1,2}):(\d{2})\b/))
  ) {
    h = +m[1];
    mm = +(m[2] || 0);
  } else if (/\b(noon|mediodia)\b/.test(s)) h = 12;
  if (h != null && h >= 0 && h <= 23 && mm < 60) {
    if (ap === "p" && h < 12) h += 12;
    else if (ap === "a" && h === 12) h = 0;
    else if (!ap && h >= 1 && h <= 6) h += 12;
    p.min = h * 60 + mm;
  }
  return p.dows.length || p.part || p.week || p.rel || p.min != null ? p : null;
}

/**
 * The open slots that fit a preference: weeks run Monday to Sunday in the facility's zone; morning is before 12:00,
 * afternoon 12:00-5:00 pm, evening from 4:00 pm; a stated time keeps slots within 90 minutes of it.
 */
export function slotsFor<T extends { at: number }>(
  slots: T[],
  p: TourPref | null,
  now: number,
  tz: string,
): T[] {
  if (!p) return slots;
  const today = lp(now, tz);
  const back = (localDow(now, tz) + 6) % 7;
  const mon1 = zonedToUtc(
    today.year,
    today.month,
    today.day - back + 7,
    0,
    0,
    tz,
  )
    .getTime();
  const mon2 = zonedToUtc(
    today.year,
    today.month,
    today.day - back + 14,
    0,
    0,
    tz,
  )
    .getTime();
  return slots.filter((x) => {
    const z = lp(x.at, tz);
    const m = z.hour * 60 + z.minute;
    const dd = localDayDiff(now, x.at, tz);
    if (p.rel === "today" && dd !== 0) return false;
    if (p.rel === "tomorrow" && dd !== 1) return false;
    if (p.dows.length && !p.dows.includes(localDow(x.at, tz))) return false;
    if (p.week === "this" && x.at >= mon1) return false;
    if (p.week === "next" && (x.at < mon1 || x.at >= mon2)) return false;
    if (p.part === "am" && m >= 720) return false;
    if (p.part === "pm" && (m < 720 || m >= 1020)) return false;
    if (p.part === "eve" && m < 960) return false;
    return !(p.min != null && Math.abs(m - p.min) > 90);
  });
}

/** Up to n offers that fit the preference, the stated time itself first when it is open. */
export function offerFor<T extends { at: number }>(
  slots: T[],
  p: TourPref | null,
  now: number,
  tz: string,
  n = 3,
): T[] {
  const fit = slotsFor(slots, p, now, tz);
  const ex = p && p.min != null
    ? fit.find((x) => {
      const z = lp(x.at, tz);
      return z.hour * 60 + z.minute === p.min;
    })
    : undefined;
  return pickOffer(ex ? [ex, ...fit.filter((x) => x !== ex)] : fit, n, tz);
}
const lp = (ms: number, tz: string) => zonedParts(new Date(ms), tz);

/** "today 4:00 pm", "tomorrow 10:00 am", "Tue 10:00 am", beyond 6 days "Tue Dec 22, 10:00 am" (ES per 3.10). */
export function slotLabel(
  at: number,
  lang: string,
  now: number,
  tz: string,
): string {
  const es = isEs(lang);
  const n = localDayDiff(now, at, tz);
  if (n === 0) return (es ? "hoy " : "today ") + hm(at, tz, es);
  if (n === 1) return (es ? "mañana " : "tomorrow ") + hm(at, tz, es);
  const dow = localDow(at, tz);
  if (n > 1 && n <= 6) {
    return es
      ? `${DAY_ES_FULL[dow]} ${hm(at, tz, true)}`
      : `${DAY_EN[dow]} ${hm(at, tz, false)}`;
  }
  const z = zonedParts(new Date(at), tz);
  return es
    ? `${DAY_ES_FULL[dow]} ${z.day} ${MON_ES[z.month - 1]}, ${hm(at, tz, true)}`
    : `${DAY_EN[dow]} ${MON_EN[z.month - 1]} ${z.day}, ${hm(at, tz, false)}`;
}

/** "Thu, Dec 10, 10:00 am" in the facility's zone: an absolute date for staff notes (tourDateLabel() in concierge.js). */
export function tourDateLabel(at: number, tz: string): string {
  const z = zonedParts(new Date(at), tz);
  return `${DAY_EN[localDow(at, tz)]}, ${MON_EN[z.month - 1]} ${z.day}, ${
    hm(at, tz, false)
  }`;
}

/** How someone opted out, for the staff note: the exact carrier keyword ("CANCEL"), else their words in quotes. */
export function optOutBy(raw: string, exactKeyword: boolean): string {
  const r = String(raw ?? "").trim().replace(/[.!]+$/, "");
  return exactKeyword
    ? r.toUpperCase()
    : `"${r.replace(/\s+/g, " ").slice(0, 60)}"`;
}

/** "A, B or C" / "A, B o C". */
export function offerList(labels: string[], lang: string): string {
  const or = isEs(lang) ? " o " : " or ";
  if (labels.length <= 1) return labels.join("");
  return labels.slice(0, -1).join(", ") + or + labels[labels.length - 1];
}

// ---- a reply that only picks from an offer of tour times (SPEC 3.8) ----
// Same as tourPick() in concierge.js; evenline/tests/tour-picks.json holds the cases both engines are tested on.
const TP_POS = String
  .raw`(1|2|3|one|two|three|uno|dos|tres|first|second|third|1st|2nd|3rd|primer[oa]?|segund[oa]|tercer[oa]?|last|ultim[oa])`;
const TP_DET = String
  .raw`(?:(?:the|el|la|number|option|opcion|numero|slot|choice)\s+)*#?\s*`;
const TP_NOUN = String
  .raw`(?:\s+(?:one|option|slot|time|choice|opcion|horario|hora))?`;
const TP_YES = new RegExp(
  String
    .raw`^(?:(?:yes|yess+|yeah|yea|yep|yup|ok|okay|okey|oki|sure|perfect|great|alright|all right|absolutely|definitely|si+|sip|ya|vale|claro|bueno|dale|perfecto|listo|de acuerdo|orale|andale|sale)(?:[\s,.!]+|$))+`,
);
// "works", "is fine", "me da igual": the person does not mind which (with two named times: the first one named).
const TP_OK = String
  .raw`(?:works?|would work)(?: (?:best|better|well|great))?(?: for (?:me|us|her|him|them|(?:my|our|his|her|their) [a-z]+))?|(?:is|are|sounds|seems|looks|would be|will be) (?:good|fine|great|perfect|ok|okay|best|better|ideal)(?: (?:with|for|to) (?:me|us|her|him|them|(?:my|our|his|her|their) [a-z]+))?|(?:that|this|it)(?:'?s| is| would be| will be| sounds| looks)? (?:good|fine|great|perfect|ok|okay|best|better|ideal)|(?:that|this|it) (?:works|would work|will work)|(?:me|nos) (?:funciona|sirve|queda bien)|esta bien|esta perfecto|(?:(?:me|nos) )?da (?:igual|lo mismo)|either way|both work|cualquiera(?: de (?:los|las) dos)?|el que sea|la que sea|lo que sea|(?:it )?does(?:n'?t| not) matter(?: (?:to|for) (?:me|us))?|no matter|(?:i |we )?don'?t (?:mind|care)|no importa|whichever(?: one)?(?: (?:is fine|works))?|either(?: one)?(?: (?:is fine|works))?`;
// A polite tail is still only a pick: "1 please and thank you", "2 if possible", "1 ok", "2 por favor".
const TP_POST = String
  .raw`(?:[\s,.!?]*(?:${TP_OK}|please+|pls|plz|plis+|porfa(?:vor)?|porfis|porfi|por fa|x ?fa|(?:and )?(?:thanks|thank you|thank u|thx|ty|tysm)(?: (?:so much|very much|a lot))?|ok|okay|if possible|if (?:that'?s|that is) (?:ok|okay|possible)|por favor|(?:muchas |mil )?gracias|si (?:es )?posible|si se puede|(?:ja|je|ha|he|ji){2,}[jh]?|lol|sale|va|bendiciones|(?:que )?dios (?:le|te|los|les) bendiga|saludos|see you (?:then|there|soon)|nos vemos|(?:ahi|alli) estaremos|instead|rather|then|actually|after all|al final|despues de todo|sorry|perdon|mejor|en cambio|en vez de eso|en lugar de eso))*`;
// "I'd like 1", "let's do the 2nd one", "quiero la 2": a pick with the wish in front.
const TP_WANT =
  /^(?:(?:i'?d|i would|we'?d|we would) (?:like|prefer|love)(?: to (?:do|book|take|go with))?|(?:i'?d|i would|we'?d|we would) rather(?: (?:do|have|take|book|go with))?|(?:i'?ll|i will|we'?ll|we will) (?:take|do|go with)|let'?s (?:do|book|go with)|(?:i|we) (?:want|prefer|choose|pick)|(?:i'?m|we'?re) going with|go with|quiero|queremos|prefiero|preferimos|me gustaria|nos gustaria|me quedo con|nos quedamos con|elijo|escojo)\s+/;
// A friendly emoji or emoticon is not part of the pick ("1 👍", "2 :)").
const TP_EMOJI =
  /(?:(?![🔪🗡⚔🔫💊💉🩸🩹🚑🚨🆘☠💀⚰🪦🔥🧨💣🤕🤒🤢🤮😵🚒🚓🏥⚠🛑])\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}]*)+|(?<=^|\s)(?:[:;=]'?-?[()dp/|\\]|<3|x-?d|\^_?\^)(?=\s|$)/gu;
const TP_SLOT = new RegExp(
  String.raw`^${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}$`,
);
// "not 1, 2", "no la 1, la 2", "not 3 but 1": the second. A comma or a "but" must come between the two, so "not the
// first one" or "not the first two" is never "not first, (but) one": a position turned down alone picks nothing.
const TP_NOT = new RegExp(
  String
    .raw`^(?:not|no)\s+${TP_DET}${TP_POS}${TP_NOUN}(?:\s*[,;]\s*(?:(?:but|sino|pero)\s+)?|\s+(?:but|sino|pero)\s+)${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}$`,
);
// "No, the second one", "no the second one", "no, la 2": a no to what was asked, then a pick. Without the comma a
// Spanish "no la 2" is "not the 2nd" (nothing), and "no 2" is nothing.
const TP_NO = new RegExp(
  String
    .raw`^(?:(?:no|nope|nah)[\s,;.!—–-]+)*(?:no|nope|nah)(?:\s*[,;.!—–-]+\s*|\s+(?=the\s))${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}$`,
);
// "1 or 2" (ask which), "either 1 or 2 is fine", "1 or 2 works" (the first one named).
const TP_PAIR = new RegExp(
  String
    .raw`^(either,?\s+|ya sea\s+|cualquiera,?\s+|whichever,?\s+)?${TP_DET}${TP_POS}${TP_NOUN}\s*,?\s+(?:or|o)\s+${TP_DET}${TP_POS}${TP_NOUN}(${TP_POST})$`,
);
// "either", "whichever", "cualquiera" alone: the first time offered. "Any time", "it doesn't matter" and "da igual"
// are not a pick: the earliest time is proposed and asked about first (SPEC 3.8).
const TP_ANY = new RegExp(
  String
    .raw`^(?:either(?: one)?|whichever(?: one)?|cualquiera(?: de (?:los|las) dos)?|el que sea|la que sea)(?:\s+(?:is (?:fine|good|ok|okay|easier|better)|works))?${TP_POST}$`,
);
// After "which one would you like: A or B?": the first, the second, the earlier, the later of the two.
const TP_FIRST = new RegExp(
  String.raw`^${TP_DET}(?:first|1st|former|primer[oa]?)${TP_NOUN}${TP_POST}$`,
);
const TP_SECOND = new RegExp(
  String.raw`^${TP_DET}(?:second|2nd|latter|segund[oa])${TP_NOUN}${TP_POST}$`,
);
const TP_EARLY = new RegExp(
  String
    .raw`^${TP_DET}(?:earlier|earliest|sooner|soonest|(?:de )?mas temprano|(?:de )?mas pronto)${TP_NOUN}${TP_POST}$`,
);
const TP_LATE = new RegExp(
  String
    .raw`^${TP_DET}(?:later|latest|last|(?:de )?mas tarde|ultim[oa])${TP_NOUN}${TP_POST}$`,
);
// "Sí 2:00 pm", "at 2", "2pm": a time, matched against the open times like any other time.
const TP_TIME = new RegExp(
  String
    .raw`^(?:at |a las |como a las |(?:the|el|la) (?=\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\b|p\.?\s?m\b)|\d{1,2}:\d{2}))?\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\b\.?|p\.?\s?m\b\.?|o'?clock)?(?:\s+(?:today|tomorrow|hoy|manana))?${TP_POST}$`,
);
// After a booking from the offer (a correction, SPEC 3.8): "the earlier one" / "the later one" is the time offered just
// before or after the booked one.
const TP_REL_EARLY = new RegExp(
  String
    .raw`^${TP_DET}(?:earlier|sooner|(?:de )?mas temprano|(?:de )?mas pronto|anterior)${TP_NOUN}${TP_POST}$`,
);
const TP_REL_LATE = new RegExp(
  String.raw`^${TP_DET}(?:later|(?:de )?mas tarde|siguiente)${TP_NOUN}${TP_POST}$`,
);
// A change of mind or a request form in front of a pick ("actually 3", "wait no, 1", "sorry, the second one", "can we do
// 2 instead?", "how about the 3rd", "mejor la 3", "no, wait, 1", "hmm actually 2"): what follows is read as the pick.
const TP_FIX = String
  .raw`(?:actually|wait|hold on|hang on|oops|whoops|sorry|my bad|i meant|i mean|i said|wrong one|wrong (?:time|number|slot|option)|scratch that|make (?:it|that)|(?:change|switch|swap|move|put) (?:it |that |me |us |the tour |our tour |my tour |the time )?(?:to|for|over to)|put (?:me|us) (?:down )?for|on second thought|never ?mind|nvm|en realidad|perdon|perdone|digo|quise decir|dije|me equivoque|mejor|o sea|espere|espera|cambielo a|cambiela a|(?:cambi|pas|muev|mov)[a-z]*(?:me|nos) a|(?:lo |la )?(?:cambio|paso|muevo) a|(?:cambiar|cambia|cambie|cambiamos|cambiarla|cambiarlo|pasar|pasarla|pasarlo|mover|moverla|moverlo) a)`;
const TP_FIX_PRE = new RegExp(
  String
    .raw`^(?:(?:hmm+|um+|uh+|erm|oh|ah|ay|ugh+|argh+|oh no|uh oh|well|bueno|pues|eh|see you (?:then|there|soon)|sounds good|thanks|thank you|gracias)[\s,.;!—–-]+|(?:(?:no|nope|nah)[\s,.;!—–-]+)?${TP_FIX}\b(?:[\s,.;!—–-]+(?:no|nope|nah)\b)?[\s,.;!—–-]*|(?:(?:no|nope|nah)\s+)*(?:no|nope|nah)\s*[,;.!—–-]+\s*|(?:(?:can|could|may) (?:we|i|you) (?:please )?(?:do|have|get|take|go with|(?:switch|change|move|swap|put) (?:it |that |me |us |the tour |our tour |my tour )?(?:to|for|over to)|book)|(?:can|could) (?:it|that) be|how about|what about|(?:se puede|podemos|puede ser|podria ser|seria posible)(?: hacer)?|(?:la|lo) (?:podemos|puede|pueden|podria|podrian) (?:mover|cambiar|pasar)(?: a)?)\s+)+`,
);
// "1, no wait, 2", "la 1, no, la 2", "2... actually 3": a change of mind inside the message; the last position counts.
const TP_SELF_SPLIT = new RegExp(
  String.raw`[\s,.;!—–-]*\b(?:no|nope|nah|${TP_FIX})\b[\s,.;!—–-]*`,
  "g",
);
// "1 not 2", "la 1, no la 2": the first. After a booking from the offer: "nah 1", "no 1" (no comma) is the position named
// when it is not the one booked; "the earliest one", "the latest one" is the first or last time offered.
const TP_NOT_AFTER = new RegExp(
  String
    .raw`^${TP_DET}${TP_POS}${TP_NOUN}\s*,?\s+(?:not|no)\s+${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}$`,
);
const TP_NO_BARE = new RegExp(
  String.raw`^(?:no|nope|nah)\s+${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}$`,
);
const TP_MOST_EARLY = new RegExp(
  String
    .raw`^${TP_DET}(?:earliest|soonest|first available|(?:la )?mas temprana|(?:el )?mas temprano)${TP_NOUN}${TP_POST}$`,
);
const TP_MOST_LATE = new RegExp(
  String.raw`^${TP_DET}(?:latest|(?:la |el )?mas tarde)${TP_NOUN}${TP_POST}$`,
);
// "what about the first one, is it long?": a question about a time, not a pick (with a note that asks something).
const TP_ASK_HEAD = /^(?:what about|how about|que tal)\b/;
const TP_ASK_NOTE =
  /^(?:is|are|will|does|do|did|how|who|whom|where|what|when|which|can|could|should|would|es|son|sera|dura|cuanto|cuanta|quien|donde|cuando|hay|puedo|podemos)\b/;
// After a booking from the offer, a time named for one of the offered times ("actually 1 pm", "the 9am", "the morning
// one", "tomorrow morning instead", "mejor a la 1", "la de la 1", "la de mañana"): the one offered time it fits, read
// from opts.clock (each time's local minutes and day from today), only when exactly one fits (T3, SPEC 3.8).
const TP_TREF_FILL = new Set([
  "the", "el", "la", "las", "lo", "los", "one", "de", "del", "at", "a", "for", "to", "on", "in", "en", "por", "slot",
  "time", "tour", "option", "instead", "then", "please", "better", "best", "is", "would", "be", "works", "work",
  "mejor", "ok", "okay", "o'clock", "oclock", "horario", "hora", "visita", "that", "this", "rather", "after", "all",
  "sorry", "favor", "cambio", "al", "final",
]);
const TP_TREF_DET = new Set(["the", "el", "la", "las", "lo", "los", "de", "del", "one"]);
const TP_DOW: Record<string, number> = {
  sunday: 0, sun: 0, domingo: 0, monday: 1, mon: 1, lunes: 1, tuesday: 2, tue: 2, tues: 2, martes: 2, wednesday: 3,
  wed: 3, miercoles: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, jueves: 4, friday: 5, fri: 5, viernes: 5, saturday: 6,
  sat: 6, sabado: 6,
};
function timeRef(
  b: string,
  clock: TourClock[] | null | undefined,
  dayOk?: boolean,
): number {
  if (!clock || !clock.length) return -1;
  const r = ` ${b} `.replace(/[,;!?¿¡]+/g, " ")
    .replace(/(\d)\s*([ap])\.?\s?m\b\.?/g, "$1$2m")
    .replace(/\b(?:de|por|en) la manana\b/g, " MORN ")
    .replace(/\b(?:de|por|en) la tarde\b/g, " AFT ")
    .replace(/\b(?:de|por|en) la noche\b/g, " EVE ");
  let day: number | null = null;
  let dow: number | null = null;
  let part: string | null = null;
  let h: number | null = null;
  let mm = 0;
  let ap: string | null = null;
  let det = false;
  for (const w of r.split(/\s+/).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if (w === "today" || w === "hoy") {
      if (day === 1) return -1;
      day = 0;
    } else if (w === "tomorrow" || w === "manana") {
      if (day === 0) return -1;
      day = 1;
    } else if (TP_DOW[w] != null) {
      if (dow != null && dow !== TP_DOW[w]) return -1;
      dow = TP_DOW[w];
    } else if (w === "morning" || w === "MORN") part = "am";
    else if (w === "afternoon" || w === "AFT") part = "pm";
    else if (w === "evening" || w === "EVE") part = "eve";
    else if (w === "noon" || w === "mediodia") {
      if (h != null) return -1;
      h = 12;
      ap = "pm";
    } else if ((m = w.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/))) {
      if (h != null) return -1;
      h = +m[1];
      mm = m[2] ? +m[2] : 0;
      ap = m[3] ?? null;
      if (h < 1 || h > 23 || mm > 59 || (h > 12 && ap)) return -1;
    } else if (w === "am" || w === "pm") {
      if (h == null || ap) return -1;
      ap = w;
    } else if (TP_TREF_FILL.has(w)) {
      if (TP_TREF_DET.has(w)) det = true;
    } else return -1;
  }
  // A day of the week named alone is a time named ("on second thought, tuesday"); "tomorrow" alone needs "the" or a move.
  if (
    h == null && part == null && dow == null &&
    !(day != null && (det || dayOk))
  ) return -1;
  const hits: number[] = [];
  clock.forEach((c, i) => {
    if (day != null && c.day !== day) return;
    if (dow != null && c.dow !== dow) return;
    if (part === "am" && c.min >= 720) return;
    if (part === "pm" && (c.min < 720 || c.min >= 1020)) return;
    if (part === "eve" && c.min < 960) return;
    if (h != null) {
      const base = (h % 12) * 60 + mm;
      const ok = h > 12
        ? c.min === h * 60 + mm
        : ap
        ? c.min === base + (ap === "pm" ? 720 : 0)
        : c.min === base || c.min === base + 720;
      if (!ok) return;
    }
    hits.push(i);
  });
  return hits.length === 1 ? hits[0] : -1;
}
// A yes alone to one time offered or proposed ("yes", "ok", "sounds good", "book it", "sí, resérvelo").
const TP_BOOKIT = String
  .raw`(?:(?:please |yes )?(?:book it|book (?:that|this)(?: one)?|go ahead(?: and book it)?|please do|do it|reserve it|lock it in|that'?s fine|fine|reservelo|reservela|reservalo|reservala|apartelo|apartela|hagalo|adelante))`;
const TP_YES_ONLY = new RegExp(String.raw`^(?:${TP_BOOKIT}|${TP_OK})${TP_POST}$`);
const TP_POST_ONLY = new RegExp(String.raw`^${TP_POST}$`);
// A pick with another time asked for ("2 but an hour later", "2 please but can we make it 30 min later?", "can we do 2
// at 4:30", "la 2 pero a las 4:30"): not a pick (kind "shift"); the asked time goes to the team (SPEC 3.8).
const TP_SHIFT_HEAD = new RegExp(
  String.raw`^${TP_DET}${TP_POS}${TP_NOUN}${TP_POST}(?=[\s,.;!—–-]|$)`,
);
const TP_SHIFT_FILL =
  /^(?:[\s,.;:!¿¡—–-]+|(?:but|pero|only|just|solo|and|y|maybe|perhaps|tal vez|quizas|please|por favor|is it possible to|would it be possible to|can|could|would|we|you|i|it|that|this|the time|the tour|make|do|move|push|change|switch|have|se puede|podemos|puede ser|podria ser|se podria|seria posible|hacerlo|hacerla|moverlo|moverla|cambiarlo|cambiarla|pasarlo|pasarla|que sea|to|for|be|if)\b)/;
const TP_SHIFT_TAIL =
  /(?:[\s,.;:!?¿¡—–-]+|\b(?:instead|then|if possible|if that'?s (?:ok|okay|possible)|please|por favor|si se puede|si es posible|en vez|en cambio|thanks|thank you|gracias|works?|(?:would|will|could) (?:work|be (?:ok|okay|possible|better|fine))|(?:is|be) (?:ok|okay|possible|better|fine)))+$/;
const TP_SHIFT_BY =
  /^(?:(?:about|around|like|unos|como)\s+)?(?:(\d{1,3}|an?|one|two|three|half an?|ten|fifteen|twenty|thirty|forty[- ]five|forty|una|un|dos|tres|media|diez|quince|veinte|treinta|cuarenta y cinco)\s*(hours?|hrs?|h|minutes?|mins?|horas?|minutos?)(\s+(?:and a half|y media))?\s+|((?:a )?(?:bit|little)(?: bit)?|un poco|un rato|slightly|somewhat)\s+)?(later|after|afterwards|earlier|before|sooner|mas tarde|despues|mas temprano|antes)$/;
const TP_SHIFT_AT =
  /^(?:(at|las|a las|around|about|by|como a las|para las|tipo|a eso de las)\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?$/;
const TP_SHIFT_NUM: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  un: 1,
  una: 1,
  two: 2,
  dos: 2,
  three: 3,
  tres: 3,
  "half a": 0.5,
  "half an": 0.5,
  media: 0.5,
  ten: 10,
  diez: 10,
  fifteen: 15,
  quince: 15,
  twenty: 20,
  veinte: 20,
  thirty: 30,
  treinta: 30,
  forty: 40,
  "forty five": 45,
  "forty-five": 45,
  "cuarenta y cinco": 45,
};
type Shift = {
  delta: number | null;
  dir: number;
  clock: { h: number; m: number; ap: "am" | "pm" | null } | null;
};
/** "2 but an hour later" -> slot 2 (index 1) and what was asked instead, else null. */
function shiftOf(b: string, n = 3): (Shift & { pos: string }) | null {
  const h = b.match(TP_SHIFT_HEAD);
  if (!h) return null;
  let r = b.slice(h[0].length);
  let verb = 0;
  for (let k = 0; k < 24; k++) {
    const f = r.match(TP_SHIFT_FILL);
    if (!f || !f[0]) break;
    if (/^(?:push|move)$/.test(f[0])) verb = 2;
    else if (/^(?:make|change|switch)$/.test(f[0])) verb = Math.max(verb, 1);
    r = r.slice(f[0].length);
  }
  r = r.replace(TP_SHIFT_TAIL, "").trim();
  if (!r) return null;
  const by = r.match(TP_SHIFT_BY);
  if (by) {
    const dir = /^(?:later|after|afterwards|mas tarde|despues)$/.test(by[5])
      ? 1
      : -1;
    if (!by[1]) return { pos: h[1], delta: null, dir, clock: null };
    const v = /^\d+$/.test(by[1]) ? +by[1] : TP_SHIFT_NUM[by[1]] ?? NaN;
    const hour = /^h/.test(by[2]);
    const mins = v * (hour ? 60 : 1) + (by[3] ? (hour ? 30 : 0) : 0);
    if (!(mins > 0 && mins <= 12 * 60)) return null;
    return { pos: h[1], delta: Math.round(mins), dir, clock: null };
  }
  const at = r.match(TP_SHIFT_AT);
  if (
    !at ||
    !(at[1] || at[3] || at[4] || verb === 2 || (verb === 1 && +at[2] > n)) ||
    +at[2] > 23 || +(at[3] ?? 0) > 59
  ) {
    return null;
  }
  const ap = at[4] ? (/^a/.test(at[4]) ? "am" : "pm") : null;
  if (ap && (+at[2] < 1 || +at[2] > 12)) return null;
  return {
    pos: h[1],
    delta: null,
    dir: 0,
    clock: { h: +at[2], m: +(at[3] ?? 0), ap: +at[2] > 12 ? "pm" : ap },
  };
}
/**
 * The time a "shift" pick asks for: the offered slot (at, starting `slotMin` minutes after local midnight) moved by
 * the amount asked, or the clock time asked on the slot's own day (with no am/pm, the one nearer the slot); null when
 * only "a bit later / earlier" was said. The same in concierge.js.
 */
export function shiftTarget(
  p: Shift,
  slotAt: number,
  slotMin: number,
): number | null {
  if (p.clock) {
    let m = (p.clock.h % 12) * 60 + p.clock.m;
    if (p.clock.ap === "pm") m += 720;
    // an hour said alone: 1 to 6 is the afternoon (no one tours at 4 am); 7 to 12 the one nearest the time offered
    else if (
      !p.clock.ap && (p.clock.h % 12 >= 1 && p.clock.h % 12 <= 6 ||
        (m + 720 < 1440 && Math.abs(m + 720 - slotMin) < Math.abs(m - slotMin)))
    ) m += 720;
    return slotAt + (m - slotMin) * 60000;
  }
  return p.delta != null ? slotAt + p.dir * p.delta * 60000 : null;
}
// A pick, then more ("sí 2, mi mamá se cayó ayer", "1 please, my mom hasn't eaten in 3 days", "3 - my sister will
// come too", "si 2 she is fine"): the slot is picked and the rest is a note for the team, while the safety checks still
// read all of it (without the yes). The position is a digit or follows "the", "la", "option": "First, ..." is not a
// pick. A comma, a dash or a full stop ends the pick; a space only before a person or an "and"/"also". Not a pick (read
// whole, as before) when the rest names another position or a time, turns the pick down or changes it, or starts with
// what the number counted ("2 and a half"); and never when a "si" in front can be the clinical shorthand ("si 2 she has
// a plan", "si 2, rm 214").
const TP_SUBJ = String
  .raw`(?:she'?s|he'?s|they'?re|they'?ll|i'?m|i'?ll|i'?d|we'?ll|we'?re|we'?d|she|he|they|we|i|my|our|her|his|their|mom|mum|mommy|mother|dad|daddy|father|grandma|grandpa|granny|nana|mi|mis|nuestr[oa]s?|su|sus|ella|ellas|ellos|nosotros|yo|mama|papa|abuel[oa]|and|also|but|plus|y|pero|ademas|tambien)\b`;
const TP_SEP = String.raw`(?:\s*[,;!—–-]+\s*|\.+\s+|\s+(?=${TP_SUBJ}))`;
const TP_SEP_ALL = new RegExp(TP_SEP, "g");
const TP_ONE_WORD = /^[^\s\d]+$/;
// "2nd time", "the third time", "first time", "la segunda vez": how many times something happened, never the pick part
// beside a note ("she fell, 2nd time" books nothing; T1).
const TP_OCC =
  /(?:^|\s)(?:first|second|third|1st|2nd|3rd|last|primer[oa]?|segund[oa]|tercer[oa]?|ultim[oa])\s+(?:time|times|vez)\b/;
// Someone else anywhere in a note ("in the morning she gets confused", "se cayó esta mañana", "tiene fiebre en la noche"):
// its day or time is when something happens to them, not a time wanted (T4). Not when the writer speaks of coming
// ("we can bring her in the morning").
const TP_THIRD_IN =
  /\b(?:she'?s|he'?s|they'?re|she|he|they|her|him|them|ella|ellas|ellos|mom|mum|mommy|mother|dad|daddy|father|grandma|grandpa|granny|nana|husband|wife|mama|papa|madre|padre|abuel[oa]s?|esposo|esposa)\b|\bse (?!(?:pued|podr|pudier|ve|vea|hace|haga|necesit)\w*\b)[a-z]+\b|\b(?:tiene|tenia|tuvo|le (?:duele|dolia|dio|da))\b/;
const TP_FIRST_PERSON =
  /^(?:(?:and|also|but|plus|so|y|pero|ademas|tambien|btw)[\s,]+)*(?:we|i|i'?m|we'?re|i'?d|we'?d|i'?ll|we'?ll|us|our|nosotros|yo|podemos|puedo|preferimos|prefiero|queremos|quiero)\b|\b(?:bring|traer\w*|llevar\w*)\b/;
// "could we do 1:30 instead of 1", "is 4:30 possible instead of 4", "4:30 instead of the 4pm": a time asked for one offered
// (named by its time or its number), kind "shift" (T2).
const TP_INSTEAD_OF =
  /^(?:is |would |could |how about |what about )?(?:(today|tomorrow|hoy|manana)\s+)?(?:at\s+|a las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?(?:\s+(?:be\s+)?(?:possible|ok|okay|doable|work|works|better))?\s+(?:instead of|rather than|en vez de|en lugar de)\s+(.+?)(?:[\s,]+(?:please|pls|por favor|if possible|if that'?s (?:ok|okay|possible)|si se puede|thanks|thank you|gracias))*$/;
// "4pm would work if it could be 5pm", "the 4pm works if we can make it 5": the offered time named, then the time asked (T2).
const TP_IF_BE =
  /^(.+?)\s+(?:(?:would|could|will|might)\s+)?(?:work|works|be (?:good|fine|ok|okay|great|perfect)|is (?:good|fine|ok|okay|great|perfect))\s+if\s+(?:it|we|you)\s+(?:could|can|would)\s+(?:be|do|make it|move it to|push it to)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?$/;
const TP_HEAD = new RegExp(
  String
    .raw`^(?:(?:(?:the|el|la|number|option|opcion|numero|slot|choice)\s+)+#?\s*${TP_POS}|#?\s*(1|2|3))${TP_NOUN}${TP_POST}${TP_SEP}([^\d\s].*)$`,
);
const TP_HEAD_TIME = new RegExp(
  String
    .raw`^(?:at |a las |como a las |(?:the|el|la) (?=\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\b|p\.?\s?m\b)|\d{1,2}:\d{2}))?(?:\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\b\.?|p\.?\s?m\b\.?)|\d{1,2}:\d{2})(?:\s+(?:today|tomorrow|hoy|manana))?${TP_POST}${TP_SEP}([^\d\s].*)$`,
);
const TP_UNIT = String
  .raw`(?:days?|weeks?|months?|years?|yrs?|hours?|hrs?|minutes?|mins?|times?|nights?|meals?|pills?|lbs?|pounds?|kg|more|of|people|persons?|adults?|kids?|children|dogs?|cats?|questions?|floors?|dias?|noches?|semanas?|mes(?:es)?|anos?|horas?|minutos?|veces|comidas|pastillas|kilos|libras|personas?|perr[oa]s?|gat[oa]s?|preguntas|pisos?)`;
// The number belonged to what follows: "2 and a half", "2 o'clock", "3 of them".
const TP_HEAD_UNIT =
  /^(?:and a (?:half|quarter)|y (?:media|cuarto)|o'?clock|ish|thirty|fifteen|forty|of\b|am\b|pm\b|a\.m|p\.m)/;
// Another position or a time in the rest: "2, or 3 if not", "2. at 4pm would be better", "1, actually the second one".
const TP_HEAD_MORE = new RegExp(
  String
    .raw`(?<![\d:.])\b(?:[1-9]|1[0-2])\b(?![:.]\d|\s*${TP_UNIT}\b)|\b(?:the|el|la|option|opcion|number|numero)\s+(?:first|second|third|1st|2nd|3rd|primer[oa]?|segund[oa]|tercer[oa]?|last|ultim[oa]|other|otr[oa]|earlier|later|middle|del medio)\b(?!\s+(?:time|vez)\b)|\b(?:either|whichever|cualquiera)\b`,
);
// The rest turns the pick down or changes it: "2, actually no", "3 - wait, can we do another day".
// A thing that "doesn't work" ("3, my mom's remote doesn't work", "la 3, el control de mi mamá no funciona") is a
// repair beside the pick, not the pick turned down (T4).
const TP_THING = String
  .raw`(?:remote(?: control)?|controller|clicker|tv|tele|television|telly|lamp|lights?|bulb|clock|(?:cell ?)?phone|wifi|wi-fi|internet|cable|radio|fan|heater|heat|ac|a/c|air conditioner|toilet|shower|sink|faucet|door|lock|key|button|charger|computer|laptop|ipad|tablet|elevator|thermostat|hearing aid|call (?:light|button)|bed|recliner|fridge|microwave|outlet|dryer|washer|machine|printer|camera|speaker|alexa|echo|device)`;
const TP_THING_ES = String
  .raw`(?:control(?: remoto)?|tele|television|lampara|luz|foco|reloj|telefono|celular|wifi|internet|cable|radio|ventilador|calentador|calefaccion|aire|inodoro|regadera|ducha|puerta|cerradura|llave|boton|cargador|timbre|cama|refri|refrigerador|microondas|computadora|tableta|elevador|termostato|aparato)`;
const TP_HEAD_NO = new RegExp(
  String
    .raw`^(?:no|nope|nah|not|actually|wait|hmm+|um+|oh)\b|(?<!\b${TP_THING}s?(?:\s+(?:still|just|really|even|also|now))?\s)\b(?:does(?:n'?t| not)|won'?t|will not|is(?:n'?t| not)|can'?t|cannot|would(?:n'?t| not)|might not|may not) (?:work|do|be (?:good|possible|ok|okay)|make it)\b|\b(?:instead|rather|never ?mind|scratch that|change|reschedul\w*|cancel\w*|different (?:time|day)|another (?:time|day)|en realidad|mejor (?:otr[oa]|el|la)|cambi\w*|otro (?:dia|horario)|otra hora|no (?:puedo|podemos|me sirve|nos sirve)|(?<!\b${TP_THING_ES}(?:\s+(?:de|del)(?:\s+(?:la|el|mi|su|mis|sus|nuestr[oa]))?\s+[a-z]+)?(?:\s+(?:ya|todavia|aun|tampoco))?\s)no funciona)\b`,
);
// A note about someone else ("2 please, my dad fell this morning", "sí 2, mi papá se cayó esta mañana", "3, she has
// dialysis tomorrow morning"): its day or time is when something happened to them, not a tour time, so the pick stands
// (T4, SPEC 3.8). A note in the first person or about coming ("2, we can't come tomorrow", "2, she can come tomorrow
// afternoon") is still read whole.
const TP_THIRD =
  /^(?:(?:and|also|but|plus|y|pero|ademas|tambien|btw|fyi|by the way|oh|ps|p\.s\.|por cierto)[\s,:]+)*(?:she'?s|he'?s|they'?re|she|he|they|ella|ellas|ellos|(?:her|his|their)\s+[a-z]+|(?:my|our|her|his|their|mi|mis|nuestr[oa]s?|su|sus)\s+(?:mom|mum|mommy|mother|dad|daddy|father|grandma|grandpa|granny|nana|husband|wife|aunt|uncle|sister|brother|parents?|mama|papa|madre|padre|abuel[oa]s?|esposo|esposa|tia|tio|herman[oa]|papas|padres)|(?:mom|mum|mommy|mother|dad|daddy|father|grandma|grandpa|granny|nana|mama|papa|abuel[oa])(?:'?s)?)\b/;
// A clock time said about someone else ("she has a doctor appointment today at 4"): when it was, not a tour time.
const TP_NOTE_CLOCK =
  /\b(?:at|by|around|a las?|para las?)\s+\d{1,2}(?::\d{2})?(?:\s*(?:am|pm|a\.m\.?|p\.m\.?))?(?![\d:])|\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?)(?![a-z])|\b\d{1,2}:\d{2}\b/g;
// After a booking, "not 2, the 1pm", "no la de las 4, la de la 1": the second, named any way a correction can name it.
const TP_NOT_REF =
  /^(?:not|no)\s+(.+?)(?:\s*[,;]\s*(?:(?:but|sino|pero)\s+)?|\s+(?:but|sino|pero)\s+)(.+)$/;
// "tomorrow at 9:30 instead", "4:15 instead": another time near one offered (within 2 hours, the same day when one is
// named) is that time asked instead (kind "shift", T2).
const TP_INSTEAD =
  /^(?:(today|tomorrow|hoy|manana)\s+)?(?:at\s+|a las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?(?:\s+(today|tomorrow|hoy|manana))?\s+(?:instead|rather|en vez|en cambio|mejor)\b(?:[\s,.!]*(?:please|pls|por favor|if possible|if that'?s (?:ok|okay|possible)|si se puede|thanks|thank you|gracias))*$/;
// The words that move a booking: "change it to tomorrow" names a day alone.
const TP_MOVE_WORD =
  /\b(?:change|switch|swap|move|put|make)\b|\b(?:cambi|pas[aeo]|muev|mov)[a-z]*\b/;
const TP_COMING =
  /\b(?:come|coming|came|visit\w*|tour|make it|be there|get there|stop by|drop by|available|free|busy|work for|ir|venir|vendr\w*|llegar|visita\w*|recorrido|disponible|libre|ocupad[oa])\b/;
// After a "si" in front: words that make "si 2 ..." the clinical shorthand (suicidal ideation), so it is read whole.
const TP_SI_CONTEXT =
  /\b(?:plans?|planning|intent\w*|means|ideation|suicid\w*|rm|room|pt|pts|patient|resident|res|client|participant|endors\w*|voic\w*|verbaliz\w*|express\w*|report\w*|states?|stated|active|passive|hx|history|attempt\w*|overdos\w*|od|denies|denied|self[- ]?harm|sh|cutting|kill\w*|die|dying|end (?:it|her life|his life)|cuarto|habitacion|paciente|residente|intento|ideacion|\d{3,4}[a-z]?)\b/;
const TP_INDEX: Record<string, number> = {
  "1": 0,
  one: 0,
  uno: 0,
  first: 0,
  "1st": 0,
  primer: 0,
  primero: 0,
  primera: 0,
  "2": 1,
  two: 1,
  dos: 1,
  second: 1,
  "2nd": 1,
  segundo: 1,
  segunda: 1,
  "3": 2,
  three: 2,
  tres: 2,
  third: 2,
  "3rd": 2,
  tercer: 2,
  tercero: 2,
  tercera: 2,
};
const TP_WORDS: Record<string, number> = {
  one: 1,
  uno: 1,
  una: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
};
/** A head-count is not a time or a pick: "2 people", "2 of us", "we are 2", "somos 2", "party of 3", "2 adults and 1
 *  kid" (3), "me + 1" (2), "me and 1 more" (2). */
export const TOUR_COUNT =
  /\b(?:(?:entre\s+(?:\d{1,2}|one|two|three|four|five|six|uno|una|dos|tres|cuatro|cinco|seis)\s+y\s+|(?:\d{1,2}|one|two|three|four|five|six|uno|una|dos|tres|cuatro|cinco|seis)\s*(?:-|–|to|or|o|a)\s*)?(\d{1,2}|one|two|three|four|five|six|uno|una|dos|tres|cuatro|cinco|seis)\s+(?:people|persons?|adults?|kids?|child(?:ren)?|grandkids?|grandchildren|guests?|visitors?|of us|of them|family members|sons?|daughters?|siblings?|sisters?|brothers?|friends?|cousins?|grandsons?|granddaughters?|nieces?|nephews?|of (?:my|our) (?:kids|children|sons|daughters|siblings|sisters|brothers|grandkids|grandchildren|family|friends|cousins|nieces|nephews)|personas?|adultos?|ninos?|ninas?|nietos?|nietas?|visitantes|de nosotros|hij[oa]s?|herman[oa]s?|amig[oa]s?|prim[oa]s?|sobrin[oa]s?|de mis (?:hij[oa]s|herman[oa]s|niet[oa]s|amig[oa]s|prim[oa]s))|(?:we are|we're|we will be|we'll be|there are|there will be|there'll be|party of|group of|seremos|somos|vamos a ser|vendremos|venimos|iremos)\s+(\d{1,2}|two|three|four|five|six|dos|tres|cuatro|cinco|seis)(?:\s+(?:of us|people|personas))?|(?:me|yo)\s*(?:\+|plus|and|y|mas)\s*(\d{1,2}|one|two|three|four|five|uno|una|dos|tres|cuatro|cinco)(?:\s+(?:more|other|others|extra|guests?|people|persons?|adults?|kids?|child(?:ren)?|grandkids?|grandchildren|sons?|daughters?|siblings?|sisters?|brothers?|friends?|of (?:my|our) (?:kids|children|sons|daughters|siblings|sisters|brothers|grandkids|grandchildren|family|friends|cousins|nieces|nephews)|mas|personas?|otr[oa]s?|adultos?|ninos?|ninas?|hij[oa]s?|herman[oa]s?|de mis (?:hij[oa]s|herman[oa]s|niet[oa]s|amig[oa]s|prim[oa]s)))?)\b/;
const TOUR_COUNT_ALL = new RegExp(TOUR_COUNT.source, "g");

export type TourPick =
  | {
    kind: "slot";
    index: number;
    rest: string;
    count: number | null;
    /** The words after the pick ("sí 2, mi mamá se cayó ayer"): a note for the team. */
    note?: string;
  }
  | {
    kind: "pair";
    pair: [number, number];
    any: boolean;
    rest: string;
    count: number | null;
    note?: string;
  }
  | { kind: "any"; rest: string; count: number | null; note?: string }
  | {
    kind: "time";
    rest: string;
    count: number | null;
    note?: string;
    index?: number;
  }
  | { kind: "count"; rest: string; count: number }
  | {
    /** Right after a booking, a reply about the tour time that is not one plain correction: the booking is kept and
     *  the line asks whether to change it (tourGuard, C3). */
    kind: "unclear";
    rest: string;
    count: number | null;
    note?: string;
  }
  | ({
    kind: "shift";
    index: number;
    rest: string;
    count: number | null;
    /** The words after the time asked ("2 but an hour later, she fell last night"): answered as if alone (T4). */
    note?: string;
  } & Shift);

/** What else tourPick knows: `booked`, the position booked from this offer (a correction: "the later one" is the time
 *  after it); `yes`, the position a yes alone books (one time offered, or one time proposed with "Shall I book it?"). */
export interface TourPickOpts {
  booked?: number | null;
  yes?: number | null;
  /** Each offered time's local minutes and day from today (0 today, 1 tomorrow): a time named in a correction, an
   *  offered time named with another time asked ("the 4pm but can we do 4:15"), or a time asked instead. */
  clock?: TourClock[] | null;
  /** A part of a message read alone (the pick beside a note): no further split. */
  nosplit?: boolean;
}
export interface TourClock {
  min: number;
  day: number;
  /** The day of the week (0 Sunday): "the tuesday one", "make it tuesday instead" (T3). */
  dow?: number;
}

/**
 * What a whole message picks from an offer of tour times (ats: their start times, in the order offered; two: the
 * two positions the line just asked about with "which one would you like"), or null when the message is anything
 * more than a pick. "2", "#2", "two", "yes 2", "2 please", "sí 2", "si 2 por favor", "la 2", "el segundo", "the 2nd
 * one", "not 1, 2": a slot. "1 or 2": a pair to ask about; "either 1 or 2 is fine", "1 or 2 works": a pair either
 * of which will do (the first one named is booked). "whichever", "either": any. After the which-one question, "the
 * first", "the second", "the earlier one", "the later one" pick from the two. "Sí 2:00 pm": a time. A head-count
 * ("2 people", "somos 2") is never a time: alone it is kind "count". `rest` is the message without the yes in
 * front: "sí 2" is a yes and a pick, not the clinical "SI 2" the safety lexicon reads at the start of a message, so
 * the safety checks read `rest` (anything more than a pick is not a pick, and is read whole).
 */
/**
 * A booking taken back with no time named, right after it was made ("wait no", "actually no", "no wait", "actually
 * tomorrow is better", "mejor mañana", "no, espere"): the time just booked is never kept silently. The reply says it is
 * still booked and offers other open times (a reschedule offer), so the next pick moves it (T3, SPEC 3.8). Same as
 * tourTakeBack() in concierge.js.
 */
const TOUR_TAKEBACK = new RegExp(String.raw`^(?:(?:hmm+|um+|uh+|oh|ah|ay|well|ok|okay)[\s,.;!]+)*(?:(?:no|nope|nah)[\s,.;!]+)?(?:(?:wait|hold on|hang on|actually|on second thought|scratch that|espere|espera)(?:[\s,.;!]+(?:no|nope|nah|wait|espere|espera|actually))*(?:[\s,.;!]+(?:(?:i'?d rather|let'?s do|can we do|maybe)\s+)?(?:tomorrow|another day|a different (?:day|time)|another time|later|earlier|manana|otro dia|otra hora|otro horario|mas tarde|mas temprano)(?:\s+(?:is|would be|works|would work)(?:\s+(?:better|best))?)?)?|(?:(?:actually|mejor|on second thought)[\s,.;!]+)(?:(?:i'?d rather|let'?s do|can we do|maybe)\s+)?(?:tomorrow|another day|a different (?:day|time)|another time|later|earlier|manana|otro dia|otra hora|otro horario|mas tarde|mas temprano)(?:\s+(?:is|would be|works|would work)(?:\s+(?:better|best))?)?)(?:[\s,.;!]+(?:please|por favor))?$`);
export function tourTakeBack(text: string): boolean {
  const s = foldText(text).replace(/[‘’ʼ`]/g, "'").replace(/\s+/g, " ").trim()
    .replace(/[\s.!?¡¿]+$/, "").replace(/^[¡¿\s]+/, "");
  return !!s && s.length <= 80 && TOUR_TAKEBACK.test(s);
}

/** "none of those work" to an offer of tour times (the same words as REJECT_OFFER in concierge.js). */
export const REJECT_OFFER =
  /\b(none of (those|these|them|the times)|neither (one|of (those|them|these)|(time|day|slot|option|hour|date)s?)|neither (works?|would work|will work|is (good|ok|okay|possible|great|going to work)|suits? (me|us))|none (work|works|would work|will work|are (good|ok|okay))|nothing (there |of (those|these|them) )?(works?|would work|will work)(?!\s+(in|on|at|with|right|anymore|any ?more|here|now|today|since)\b)|(those|these|they|that)( (times?|slots?|options?|days?|hours?))? (don'?t|dont|do not|won'?t|wont|will not|doesn'?t|doesnt|does not|can'?t|cannot) work|(those|these) (times |slots |options )?are(n'?t|nt| not) good|can'?t (do|make) (any|either) of (those|them|these)|ningun[oa]( (hora|fecha|opcion|dia|horario))?( de (esas|esos|esas horas|esos horarios))?( me| nos)? (sirve|funciona|queda)|no (me|nos) (sirve|sirven|funciona|funcionan|queda|quedan) (ningun[oa]|esas?|esos?))\b/i;
const RJ_WORDS = String
  .raw`(?:sorry|so sorry|actually|unfortunately|i'?m afraid|times?|slots?|options?|works?|for (?:me|us)|either|at all|really|right now|but|and|so|pero|y|lo siento|perdon|disculpe|la verdad|desafortunadamente|tampoco|para (?:mi|nosotros))`;
const RJ_FILL = new RegExp(String.raw`^(?:[\s,.;:!?¿¡—–-]+|${RJ_WORDS}\b)`);
const RJ_FILL_END = new RegExp(String.raw`(?:[\s,.;:!?¿¡—–-]+|\b${RJ_WORDS})$`);
/**
 * "none of those work" (REJECT_OFFER) and what else the message says: a day or time wanted ("none of those work, mornings
 * are better": `pref`, the other times offered fit it) or a clause of its own ("none of those work, she fell again last
 * night": `clause`, triaged exactly as if it came alone while the other times are still offered; T4, SPEC 3.8). A clause
 * about someone else is never read as a time wanted ("she's been vomiting since this morning"). null: not a turn-down.
 * Same as rejectSplit() in concierge.js.
 */
export function rejectSplit(
  text: string,
): { clause: string | null; pref: TourPref | null } | null {
  const s = foldText(text).replace(/[‘’ʼ`]/g, "'").replace(/\s+/g, " ").trim();
  const m = s.match(REJECT_OFFER);
  if (!m) return null;
  const trim = (x: string) => {
    let r = x;
    for (let k = 0; k < 24; k++) {
      const f = r.match(RJ_FILL);
      if (!f || !f[0]) break;
      r = r.slice(f[0].length);
    }
    for (let k = 0; k < 24; k++) {
      const f = r.match(RJ_FILL_END);
      if (!f || !f[0]) break;
      r = r.slice(0, r.length - f[0].length);
    }
    return r.trim();
  };
  const at = m.index ?? 0;
  const rest = [trim(s.slice(0, at)), trim(s.slice(at + m[0].length))]
    .filter(Boolean).join(", ");
  if (!rest) return { clause: null, pref: null };
  const pref = tourPref(rest);
  if (pref && !(TP_THIRD.test(rest) && !TP_COMING.test(rest))) {
    return { clause: null, pref };
  }
  return { clause: rest, pref: null };
}

function tourPickRaw(
  text: string,
  ats: number[],
  two?: [number, number] | null,
  opts?: TourPickOpts | null,
): TourPick | null {
  const n = ats.length;
  const s0 = foldText(text).replace(TP_EMOJI, " ").replace(/[‘’ʼ`]/g, "'")
    .replace(/\s+/g, " ").trim().replace(/[\s.!?)]+$/, "").replace(/^[¡¿\s]+/, "");
  if (!n || !s0 || s0.length > 160) return null;
  const y0 = s0.match(TP_YES);
  const rest = y0 ? s0.slice(y0[0].length).trim() : s0;
  let count: number | null = null;
  let s = s0;
  for (const c of s0.matchAll(TOUR_COUNT_ALL)) {
    const w = c[1] ?? c[2] ?? c[3];
    const k = /^\d+$/.test(w) ? +w : TP_WORDS[w] ?? null;
    if (k != null) count = (count ?? 0) + k + (c[3] != null ? 1 : 0);
  }
  if (count != null) {
    // "2 for 4 people, mom fell": the word that led into the head-count goes with it.
    s = s0.replace(TOUR_COUNT_ALL, " ")
      .replace(/\b(?:for|para|with|con)\s*(?=[,.;!]|$)/g, " ")
      .replace(/\s+/g, " ").replace(/\s+(?=[,.;!])/g, "").replace(
        /^(?:[\s,.;!&+]|(?:and|y|plus)\b)+|(?:[\s,.;!&+]|\b(?:and|y|plus))+$/g,
        "",
      );
  }
  const y = s.match(TP_YES);
  const ask = TP_ASK_HEAD.test((y ? s.slice(y[0].length) : s).trim());
  const b1 = (y ? s.slice(y[0].length) : s).trim().replace(TP_WANT, "");
  const b = b1.replace(TP_FIX_PRE, "").replace(TP_WANT, "").trim();
  // "change it to tomorrow": a day alone names an offered time when the words in front move the booking.
  const moved = b !== b1 &&
    TP_MOVE_WORD.test(b1.slice(0, b1.length - b.length));
  const pos = (w: string): number => {
    if (w === "last" || /^ultim/.test(w)) return n - 1;
    const i = TP_INDEX[w];
    return i != null && i < n ? i : -1;
  };
  const slot = (i: number): TourPick | null =>
    i >= 0 ? { kind: "slot", index: i, rest, count } : null;
  // "either works, there will be 3 of us": "either works" is a pick, never only a polite tail beside the count (T5).
  if (count != null && (!b || (TP_POST_ONLY.test(b) && !TP_ANY.test(b)))) {
    return { kind: "count", rest, count };
  }
  const yes = opts?.yes ?? null;
  if (
    yes != null && yes >= 0 && yes < n && count == null &&
    ((y && (!b || TP_POST_ONLY.test(b))) || TP_YES_ONLY.test(b))
  ) return slot(yes);
  if (!b) return null;
  const pair = two && two[0] < n && two[1] < n && two[0] !== two[1]
    ? two
    : null;
  if (pair) {
    if (TP_FIRST.test(b)) return slot(pair[0]);
    if (TP_SECOND.test(b)) return slot(pair[1]);
    const early = ats[pair[0]] <= ats[pair[1]] ? pair[0] : pair[1];
    if (TP_EARLY.test(b)) return slot(early);
    if (TP_LATE.test(b)) return slot(early === pair[0] ? pair[1] : pair[0]);
  }
  let m = b.match(TP_NOT);
  if (m) return pos(m[1]) >= 0 ? slot(pos(m[2])) : null;
  if ((m = b.match(TP_NO))) return slot(pos(m[1]));
  if ((m = b.match(TP_NOT_AFTER))) {
    return pos(m[1]) >= 0 && pos(m[1]) !== pos(m[2]) ? slot(pos(m[1])) : null;
  }
  if ((m = b.match(TP_PAIR))) {
    const i = pos(m[2]);
    const j = pos(m[3]);
    if (i < 0 || j < 0) return null;
    if (i === j) return slot(i); // "1 or 1" names one time
    const any = !!m[1] || new RegExp(TP_OK).test(m[4]);
    return { kind: "pair", pair: [i, j], any, rest, count };
  }
  if ((m = b.match(TP_SLOT))) {
    // "3" to an offer of two is a time (3:00 pm), as it always was; "third" is nothing.
    if (pos(m[1]) < 0) {
      return /^\d$/.test(m[1]) ? { kind: "time", rest, count } : null;
    }
    return slot(pos(m[1]));
  }
  const booked = opts?.booked ?? null;
  if (booked != null && booked >= 0 && booked < n && !pair) {
    if (TP_REL_EARLY.test(b)) return slot(booked - 1);
    if (TP_REL_LATE.test(b)) return slot(booked + 1 < n ? booked + 1 : -1);
    if ((m = b.match(TP_NO_BARE))) {
      return pos(m[1]) >= 0 && pos(m[1]) !== booked ? slot(pos(m[1])) : null;
    }
    const by = ats.map((_x, i) => i).sort((i, j) => ats[i] - ats[j]);
    if (TP_MOST_EARLY.test(b)) return slot(by[0]);
    if (TP_MOST_LATE.test(b)) return slot(by[n - 1]);
    const k = timeRef(b, opts?.clock, moved);
    if (k >= 0) return slot(k);
    // "not 2, the 1pm": the second part, named any way a correction names a time.
    if ((m = b.match(TP_NOT_REF)) && !opts?.nosplit) {
      const sub = (x: string) =>
        tourPick(x, ats, null, { booked, clock: opts?.clock, nosplit: true });
      const a = sub(m[1]);
      const c = sub(m[2]);
      if (
        a?.kind === "slot" && !a.note && c?.kind === "slot" && !c.note &&
        c.index !== a.index
      ) return slot(c.index);
    }
    // "can we push it to 5?", "an hour later", "can we move it to 4:30?", "la podemos mover a las 5": another time for the
    // one booked (T2).
    const mv = moved ? shiftOf(`${booked + 1} move to ${b}`, n) : null;
    if (
      mv ||
      /^(?:but|pero|can|could|would|is it|se puede|podemos|push|move|make)\b|\b(?:later|earlier|sooner|mas tarde|mas temprano)\b/
        .test(b)
    ) {
      const sb = mv ?? shiftOf(`${booked + 1} ${b}`, n);
      if (sb) {
        return {
          kind: "shift",
          index: booked,
          rest,
          count,
          delta: sb.delta,
          dir: sb.dir,
          clock: sb.clock,
        };
      }
    }
  }
  // "1, no wait, 2": every part a position, the last one counts.
  const parts = b.split(TP_SELF_SPLIT).map((x) => x.trim()).filter(Boolean);
  if (
    parts.length >= 2 && b.match(TP_SELF_SPLIT) &&
    parts.every((x) => TP_SLOT.test(x))
  ) {
    const last = parts[parts.length - 1].match(TP_SLOT)!;
    return slot(pos(last[1]));
  }
  if (TP_ANY.test(b)) return { kind: "any", rest, count };
  const clock = opts?.clock && opts.clock.length === n ? opts.clock : null;
  const shiftTo = (
    i: number,
    hh: number,
    mi: number,
    ap: "am" | "pm" | null,
  ): TourPick => ({
    kind: "shift",
    index: i,
    rest,
    count,
    delta: null,
    dir: 0,
    clock: { h: hh, m: mi, ap: hh > 12 ? "pm" : ap },
  });
  // "could we do 1:30 instead of 1", "4pm would work if it could be 5pm": the offered time named, another time asked (T2).
  const insteadOf = (x: string): TourPick | null => {
    if (!clock) return null;
    const io = x.match(TP_INSTEAD_OF);
    const ib = io ? null : x.match(TP_IF_BE);
    if (!io && !ib) return null;
    const ref = (io ? io[5] : ib![1]).replace(/\s+(?:one|slot|time|tour)$/, "").trim();
    const sm = ref.match(TP_SLOT);
    const k = sm ? pos(sm[1]) : timeRef(ref, clock);
    if (k < 0) return null;
    const hh = +(io ? io[2] : ib![2]);
    const mi = +((io ? io[3] : ib![3]) ?? 0);
    const a = io ? io[4] : ib![4];
    const ap = a ? (/^a/.test(a) ? "am" : "pm") : null;
    if (!(hh >= 1 && hh <= 23 && mi <= 59 && !(ap && hh > 12))) return null;
    return shiftTo(k, hh, mi, ap);
  };
  const io0 = insteadOf(b);
  if (io0) return io0;
  // "tomorrow at 9:30 instead", "4:15 instead": another time near one offered (T2).
  const insteadAt = (x: string): TourPick | null => {
    const im = clock ? x.match(TP_INSTEAD) : null;
    if (!clock || !im) return null;
    const d = im[1] ?? im[5];
    const day = d == null ? null : /^(?:today|hoy)$/.test(d) ? 0 : 1;
    const hh = +im[2];
    const mi = +(im[3] ?? 0);
    const ap = im[4] ? (/^a/.test(im[4]) ? "am" : "pm") : null;
    if (hh >= 1 && hh <= 23 && mi <= 59 && !(ap && hh > 12)) {
      const base = (hh % 12) * 60 + mi;
      const at = hh > 12
        ? [hh * 60 + mi]
        : ap
        ? [base + (ap === "pm" ? 720 : 0)]
        : [base, base + 720];
      let best = -1;
      let bd = Infinity;
      let tie = false;
      clock.forEach((c, i) => {
        if (day != null && c.day !== day) return;
        const dd = Math.min(...at.map((x) => Math.abs(x - c.min)));
        if (dd < bd) {
          bd = dd;
          best = i;
          tie = false;
        } else if (dd === bd) tie = true;
      });
      if (best >= 0 && !tie && bd <= 120) {
        // The offered time itself in words is a time, proposed as before (T1).
        if (bd === 0) return { kind: "time", rest, count };
        return {
          kind: "shift",
          index: best,
          rest,
          count,
          delta: null,
          dir: 0,
          clock: { h: hh, m: mi, ap: hh > 12 ? "pm" : ap },
        };
      }
    }
    return null;
  };
  const ia0 = insteadAt(b);
  if (ia0) return ia0;
  // "the 1pm": an offered time named in words; its index lets both engines propose it (T1), never book it.
  if (TP_TIME.test(b)) {
    const k = timeRef(b, opts?.clock);
    return k >= 0 ? { kind: "time", rest, count, index: k } : { kind: "time", rest, count };
  }
  // "2 but an hour later": another time asked for a position (shiftOf); undefined when x asks no other time.
  const shiftAt = (x: string): TourPick | null | undefined => {
    let sh = shiftOf(x, n);
    // "the 4pm but can we do 4:15": an offered time named by its time, then another time asked.
    const hm = !sh && clock ? x.match(/^(.+?)(?=\s*[,;]|\s+(?:but|pero)\b)/) : null;
    if (hm && clock) {
      const k = timeRef(hm[1], clock);
      if (k >= 0) sh = shiftOf(`${k + 1}${x.slice(hm[1].length)}`, n);
    }
    if (!sh) return undefined;
    const i = pos(sh.pos);
    return i >= 0
      ? {
        kind: "shift",
        index: i,
        rest,
        count,
        delta: sh.delta,
        dir: sh.dir,
        clock: sh.clock,
      }
      : null;
  };
  const sh0 = shiftAt(b);
  if (sh0 !== undefined) return sh0;
  // "can we move it to 4:30? mom fell": another time for the one booked, with more after it (T2, T4).
  const movedAt = (x: string): TourPick | null => {
    if (!moved || booked == null || booked < 0 || booked >= n) return null;
    const sb = shiftOf(`${booked + 1} move to ${x}`, n);
    return sb
      ? {
        kind: "shift",
        index: booked,
        rest,
        count,
        delta: sb.delta,
        dir: sb.dir,
        clock: sb.clock,
      }
      : null;
  };
  // A pick, then more (TP_HEAD): the slot, with the rest as a note for the team.
  const h0 = b.match(TP_HEAD);
  // "the 2nd time she fell": how many times, not a pick (T1).
  const h = h0 && !TP_OCC.test(b.slice(0, b.length - h0[3].length)) ? h0 : null;
  const ht = h || h0 ? null : b.match(TP_HEAD_TIME);
  const note = (h ? h[3] : ht ? ht[1] : "").trim();
  const ok = (x: string) => noteOk(x, s0, ask);
  if (note && ok(note)) {
    if (ht) {
      // After a booking, "actually 1pm, she fell last night": the offered time it names, with the note.
      if (booked != null && booked >= 0 && booked < n) {
        const k = timeRef(b.slice(0, b.length - ht[1].length), opts?.clock);
        return k >= 0 ? { kind: "slot", index: k, rest, count, note } : null;
      }
      // The offered time it names (index), proposed as alone beside a safety reply (T4); never booked from it.
      const k = timeRef(b.slice(0, b.length - ht[1].length), opts?.clock);
      return k >= 0
        ? { kind: "time", rest, count, note, index: k }
        : { kind: "time", rest, count, note };
    }
    const i = h ? pos(h[1] ?? h[2]) : -1;
    if (i >= 0) return { kind: "slot", index: i, rest, count, note };
  }
  if (opts?.nosplit) return null;
  // Any other pick beside a note, split where TP_HEAD splits: "the earliest one, and she's been confused today" (the pick
  // first), "wait, mom fell, can we do 3 instead" (the note first). Each part is read alone; the pick part must be only a
  // slot pick and the note must pass the same checks as above.
  const sub = (x: string) =>
    tourPick(x, ats, two, { ...opts, yes: null, nosplit: true });
  const seps = [...b.matchAll(TP_SEP_ALL)];
  // Another time asked, then more ("2 but an hour later, she fell last night", "la 2 pero a las 5, se cayó anoche"): not a
  // pick (kind "shift", T2), with the rest as a note answered as if alone (T4).
  for (const sp of seps) {
    const at = sp.index ?? 0;
    // "tomorrow at 9:30 instead? she's been vomiting": the question mark ends the time asked.
    const head = b.slice(0, at).trim().replace(/[\s?!.]+$/, "");
    const tail = b.slice(at + sp[0].length).trim();
    if (!head || !tail || TP_ONE_WORD.test(head)) continue;
    const hs = insteadOf(head) ?? insteadAt(head) ?? movedAt(head) ??
      shiftAt(head);
    if (hs && hs.kind === "shift") return { ...hs, note: tail };
  }
  for (const sp of seps) {
    const at = sp.index ?? 0;
    const head = b.slice(0, at).trim();
    const tail = b.slice(at + sp[0].length).trim();
    if (!head || !tail) continue;
    // A bare word is never the pick part ("First, how much does it cost?" is not a pick): a digit or more words. "2nd
    // time" is how many times, never a pick (T1).
    const hp = (TP_ONE_WORD.test(head) && !TP_ANY.test(head)) || TP_OCC.test(head)
      ? null
      : sub(head);
    if (hp?.kind === "slot" && !hp.note) {
      return ok(tail)
        ? { kind: "slot", index: hp.index, rest, count, note: tail }
        : null;
    }
    // "4 works, she hasn't eaten in 3 days": a time, proposed as alone, with the note (T1, T4).
    if (hp?.kind === "time" && !hp.note && ok(tail)) {
      const k = timeRef(head, opts?.clock);
      return k >= 0
        ? { kind: "time", rest, count, note: tail, index: k }
        : { kind: "time", rest, count, note: tail };
    }
    // "1 or 2, and mom fell yesterday": the two asked about (or the first, when either will do), with the note (T5).
    if (hp?.kind === "pair" && ok(tail)) {
      return { ...hp, rest, count, note: tail };
    }
    // "either works, mom fell", "whichever, she fell": the first time offered, with the note (T4, T5).
    if (hp?.kind === "any" && ok(tail)) {
      return { kind: "any", rest, count: count ?? hp.count, note: tail };
    }
    const tp = TP_ONE_WORD.test(tail) || TP_OCC.test(tail) ? null : sub(tail);
    const front = head.replace(TP_FIX_PRE, "").trim();
    if (tp?.kind === "slot" && !tp.note && (!front || ok(front))) {
      return front
        ? { kind: "slot", index: tp.index, rest, count, note: front }
        : slot(tp.index);
    }
  }
  return null;
}
/** The words beside a pick are a note for the team (tourPick): not another position or time, not the pick turned down or
 *  changed, not a time preference of the person writing, not the clinical "si 2" shorthand, not a question about the
 *  time, not another time asked. A clock time or a day said about someone else ("she has a doctor appointment today at
 *  4") is when something happens to them (T4). */
function noteOk(note: string, s0: string, ask: boolean): boolean {
  const third = (TP_THIRD.test(note) ||
    (TP_THIRD_IN.test(note) && !TP_FIRST_PERSON.test(note))) &&
    !TP_COMING.test(note);
  return !!note && !TP_HEAD_UNIT.test(note) &&
    !TP_HEAD_MORE.test(third ? note.replace(TP_NOTE_CLOCK, " ") : note) &&
    !TP_HEAD_NO.test(note) && !(tourPref(note) && !third) &&
    !(/^si+\b/.test(s0) && TP_SI_CONTEXT.test(note)) &&
    !(ask && TP_ASK_NOTE.test(note)) && !shiftOf(`1 ${note}`) &&
    !shiftOf(`1 ${note.split(/\s*[,;.]\s*/)[0]}`);
}

// ---- a fail-safe reading of a reply to an offer of tour times (SPEC 3.8, T1-T5) ----
// tourPick() reads the pick; tourGuard() then decides, by one rule, whether it may book or move a tour: only an
// unambiguous pick or correction (a position, or a time equal to exactly one offered time) with no time or day modifier
// attached. A clause about an event in someone's day ("she fell at 2", "we land at 11", "I work until 11", "fever since
// 6") is never a pick, a correction or a shift; it is only triaged as if alone. Any other time named (another clock
// time, "pushed back an hour", "a bit later", "1pm-ish", "or 1:30", "be 9:15", another day) is a shift: nothing is
// booked, the team checks the time asked. Right after a booking, a reply about the tour time that is not an
// unambiguous correction keeps the booking and asks (kind "unclear"); "keep" keeps it. Same as tourGuard() in
// concierge.js.
const TG_EVENT =
  /\b(?:fell|falls?|falling|fall(?:en)?|hit|hits|took|takes|taken|landed|lands?|landing|flights?|fly|flying|works? (?:until|till|til)|working (?:until|till|til)|until|till|til|hasta|gets? off|got off|off work|since|ago|fevers?|feverish|temp|vomit\w*|threw up|throwing up|pain|hurts?|hurting|bleed\w*|naps?|napping|sleeps?|sleeping|slept|asleep|wakes?|woke|waking|lunch|dinner|breakfast|appointments?|dialysis|therapy|pt|church|school|class|meeting|bus|train|traffic|meds|medication|pills?|arriv\w*|leave|leaving|get in|gets in|aterriz\w*|vuelo|llegamos|llego|llega|salimos|salgo|sale (?:de|del|a|temprano|tarde)|trabaj\w*|desde|hace (?:\w+ )?(?:horas?|dias?|minutos?|rato)|se cay\w*|cayo|fiebre|dolor|tomo|pastillas?|medicina|cita (?:con|del?|medica)|clase|reunion|iglesia|escuela|almuerzo|comida|cena|siesta|duerm\w*|despiert\w*)\b/;
// About coming to the tour ("she can only come at 5", "we're free after 3"): never an event, so its time is a shift.
const TG_COMING =
  /\b(?:come|coming|came|make it|be there|get there|stop by|drop by|available|free|busy|tour|ir|venir|vendr\w*|venimos|vamos|llegar|recorrido|disponible|libre|ocupad[oa]s?)\b/;
// A time alone that belongs to the event next to it ("she fell. at 1", "mom fell, around 3").
const TG_TIME_ONLY =
  /^(?:(?:at|by|around|about|before|after|since|from|until|til|till|a las?|como a las?|hacia las?|desde las?|antes de las?|despues de las?)\s+\d{1,2}(?::\d{2})?\s*(?:[ap]m)?|this morning|last night|yesterday|tonight|earlier today|anoche|ayer|esta manana|hoy temprano)$/;
// A position alone at the head of a message, before a subject with no comma ("2 please she fell", "sí 2 mi mamá ...").
const TG_POS_HEAD = new RegExp(
  String
    .raw`^(?:${TP_DET}${TP_POS}${TP_NOUN}${TP_POST})\s+(?=(?:she'?s|he'?s|they'?re|she|he|they|my|our|her|his|their|mom|mum|dad|grandma|grandpa|mi|mis|su|sus|ella|el|mama|papa|abuel[oa])\b)`,
);
const TG_SPLIT =
  /\s*(?:[,;!?]|:(?!\d))+\s*|\.+(?:\s+|$)|\s+[—–-]+\s+|\s*[—–]\s*|\s+(?=(?:but|pero|though|although|aunque|or|and|also|plus|tambien|ademas|y|o)\s)/g;
const TG_POS_WORD: Record<string, number> = {
  first: 0, "1st": 0, primer: 0, primero: 0, primera: 0, second: 1, "2nd": 1, segundo: 1, segunda: 1, third: 2,
  "3rd": 2, tercer: 2, tercero: 2, tercera: 2,
};
const TG_PREP_CLOCK = new Set([
  "at", "by", "around", "like", "til", "till", "until", "from", "before", "after", "las", "a las", "de las",
  "para las", "tipo", "como a las", "hacia las", "start at", "starting at", "start",
]);
// Words that are never a position ("on second thought", "at first").
const TG_NOT_POS =
  /\b(?:on )?second thoughts?\b|\bat first\b|\bfirst of all\b|\bfirst things first\b|\bpensandolo bien\b|\b(?:the |a |por )?(?:1st|2nd|3rd|first|second|third|primera|segunda|tercera) (?:time|times|vez|occurrence)\b/g;
// A time or position turned down inside a clause ("1 not 2", "the 9am rather than the 4pm"): not the one picked.
const TG_NOT_BEFORE = /\b(?:not|instead of|rather than|en vez de|en lugar de)\s+(?:(?:the|la|el|de|las|a)\s+)*$/;
// A pick corrected inside the same message ("3, no wait, 1", "la 1, no, la 2"): the last one named is meant.
const TG_SELF_FIX = /\b(?:no|wait|sorry|actually|i mean|i meant|meant|scratch that|oops|perdon|digo|mejor|quise decir)\b/;
const TG_CLOCK =
  /(?:^|\s)(?:(at|by|around|about|like|or|to|til|till|until|be|from|before|after|then|maybe|but|do|for|start at|starting at|start|a las|a la|de las|de la|para las|tipo|como a las|hacia las|las|o|y|pero)\s+)?(\d{1,2})(?::(\d{2}))?(am|pm)?(?=\s|$)/g;
// "2 o'clock", "2 in the afternoon", "2 de la tarde": an hour, never a position
const TG_HOUR_MARK = /^\s*(?:OCLK|MORN|AFT|EVE|(?:in the|this|today|tomorrow) (?:morning|afternoon|evening)|at night|tonight)\b/;
// a time asked at the end of a clause about an event ("we land at 3 so maybe 5", "llegamos a las 3, entonces a las 5")
const TG_EV_TAIL =
  /\b(?:so|maybe|perhaps|how about|what about|could (?:we|you) do|can (?:we|you) do|entonces|mejor|quizas?|tal vez)\s+(?:(?:so|maybe|perhaps|at|around|like|do|make it|a las|las|mejor|quizas?|tal vez)\s+)*(\d{1,2})(?::(\d{2}))?\s*([ap]\.?\s?m\b\.?|o'?\s?clock)?(?:\s+(?:instead|please|pls|por favor|en vez|mejor))?$/;
// a time alone, as asked ("4:15 please", "2 o'clock", "around 4", "9:15 tomorrow", "3 de la tarde", "today at 2", "~2",
// "el lunes a las 2", "a las 2 mas o menos")
const TG_DAY_W =
  "today|tomorrow|tonight|hoy|manana|monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|miercoles|jueves|viernes|sabado|domingo|tues|thurs|wed|fri";
const TG_BARE_TIME = new RegExp(
  String.raw`^(?:(?:the|el|la|so|or|maybe|perhaps|how about|what about|then|(?:on |el )?(?:${TG_DAY_W})|at|a las|las|a la|around|about|like|by|after|before|until|como a las|a eso de las|sobre las|tipo|hacia las|cerca de las|alrededor de las|despues de las|antes de las|para las|de las|approx\w*|aprox\w*)\s+)*` +
    String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?\s?m\b\.?|o'?\s?clock)?(?:\s+(?:one|slot|time|tour|option))?` +
    String.raw`(?:\s+(?:in the (?:morning|afternoon|evening)|this (?:morning|afternoon|evening)|(?:de|por|en) la (?:manana|tarde|noche)|tonight|(?:on |el )?(?:${TG_DAY_W})|morning|afternoon|evening|aprox\w*|approx\w*|or so|more or less))*` +
    String.raw`(?:\s*-?\s*ish)?(?:\s+(?:please|pls|por favor|works|would work|is fine|is good|works for us|is better|instead|then|if possible|si se puede))*$`,
);
// a clause about someone's schedule (not their health) with a clock time in it, right after a booking ("our flight lands
// at 1", "I work until 3"): the booking is kept and asked about (C3)
const TG_EV_CLOCK =
  /(?:^|\s)(?:at|by|around|about|until|till|til|before|after|a las|hasta las|antes de las|despues de las|como a las)\s+\d{1,2}\b|\b\d{1,2}:\d{2}\b|\b\d{1,2}\s*(?:[ap]\.?\s?m\b|o'?\s?clock)/;
const TG_EV_CLIN =
  /\b(?:fell|falls?|falling|fall(?:en)?|hit|hits|took|takes|taken|fevers?|feverish|temp|vomit\w*|threw up|throwing up|pain|hurts?|hurting|bleed\w*|meds|medication|pills?|se cay\w*|cayo|fiebre|dolor|tomo|pastillas?|medicina|sangr\w*|bp|blood pressure|sugar|glucose|oxygen|o2|floor|ground|breath\w*|unresponsive|chest|dizzy|confus\w*|seiz\w*|stroke|hospital|ambulance|911|er|doctor|nurse|presion|azucar|piso|suelo|respira\w*|desmay\w*)\b/;
const TG_DOW: Record<string, number> = {
  sunday: 0, domingo: 0, monday: 1, lunes: 1, tuesday: 2, tues: 2, martes: 2, wednesday: 3, wed: 3, miercoles: 3,
  thursday: 4, thurs: 4, jueves: 4, friday: 5, fri: 5, viernes: 5, saturday: 6, sabado: 6,
};
const TG_LATER =
  /\b(?:(?:hours?|hrs?|minutes?|mins?|horas?|minutos?) (?:after|afterwards|despues)|later|afterwards?|delay\w*|push(?:ed|ing)?(?: (?:it|that|the tour|me|us))? back|mov(?:e|ed|ing)(?: (?:it|that|the tour|me|us))? back|bump(?:ed|ing)?(?: (?:it|that|the tour|me|us))? back|mas tarde|un poco despues|retras\w*|aplaz\w*|atras\w*)\b/;
const TG_EARLIER =
  /\b(?:(?:hours?|hrs?|minutes?|mins?|horas?|minutos?) (?:before|beforehand|antes)|earlier|sooner|(?:mov|bump|pull|push)(?:e|ed|ing|s)?(?: (?:it|that|the tour|me|us))? (?:up|forward|ahead|in)|mas temprano|mas pronto|un poco antes|adelant\w*)\b/;
const TG_NOT_REL =
  /\b(?:the|el|la|los|las)\s+(?:(?:one\s+)?(?:later|earlier|sooner)|mas (?:tarde|temprano|pronto))\b|\b(?:later|earlier|sooner)\s+(?:one|slot|time|option)\b|\b(?:see|talk|text|chat|speak|catch|call|confirm|let you know|get back|check|decide|ask|tell)(?:\s+\w+){0,3}\s+later\b|\bsooner (?:or|rather)\b/g;
const TG_DUR =
  /\b(\d{1,3}|an?|one|two|three|half an?|ten|fifteen|twenty|thirty|forty[- ]five|forty|una|un|dos|tres|media|diez|quince|veinte|treinta|cuarenta y cinco)\s*(hours?|hrs?|h|minutes?|mins?|horas?|minutos?)(\s+(?:and a half|y media))?\b/;
const TG_ISH = /\b(?:ish|or so|more or less|mas o menos|approximately|aprox\w*|roughly)\b/;
const TG_DAY_OTHER =
  /\b(?:next week|this weekend|the weekend|weekend|another day|a different day|otro dia|la otra semana|la proxima semana|fin de semana)\b/;
const TG_CHANGE =
  /\b(?:instead|change|switch|swap|move|moved|push|pushed|make (?:it|that)|rather|other one|another|different|not that|wrong|meant|scratch|prefer|resched\w*|cambi\w*|mejor|otr[oa]|en vez|mover\w*|pasar\w*)\b/;
const TG_KEEP =
  /^(?:(?:ok|okay|no|nah|nope|actually|never ?mind|nvm)[\s,.;!]+)*(?:keep(?: it| that| the (?:same|time|tour|booking)| (?:it|that) as is| my (?:time|tour))?|no change|leave it(?: as is)?|it'?s fine as is|mantener(?:la|lo)?|mantenga(?:la|lo)?|dejarla|dejarlo|dejela|dejelo|(?:la |lo )?dejamos (?:asi|igual)|igual|sin cambio)(?:[\s,.;!]+(?:please|pls|thanks|thank you|por favor|gracias))*$/;
// Words beside a reference that keep it a plain pick or correction ("the 4pm works", "let's change it to 1", "la de las 4").
const TG_FILL = new Set([
  "the", "el", "la", "las", "los", "lo", "de", "del", "a", "at", "on", "in", "for", "to", "by", "one", "slot", "time",
  "tour", "option", "please", "pls", "plz", "works", "work", "is", "would", "be", "fine", "good", "great", "perfect",
  "ok", "okay", "sounds", "better", "best", "then", "that", "this", "it", "yes", "yeah", "yep", "sure", "si", "por",
  "favor", "me", "nos", "funciona", "sirve", "bien", "esta", "perfecto", "thanks", "thank", "you", "gracias", "let's",
  "lets", "let", "do", "book", "go", "with", "we'll", "take", "i'll", "how", "about", "other", "instead", "rather",
  "actually", "wait", "oops", "sorry", "make", "change", "switch", "swap", "move", "push", "put", "can", "could", "we",
  "i", "us", "meant", "mean", "said", "prefer", "just", "mejor", "otra", "otro", "cambiar", "cambia", "cambie",
  "cambiala", "cambiarla", "cambiarlo", "cambiemos", "cambiamos", "pasar", "pasarla", "pasarlo", "mover", "moverla",
  "moverlo", "quiero", "prefiero", "perdon", "digo", "quise", "decir", "en", "vez", "hmm", "um", "oh", "well", "nvm",
  "nevermind", "never", "mind", "that's", "it's", "i'd", "we'd", "over", "ahh", "ah", "scratch", "will", "we're",
  "i'm", "going", "rather", "like", "want", "would", "sounds", "o'clock", "oclock", "hora", "horario", "opcion",
  "number", "numero", "choice", "una", "uno", "dos", "tres", "one", "two", "three", "first", "second", "third", "1st",
  "2nd", "3rd", "primer", "primero", "primera", "segundo", "segunda", "tercer", "tercero", "tercera", "am", "pm",
  "today", "tomorrow", "hoy", "manana", "morning", "afternoon", "evening", "MORN", "AFT", "EVE", "monday", "tuesday",
  "wednesday", "thursday", "friday", "saturday", "sunday", "lunes", "martes", "miercoles", "jueves", "viernes",
  "sabado", "domingo", "tues", "thurs", "wed", "fri", "noon", "mediodia", "fine", "also", "too", "really", "still",
]);

interface TgScan {
  refs: number[];
  neg: number[];
  others: { clock: { h: number; m: number; ap: "am" | "pm" | null } | null; delta: number | null; dir: number }[];
  amb: boolean;
  change: boolean;
  tourish: boolean;
  near: number;
  /** an offered time named only by its day or part of day ("tomorrow", "thursday morning") */
  dayRef: boolean;
  /** the offered time nearest a time asked with a day or part of day ("3 tomorrow": the one tomorrow) */
  dayNear: number;
  /** a day named with a time that matches nothing offered that day, or a day with nothing offered ("Friday at 3") */
  dayMiss: boolean;
  /** any clock time asked with a day that has nothing offered */
  dayMissAny: boolean;
  /** a day named with a time at it ("Tuesday at 2", "mañana a las 2"): a new time asked */
  dayAt: boolean;
}

/** The message as tourPick reads it (folded, lower case, no emoji, no closing punctuation). */
function tgNorm(text: string): string {
  return tgTime(
    foldText(text).replace(TP_EMOJI, " ").replace(/[‘’ʼ`]/g, "'")
      .replace(/\s+/g, " ").trim().replace(/[\s.!?)]+$/, "").replace(/^[¡¿\s]+/, ""),
  );
}

/** Clock words as clock times: "~2" (about 2), "half past 1" (1:30), "quarter to 4" (3:45), "la 1 y media" (1:30),
 *  "mas o menos" (approx). */
function tgTime(s: string): string {
  const hm = (h: number, m: number) => `${h}:${String(m).padStart(2, "0")}`;
  return s.replace(/~\s*(?=\d)/g, " about ")
    .replace(/\bhalf (?:past|after) (\d{1,2})\b(?!:)/g, (_x, h) => hm(+h, 30))
    .replace(/\b(?:a )?quarter (?:past|after) (\d{1,2})\b(?!:)/g, (_x, h) => hm(+h, 15))
    .replace(/\b(?:a )?quarter (?:to|till|til|of) (\d{1,2})\b(?!:)/g, (_x, h) => (+h > 1 ? hm(+h - 1, 45) : _x))
    .replace(/\b(\d{1,2}) y media\b(?! horas?)/g, (_x, h) => hm(+h, 30))
    .replace(/\b(\d{1,2}) y cuarto\b(?! de horas?)/g, (_x, h) => hm(+h, 15))
    .replace(/\b(\d{1,2}) menos cuarto\b/g, (_x, h) => (+h > 1 ? hm(+h - 1, 45) : _x))
    .replace(/\bmas o menos\b/g, "aprox").replace(/\s+/g, " ").trim();
}

/** The clauses of a message: split at punctuation and at a joining word, and after a position at its head. */
function tgSegs(s: string): string[] {
  const h = s.match(TG_POS_HEAD);
  const head = h ? [h[0].trim()] : [];
  const body = h ? s.slice(h[0].length) : s;
  return [...head, ...body.split(TG_SPLIT)].map((x) => (x ?? "").trim())
    .filter((x) => x && !/^[\s,.;:!?—–-]*$/.test(x));
}

/** A clause about an event in someone's day: never a pick, a correction or a shift (T1, T4). */
function tgEvent(seg: string): boolean {
  if (TG_COMING.test(seg) && !/\b(?:fell|se cay\w*|hit|took|fever|fiebre|vomit\w*|bleed\w*|pain|dolor)\b/.test(seg)) {
    return false;
  }
  const third = TP_THIRD.test(seg) ||
    (TP_THIRD_IN.test(seg) && !TP_FIRST_PERSON.test(seg));
  return third || TG_EVENT.test(seg);
}

/** Which offered times a clock time names (local minutes on the day and day constraints). */
function tgHits(
  clock: TourClock[],
  h: number | null,
  mm: number,
  ap: string | null,
  day: number | null,
  dow: number | null,
  part: string | null,
): number[] {
  const hits: number[] = [];
  clock.forEach((c, i) => {
    if (day != null && c.day !== day) return;
    if (dow != null && c.dow !== dow) return;
    if (part === "am" && c.min >= 720) return;
    if (part === "pm" && (c.min < 720 || c.min >= 1020)) return;
    if (part === "eve" && c.min < 960) return;
    if (h != null) {
      const base = (h % 12) * 60 + mm;
      const ok = h > 12 ? c.min === h * 60 + mm : ap ? c.min === base + (ap === "pm" ? 720 : 0) : c.min === base || c.min === base + 720;
      if (!ok) return;
    }
    hits.push(i);
  });
  return hits;
}

/** What the clauses (not about an event) say about times: the offered times they name, the other times asked. */
function tgScan(segs: string[], n: number, clock: TourClock[] | null, booked: number | null): TgScan {
  const out: TgScan = {
    refs: [],
    neg: [],
    others: [],
    amb: false,
    change: false,
    tourish: false,
    near: -1,
    dayRef: false,
    dayNear: -1,
    dayMiss: false,
    dayMissAny: false,
    dayAt: false,
  };
  for (const seg0 of segs) {
    const seg = ` ${seg0.replace(TOUR_COUNT_ALL, " ").replace(TG_NOT_POS, " ")} `
      .replace(/\b(good morning|buenos dias|buenas tardes|buenas noches|good afternoon|good evening)\b/g, " ")
      .replace(/\b(?:i'?d|we'?d|i would|we would|would|i|we) (?:really )?like\b/g, " want ")
      .replace(/(\d)\s*([ap])\.?\s?m\b\.?/g, "$1$2m").replace(/(\d|[ap]m)\s*-?\s*ish\b/g, "$1 ish")
      .replace(/(\d)\s*o'?\s?clock\b/g, "$1 OCLK").replace(/\b(?:de|por|en) la manana\b/g, " MORN ")
      .replace(/#(?=\d)/g, "# ")
      .replace(/\b(?:de|por|en) la tarde\b/g, " AFT ").replace(/\b(?:de|por|en) la noche\b/g, " EVE ")
      .replace(/\s+/g, " ");
    const neg = /^\s*(?:no|not|nope|nah)\b/.test(seg) && !/^\s*(?:no|nope|nah)\s*$/.test(seg);
    let day: number | null = null;
    let dow: number | null = null;
    let part: string | null = null;
    let dayOther = false;
    for (const w of seg.split(/\s+/).filter(Boolean)) {
      if (w === "today" || w === "hoy" || w === "tonight") day = day === 1 ? -9 : 0;
      else if (/^(?:tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow|manana)$/.test(w)) day = day === 0 ? -9 : 1;
      else if (TG_DOW[w] != null) dow = dow != null && dow !== TG_DOW[w] ? -9 : TG_DOW[w];
      else if (w === "morning" || w === "MORN") part = "am";
      else if (w === "afternoon" || w === "AFT") part = "pm";
      else if (w === "evening" || w === "EVE" || w === "tonight") part = "eve";
    }
    if (/\bpasado manana\b/.test(seg)) day = 2;
    if (TG_DAY_OTHER.test(seg) || day === -9 || dow === -9) dayOther = true;
    const refs: number[] = [];
    let found = false;
    // positions and clock times
    for (const m of seg.matchAll(TG_CLOCK)) {
      const prep = m[1] ?? null;
      const h = +m[2];
      const mm = m[3] ? +m[3] : 0;
      const ap = m[4] ?? null;
      const after = seg.slice((m.index ?? 0) + m[0].length);
      if (new RegExp(String.raw`^\s*${TP_UNIT}\b`).test(after) || /^\s*(?:and a (?:half|quarter)|y (?:media|cuarto)|of\b|th\b|st\b|nd\b|rd\b)/.test(after)) continue;
      if (/^\s*(?:hours?|hrs?|h|minutes?|mins?|horas?|minutos?)\b/.test(after)) continue;
      if (h < 1 || h > 23 || mm > 59) continue;
      // "change it to 1", "could it be 2", "what about 3": a position; "push it to 2", "at 2", "2:30", "5": a clock time
      const lead0 = seg.slice(0, m.index ?? 0);
      // "option 2 this afternoon": a position named as one, with a part of day after it (never "option 2 o'clock")
      const posFirm = !prep && /(?:\b(?:option|opcion|number|numero|slot|choice)|#)\s*$/.test(lead0) &&
        !/^\s*OCLK\b/.test(after);
      // the clock times later in the clause, said as times ("at 9", "9am", "4:15")
      const dayArg = day != null && day >= 0 ? day : null;
      const dowArg = dow != null && dow >= 0 ? dow : null;
      const laterHits = !prep && clock && h <= n
        ? [...after.matchAll(TG_CLOCK)].filter((x) => !!(x[3] || x[4] || (x[1] && TG_PREP_CLOCK.has(x[1]))))
          .map((x) => tgHits(clock, +x[2], x[3] ? +x[3] : 0, x[4] ?? null, dayArg, dowArg, part))
        : [];
      // "3 tomorrow at 9", "2 today 4pm", "2 at 4 today": a position restated with its own offered time stays a position
      const restated = laterHits.some((hh) => hh.length === 1 && hh[0] === h - 1);
      const dayHour = (day != null || dow != null || part != null) && !restated &&
        !/(?:\b(?:option|opcion|number|numero|no|slot|choice|the|la|el|#)|#)\s*$/.test(lead0);
      const clock0 = !!(m[3] || ap || (prep && TG_PREP_CLOCK.has(prep)) || h > n || /^\s*ish\b/.test(after) ||
        (TG_HOUR_MARK.test(after) && !posFirm && !restated) || (prep === "about" && !/\b(?:how|what)\s*$/.test(lead0)) ||
        (!prep && /^\s*(?:aprox\w*|approx\w*)\b/.test(after)) ||
        (prep && /^(?:to|be|for|about)$/.test(prep) && /\bpush\w*\b/.test(seg)));
      // "3 tomorrow at 9:30", "2 at 4 tomorrow": a bare number before a day and a time of its own that nothing offered is
      // at: the later time is the one asked; the number is neither a pick nor an hour
      if (!clock0 && dayHour && laterHits.some((hh) => !hh.length)) {
        found = true;
        continue;
      }
      const isClock = clock0 || dayHour;
      found = true;
      if (TG_NOT_BEFORE.test(seg.slice(0, m.index ?? 0) + (m[0].match(/^\s*/)?.[0] ?? ""))) {
        // "1 not 2": the one turned down is set aside, by position or by its offered time
        const hits = isClock && clock ? tgHits(clock, h, mm, ap, null, null, null) : [h - 1];
        if (hits.length === 1) out.neg.push(hits[0]);
        continue;
      }
      if (!isClock) {
        refs.push(h - 1);
        continue;
      }
      if (!clock) {
        out.others.push({ clock: { h, m: mm, ap: h > 12 ? "pm" : (ap ?? (part === "am" ? "am" : part ? "pm" : null)) as "am" | "pm" | null }, delta: null, dir: 0 });
        continue;
      }
      const hits = tgHits(clock, h, mm, ap, day != null && day >= 0 ? day : null, dow != null && dow >= 0 ? dow : null, part);
      if (hits.length === 1) {
        refs.push(hits[0]);
        const lead = seg.slice(0, m.index ?? 0);
        const dir = prep === "after" || /\bdespues(?: de)?\s*$/.test(lead) ? 1 : prep === "before" || /\bantes(?: de)?\s*$/.test(lead) ? -1 : 0;
        const approx = !!prep && /^(?:around|about|like|tipo|como a las|hacia las)$/.test(prep) && !/\b(?:how|what)\s*$/.test(lead);
        // "1 at about 1": an approximate time that only restates the position already named in the clause
        const same = refs.indexOf(hits[0]) < refs.length - 1;
        if (dir || (approx && hits[0] !== booked && !same)) out.others.push({ clock: null, delta: null, dir });
      }
      else if (hits.length > 1) {
        // "see you at 4" with the 4:00 pm booked: the one booked
        if (booked != null && hits.includes(booked)) refs.push(booked);
        else out.amb = true;
      } else {
        out.others.push({ clock: { h, m: mm, ap: h > 12 ? "pm" : (ap ?? (part === "am" ? "am" : part ? "pm" : null)) as "am" | "pm" | null }, delta: null, dir: 0 });
        // the offered time nearest the one asked, for the team's note
        const want = [(h % 12) * 60 + mm + (ap === "pm" || h > 12 ? 720 : 0)];
        if (!ap && h <= 12) want.push(((h % 12) * 60 + mm + 720) % 1440);
        const pool = (day != null && day >= 0) || (dow != null && dow >= 0) || part != null
          ? tgHits(clock, null, 0, null, day != null && day >= 0 ? day : null, dow != null && dow >= 0 ? dow : null, part)
          : [];
        let bd = Infinity;
        clock.forEach((c, i) => {
          if (pool.length && !pool.includes(i)) return;
          const d = Math.min(...want.map((x) => Math.abs(x - c.min)));
          if (d < bd) {
            bd = d;
            out.near = i;
          }
        });
        if (pool.length) out.dayNear = out.near;
        // only a bare hour that could have been a position ("Tuesday at 2", "3 friday"): other clock times read as before
        const named = ((day != null && day >= 0) || (dow != null && dow >= 0)) && !m[3] && !ap && h <= n;
        if (named && !pool.length) out.dayMiss = true;
        // "3 tomorrow morning", "2 in the morning": an hour no tour is at (3 am); a new time asked, never echoed as 3 am
        if (!ap && !m[3] && part === "am" && h % 12 >= 1 && h % 12 <= 6) out.dayMiss = true;
        if (!pool.length && ((day != null && day >= 0) || (dow != null && dow >= 0))) out.dayMissAny = true;
        if (named && prep && /^(?:at|a las|las|a la|para las)$/.test(prep)) out.dayAt = true;
      }
    }
    for (const w of seg.split(/\s+/)) {
      if (TG_POS_WORD[w] != null && !TP_OCC.test(seg)) {
        refs.push(TG_POS_WORD[w]);
        found = true;
      }
    }
    if (!found && clock && (day != null || dow != null || part != null) && !dayOther) {
      const hits = tgHits(clock, null, 0, null, day != null && day >= 0 ? day : null, dow != null && dow >= 0 ? dow : null, part);
      if (hits.length === 1) {
        refs.push(hits[0]);
        out.dayRef = true;
      } else if (hits.length > 1) {
        if (booked != null && hits.includes(booked)) refs.push(booked);
        else out.amb = true;
      } else dayOther = true;
      found = true;
    } else if (found && clock && refs.length && (day != null || dow != null || part != null)) {
      // a position named with a day it is not on ("2 tomorrow") is another day asked
      for (const r of refs) {
        if (r < 0 || r >= n) continue;
        if (!tgHits([clock[r]], null, 0, null, day != null && day >= 0 ? day : null, dow != null && dow >= 0 ? dow : null, part).length) dayOther = true;
      }
    }
    // another time relative to the one named ("pushed back an hour", "a bit later", "1pm-ish")
    const rx = seg.replace(TG_NOT_REL, " ");
    const later = TG_LATER.test(rx);
    const earlier = TG_EARLIER.test(rx);
    const dm = rx.match(TG_DUR);
    if (later || earlier || TG_ISH.test(rx)) {
      let delta: number | null = null;
      if (dm && (later || earlier)) {
        const v = /^\d+$/.test(dm[1]) ? +dm[1] : TP_SHIFT_NUM[dm[1].replace("-", " ")] ?? TP_SHIFT_NUM[dm[1]] ?? NaN;
        const hour = /^h/.test(dm[2]);
        const mins = v * (hour ? 60 : 1) + (dm[3] ? (hour ? 30 : 0) : 0);
        if (mins > 0 && mins <= 720) delta = Math.round(mins);
      }
      out.others.push({ clock: null, delta, dir: later && !earlier ? 1 : earlier && !later ? -1 : 0 });
    }
    if (dayOther) out.others.push({ clock: null, delta: null, dir: 0 });
    for (const r of refs) {
      if (r < 0 || r >= n) {
        out.amb = true;
        continue;
      }
      if (neg) out.neg.push(r);
      else if (!out.refs.includes(r)) out.refs.push(r);
    }
    if (TG_CHANGE.test(seg)) out.change = true;
    if (found || later || earlier || dayOther || out.change) out.tourish = true;
  }
  out.refs = out.refs.filter((r) => !out.neg.includes(r));
  return out;
}

/** Every word is part of a plain pick or correction (TG_FILL) or names the offered time. */
function tgPure(segs: string[]): boolean {
  for (const seg of segs) {
    const x = seg.replace(TOUR_COUNT_ALL, " ").replace(TG_NOT_POS, " ").replace(/(\d)\s*([ap])\.?\s?m\b\.?/g, "$1$2m")
      .replace(/\b(?:de|por|en) la (?:manana|tarde|noche)\b/g, " ")
      .replace(/^(?:not|no|nope|nah)\s+(?:that|this|the)(?:\s+(?:one|time|slot))?$|^(?:esa|ese) no$|^no (?:esa|ese)$/, " ");
    for (const w of x.split(/[\s#]+/).filter(Boolean)) {
      if (TG_FILL.has(w) || /^\d{1,2}(?::\d{2})?(?:am|pm)?$/.test(w)) continue;
      if (TP_YES.test(w) || TP_POST_ONLY.test(w)) continue;
      return false;
    }
  }
  return true;
}

function tourGuard(
  text: string,
  ats: number[],
  two: [number, number] | null | undefined,
  r: TourPick | null,
  opts: TourPickOpts | null | undefined,
): TourPick | null {
  const n = ats.length;
  const s0 = tgNorm(text);
  if (!n || !s0 || s0.length > 160) return r;
  const booked = opts?.booked != null && opts.booked >= 0 && opts.booked < n ? opts.booked : null;
  const clock = opts?.clock && opts.clock.length === n ? opts.clock : null;
  const y0 = s0.match(TP_YES);
  const rest = r?.rest ?? (y0 ? s0.slice(y0[0].length).trim() : s0);
  let count: number | null = null;
  for (const c of s0.matchAll(TOUR_COUNT_ALL)) {
    const w = c[1] ?? c[2] ?? c[3];
    const k = /^\d+$/.test(w) ? +w : TP_WORDS[w] ?? null;
    if (k != null) count = (count ?? 0) + k + (c[3] != null ? 1 : 0);
  }
  // a cancel, a turn-down, a reschedule or a take-back is answered by its own path
  if (
    booked != null &&
    (CANCEL_TOUR.test(s0) || cancelBooked(s0) || RESCHEDULE_TOUR.test(s0) || tourTakeBack(s0) || REJECT_OFFER.test(s0))
  ) return r;
  if (booked != null && TG_KEEP.test(s0)) return { kind: "slot", index: booked, rest, count };
  // "si 2 she has a plan": the clinical shorthand, read whole (tourPick)
  if (/^si+\b/.test(s0) && TP_SI_CONTEXT.test(s0)) return r;
  // a question about a time ("what about the 4pm?") is never booked from: it is proposed, or asked about
  const asks = TP_ASK_HEAD.test(s0) ||
    (/\?\s*$/.test(String(text ?? "").trim()) &&
      /^(?:is|are|does|do|did|will|what|which|when|where|who|how|es|son|hay|que|cual|cuando|donde)\b/.test(s0));
  const segs = tgSegs(y0 ? s0.slice(y0[0].length).trim() || s0 : s0);
  // "the 1pm, is that in person?": a question about the time named, never booked from (proposed, as alone)
  const asksOf = /\?/.test(String(text ?? "")) &&
    segs.some((x) => /^(?:is|are|does|do|did|will|es|son|sera)\s+(?:that|it|this|esa|eso|ese|esta)\b/.test(x));
  // "wait, what about 3?" right after a booking: asked, never moved from (C3)
  const asksAbout = booked != null && segs.some((x) => TP_ASK_HEAD.test(x));
  const ev = segs.map(tgEvent);
  // a time alone beside an event is the event's time ("she fell. at 1"); "2nd time" beside it is how often it happened
  segs.forEach((x, i) => {
    if (!ev[i] && TG_TIME_ONLY.test(x) && (ev[i - 1] || ev[i + 1])) ev[i] = true;
    const occ = x.replace(TG_NOT_POS, " ").trim();
    if (!ev[i] && occ !== x.trim() && /^(?:(?:and|again|also|for|y|otra vez)\s*)*$/.test(occ) && segs.some((_y, j) => j !== i && ev[j])) {
      ev[i] = true;
    }
  });
  const tails = segs.map((x, i) => (ev[i] ? x.match(TG_EV_TAIL) : null))
    .filter((x): x is RegExpMatchArray => !!x && +x[1] >= 1 && +x[1] <= 23 && (!x[2] || +x[2] <= 59));
  const core = segs.filter((_x, i) => !ev[i]);
  const evText = segs.filter((_x, i) => ev[i]).join(", ");
  // only an event: triaged as if alone, never a pick (T1)
  const evClock = booked != null && segs.some((x, i) => ev[i] && TG_EV_CLOCK.test(x.replace(TOUR_COUNT_ALL, " "))) &&
    !TG_EV_CLIN.test(evText);
  if (!core.length) return evClock ? { kind: "unclear", rest, count, note: evText || undefined } : null;
  const rc = evText ? tourPickRaw(core.join(", "), ats, two, opts) : r;
  const A = tgScan(core, n, clock, booked);
  for (const t of tails) {
    const ap: "am" | "pm" | null = t[3] && /^[ap]/.test(t[3]) ? (t[3][0] === "a" ? "am" : "pm") : null;
    A.others.push({ clock: { h: +t[1], m: t[2] ? +t[2] : 0, ap: +t[1] > 12 ? "pm" : ap }, delta: null, dir: 0 });
    A.tourish = true;
  }
  // "3, no wait, 1": the last position named, when tourPick reads it so
  if (
    A.refs.length > 1 && rc?.kind === "slot" && A.refs[A.refs.length - 1] === rc.index && !A.amb &&
    TG_SELF_FIX.test(core.join(" "))
  ) A.refs = [rc.index];
  const note = [rc && "note" in rc ? rc.note : undefined, evText || undefined].filter(Boolean).join(", ") || undefined;
  const withNote = (p: TourPick): TourPick => (note ? { ...p, note } as TourPick : p);
  // "the second", "la de más tarde" after "1 or 3": of the two just named
  if (two && rc?.kind === "slot" && two.includes(rc.index) && A.others.every((o) => !o.clock && o.delta == null)) {
    return withNote({ ...rc, rest, count: rc.count ?? count });
  }
  // with no offered clock to read against (tests only), a clock time is read as tourPick reads it
  if (!clock && A.others.length && A.others.every((o) => o.clock) && !A.refs.length) return r;
  // a day or part of day alone, or asked ("tomorrow", "thursday morning?"), is never a pick (T1); a move to it is (C6)
  if (
    A.dayRef && !A.change && !TG_SELF_FIX.test(s0) && !/\b(?:on second thought|pensandolo bien|instead|rather|en vez|en lugar)\b/.test(s0) &&
    (/\?/.test(String(text ?? "")) || !/\b(?:one|ones|la|el|that|option|opcion|slot|time|horario)\b/.test(core.join(" ")))
  ) {
    return booked != null ? { kind: "unclear", rest, count, note: evText || undefined } : rc?.kind === "slot" ? null : rc;
  }
  // another time asked: a shift (T2), anchored to the time named, else the one booked, else the nearest one offered
  if (A.others.length) {
    // a day and a whole hour at it that was not offered ("Tuesday at 2", "mañana a las 2"; "tomorrow at 9:30" is a
    // shift of the 9:00), or a day with nothing offered
    // ("how about Friday at 3?"): a new time asked, checked against real availability and proposed first (SPEC 3.8),
    // never moved onto another day; with a tour booked it is kept and the person asked
    if (((A.dayAt && rc?.kind !== "shift") || A.dayMiss) && !A.refs.length) {
      if (booked == null) return null;
      if (A.dayMiss) return { kind: "unclear", rest, count, note: evText || undefined };
    }
    // with a tour booked, a time on a day with nothing offered ("what about thursday at 10?") is never moved onto the
    // booked day: kept, and the person asked
    if (A.dayMissAny && booked != null && !A.refs.length) return { kind: "unclear", rest, count, note: evText || undefined };
    const anchor = (A.refs.length === 1 ? A.refs[0] : null) ??
      (rc?.kind === "shift" ? rc.index : null) ??
      (rc?.kind === "pair" ? rc.pair[0] : null) ??
      (opts?.yes != null && opts.yes >= 0 && opts.yes < n ? opts.yes : null) ??
      (A.dayNear >= 0 ? A.dayNear : null) ??
      booked ??
      (A.near >= 0 && (A.refs.length || core.every((x) => TG_BARE_TIME.test(x))) ? A.near : null);
    if (anchor == null || A.refs.length > 1) return booked != null ? { kind: "unclear", rest, count, note: evText || undefined } : null;
    const o = rc?.kind === "shift" && rc.index === anchor ? rc : { ...A.others.find((x) => x.clock) ?? A.others[0] };
    return {
      kind: "shift",
      index: anchor,
      rest,
      count,
      delta: o.delta ?? null,
      dir: o.dir ?? 0,
      clock: o.clock ?? null,
      ...(evText ? { note: evText } : {}),
    };
  }
  // two different times named: not one pick
  if (A.refs.length > 1 && (!(rc?.kind === "pair") || booked != null)) {
    return booked != null ? { kind: "unclear", rest, count, note: evText || undefined } : null;
  }
  if (rc) {
    if (rc.kind === "slot") {
      if (asksAbout && rc.index !== booked) return { kind: "unclear", rest, count, note: evText || undefined };
      if (A.refs.length === 1 && A.refs[0] !== rc.index) {
        return booked != null ? { kind: "unclear", rest, count, note: evText || undefined } : null;
      }
      return withNote({ ...rc, rest, count: rc.count ?? count });
    }
    // an offered time named exactly ("the 4pm", "tomorrow 9am works", "la de las 4"): a pick (T1, C5)
    if (rc.kind === "time") {
      if (asks || asksOf) return booked != null ? { kind: "unclear", rest, count, note: evText || undefined } : rc;
      if (rc.index != null && (A.refs.length === 0 || (A.refs.length === 1 && A.refs[0] === rc.index))) {
        return withNote({ kind: "slot", index: rc.index, rest, count: rc.count ?? count });
      }
      if (A.refs.length === 1 && !A.amb && tgPure(core)) return withNote({ kind: "slot", index: A.refs[0], rest, count: rc.count ?? count });
      return rc;
    }
    if (rc.kind === "shift") return note ? { ...rc, note } : rc;
    return withNote({ ...rc, rest } as TourPick);
  }
  // nothing tourPick knows, but one offered time named plainly: a pick or a correction (C3, C5, C6)
  if (A.refs.length === 1 && !A.amb && !asks && !asksOf && !asksAbout && tgPure(core)) {
    return withNote({ kind: "slot", index: A.refs[0], rest, count });
  }
  // right after a booking, a reply about the tour time that is not one plain correction: kept, and asked (C3)
  if (booked != null && (A.tourish || evClock) && !(A.refs.length === 1 && A.refs[0] === booked && !A.change)) {
    return { kind: "unclear", rest, count, note: evText || undefined };
  }
  return null;
}

/** What a reply to an offer of tour times picks (tourPickRaw), read fail-safe (tourGuard). */
export function tourPick(
  text: string,
  ats: number[],
  two?: [number, number] | null,
  opts?: TourPickOpts | null,
): TourPick | null {
  const r = tourPickRaw(text, ats, two, opts);
  return opts?.nosplit ? r : tourGuard(text, ats, two, r, opts);
}

// Reply detection (outside the SAFETY-LEXICON block). A bare CANCEL stays a carrier opt-out keyword.
// The prospect's own tour only: "cancel her podiatrist appointment" or "she can't make her doctor's visit" is not it.
export const CANCEL_TOUR =
  /\b(cancel|call off)\b[^.!?]{0,20}\b(?<!\b(doctor'?s?|dentist'?s?|podiatrist'?s?|physician'?s?|eye|hair|nail|lab|clinic|therapy|medical|dental|hospital|specialist|her|his|their)\s)(tour|visit|assessment)\b|\b(cancel|call off)\s+((my|our|the|this|that)\s+)?appointment\b|\b(i|we|i'm|we're|i am|we are)\s+(really\s+|just\s+)?(can'?t|cannot|won'?t be able to|unable to|not able to)\s+(make|come|attend)\b(?![^.!?]{0,40}\b(doctor|dentist|podiatrist|physician|clinic|hospital|appointment with|class|meeting|church|work)\b)|\bcancelar\b[^.!?]{0,20}\b(visita|recorrido)\b|\bcancelar\s+((mi|la|nuestra|esta)\s+)?cita\b(?!\s+(con|del?|de la|en)\s+(el |la |su )?(doctor|dr|m[eé]dic|dentista|pod[oó]log|cl[ií]nica|hospital|terapi|laboratorio|especialista|oculista|cardi[oó]log))|\bno (podr[eé]|puedo|podemos|podremos) (ir|venir|llegar)\b/i;
/**
 * With a tour booked, the tour itself turned down in words of its own ("cancel please", "actually we need to cancel",
 * "please cancel it", "tenemos que cancelar"): the tour is cancelled (T3). What follows ("..., mom fell") is a clause
 * answered as if alone. A bare CANCEL is the carrier's opt-out keyword, never this. Same as cancelBooked() in
 * concierge.js. null: not a cancel.
 */
const CANCEL_BOOKED =
  /^(?!cancel(?:ar)?$)(?:(?:actually|sorry|so sorry|oh|ok|okay|um+|uh+|well|hmm+|so|hi|hey|unfortunately|wait|oops|i'?m sorry|we'?re sorry|perdon|disculpe|lo siento|bueno|oiga)[\s,.;!]+)*(?:(?:i|we) (?:need|have|want|got) to |(?:i|we)'?d (?:like|have) to |(?:i|we) (?:will|'ll|must|should) (?:have to )?|(?:i|we) gotta |(?:please|pls|plz) |let'?s |can (?:we|i|you) (?:please )?|could (?:we|you) (?:please )?|(?:tengo|tenemos|necesito|necesitamos|quiero|queremos) que |(?:quiero|queremos|necesito|necesitamos) |(?:por favor|favor de) )?(?:cancel(?:led)?(?: (?:it|that|this|the (?:tour|visit|booking|appointment|one)|(?:my|our) (?:tour|visit|booking|appointment)))?|cancel(?:ar|ela|elo|enla|enlo|e)(?: (?:la|mi|nuestra) (?:cita|visita))?)(?:[\s,.;!]+(?:please|pls|plz|sorry|thanks|thank you|for now|altogether|por favor|gracias|lo siento))*(?=$|\s*[,.;!—–-]+\s*\S|\s+(?:because|since|as|mom|dad|she|he|my|our|porque|mi|mama|papa|ella|el)\b)/;
export function cancelBooked(text: string): { clause: string | null } | null {
  const s = foldText(text).replace(/[‘’ʼ`]/g, "'").replace(/\s+/g, " ").trim()
    .replace(/[\s.!?]+$/, "");
  const m = s.match(CANCEL_BOOKED);
  if (!m) return null;
  const clause = s.slice(m[0].length).replace(/^[\s,.;!—–-]+/, "").trim();
  return { clause: clause || null };
}
export const RESCHEDULE_TOUR =
  /\breschedul\w*|\bchange (the|my|our) (time|tour|visit|day)\b|\b(different|another) (time|day)\b|\bmove (it|the tour|the visit|my tour)\b|^\s*change\s*[.!]?\s*$|\bcambiar (la |el )?(hora|d[ií]a|visita|cita)\b|^\s*cambiar\s*[.!]?\s*$|\breprogramar\b/i;
/**
 * A request to move a booked tour (RESCHEDULE_TOUR) and what else the message says ("can we move it? mom has a fever",
 * "need to reschedule, mom took her pills twice"): the other clauses, answered exactly as if they came alone (T4); null
 * when the message is only the request (with a greeting or a thank-you). Same as rescheduleSplit() in concierge.js.
 */
const RS_SPLIT = /\s*[?.!;,]+\s*|\s+(?:because|since|cause|cuz|porque|ya que)\s+/;
const RS_FILL =
  /^(?:please|pls|plz|thanks|thank you|thx|ty|sorry|so sorry|hi|hello|hey|ok|okay|por favor|gracias|perdon|disculpe|hola|lo siento|if possible|if (?:that'?s|that is) (?:ok|okay|possible)|si se puede|si es posible)$/;
export function rescheduleSplit(text: string): string | null {
  const s = foldText(text).replace(/[‘’ʼ`]/g, "'").replace(/\s+/g, " ").trim();
  const parts = s.split(RS_SPLIT).map((x) => x.trim()).filter(Boolean);
  const rest = parts.filter((x) => !RESCHEDULE_TOUR.test(x) && !RS_FILL.test(x));
  return rest.length && rest.length < parts.length ? rest.join(", ") : null;
}

// Spanish labels: "el martes 10:00 a. m." but "hoy 4:00 p. m."; never "a. m.." at the end of a sentence (as concierge.js).
const elLabel = (l: string) => (/^(hoy|mañana)\b/.test(l) ? l : "el " + l);
const delLabel = (
  l: string,
) => (/^(hoy|mañana)\b/.test(l) ? "de " + l : "del " + l);
export const esDots = (x: string) => x.replace(/ ([ap])\. m\.\./g, " $1. m.");
/** "today 4:00 pm" -> "today at 4:00 pm", "Mon Dec 21, 3:00 pm" -> "Mon Dec 21 at 3:00 pm" (as concierge.js). */
export const atLabel = (l: string) =>
  l.replace(/,? (\d{1,2}:\d{2} [ap]m)$/, " at $1");
/** "hoy 4:00 p. m." -> "hoy a las 4:00 p. m.", "mañana 1:00 p. m." -> "mañana a la 1:00 p. m." (as concierge.js). */
export const esAtLabel = (l: string) =>
  l.replace(
    /,? ((\d{1,2}):\d{2} [ap]\. m\.)$/,
    (_m, t: string, h: string) => (h === "1" ? " a la " : " a las ") + t,
  );

/** Line texts (SPEC 3.8). Spanish labels take their article here, so callers pass the bare label. */
export const tourText = {
  offer: (o: { noun: string; see: string; list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `El mejor siguiente paso es una ${o.noun}. Tengo ${o.list}. ¿Cuál le funciona?`,
      )
      : `The best next step is a ${o.noun} so you can ${o.see}. I have ${o.list}. Which works?`,
  booked: (o: { label: string; host: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Listo, quedó reservado para ${
          elLabel(o.label)
        } con ${o.host}. Le enviaré un recordatorio el día anterior.`,
      )
      : `You're booked for ${o.label} with ${o.host}. I'll text a reminder the day before. Is there anything you'd like the team to know before then?`,
  notOpen: (o: { list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Ese horario no está disponible. Tengo ${o.list}. ¿Cuál le funciona?`,
      )
      : `That time isn't open. I have ${o.list}. Which works?`,
  /** Open times that fit what the prospect asked for ("mornings next week"), or the nearest when none fit. */
  prefOffer: (o: { list: string; lang: string; miss: boolean }) =>
    isEs(o.lang)
      ? esDots(
        `${
          o.miss
            ? "No tengo un horario disponible que coincida con lo que me dijo. "
            : ""
        }Tengo ${o.list}. ¿Cuál le funciona?`,
      )
      : `${
        o.miss ? "I don't have an open time that matches what you said. " : ""
      }I have ${o.list}. Which works?`,
  /** The offer again, as the question after a reply that picked nothing ("2 people", "ok"). */
  whichTime: (o: { list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `¿Cuál horario le funciona: ${o.list}? También puede decirme otro día u hora.`,
      )
      : `Which time works for you: ${o.list}? You can also tell me another day or time.`,
  /** "1 or 2": which of the two (each label with its number in the offer). */
  whichOne: (o: { a: string; b: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(`¿Cuál prefiere: ${o.a} o ${o.b}?`)
      : `Which one would you like: ${o.a} or ${o.b}?`,
  /** "either 1 or 2 is fine", "whichever": said before the booking text, so the person knows which one was taken. */
  tookFirst: (o: { lang: string }) =>
    isEs(o.lang)
      ? "Como cualquiera le funciona, tomé el primero."
      : "Since either works, I took the first one.",
  /** A pick with more after it ("sí 2, mi mamá se cayó ayer"): said after the booking text. */
  noted: (o: { lang: string }) =>
    isEs(o.lang)
      ? "Anoté su comentario para el equipo."
      : "I've added your note for the team.",
  /** A head-count is not a time ("2 people", "somos 2"). */
  partyOf: (o: { count: number; lang: string }) =>
    isEs(o.lang)
      ? `Entendido, ${o.count} ${o.count === 1 ? "persona" : "personas"}.`
      : `Got it, ${o.count === 1 ? "just you" : `${o.count} of you`}.`,
  nothingOpen: (o: { days: number; sales: string; lang: string }) =>
    isEs(o.lang)
      ? `No veo horarios disponibles en los próximos ${o.days} días, así que le pedí a nuestro equipo que le llame para encontrar uno.`
      : `I don't see an open time in the next ${o.days} days, so I've asked our ${o.sales} to call you to find one.`,
  /** A booking taken back with no time named (tourTakeBack): still booked, other times offered. */
  takeBackOffer: (o: { noun: string; label: string; list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Su cita sigue reservada para ${
          esAtLabel(o.label)
        }. Si prefiere otro horario, tengo ${o.list}. ¿Cuál le funciona?`,
      )
      : `Your ${o.noun} is still booked for ${
        atLabel(o.label)
      }. If you'd like another time, I have ${o.list}. Which works?`,
  /** "none of those work": other open times (otherTimes() in concierge.js). */
  otherTimes: (o: { list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(`Con gusto. También tengo ${o.list}. ¿Alguno le funciona?`)
      : `No problem. I also have ${o.list}. Do any of those work?`,
  /** "none of those work, mornings only": the one offered time that fits. */
  onlyLike: (o: { label: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(`El único horario que tengo así es ${elLabel(o.label)}. ¿Le funciona?`)
      : `The only time I have like that is ${o.label}. Would that work?`,
  /** "none of those work" and no other open time: the team calls. */
  noOtherTime: (o: { sales: string; lang: string }) =>
    isEs(o.lang)
      ? "No tengo otro horario disponible así, así que le pedí a nuestro equipo que le llame para encontrar uno que le funcione."
      : `I don't have another open time like that, so I've asked our ${o.sales} to call you to find one that works.`,
  rescheduleOffer: (o: { list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(`Con gusto. Tengo ${o.list}. ¿Cuál le funciona?`)
      : `No problem. I have ${o.list}. Which works?`,
  rescheduled: (o: { noun: string; label: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Listo, su cita quedó para ${
          elLabel(o.label)
        }. Le enviaré un recordatorio el día anterior.`,
      )
      : `Done — your ${o.noun} is moved to ${o.label}. I'll text a reminder the day before.`,
  cancelled: (o: { noun: string; label: string; list: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Cancelé su cita ${
          delLabel(o.label)
        }. Si desea otro horario, tengo ${o.list}.`,
      )
      : `I've cancelled your ${o.noun} for ${
        atLabel(o.label)
      }. If you'd like a new time, I have ${o.list}.`,
  /** Beside a 9-1-1 or allegation reply (which keeps no offer): no times now, the team follows up (T3, T4). */
  laterTime: (o: { noun: string; lang: string }) =>
    isEs(o.lang)
      ? "Nuestro equipo le contactará para buscar otro horario para su cita."
      : `Our team will reach out about another time for your ${o.noun}.`,
  /** Cancelled, and no open time to offer. */
  cancelledOnly: (o: { noun: string; label: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(`Cancelé su cita ${delLabel(o.label)}.`)
      : `I've cancelled your ${o.noun} for ${atLabel(o.label)}.`,
  confirmation: (
    o: {
      noun: string;
      facility: string;
      label: string;
      ics: string;
      lang: string;
    },
  ) =>
    isEs(o.lang)
      ? esDots(
        `Confirmado: su cita en ${o.facility} ${
          elLabel(o.label)
        }. Agréguela a su calendario: ${o.ics} Responda CAMBIAR para otro horario o CANCELAR VISITA para cancelar.`,
      )
      : `Confirmed: your ${o.noun} at ${o.facility} on ${o.label}. Add it to your calendar: ${o.ics} Reply CHANGE for a new time or CANCEL TOUR to cancel.`,
  reminder: (
    o: { noun: string; facility: string; time: string; lang: string },
  ) =>
    isEs(o.lang)
      ? esDots(
        `Recordatorio de ${o.facility}: su cita es mañana a las ${o.time}. Responda CAMBIAR para otro horario o CANCELAR VISITA para cancelar. Responda STOP para no recibir más mensajes.`,
      )
      : `Reminder from ${o.facility}: your ${o.noun} is tomorrow at ${o.time}. Reply CHANGE for a new time or CANCEL TOUR to cancel. Reply STOP to opt out.`,
  /** One time proposed before booking ("Shall I book it?"): a time asked for in words is never booked from one message;
   *  a yes books it (tourPick's `yes`). */
  proposeOne: (o: { label: string; host: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Tengo libre ${
          elLabel(o.label)
        } con ${o.host}. ¿Se lo reservo? También puede decirme otro día u hora.`,
      )
      : `${
        o.label.charAt(0).toUpperCase() + o.label.slice(1)
      } with ${o.host} is open. Shall I book it? You can also tell me another day or time.`,
  /** A correction that names the time already booked. */
  stillBooked: (o: { label: string; host: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `Su cita sigue reservada para ${elLabel(o.label)} con ${o.host}.`,
      )
      : `You're still booked for ${o.label} with ${o.host}.`,
  /** A correction to a time that is no longer open: the time taken back is cancelled, never kept. */
  correctionGone: (
    o: { noun: string; label: string; old: string; list: string; lang: string },
  ) =>
    isEs(o.lang)
      ? esDots(
        `Lo siento, ${esAtLabel(o.label)} ya no está disponible, así que cancelé su cita ${
          delLabel(o.old)
        }.${o.list ? ` Tengo ${o.list}. ¿Cuál le funciona?` : ""}`,
      )
      : `Sorry, ${atLabel(o.label)} is no longer open, so I've cancelled your ${o.noun} for ${
        atLabel(o.old)
      }.${o.list ? ` I have ${o.list}. Which works?` : ""}`,
  /** A pick with another time asked for ("2 but an hour later"): nothing booked (or the booked time kept), the team
   *  checks the time asked. `asked`: its label, or null for "a bit later / earlier" than `slot`. */
  shiftAsk: (
    o: {
      asked: string | null;
      slot: string;
      dir: number;
      noun: string;
      kept: string | null;
      lang: string;
    },
  ) =>
    isEs(o.lang)
      ? esDots(
        `${
          o.asked
            ? `Le preguntaré al equipo si puede ser ${esAtLabel(o.asked)}`
            : o.dir === 0
            ? `Le preguntaré al equipo por el horario que pidió en lugar de ${esAtLabel(o.slot)}`
            : `Le preguntaré al equipo por un horario un poco más ${
              o.dir > 0 ? "tarde" : "temprano"
            } que ${esAtLabel(o.slot)}`
        } y le escribo. ${
          o.kept
            ? `Mientras tanto, su cita sigue reservada para ${esAtLabel(o.kept)}.`
            : "Todavía no hay nada reservado; si le funciona uno de los horarios que le ofrecí, responda con su número."
        }`,
      )
      : `${
        o.asked
          ? `I'll ask the team whether ${atLabel(o.asked)} works`
          : o.dir === 0
          ? `I'll ask the team about the time you asked for instead of ${atLabel(o.slot)}`
          : `I'll ask the team about a time a little ${
            o.dir > 0 ? "later" : "earlier"
          } than ${atLabel(o.slot)}`
      } and text you back. ${
        o.kept
          ? `Your ${o.noun} stays booked for ${atLabel(o.kept)} until then.`
          : "Nothing is booked yet; if one of the times I offered works instead, just reply with its number."
      }`,
  /** Right after a booking, a reply about the tour time that is not one plain correction (tourGuard's "unclear", C3): the
   *  booking is kept and never confirmed again; the line asks. `nums`: "1, 2 or 3"; `list`: the offered times. */
  changeAsk: (o: { nums: string; list: string; kept: string; noun: string; lang: string }) =>
    isEs(o.lang)
      ? esDots(
        `¿Quiere cambiar su cita? Responda ${o.nums} (${o.list}), o "mantener" para quedarse con ${esAtLabel(o.kept)}.`,
      )
      : `Want to change your ${o.noun}? Reply ${o.nums} (${o.list}), or "keep" for ${atLabel(o.kept)}.`,
  /** The staff note for a reply about the tour time that was asked about (changeAsk). */
  changeNote: (o: { kept: string; text: string }) =>
    `Asked about the tour time right after booking (still booked for ${o.kept}): "${
      o.text.replace(/\s+/g, " ").trim().slice(0, 160)
    }"`,
  /** The staff note for a shifted time (lead next step / note), with absolute dates (tourDateLabel). */
  shiftNote: (
    o: { asked: string | null; slot: string; dir: number; text: string },
  ) =>
    `${
      o.asked
        ? `Asked for a tour at ${o.asked} instead of the offered ${o.slot}`
        : o.dir === 0
        ? `Asked for another tour time than the offered ${o.slot}`
        : `Asked for a tour a little ${
          o.dir > 0 ? "later" : "earlier"
        } than the offered ${o.slot}`
    }: "${o.text.replace(/\s+/g, " ").trim().slice(0, 160)}"`,
  /** The staff note when someone opts out with a tour still booked (lead next_step, tour notes, the alert); the same
   *  words as the demo's lead note (optedOutNote() in concierge.js). `by`: optOutBy(). */
  optedOutNote: (o: { by: string; date: string }) =>
    `Opted out by ${o.by} with a tour still booked on ${o.date}; call to confirm.`,
};

/**
 * When the day-before reminder goes out (SPEC 3.8): tour.at - 24 h; inside the recipient's quiet hours it moves to
 * the next 09:00 local if that is still >= 2 h before the tour, else no reminder. `quiet(ms)` says whether an instant
 * is inside the recipient's quiet hours.
 */
export function reminderTime(
  tourAt: number,
  tz: string,
  quiet: (ms: number) => boolean,
): number | null {
  const due = tourAt - 24 * 3600000;
  if (!quiet(due)) return due;
  let next = localAt(due, "09:00", tz);
  if (next <= due) next = localAt(localNextDay(due, tz), "09:00", tz);
  return next <= tourAt - 2 * 3600000 ? next : null;
}

/** "Patricia D." from a lead's name (first name + last initial, nothing else). */
export function firstAndInitial(name: string | null | undefined): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Guest";
  return parts.length > 1
    ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
    : parts[0];
}
