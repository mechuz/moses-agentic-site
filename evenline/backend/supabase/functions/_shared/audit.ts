// Append-only audit trail for AI and system actions (SPEC §5: "every AI action is written to the audit log").
// Row changes to cases/leads/grievances/call_offs are also audited by database triggers; these rows record
// the *decision* (why the AI acted), e.g. "ai_emergency_detected", "ai_tool:open_case", "ai_reply".
// `detail` must never contain message bodies, transcripts or other free text — ids, enums and counts only.
import type { Db } from "./db.ts";
import type { Logger } from "./log.ts";

export interface AuditEntry {
  org_id: string;
  facility_id?: string | null;
  action: string;
  entity: string;
  entity_id?: string | null;
  detail?: Record<string, unknown>;
}

/** Writes one audit row. Failures are logged loudly but never break the caller's flow (e.g. a live call). */
export async function audit(db: Db, actor: string, e: AuditEntry, log?: Logger): Promise<void> {
  const { error } = await db.from("audit_log").insert({
    org_id: e.org_id,
    facility_id: e.facility_id ?? null,
    actor,
    action: e.action,
    entity: e.entity,
    entity_id: e.entity_id ?? null,
    detail: e.detail ?? {},
  });
  if (error) log?.error("audit_write_failed", { action: e.action, entity: e.entity, code: error.code });
}
