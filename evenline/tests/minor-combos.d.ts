// Types for minor-combos.mjs (read by backend/supabase/functions/tests/minor_combos_test.ts).
export type MinorCombo = {
  t: string;
  f: string;
  c: string;
  kind:
    | "person"
    | "object"
    | "echo"
    | "thing"
    | "care"
    | "chain"
    | "visit"
    | "carry"
    | "thingcarry"
    | "trip";
  lang: "en" | "es";
  /** chains only: the care types where a page is still expected (minor-combos.json chains.known) */
  known?: string[];
};
export function minorCombos(data: unknown): MinorCombo[];
export function parityCombos(all: MinorCombo[]): MinorCombo[];
