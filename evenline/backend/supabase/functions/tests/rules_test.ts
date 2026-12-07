// Escalation ladder timing, hand-off routing and model echo rules.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { MAX_REPAGES, nextEscalationLevel } from "../_shared/notify-core.ts";
import {
  echoable,
  guessLanguage,
  transferNumberFor,
} from "../_shared/concierge.ts";
import { routeIntent } from "../_shared/db.ts";
import type { CarePack, Facility } from "../_shared/types.ts";

const facility: Facility = {
  id: "f",
  org_id: "o",
  name: "Test",
  care_type: "snf",
  timezone: "America/New_York",
  phone: "+12025550101",
  address: null,
  active: true,
  settings: {
    oncall: {
      charge_nurse: { role: "charge_nurse", phone: "+12025550111" },
      administrator: { role: "administrator", phone: "+12025550112" },
      transfer_number: "+12025550110",
      ladder: [{ role: "charge_nurse", phone: "+12025550111" }, {
        role: "don",
        phone: "+12025550113",
      }, { role: "administrator", phone: "+12025550112" }],
      escalation_minutes: { P2: 15 },
    },
    routing: { dining: "Activities" },
  },
};

Deno.test("escalation ladder timing", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const ago = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P3",
      escalation_level: 0,
      last_escalated_at: null,
    }, now),
    1,
  );
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P2",
      escalation_level: 1,
      last_escalated_at: ago(10),
    }, now),
    null,
  );
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P2",
      escalation_level: 1,
      last_escalated_at: ago(15),
    }, now),
    2,
  );
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P1",
      escalation_level: 2,
      last_escalated_at: ago(5),
    }, now),
    3,
  );
  // P3/P4 stop at the top of the ladder; P1/P2 keep re-paging the top rung for a while.
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P3",
      escalation_level: 3,
      last_escalated_at: ago(600),
    }, now),
    null,
  );
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P1",
      escalation_level: 3,
      last_escalated_at: ago(5),
    }, now),
    4,
  );
  assertEquals(
    nextEscalationLevel(facility, {
      priority: "P1",
      escalation_level: 3 + MAX_REPAGES,
      last_escalated_at: ago(5),
    }, now),
    null,
  );
});

Deno.test("hand-off routing", () => {
  assertEquals(
    transferNumberFor(facility, { emergency: "medical", handoff: null }),
    "+12025550111",
  );
  assertEquals(
    transferNumberFor(facility, { emergency: null, handoff: "clinical" }),
    "+12025550111",
  );
  assertEquals(
    transferNumberFor(facility, { emergency: null, handoff: "caller_request" }),
    "+12025550110",
  );
});

Deno.test("intent routing honours facility overrides", () => {
  const pack = {
    departments: ["Nursing", "Dietary", "Activities", "Business Office"],
    intents: {
      dining: "Dietary",
      clinical_question: "Nursing",
      other: "Business Office",
    },
  } as unknown as CarePack;
  assertEquals(routeIntent(facility, pack, "dining"), "Activities");
  assertEquals(routeIntent(facility, pack, "clinical_question"), "Nursing");
  assertEquals(routeIntent(facility, pack, "nonexistent"), "Business Office");
});

Deno.test("echo rules after a server-side fallback", () => {
  const content = [
    { type: "thinking", thinking: "a", signature: "s1" },
    { type: "tool_use", id: "t1", name: "open_case", input: {} },
    { type: "text", text: "partial" },
    { type: "fallback", from: { model: "a" }, to: { model: "b" } },
    { type: "thinking", thinking: "b", signature: "s2" },
    { type: "tool_use", id: "t2", name: "open_case", input: {} },
  ];
  assertEquals(echoable(content).map((b) => b.type), [
    "text",
    "fallback",
    "thinking",
    "tool_use",
  ]);
  const plain = [{ type: "thinking", thinking: "x" }, {
    type: "text",
    text: "y",
  }];
  assertEquals(echoable(plain), plain);
});

Deno.test("language guess", () => {
  assertEquals(guessLanguage("Hola, necesito ayuda con mi mamá"), "es");
  assertEquals(guessLanguage("Hello, what time is lunch?"), null);
  assert(true);
});
