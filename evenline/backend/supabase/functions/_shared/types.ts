// Row and settings types shared by the edge functions. They mirror
// supabase/migrations/0001_evenline_core.sql, 0002_care_packs.sql, 0003_channels_and_hardening.sql,
// 0004_care_rules_and_onboarding.sql and the round-7 migrations 0008-0012 (severity 1-5 with P5 = Minor, records
// clocks, ratings 1-10, tour hosts and calendars, the reviews inbox).

export type CareType = "snf" | "alf" | "mc" | "ccrc" | "home" | "hospice" | "adc";
/** Internal priority; users only ever see severity = 6 - n (severity.ts). P5 = severity 1, Minor. */
export type Priority = "P1" | "P2" | "P3" | "P4" | "P5";
export type CaseStatus = "new" | "assigned" | "in_progress" | "resolved" | "closed";
export type Channel = "voice" | "sms" | "chat" | "app" | "email";
/** Channels the concierge answers turn by turn (email is outbound only). */
export type TurnChannel = "voice" | "sms" | "chat" | "app";
export type ContactKind = "resident" | "family" | "prospect" | "referral_partner" | "staff" | "vendor" | "unknown";
export type OutboundPurpose =
  | "reply" | "emergency_page" | "escalation" | "case_alert" | "handoff" | "call_off_offer" | "call_off_update"
  | "scheduler_alert" | "review_request" | "service_recovery" | "lead_alert" | "broadcast" | "allegation_page"
  | "call_off_confirm" | "security_alert"
  | "rating_request" | "tour_confirmation" | "tour_reminder" | "review_alert" | "records_reminder" | "rating_alert";

/** A person who can be paged / notified (on-call ladder rung, department contact, scheduler). */
export interface Responder {
  name?: string;
  role?: string;
  phone?: string;
  email?: string;
}

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
/** Local "HH:MM" open/close per weekday; null = closed. */
export type BusinessHours = Partial<Record<DayKey, [string, string] | null>>;

/** facilities.settings — every key optional; defaults are applied in code. */
export interface FacilitySettings {
  console_url?: string;
  business_hours?: BusinessHours;
  oncall?: {
    charge_nurse?: Responder;
    administrator?: Responder;
    /**
     * The pack's clinical lead (DON, Health & Wellness Director, Clinical Manager, Program Director, hospice
     * Clinical Director), paged with the administrator for abuse / neglect allegations. Falls back to a ladder
     * rung whose role is the pack's clinical_lead_role (e.g. "don").
     */
    clinical_lead?: Responder;
    /** Abuse-prevention coordinator paged with the administrator for abuse/neglect allegations. */
    abuse_coordinator?: Responder;
    /** Number live calls are transferred to on hand-off. Defaults to charge_nurse.phone. */
    transfer_number?: string;
    /** Escalation ladder for overdue cases, lowest rung first. */
    ladder?: Responder[];
    /** Minutes between escalation steps per priority (defaults P1 5, P2 15, P3 60, P4 240, P5 1440). */
    escalation_minutes?: Partial<Record<Priority, number>>;
  };
  /** Partner overnight answering team (local window, may wrap midnight). */
  overnight_partner?: { enabled?: boolean; phone?: string; start?: string; end?: string };
  ai?: {
    share_pricing?: boolean;
    languages?: string[];
    voice?: string;
    voice_es?: string;
    confidence_threshold?: number;
    sentiment_handoff_threshold?: number;
    /** Custom greeting. The AI disclosure and the 9-1-1 line are always added in front of it. */
    greeting?: string;
  };
  /**
   * Website chat widget (line-chat). Enabled unless enabled === false. origins: sites allowed to call it from
   * a browser (in addition to EVENLINE_CHAT_ORIGINS).
   */
  chat?: { enabled?: boolean; origins?: string[] };
  department_contacts?: Record<string, Responder[]>;
  departments?: string[];
  routing?: Record<string, string>;
  staffing?: {
    scheduler?: Responder;
    /** role (e.g. "CNA") -> ordered contact ids. */
    replacement_lists?: Record<string, string[]>;
    wave_size?: number;
    wave_minutes?: number;
  };
  tours?: {
    days?: DayKey[];
    start?: string;
    end?: string;
    slot_minutes?: number;
    max_concurrent?: number;
    virtual?: boolean;
    /** 0011: days of open times offered (1-60, default 14) and the least notice for a booking (0-2880 min, default 120). */
    horizon_days?: number;
    lead_minutes?: number;
  };
  /** 0009: due time of a severity-1 (Minor, P5) request in days (1-14, default 5). */
  sla?: { minor_days?: number };
  /** 0009: the building's holiday list (YYYY-MM-DD); default = US federal holidays (records.ts US_HOLIDAYS). */
  holidays?: string[];
  /** 0009: records requests. A custom rule applies to alf, mc, adc and a ccrc that is not certified. */
  records?: {
    access_hours?: number;
    access_basis?: "excluded" | "calendar";
    copies_days?: number;
    copies_basis?: "excluded" | "calendar";
    label?: string;
    office_hours?: { days?: number[]; start?: string; end?: string };
  };
  /** 0009: ccrc only. certified_snf false = the health center is not a certified nursing facility. */
  compliance?: { certified_snf?: boolean };
  /** 0010: no session rating ask if this contact was asked anything in the last cooldown_hours (0-168, default 24). */
  ratings?: { cooldown_hours?: number };
  /**
   * Review requests go to every family that rates a resolved, non-sensitive case (no gating on the score).
   * ask_all cannot be false (database constraint); min_rating is ignored and kept only for older rows.
   * No review_url = no review requests.
   */
  reputation?: {
    review_url?: string;
    ask_all?: boolean;
    min_rating?: number;
    /** 0010: Google Place ID; with no review_url the link is https://search.google.com/local/writereview?placeid=... */
    place_id?: string;
    place_id_set_at?: string;
    profile_url?: string;
    /** 0012: Business Profile location for reviews-sync / reviews-reply. */
    google?: { account_id?: string; location_id?: string };
  };
}

export interface Facility {
  id: string;
  org_id: string;
  name: string;
  care_type: CareType;
  timezone: string;
  phone: string | null;
  address: string | null;
  settings: FacilitySettings;
  active: boolean;
}

export interface CarePack {
  care_type: CareType;
  name: string;
  vocabulary: { term: string; term_plural: string; home: string; admission: string; family: string };
  departments: string[];
  stages: string[];
  intents: Record<string, string>;
  levels_of_care: string[];
  payers: string[];
  compliance: string[];
  emergency_rules: {
    clinical_department: string;
    page_roles: string[];
    elopement_protocol: boolean;
    advise_911: boolean;
    notes?: string;
    tour_label?: string;
    /** 0004: allegations route here in every pack ("Administration"). */
    allegation_department?: string;
    /** 0004: ["administrator", "clinical_lead"]. */
    allegation_page_roles?: string[];
    administrator_title?: string;
    clinical_lead_role?: string;
    clinical_lead_title?: string;
  };
}

export interface Contact {
  id: string;
  org_id: string;
  facility_id: string;
  kind: ContactKind;
  name: string | null;
  phone: string | null;
  email: string | null;
  relation: string | null;
  resident_id: string | null;
  staff_role: string | null;
  has_passcode: boolean;
  consent_sms: boolean;
  sms_opted_out_at: string | null;
  consent_email: boolean;
  language: string;
  /** IANA time zone of the recipient (TCPA quiet hours); null = facility time zone. */
  timezone: string | null;
}

export interface Conversation {
  id: string;
  org_id: string;
  facility_id: string;
  channel: Channel;
  contact_id: string | null;
  started_at: string;
  ended_at: string | null;
  last_message_at: string;
  intent: string | null;
  language: string | null;
  handled_by: "ai" | "human";
  status: "open" | "handed_off" | "closed";
  external_ref: string | null;
  verified_at: string | null;
  awaiting_passcode: boolean;
  passcode_attempts: number;
  transfer_accepted_at?: string | null;
}

export interface CaseRow {
  id: string;
  number: number;
  org_id: string;
  facility_id: string;
  conversation_id: string | null;
  contact_id: string | null;
  resident_id: string | null;
  title: string;
  category: string;
  department: string;
  priority: Priority;
  status: CaseStatus;
  assignee_id: string | null;
  sla_due_at: string;
  resolved_at: string | null;
  is_grievance: boolean;
  /** 0004: never a rating or review request (sticky). See care-rules.ts. */
  sensitive?: boolean;
  sensitive_reason?: string | null;
  satisfaction: number | null;
  source: string;
  escalation_level: number;
  last_escalated_at: string | null;
  sla_breached_at: string | null;
  review_requested_at: string | null;
  recovery_alerted_at: string | null;
  created_at: string;
  /** 0009 / 0010 (optional so older selects still type-check). */
  regulatory_rule?: string | null;
  regulatory_due_at?: string | null;
  callback_due_at?: string | null;
  regulatory_reminded_at?: string | null;
  taken_care_of?: boolean | null;
  reopened_at?: string | null;
  reopen_count?: number;
  closed_at?: string | null;
}

/** 0010: one rating ask and its answers (a case, or a finished session with no request). */
export interface ServiceRating {
  id: string;
  org_id: string;
  facility_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  case_id: string | null;
  kind: "case" | "session";
  channel: Channel | null;
  score: number | null;
  taken_care_of: boolean | null;
  department: string | null;
  asked_at: string;
  answered_at: string | null;
  needs_alert: boolean;
  alerted_at: string | null;
  reopened_case_id: string | null;
  review_invited_at: string | null;
  /** The team member who entered a rating the family gave by phone; null when the family or the line recorded it. */
  entered_by?: string | null;
}
export const SERVICE_RATING_COLS =
  "id, org_id, facility_id, contact_id, conversation_id, case_id, kind, channel, score, taken_care_of, department, asked_at, answered_at, needs_alert, alerted_at, reopened_case_id, review_invited_at, entered_by";

export interface CallOff {
  id: string;
  org_id: string;
  facility_id: string;
  staff_contact_id: string;
  shift_date: string;
  shift: "day" | "evening" | "night" | "other";
  role: string;
  status: "open" | "offered" | "covered" | "uncovered";
  /** Null while an AI-logged call-off waits for the staff member's SMS confirmation (spoofed caller ID). */
  confirmed_at: string | null;
  covered_by: string | null;
  offer_wave: number;
  next_wave_at: string | null;
  scheduler_notified_at: string | null;
}

export const FACILITY_COLS = "id, org_id, name, care_type, timezone, phone, address, settings, active";
export const CONTACT_COLS =
  "id, org_id, facility_id, kind, name, phone, email, relation, resident_id, staff_role, has_passcode, consent_sms, sms_opted_out_at, consent_email, language, timezone";
export const CONVERSATION_COLS =
  "id, org_id, facility_id, channel, contact_id, started_at, ended_at, last_message_at, intent, language, handled_by, status, external_ref, verified_at, awaiting_passcode, passcode_attempts";
export const CASE_COLS =
  "id, number, org_id, facility_id, conversation_id, contact_id, resident_id, title, category, department, priority, status, assignee_id, sla_due_at, resolved_at, is_grievance, sensitive, sensitive_reason, satisfaction, source, escalation_level, last_escalated_at, sla_breached_at, review_requested_at, recovery_alerted_at, created_at, closed_at, regulatory_rule, regulatory_due_at, callback_due_at, regulatory_reminded_at, taken_care_of, reopened_at, reopen_count";
export const CALL_OFF_COLS =
  "id, org_id, facility_id, staff_contact_id, shift_date, shift, role, status, confirmed_at, covered_by, offer_wave, next_wave_at, scheduler_notified_at";
