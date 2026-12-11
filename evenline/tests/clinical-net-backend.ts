// The backend's clinical net (detectClinical() in _shared/safety.ts) on a list of texts read as JSON from stdin; prints
// a JSON array of booleans. Used by evenline/tests/safety-parity.mjs to hold the demo's copy (clinicalNet() in
// concierge.js, the triage of what is said beside a tour offer or booking) to the same answers.
//
//   echo '["she has a fever"]' | deno run --quiet evenline/tests/clinical-net-backend.ts

import { detectClinical } from "../backend/supabase/functions/_shared/safety.ts";

const raw = new TextDecoder().decode(
  await new Response(Deno.stdin.readable).arrayBuffer(),
);
const texts = JSON.parse(raw) as string[];
console.log(JSON.stringify(texts.map((t) => detectClinical(t))));
