// Records requests (SPEC 3.6) and the date labels the line uses (SPEC 3.10). Same arithmetic as concierge.js
// (addExcludedHours, addBusinessHours, recordsClock, fmtWhen) and SQL public.records_clock, here in the facility's
// time zone (Intl only for the zone conversion; the words are hand-rolled so every implementation prints the same).
import { DAY_KEYS, zonedParts, zonedToUtc } from "./time.ts";
import { ub } from "./safety.ts";
import type { CareType, FacilitySettings } from "./types.ts";

/** US federal holidays (observed dates): the default holiday list of every building. */
export const US_HOLIDAYS: readonly string[] = Object.freeze([
  "2026-01-01",
  "2026-01-19",
  "2026-02-16",
  "2026-05-25",
  "2026-06-19",
  "2026-07-03",
  "2026-09-07",
  "2026-10-12",
  "2026-11-11",
  "2026-11-26",
  "2026-12-25",
  "2027-01-01",
  "2027-01-18",
  "2027-02-15",
  "2027-05-31",
  "2027-06-18",
  "2027-07-05",
  "2027-09-06",
  "2027-10-11",
  "2027-11-11",
  "2027-11-25",
  "2027-12-24",
  "2027-12-31",
]);

export function holidaysOf(
  settings?: Pick<FacilitySettings, "holidays"> | null,
): readonly string[] {
  const h = settings?.holidays;
  return Array.isArray(h) ? h : US_HOLIDAYS;
}

// ---------------------------------------------------------------------------------------------- local time
const pad = (n: number) => String(n).padStart(2, "0");
const lp = (ms: number, tz: string) => zonedParts(new Date(ms), tz);
const subMinute = (ms: number) => ((ms % 60000) + 60000) % 60000;

/** Local "YYYY-MM-DD" of an instant. */
export function localYmd(ms: number, tz: string): string {
  const z = lp(ms, tz);
  return `${z.year}-${pad(z.month)}-${pad(z.day)}`;
}
/** Local weekday, 0 = Sunday. */
export function localDow(ms: number, tz: string): number {
  return DAY_KEYS.indexOf(lp(ms, tz).weekday);
}
export function localDayStart(ms: number, tz: string): number {
  const z = lp(ms, tz);
  return zonedToUtc(z.year, z.month, z.day, 0, 0, tz).getTime();
}
export function localNextDay(ms: number, tz: string): number {
  const z = lp(ms, tz);
  return zonedToUtc(z.year, z.month, z.day + 1, 0, 0, tz).getTime();
}
/** The instant of local "HH:MM" on the local day of dayMs. */
export function localAt(dayMs: number, hhmm: string, tz: string): number {
  const z = lp(dayMs, tz);
  const [h, m] = String(hhmm).split(":").map(Number);
  return zonedToUtc(z.year, z.month, z.day, h || 0, m || 0, tz).getTime();
}
/** Same local wall time `hours` later (calendar days keep the wall time across DST). */
export function addCalendarHours(
  start: number,
  hours: number,
  tz: string,
): number {
  const z = lp(start, tz);
  return zonedToUtc(z.year, z.month, z.day, z.hour + hours, z.minute, tz)
    .getTime() + subMinute(start);
}
/** Whole local days from a to b (0 = same local day). */
export function localDayDiff(a: number, b: number, tz: string): number {
  const ya = lp(a, tz);
  const yb = lp(b, tz);
  return Math.round(
    (Date.UTC(yb.year, yb.month - 1, yb.day) -
      Date.UTC(ya.year, ya.month - 1, ya.day)) / 86400000,
  );
}

// ---------------------------------------------------------------------------------------------- labels (3.10)
export const DAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DAY_ES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
export const DAY_ES_FULL = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
export const MON_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export const MON_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];
export const isEs = (lang?: string | null) =>
  /^(es|spanish|español)/i.test(String(lang ?? ""));

/** "3:00 pm" / "3:00 p. m." in local time. */
export function hm(ms: number, tz: string, es: boolean): string {
  const z = lp(ms, tz);
  return `${((z.hour + 11) % 12) + 1}:${pad(z.minute)} ${
    z.hour < 12 ? (es ? "a. m." : "am") : (es ? "p. m." : "pm")
  }`;
}
/** "Mon, Dec 14, 3:00 pm" / "lun 14 dic, 3:00 p. m." */
export function fmtWhen(d: Date | number, lang: string, tz: string): string {
  const ms = typeof d === "number" ? d : d.getTime();
  const z = lp(ms, tz);
  const dow = DAY_KEYS.indexOf(z.weekday);
  return isEs(lang)
    ? `${DAY_ES[dow]} ${z.day} ${MON_ES[z.month - 1]}, ${hm(ms, tz, true)}`
    : `${DAY_EN[dow]}, ${MON_EN[z.month - 1]} ${z.day}, ${hm(ms, tz, false)}`;
}

// ---------------------------------------------------------------------------------------------- clocks
const excludedDay = (ms: number, tz: string, holidays: readonly string[]) => {
  const d = localDow(ms, tz);
  return d === 0 || d === 6 || holidays.includes(localYmd(ms, tz));
};

/** Walk forward in local time; Saturdays, Sundays and holidays do not count. */
export function addExcludedHours(
  start: number,
  hours: number,
  tz: string,
  holidays: readonly string[] = US_HOLIDAYS,
): number {
  let t = start;
  let left = hours * 3600000;
  for (let guard = 0; guard < 4000; guard++) {
    const nd = localNextDay(t, tz);
    if (excludedDay(t, tz, holidays)) {
      t = nd;
      continue;
    }
    if (left <= nd - t) return t + left;
    left -= nd - t;
    t = nd;
  }
  return t;
}

export interface OfficeHours {
  days?: number[];
  start?: string;
  end?: string;
}
export const RECORDS_OFFICE: Required<OfficeHours> = Object.freeze({
  days: [1, 2, 3, 4, 5],
  start: "08:00",
  end: "17:00",
}) as Required<OfficeHours>;

/** Count only time inside office hours on office days that are not holidays (default Mon-Fri 08:00-17:00). */
export function addBusinessHours(
  start: number,
  hours: number,
  tz: string,
  office: OfficeHours = RECORDS_OFFICE,
  holidays: readonly string[] = US_HOLIDAYS,
): number {
  const days = Array.isArray(office.days) && office.days.length
    ? office.days
    : RECORDS_OFFICE.days;
  let t = start;
  let left = hours * 3600000;
  for (let guard = 0; guard < 4000; guard++) {
    const ds = localDayStart(t, tz);
    if (!days.includes(localDow(t, tz)) || holidays.includes(localYmd(t, tz))) {
      t = localNextDay(ds, tz);
      continue;
    }
    const open = localAt(ds, office.start || RECORDS_OFFICE.start, tz);
    const close = localAt(ds, office.end || RECORDS_OFFICE.end, tz);
    if (t < open) t = open;
    if (t >= close) {
      t = localNextDay(ds, tz);
      continue;
    }
    if (left <= close - t) return t + left;
    left -= close - t;
    t = localNextDay(ds, tz);
  }
  return t;
}

export interface RecordsClock {
  rule:
    | "cfr483_10g2"
    | "cfr484_110e"
    | "hipaa_164_524"
    | "state_custom"
    | "state_default";
  cite: string;
  label: string;
  labelEs: string;
  basis: "excluded" | "calendar";
  dueAt: number;
  copiesAt: number;
  callbackAt: number;
}

const SNF_LABEL =
  "Federal nursing-home rule: access within 24 hours (excluding weekends and holidays); copies within 2 working days.";
const SNF_LABEL_ES =
  "Norma federal para hogares de ancianos: acceso en 24 horas (sin contar fines de semana ni feriados); copias en 2 días hábiles.";

/** The regulatory clock for a records request received at `received` (SPEC 3.6). */
export function recordsClock(
  care: CareType,
  received: number | Date,
  settings: FacilitySettings | null | undefined,
  tz: string,
): RecordsClock {
  const s = settings ?? {};
  const at = typeof received === "number" ? received : received.getTime();
  const hs = holidaysOf(s);
  const office: OfficeHours = s.records?.office_hours ?? RECORDS_OFFICE;
  const certified = s.compliance?.certified_snf !== false;
  let c: Omit<RecordsClock, "callbackAt">;
  if (care === "snf" || (care === "ccrc" && certified)) {
    c = {
      rule: "cfr483_10g2",
      cite: "42 CFR 483.10(g)(2)",
      basis: "excluded",
      label: SNF_LABEL + (care === "ccrc" ? " (health center)" : ""),
      labelEs: SNF_LABEL_ES + (care === "ccrc" ? " (centro de salud)" : ""),
      dueAt: addExcludedHours(at, 24, tz, hs),
      copiesAt: addExcludedHours(at, 48, tz, hs),
    };
  } else if (care === "home") {
    const due = addExcludedHours(at, 96, tz, hs);
    c = {
      rule: "cfr484_110e",
      cite: "42 CFR 484.110(e)",
      basis: "excluded",
      label:
        "Home health rule: free of charge at the next home visit or within 4 business days, whichever comes first.",
      labelEs:
        "Norma de salud en el hogar: gratis en la próxima visita o dentro de 4 días hábiles, lo que ocurra primero.",
      dueAt: due,
      copiesAt: due,
    };
  } else if (care === "hospice") {
    const due = addCalendarHours(at, 15 * 24, tz);
    c = {
      rule: "hipaa_164_524",
      cite: "45 CFR 164.524",
      basis: "calendar",
      label:
        "HIPAA right of access: as soon as practicable, no later than 15 calendar days (the 2026 rule; until July 19, 2027 the legal limit is 30 days).",
      labelEs:
        "Derecho de acceso de HIPAA: lo antes posible, a más tardar en 15 días naturales (norma de 2026; hasta el 19 de julio de 2027 el límite legal es de 30 días).",
      dueAt: due,
      copiesAt: due,
    };
  } else if (s.records && Number(s.records.access_hours) > 0) {
    const r = s.records;
    const label = String(r.label ?? "").trim() || "State rule";
    const add = (
      h: number,
      b?: string,
    ) => (b === "calendar"
      ? addCalendarHours(at, h, tz)
      : addExcludedHours(at, h, tz, hs));
    c = {
      rule: "state_custom",
      cite: String(r.label ?? "").trim() || "state rule",
      basis: r.access_basis === "calendar" ? "calendar" : "excluded",
      label,
      labelEs: label,
      dueAt: add(Number(r.access_hours), r.access_basis),
      copiesAt: add((Number(r.copies_days) || 2) * 24, r.copies_basis),
    };
  } else {
    c = {
      rule: "state_default",
      cite: "state rule",
      basis: "excluded",
      label:
        "Your state's rule applies. Default: the nursing-home clock (24 hours excluding weekends and holidays; copies in 2 working days). Check your state's rule in Settings.",
      labelEs:
        "Se aplica la norma de su estado. Predeterminado: el plazo de hogares de ancianos (24 horas sin contar fines de semana ni feriados; copias en 2 días hábiles). Verifique la norma de su estado en Configuración.",
      dueAt: addExcludedHours(at, 24, tz, hs),
      copiesAt: addExcludedHours(at, 48, tz, hs),
    };
  }
  // The callback to find out exactly what they need never pauses the clock and lands well before it runs out.
  const callbackAt = Math.max(
    at + 15 * 60000,
    Math.min(addBusinessHours(at, 4, tz, office, hs), c.dueAt - 2 * 3600000),
  );
  return { ...c, callbackAt };
}

/** The fixed line reply for a records request (SPEC 3.6); the model never writes it. Keeps "verify". */
export function recordsReply(o: {
  care: CareType;
  team: string;
  teamEs?: string;
  term: string;
  termEs?: string;
  clock: RecordsClock;
  lang: string;
  tz: string;
}): string {
  const es = isEs(o.lang);
  const due = fmtWhen(o.clock.dueAt, o.lang, o.tz);
  const cb = fmtWhen(o.clock.callbackAt, o.lang, o.tz);
  const fed = o.clock.rule === "cfr483_10g2";
  const dueSentence = fed
    ? (es
      ? `Según las normas federales, tendrá acceso a más tardar el ${due} y copias en 2 días hábiles.`
      : `Under federal rules you'll have access by ${due}, and copies within 2 working days.`)
    : o.clock.rule === "cfr484_110e"
    ? (es
      ? `Según las normas federales, tendrá acceso gratis en su próxima visita o a más tardar el ${due}, lo que ocurra primero.`
      : `Under federal rules you'll have access, free of charge, at your next home visit or by ${due}, whichever comes first.`)
    : o.clock.rule === "hipaa_164_524"
    ? (es
      ? `Le daremos acceso lo antes posible, a más tardar el ${due}.`
      : `We'll give you access as soon as we can, and no later than ${due}.`)
    : (es
      ? `Nuestro objetivo es darle acceso a más tardar el ${due}.`
      : `We aim to give you access by ${due}.`);
  // "p. m.." at the end of a Spanish sentence reads as a typo: one period.
  return es
    ? `Registré su solicitud de expedientes con ${
      o.teamEs ?? o.team
    }. Por privacidad, no puedo compartir expedientes por aquí: el personal verificará que usted sea el ${
      o.termEs ?? o.term
    } o su representante legal y luego se comunicará con usted. ${dueSentence} También le llamarán antes del ${cb} para saber exactamente qué necesita.`
      .replace(/ ([ap])\. m\.\./g, " $1. m.")
    : `I've logged your records request with ${o.team}. For privacy, I can't share records here: staff will verify that you are the ${o.term} or their legal representative, then contact you. ${dueSentence} They'll also call you by ${cb} to find out exactly what you're looking for.`;
}

// ============================================================================ records requests in the family's words

/**
 * A records request in the family's own words: a request verb, then whose records and which ones ("I need my mothers
 * records", "a copy of dads hospice records", "copies of her care plan and nursing notes", "necesito los expedientes de
 * mi mamá"). Giving or sending records to us ("I have her records", "we sent her records over") is not a request.
 * Same pattern as concierge.js RECORDS_ASK.
 */
// deno-fmt-ignore
export const RECORDS_ASK: string = (() => {
  const REC_REL = String.raw`(?:mom|mother|mum|mama|dad|father|papa|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|brother|sister|son|daughter|parent|client|patient|loved one)`;
  const REC_OWNER = String.raw`(?:her|his|their|my|our|(?:(?:my|our|her|his) )?${REC_REL}(?:['’]?s))`;
  const REC_QUAL = String.raw`(?:(?:medical|health|hospice|nursing|clinical|hospital|rehab|therapy|care|complete|full|entire|old|past|discharge|treatment|medication|immunization|vaccination|lab|home ?care|home health)\s+){0,3}`;
  const REC_STRONG = String.raw`(?:medical|health|hospice|nursing|clinical|hospital|rehab|therapy|visit|progress|discharge|immunization|vaccination|lab|mar|medication administration|trust|resident trust|personal funds?|admission)`;
  const REC_DOC = String.raw`(?:records|(?:medical|health) record|charts?|medical files?|files?|(?:nursing|visit|progress|care|clinical|nurse['’]?s|doctor['’]?s|aide['’]?s|therapy|caregiver['’]?s?) notes|medication (?:list|records?)|med list|discharge (?:papers|paperwork|summary|summaries)|mars?|medication administration records?|(?:trust (?:fund|account)|resident (?:trust|fund)|personal funds?) (?:ledgers?|statements?|records?)|(?:admission|move[- ]in|residency|resident) (?:contract|agreement)s?)`;
  const REC_REQ = String.raw`(?:need|needs|needed|want|wants|wanted|would like|['’]d like|get|getting|obtain|request|requesting|requested|see|view|review|look at|access|pick up|print|download|(?:can|could|may) (?:i|we) have|(?:send|fax|e-?mail|mail|forward|give|release|share|transfer) (?:me|us)|(?:send|fax|e-?mail|mail|forward|release|transfer) (?:a copy|copies))`;
  const REC_LINK = String.raw`(?:\s+for)?(?:\s+to\s+(?:get|see|request|have|obtain|view|access|review|read|pick up))?(?:\s+(?:a|the|an))?(?:\s+(?:full|complete|certified|printed|official|paper|electronic|digital))?(?:\s+(?:copy|copies|printout|set)\s+of)?(?:\s+all)?(?:\s+of)?(?:\s+the)?`;
  const REC_PLAN = String.raw`\b(?:copy|copies|printout) of (?:(?:the|a) )?(?:${REC_OWNER} )?(?:care plan|plan of care|service plan)s?\b|\b(?:send|fax|e-?mail|mail) (?:me|us) (?:${REC_OWNER}|the) (?:care plan|plan of care|service plan)\b`;
  const REC_EN = String.raw`\b${REC_REQ}${REC_LINK}\s+(?:${REC_OWNER}\s+${REC_QUAL}|the\s+(?=${REC_STRONG}\b)${REC_QUAL})${REC_DOC}\b`;
  const REC_REG_ES = String.raw`(?:expedientes?|historial(?:es)?|archivo m[eé]dico|registros (?:m[eé]dicos|cl[ií]nicos|de enfermer[ií]a|de salud)|notas (?:de enfermer[ií]a|de la enfermera|de las visitas|de visitas|m[eé]dicas|cl[ií]nicas)|papeles (?:m[eé]dicos|cl[ií]nicos|del hospital|de (?:su |la )?salud)|documentos (?:m[eé]dicos|cl[ií]nicos)|registros? de medicamentos|hojas? de medicamentos|contrato de (?:admisi[oó]n|ingreso)|estados? de cuenta del fondo)`;
  const REC_REQ_ES = String.raw`(?:necesito|necesitamos|necesita|quiero|queremos|quisiera|quisi[eé]ramos|pido|pedimos|solicito|solicitamos|me gustar[ií]a (?:tener|obtener|ver|pedir|recibir)|(?:puedo|podemos|podr[ií]a|podr[ií]amos) (?:obtener|conseguir|tener|ver|pedir|solicitar|recibir)|(?:me|nos) (?:puede|pueden|podr[ií]a|podr[ií]an) (?:mandar|enviar|dar|pasar)|(?:m[aá]nde|env[ií]e|d[eé])(?:me|nos)|obtener|conseguir|solicitar|pedir)`;
  const REC_LINK_ES = String.raw`(?:\s+(?:una|la|las|unas))?(?:\s+(?:copia|copias|fotocopia|fotocopias))?(?:\s+(?:completa|completas|certificada|certificadas))?(?:\s+(?:de|del|de los|de las))?(?:\s+(?:el|la|los|las|su|sus|todo el|todos los))?`;
  const REC_ES = String.raw`\b${REC_REQ_ES}(?:\s+(?:ver|tener|obtener|conseguir|revisar|consultar|pedir|solicitar|recibir|sacar|leer))?${REC_LINK_ES}\s+${REC_REG_ES}\b|\bcopias? del? (?:su |sus )?plan(?:es)? de cuidados?\b`;
  return `${REC_EN}|${REC_PLAN}|${REC_ES}`;
})();
// deno-fmt-ignore
const RECORDS_RE = ub(new RegExp(String.raw`\b(medical records|health records|records request|expediente (médico|clínico)|historial (médico|clínico)|copia de su expediente|registros (médicos|clínicos)|papeles médicos|hipaa (request|release|authori[sz]ation|form)|release of (information|records)|roi (form|request))\b|` + RECORDS_ASK, "i"));

/** True when the text asks for a copy of, or access to, a resident's records. */
export function isRecordsRequest(text: string): boolean {
  return RECORDS_RE.test(text ?? "");
}
