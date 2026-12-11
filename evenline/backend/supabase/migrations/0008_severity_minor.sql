-- =============================================================================
-- Family Concierge 0008: severity 1 (Minor) as internal priority P5
-- =============================================================================
-- Users see severity 1-5 (5 = Emergency); the database keeps P1..P4 and gains P5 (severity 1, Minor). This file
-- holds only this statement: a new enum value cannot be used in the transaction that adds it, and 0009 uses it.
-- =============================================================================
alter type public.case_priority add value if not exists 'P5' after 'P4';
