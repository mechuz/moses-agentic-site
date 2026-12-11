// Severity 1-5 (SPEC 3.1). Internal priorities stay P1..P5 (P5 = Minor, migration 0008); users only ever see
// severity = 6 - n as "{n} {Word}". Same table as concierge.js SEVERITY and SQL case_severity / severity_word.
import type { FacilitySettings, Priority } from "./types.ts";

export interface SeverityRow {
  sev: 1 | 2 | 3 | 4 | 5;
  p: Priority;
  word: string;
  wordEs: string;
  /** Due time in minutes (P5: settings.sla.minor_days, default 5 days). */
  slaMinutes: number;
  sla: string;
  slaEs: string;
  /** Line reply phrase for when someone will follow up ("within 2 hours"). */
  callback: string;
  callbackEs: string;
}

export const SEVERITY: readonly SeverityRow[] = Object.freeze([
  {
    sev: 5,
    p: "P1",
    word: "Emergency",
    wordEs: "Emergencia",
    slaMinutes: 15,
    sla: "15 min",
    slaEs: "15 min",
    callback: "within 15 minutes",
    callbackEs: "en 15 minutos",
  },
  {
    sev: 4,
    p: "P2",
    word: "Urgent",
    wordEs: "Urgente",
    slaMinutes: 120,
    sla: "2 hours",
    slaEs: "2 horas",
    callback: "within 2 hours",
    callbackEs: "en menos de 2 horas",
  },
  {
    sev: 3,
    p: "P3",
    word: "Routine",
    wordEs: "Rutina",
    slaMinutes: 1440,
    sla: "24 hours",
    slaEs: "24 horas",
    callback: "within 24 hours",
    callbackEs: "en 24 horas",
  },
  {
    sev: 2,
    p: "P4",
    word: "Low",
    wordEs: "Baja",
    slaMinutes: 4320,
    sla: "3 days",
    slaEs: "3 días",
    callback: "within 3 days",
    callbackEs: "en 3 días",
  },
  {
    sev: 1,
    p: "P5",
    word: "Minor",
    wordEs: "Menor",
    slaMinutes: 7200,
    sla: "5 days",
    slaEs: "5 días",
    callback: "as soon as they can, within 5 days at the latest",
    callbackEs: "lo antes posible, a más tardar en 5 días",
  },
] as SeverityRow[]);

/** Days before a severity-1 (Minor) request is due: settings.sla.minor_days 1-14, default 5. */
export function minorDays(
  settings?: Pick<FacilitySettings, "sla"> | null,
): number {
  const n = Math.round(Number(settings?.sla?.minor_days));
  return n >= 1 && n <= 14 ? n : 5;
}

/** The severity row for an internal priority ("P3", 3); P5's due time follows the building's minor_days. */
export function severityOf(
  priority: Priority | string | number,
  settings?: Pick<FacilitySettings, "sla"> | null,
): SeverityRow {
  const n = typeof priority === "number"
    ? priority
    : Number(String(priority).replace(/^p/i, ""));
  const p = Math.min(5, Math.max(1, Math.round(n) || 3));
  const row = SEVERITY[p - 1];
  if (row.p !== "P5") return row;
  const d = minorDays(settings);
  if (d === 5) return row;
  return {
    ...row,
    slaMinutes: d * 1440,
    sla: `${d} ${d === 1 ? "day" : "days"}`,
    slaEs: `${d} ${d === 1 ? "día" : "días"}`,
    callback: `as soon as they can, within ${d} ${
      d === 1 ? "day" : "days"
    } at the latest`,
    callbackEs: `lo antes posible, a más tardar en ${d} ${
      d === 1 ? "día" : "días"
    }`,
  };
}

const es = (lang?: string | null) => /^es/i.test(String(lang ?? ""));

/** "5 Emergency" / "5 Emergencia": the badge text staff and families see. */
export function severityLabel(
  priority: Priority | string,
  lang: string = "en",
): string {
  const r = severityOf(priority);
  return `${r.sev} ${es(lang) ? r.wordEs : r.word}`;
}

/** "severity 4 Urgent" for staff SMS / email (replaces every user-visible P-number). */
export function severityPhrase(
  priority: Priority | string,
  lang: string = "en",
): string {
  return `${es(lang) ? "severidad" : "severity"} ${
    severityLabel(priority, lang)
  }`;
}

/** SLA label: "15 min", "2 hours", "24 hours", "3 days", "{n} days" (ES "2 horas", "{n} días"). */
export function slaLabel(
  priority: Priority | string,
  lang: string = "en",
  settings?: Pick<FacilitySettings, "sla"> | null,
): string {
  const r = severityOf(priority, settings);
  return es(lang) ? r.slaEs : r.sla;
}

/** Push title for a new case: "Severity 4 Urgent · case #12". */
export function casePushTitle(
  priority: Priority | string,
  number: number | string,
): string {
  return `Severity ${severityLabel(priority)} · case #${number}`;
}
