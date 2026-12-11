// The backend half of the Minor gate parity check (evenline/tests/safety-parity.mjs): runs every text in the corpus
// given on the command line through _shared/minor.ts and prints one JSON result per text.
import {
  fixBesidePerson,
  gateMinor,
  minorIn,
  namesFix,
  onlyTheFix,
  personBesideFix,
  strangerBesideFix,
} from "../backend/supabase/functions/_shared/minor.ts";

const corpus = JSON.parse(Deno.readTextFileSync(Deno.args[0]));
const out: Record<string, unknown> = {};
for (const key of ["p2", "notP2", "p5"]) {
  for (const text of corpus[key] as string[]) {
    out[text] = {
      minorIn: minorIn(text),
      only: onlyTheFix(text),
      person: personBesideFix(text),
      fix: namesFix(text),
      stranger: strangerBesideFix(text),
      nurse: fixBesidePerson(text),
      gate5: gateMinor("P5", text),
      gate3: gateMinor("P3", text),
    };
  }
}
console.log(JSON.stringify(out));
