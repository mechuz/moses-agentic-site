// The line says the same words on the demo and on the real line (SPEC 6.5): reads public/concierge/app/concierge.js
// as text and checks that every fixed piece of the backend's 911 notice (3.2), rating (3.3) and review-invitation
// (3.4) texts is in it. Texts are produced by the backend functions with marker values in place of the variable
// parts, split at the markers, and each piece must appear verbatim in concierge.js.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  hospiceNotice,
  notice911,
  smsHelpText,
  smsStartConfirmation,
  voiceGreeting,
} from "../_shared/line-text.ts";
import {
  ratingAck,
  ratingAsk,
  ratingText,
  reviewInvite,
  reviewUrl,
} from "../_shared/ratings.ts";
import { tourText } from "../_shared/tours.ts";

const JS = await Deno.readTextFile(
  new URL("../../../../../public/concierge/app/concierge.js", import.meta.url),
);
const M = "\u0001";
// Split at the markers, then at sentence ends (the demo may build two sentences from two strings).
const pieces = (text: string) =>
  text.split(M).flatMap((p) => p.split(/(?<=[.?!]) (?=[A-Z¿¡])/)).filter((p) =>
    p.trim().length >= 4
  );
function inDemo(label: string, text: string) {
  for (const p of pieces(text)) {
    assert(JS.includes(p), `${label}: concierge.js lacks ${JSON.stringify(p)}`);
  }
}
const hospice = {
  care_type: "hospice",
  emergency_rules: { advise_911: false },
} as never;

Deno.test("3.2: the 911 notice, its hospice addenda and the START text are the demo's words", () => {
  for (const lang of ["en", "es"]) {
    inDemo(`notice ${lang}`, notice911(lang));
    inDemo(`hospice text ${lang}`, hospiceNotice(lang, hospice, { phone: M }));
    inDemo(`START ${lang}`, smsStartConfirmation({ name: M }, lang === "es"));
    // the voice greeting's first sentence; TTS says "9-1-1", the demo displays "911"
    const g = voiceGreeting(
      { name: M, settings: {} } as never,
      lang as "en" | "es",
      hospice,
    );
    const [first, second] = g.split(/(?<=\.) /);
    inDemo(`voice ${lang}`, first.replace("9-1-1", "911"));
    if (lang === "en") inDemo("hospice voice en", second);
    // HELP keeps its own wording on the real line; the 911 sentence is the same
    assert(
      smsHelpText({ name: "X", phone: "+14235550100" }, lang === "es").includes(
        notice911(lang),
      ),
    );
  }
  assertEquals(notice911("en"), "If this is an emergency, call 911.");
  assertEquals(notice911("es"), "Si es una emergencia, llame al 911.");
});

Deno.test("3.3: rating asks, questions and acknowledgements are the demo's words", () => {
  for (const lang of ["en", "es"]) {
    inDemo(
      `case ask ${lang}`,
      ratingAsk({ kind: "case", lang, facility: { name: M }, number: M }),
    );
    inDemo(`session ask ${lang}`, ratingAsk({ kind: "session", lang }));
    inDemo(`taken ${lang}`, ratingText.taken(lang));
    inDemo(`score after ${lang}`, ratingText.scoreAfter(lang));
    inDemo(`range ${lang}`, ratingText.range(lang));
    for (
      const [score, taken, kind] of [[9, true, "case"], [3, true, "case"], [
        9,
        false,
        "case",
      ], [9, false, "session"]] as const
    ) {
      inDemo(
        `ack ${score} ${taken} ${kind} ${lang}`,
        ratingAck({ score, taken, kind, admin: M, lang }),
      );
    }
  }
});

Deno.test("3.4: the review invitation, SMS suffix, button, dismiss and Place ID link are the demo's words", () => {
  for (const lang of ["en", "es"]) {
    const sms = reviewInvite(
      {
        name: M,
        settings: { reputation: { review_url: `https://x${M}` } },
      } as never,
      lang,
      "sms",
    )!;
    inDemo(`invite ${lang}`, sms.text.replace(`https://x${M}`, M));
    inDemo(`button ${lang}`, sms.button);
    inDemo(`dismiss ${lang}`, sms.dismiss);
  }
  inDemo(
    "place id",
    reviewUrl({ reputation: { place_id: "ChIJdemoPlace0001" } })!.replace(
      "ChIJdemoPlace0001",
      M,
    ),
  );
});

Deno.test("3.8: the tour replies the demo shows are the backend's words", () => {
  for (const lang of ["en", "es"]) {
    inDemo(
      `rescheduleOffer ${lang}`,
      tourText.rescheduleOffer({ list: M, lang }),
    );
    inDemo(`notOpen ${lang}`, tourText.notOpen({ list: M, lang }));
    // a reply that only picks from the offer (pickTurn / takePick): "1 or 2", "either", a head-count
    inDemo(`whichOne ${lang}`, tourText.whichOne({ a: M, b: M, lang }));
    inDemo(`tookFirst ${lang}`, tourText.tookFirst({ lang }));
    inDemo(`partyOf ${lang}`, tourText.partyOf({ count: M as never, lang }));
    inDemo(`whichTime ${lang}`, tourText.whichTime({ list: M, lang }));
  }
  inDemo("optedOutNote", tourText.optedOutNote({ by: M, date: M }));
  inDemo("booked en", tourText.booked({ label: M, host: M, lang: "en" }));
  inDemo(
    "rescheduled en",
    tourText.rescheduled({ noun: M, label: M, lang: "en" }),
  );
  inDemo(
    "cancelled en",
    tourText.cancelled({ noun: M, label: M, list: M, lang: "en" }),
  );
});
