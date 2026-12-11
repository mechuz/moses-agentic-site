// Shared care rules. Each one is enforced in Postgres too (migration 0004) and mirrored by the console demo;
// keep the three in step (README, "Shared rules").
//
//   Feedback   No satisfaction-rating text and no review request, ever, for a grievance, an abuse / neglect /
//              exploitation / mistreatment allegation, any P1, a crisis or self-harm case, a death, possible
//              death or end-of-life case, or a case flagged sensitive (cases.sensitive is sticky: a P1 lowered to
//              P2 stays excluded). Every other resolved case may be rated, and every family that rates gets the
//              same review request whatever the score (no gating, no incentives). A low rating also alerts the
//              administrator for service recovery.
//   Allegations P1 in every pack, on the grievance log, routed to the pack's "Administration" department (never
//              Business Office or Billing), paging the administrator / executive director and the pack's
//              clinical lead.
//   Grievances  Resolving or closing a grievance or an allegation needs the written investigation summary and
//              the decision (database gate only; see tg_cases_care_rules).
import type { CarePack, CareType, CaseRow, Priority } from "./types.ts";
import type { EmergencyKind } from "./safety.ts";

/** Categories / intents that are an allegation of abuse, neglect, exploitation or mistreatment. */
export const ALLEGATION_CATEGORIES: ReadonlySet<string> = new Set([
  "abuse_allegation",
  "allegation",
  "abuse",
  "neglect",
  "neglect_allegation",
  "exploitation",
  "exploitation_allegation",
  "mistreatment",
  "mistreatment_allegation",
]);
/** Crisis and self-harm categories. */
export const CRISIS_CATEGORIES: ReadonlySet<string> = new Set([
  "crisis",
  "behavioral_crisis",
  "self_harm",
  "suicide",
  "suicide_risk",
  "mental_health_crisis",
]);
/** Death, possible death and end-of-life categories (hospice "possible death at home", bereavement, …). */
export const END_OF_LIFE_CATEGORIES: ReadonlySet<string> = new Set([
  "death",
  "death_notification",
  "possible_death",
  "end_of_life",
  "symptom_crisis",
  "bereavement",
]);

/** Departments an allegation may never be routed to. */
export const BILLING_DEPARTMENTS: ReadonlySet<string> = new Set(["business office", "billing"]);

export type FeedbackBlock = "allegation" | "grievance" | "crisis" | "end_of_life" | "p1" | "flagged";

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function isAllegationCategory(category: string | null | undefined): boolean {
  return ALLEGATION_CATEGORIES.has(norm(category));
}

/** Reason from the case's current fields, most specific first (mirrors public.feedback_block_reason). */
export function feedbackBlockFromFields(isGrievance: boolean, category: string | null | undefined, priority: Priority): FeedbackBlock | null {
  const c = norm(category);
  if (ALLEGATION_CATEGORIES.has(c)) return "allegation";
  if (isGrievance) return "grievance";
  if (CRISIS_CATEGORIES.has(c)) return "crisis";
  if (END_OF_LIFE_CATEGORIES.has(c)) return "end_of_life";
  if (priority === "P1") return "p1";
  return null;
}

export type FeedbackCase = Pick<CaseRow, "is_grievance" | "category" | "priority"> & {
  sensitive?: boolean | null;
  sensitive_reason?: string | null;
};

/**
 * Why this case must never get a rating request or a review request, or null when it may.
 * The current fields win; otherwise the sticky database flag (a former P1, or flagged by staff).
 */
export function feedbackBlockReason(c: FeedbackCase): FeedbackBlock | null {
  const now = feedbackBlockFromFields(!!c.is_grievance, c.category, c.priority);
  if (now) return now;
  if (c.sensitive) {
    const r = c.sensitive_reason as FeedbackBlock | null | undefined;
    return r && ["allegation", "grievance", "crisis", "end_of_life", "p1", "flagged"].includes(r) ? r : "flagged";
  }
  return null;
}

/** "it is …" phrase used in refusals (same words as public.feedback_block_label). */
export function feedbackBlockLabel(r: FeedbackBlock): string {
  switch (r) {
    case "allegation":
      return "an allegation of abuse, neglect, exploitation or mistreatment";
    case "grievance":
      return "a grievance";
    case "crisis":
      return "a crisis or self-harm case";
    case "end_of_life":
      return "a death or end-of-life case";
    case "p1":
      return "a severity 5 (Emergency) case";
    case "flagged":
      return "flagged sensitive";
  }
}

/** Ratings (1-10, 10 best) at or below this alert the administrator for service recovery (SPEC 3.3; was 2 on 1-5). */
export const LOW_RATING_MAX = 6;

/** Case category for an emergency the concierge pages for (the case is P1 whatever the category). */
export function emergencyCaseCategory(kind: EmergencyKind): string {
  if (kind === "self_harm") return "self_harm";
  if (kind === "behavioral_crisis") return "behavioral_crisis";
  if (kind === "death") return "death_notification";
  if (kind === "symptom_crisis") return "symptom_crisis";
  return "emergency";
}

// ----------------------------------------------------------------------------- packs (mirror of care_packs)

export interface PackLeaders {
  /** Title of the person settings.oncall.administrator stands for. */
  administrator_title: string;
  /** Ladder / oncall role name of the clinical lead (settings.oncall.clinical_lead, or a ladder rung with this role). */
  clinical_lead_role: string;
  clinical_lead_title: string;
}

/** Who an allegation pages in each pack, after migration 0004. */
export const PACK_LEADERS: Record<CareType, PackLeaders> = {
  snf: { administrator_title: "Administrator", clinical_lead_role: "don", clinical_lead_title: "Director of Nursing" },
  alf: { administrator_title: "Executive Director", clinical_lead_role: "wellness_director", clinical_lead_title: "Health & Wellness Director" },
  mc: { administrator_title: "Executive Director", clinical_lead_role: "wellness_director", clinical_lead_title: "Health & Wellness Director" },
  ccrc: { administrator_title: "Executive Director", clinical_lead_role: "don", clinical_lead_title: "Director of Nursing (Health Center)" },
  home: { administrator_title: "Agency Director", clinical_lead_role: "clinical_manager", clinical_lead_title: "Clinical Manager" },
  hospice: { administrator_title: "Administrator", clinical_lead_role: "clinical_director", clinical_lead_title: "Clinical Director" },
  adc: { administrator_title: "Center Director", clinical_lead_role: "program_director", clinical_lead_title: "Program Director" },
};

/** Departments of each pack after migration 0004 (0002 lists + "Administration"). */
export const PACK_DEPARTMENTS: Record<CareType, readonly string[]> = {
  snf: [
    "Nursing",
    "Rehab",
    "Social Services",
    "Admissions",
    "Dietary",
    "Housekeeping",
    "Maintenance",
    "Business Office",
    "Activities",
    "Medical Records",
    "Administration",
  ],
  alf: ["Wellness", "Life Enrichment", "Dining", "Housekeeping", "Maintenance", "Business Office", "Sales", "Administration"],
  mc: ["Wellness", "Memory Care Program", "Dining", "Housekeeping", "Maintenance", "Business Office", "Sales", "Administration"],
  ccrc: ["Independent Living", "Assisted Living", "Memory Care", "Health Center", "Dining", "Maintenance", "Business Office", "Sales", "Administration"],
  home: ["Scheduling", "Care Management", "Intake", "Billing", "HR", "Administration"],
  hospice: ["Intake", "Clinical", "Social Work", "Spiritual Care", "Bereavement", "Billing", "Administration"],
  adc: ["Program", "Nursing", "Transportation", "Enrollment", "Billing", "Administration"],
};

/** Clinical department of each pack (care_packs.emergency_rules.clinical_department). */
export const PACK_CLINICAL_DEPARTMENT: Record<CareType, string> = {
  snf: "Nursing",
  alf: "Wellness",
  mc: "Wellness",
  ccrc: "Health Center",
  home: "Care Management",
  hospice: "Clinical",
  adc: "Nursing",
};

/** Department allegations route to: the pack's allegation_department, never a billing department. */
export function allegationDepartment(pack: Pick<CarePack, "emergency_rules">): string {
  const d = pack.emergency_rules.allegation_department;
  return d && !BILLING_DEPARTMENTS.has(norm(d)) ? d : "Administration";
}

/** Leaders paged for an allegation (pack values, falling back to the built-in table for older pack rows). */
export function packLeaders(pack: Pick<CarePack, "care_type" | "emergency_rules">): PackLeaders {
  const r = pack.emergency_rules;
  const d = PACK_LEADERS[pack.care_type] ?? PACK_LEADERS.snf;
  return {
    administrator_title: r.administrator_title ?? d.administrator_title,
    clinical_lead_role: r.clinical_lead_role ?? d.clinical_lead_role,
    clinical_lead_title: r.clinical_lead_title ?? d.clinical_lead_title,
  };
}
