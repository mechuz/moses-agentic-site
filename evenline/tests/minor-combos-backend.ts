// The backend half of the generated Minor gate parity check (scenario N6.4 in evenline/tests/safety-parity.mjs): reads
// every text of the parity combinations from minor-combos.json (each message, its fix clause and the clause alone)
// through _shared/minor.ts and prints one JSON reading per text.
import {
  fixBesidePerson,
  gateMinor,
  namesFix,
  personBesideFix,
  strangerBesideFix,
  textsBesideFix,
} from "../backend/supabase/functions/_shared/minor.ts";
// @ts-types="./minor-combos.d.ts"
import { minorCombos, parityCombos } from "./minor-combos.mjs";

const data = JSON.parse(Deno.readTextFileSync(Deno.args[0]));
const out: Record<string, unknown> = {};
for (const x of parityCombos(minorCombos(data))) {
  for (const text of [x.t, x.f, x.c]) {
    if (text in out) continue;
    out[text] = {
      fix: namesFix(text),
      person: personBesideFix(text),
      stranger: strangerBesideFix(text),
      nurse: fixBesidePerson(text),
      gate5: gateMinor("P5", text),
      beside: textsBesideFix(text),
    };
  }
}
console.log(JSON.stringify(out));
