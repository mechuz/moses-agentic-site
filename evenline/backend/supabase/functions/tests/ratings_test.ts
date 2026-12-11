// Ratings 1-10 (SPEC 3.3) and the Google review invitation (SPEC 3.4): parsing, the fixed texts, the review link.
// The sender / follow-up (DB + messages) is covered in reputation_test.ts.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  CLOSING,
  LOW_RATING_MAX,
  parseRating,
  parseYesNo,
  ratingAck,
  ratingAlertText,
  ratingAsk,
  ratingText,
  reviewInvite,
  reviewUrl,
} from "../_shared/ratings.ts";

const R = (
  score: number | null,
  taken: boolean | null,
  outOfRange = false,
) => ({ score, taken, outOfRange });

Deno.test("parseRating: a number, a yes/no, or both in any order", () => {
  assertEquals(parseRating("8"), R(8, null));
  assertEquals(parseRating("10"), R(10, null));
  assertEquals(parseRating("yes"), R(null, true));
  assertEquals(parseRating("No"), R(null, false));
  assertEquals(parseRating("9 yes"), R(9, true));
  assertEquals(parseRating("8, no"), R(8, false));
  assertEquals(parseRating("10/10 sí"), R(10, true));
  assertEquals(parseRating("no, 3"), R(3, false));
  assertEquals(parseRating("Yes 7"), R(7, true));
  assertEquals(parseRating("seven"), R(7, null));
  assertEquals(parseRating("ocho"), R(8, null));
  assertEquals(parseRating("I'd give it a 9"), R(9, null));
  assertEquals(parseRating("le doy un 10"), R(10, null));
  assertEquals(parseRating("6 out of 10"), R(6, null));
  assertEquals(parseRating("todavía no"), R(null, false));
  assertEquals(parseRating("sí"), R(null, true));
  assertEquals(parseRating("Si"), R(null, true));
});

Deno.test("parseRating: out of range and non-answers", () => {
  assertEquals(parseRating("0"), R(null, null, true));
  assertEquals(parseRating("11"), R(null, null, true));
  assertEquals(parseRating("100"), R(null, null, true));
  assertEquals(parseRating("12 yes"), R(null, true, true));
  assertEquals(parseRating(""), null);
  assertEquals(parseRating("Mom fell again"), null);
  assertEquals(parseRating("room 12"), null);
  assertEquals(parseRating("she needs 2 towels"), null);
  assertEquals(parseRating("what time is lunch"), null);
  assertEquals(parseYesNo("yeah"), true);
  assertEquals(parseYesNo("not yet"), false);
  assertEquals(parseYesNo("yes but she fell"), null);
});

Deno.test("closing messages end a session; anything with a request does not", () => {
  for (
    const t of [
      "thanks",
      "Thank you!",
      "that's all",
      "bye",
      "ok thanks bye",
      "gracias",
      "eso es todo",
      "adiós",
      "Have a good day",
    ]
  ) {
    assert(CLOSING.test(t), t);
  }
  for (
    const t of [
      "thanks, can you send towels",
      "bye, she fell",
      "no thanks",
      "gracias pero no",
    ]
  ) assert(!CLOSING.test(t), t);
});

Deno.test("rating texts (3.3) EN and ES", () => {
  const f = { name: "Riverbend Gardens" };
  assertEquals(
    ratingAsk({ kind: "case", lang: "en", facility: f, number: 41 }),
    "Riverbend Gardens: your request #41 is marked done. How would you rate this, 1 to 10? Reply with a number (10 is best).",
  );
  assertEquals(
    ratingAsk({ kind: "case", lang: "es", facility: f, number: 41 }),
    "Riverbend Gardens: su solicitud n.º 41 está marcada como terminada. ¿Cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor).",
  );
  assertEquals(
    ratingAsk({
      kind: "case",
      lang: "en",
      facility: {
        name: "Riverbend Gardens",
        settings: { short_name: "Riverbend" },
      } as never,
      number: 2,
    })
      .slice(0, 10),
    "Riverbend:",
  );
  assertEquals(
    ratingAsk({ kind: "session", lang: "en" }),
    "Before you go: how would you rate this, 1 to 10? Reply with a number (10 is best).",
  );
  assertEquals(
    ratingAsk({ kind: "session", lang: "es" }),
    "Antes de irse: ¿cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor).",
  );
  assertEquals(
    ratingText.taken("en"),
    "Thank you. Was it taken care of? Reply YES or NO.",
  );
  assertEquals(
    ratingText.taken("es"),
    "Gracias. ¿Se resolvió? Responda SÍ o NO.",
  );
  assertEquals(
    ratingText.scoreAfter("en"),
    "Thank you. And how would you rate this, 1 to 10?",
  );
  assertEquals(
    ratingText.scoreAfter("es"),
    "Gracias. ¿Y cómo lo calificaría, del 1 al 10?",
  );
  assertEquals(
    ratingText.range("en"),
    "Please reply with a number from 1 to 10.",
  );
  assertEquals(
    ratingText.range("es"),
    "Por favor responda con un número del 1 al 10.",
  );
  assertEquals(
    ratingText.voiceScore("en"),
    "Before you go, how would you rate this call from 1 to 10? Say or press a number.",
  );
  assertEquals(ratingText.voiceTaken("es"), "¿Se resolvió? Diga sí o no.");
});

Deno.test("acks: 7-10 yes, 1-6 yes, case no, session no; LOW_RATING_MAX is 6", () => {
  assertEquals(LOW_RATING_MAX, 6);
  const a = (
    score: number | null,
    taken: boolean | null,
    kind: "case" | "session",
    lang = "en",
  ) => ratingAck({ score, taken, kind, admin: "executive director", lang });
  assertEquals(
    a(7, true, "case"),
    "Thank you — I'm glad it was taken care of.",
  );
  assertEquals(
    a(10, true, "session", "es"),
    "Gracias, me alegra que se haya resuelto.",
  );
  assertEquals(
    a(6, true, "case"),
    "Thank you for telling us. I'm sorry it wasn't better. I've let the executive director know, and they'll call you.",
  );
  assertEquals(
    a(1, true, "case", "es"),
    "Gracias por decírnoslo. Lamento que no haya sido mejor. Avisé a la dirección y le llamarán.",
  );
  assertEquals(
    a(9, false, "case"),
    "I'm sorry it wasn't taken care of. I've reopened your request and let the executive director know; they'll call you.",
  );
  assertEquals(
    a(9, false, "case", "es"),
    "Lamento que no se haya resuelto. Reabrí su solicitud y avisé a la dirección; le llamarán.",
  );
  assertEquals(
    a(9, false, "session"),
    "I'm sorry it wasn't taken care of. I've opened a follow-up request and let the executive director know; they'll call you.",
  );
  assertEquals(
    a(null, false, "session", "es"),
    "Lamento que no se haya resuelto. Abrí una solicitud de seguimiento y avisé a la dirección; le llamarán.",
  );
});

Deno.test("review link (3.4): https review_url, else the Place ID form, else none", () => {
  assertEquals(
    reviewUrl({
      reputation: { review_url: "https://g.page/r/example-demo/review" },
    }),
    "https://g.page/r/example-demo/review",
  );
  assertEquals(
    reviewUrl({ reputation: { review_url: "http://insecure.example.com" } }),
    null,
  );
  assertEquals(
    reviewUrl({ reputation: { place_id: "ChIJdemoPlace0001" } }),
    "https://search.google.com/local/writereview?placeid=ChIJdemoPlace0001",
  );
  assertEquals(reviewUrl({ reputation: { place_id: "short" } }), null);
  assertEquals(
    reviewUrl({ reputation: { place_id: "bad place id with spaces" } }),
    null,
  );
  assertEquals(reviewUrl(null), null);
});

Deno.test("review invitation: one sentence for every score, SMS suffix, button and dismiss", () => {
  const f = {
    name: "Riverbend Gardens",
    settings: { reputation: { place_id: "ChIJdemoPlace0001" } },
  } as never;
  const url =
    "https://search.google.com/local/writereview?placeid=ChIJdemoPlace0001";
  assertEquals(reviewInvite(f, "en", "chat"), {
    text:
      `If you'd like to share your experience, you can leave a Google review for Riverbend Gardens: ${url} (optional).`,
    url,
    button: "Leave a Google review",
    dismiss: "No thanks",
  });
  assertEquals(
    reviewInvite(f, "es", "sms")?.text,
    `Si desea compartir su experiencia, puede dejar una reseña en Google de Riverbend Gardens: ${url} (opcional). Responda STOP para no recibir más mensajes.`,
  );
  assertEquals(
    reviewInvite(f, "en", "sms")?.text.endsWith(
      " (optional). Reply STOP to opt out.",
    ),
    true,
  );
  assertEquals(
    reviewInvite(f, "es", "app")?.button,
    "Dejar una reseña en Google",
  );
  assertEquals(reviewInvite(f, "es", "app")?.dismiss, "No, gracias");
  assertEquals(
    reviewInvite({ name: "X", settings: {} } as never, "en", "sms"),
    null,
  );
});

Deno.test("service-recovery alert text (3.3)", () => {
  assertEquals(
    ratingAlertText({
      facility: "Riverbend Gardens",
      caseNumber: 41,
      department: "Housekeeping",
      score: 3,
      taken: false,
      link: "https://console.example.com/#/cases/1",
    }),
    "Riverbend Gardens: service recovery: case #41 (Housekeeping) was rated 3/10 and the family said it was NOT taken care of (reopened). Please call them today. https://console.example.com/#/cases/1",
  );
  assertEquals(
    ratingAlertText({
      facility: "Riverbend Gardens",
      score: 5,
      taken: true,
      link: "L",
    }),
    "Riverbend Gardens: service recovery: a conversation was rated 5/10. Please call them today. L",
  );
});
