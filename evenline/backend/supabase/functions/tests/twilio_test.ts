// Verifies our WebCrypto X-Twilio-Signature implementation against Twilio's official Node helper.
import { assert, assertEquals } from "jsr:@std/assert@1";
import twilio from "npm:twilio@6.4.0";
import {
  candidateUrls,
  computeSignature,
  dial,
  escapeXml,
  gather,
  message,
  say,
  twiml,
  voiceLang,
} from "../_shared/twilio.ts";

const TOKEN = "12345abcdef0123456789abcdef01234"; // test value, not a real credential

Deno.test("signature matches twilio.validateRequest (form POST)", async () => {
  const url =
    "https://abc.supabase.co/functions/v1/line-inbound?step=gather&n=0&t=2";
  const params = {
    CallSid: "CA1234567890ABCDE",
    From: "+12025550199",
    To: "+12025550101",
    SpeechResult: "I'd like to schedule a tour & ask about <pricing>",
    Confidence: "0.92",
    AccountSid: "AC0000",
  };
  const sig = await computeSignature(TOKEN, url, new URLSearchParams(params));
  assert(twilio.validateRequest(TOKEN, sig, url, params));
  assertEquals(sig, twilio.getExpectedTwilioSignature(TOKEN, url, params));
});

Deno.test("signature fails when a parameter is tampered with", async () => {
  const url = "https://abc.supabase.co/functions/v1/line-inbound";
  const params = {
    MessageSid: "SM1",
    Body: "hello",
    From: "+12025550199",
    To: "+12025550101",
  };
  const sig = await computeSignature(TOKEN, url, new URLSearchParams(params));
  assert(
    !twilio.validateRequest(TOKEN, sig, url, { ...params, Body: "hello!" }),
  );
});

Deno.test("candidate URLs include the public base", () => {
  const req = new Request("http://internal:9000/line-inbound?step=gather&n=1", {
    method: "POST",
  });
  const urls = candidateUrls(
    req,
    "line-inbound",
    "https://abc.supabase.co/functions/v1/",
  );
  assertEquals(
    urls[0],
    "https://abc.supabase.co/functions/v1/line-inbound?step=gather&n=1",
  );
  assert(urls.includes("https://internal/line-inbound?step=gather&n=1"));
});

Deno.test("TwiML is escaped and well formed", () => {
  const l = voiceLang("en");
  const doc = twiml(
    gather("https://x/fn?step=gather&n=0", l, [
      say("Tom & Jerry <3", l),
      say("Para español, diga español.", voiceLang("es")),
    ]),
    dial("+12025550111", {
      action: "https://x/fn?step=dial-status&x=+12025550111",
    }),
  );
  assert(
    doc.startsWith(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech"',
    ),
  );
  assert(doc.includes("Tom &amp; Jerry &lt;3"));
  assert(doc.includes('action="https://x/fn?step=gather&amp;n=0"'));
  assert(doc.includes('language="es-US"') && doc.includes("Polly.Lupe-Neural"));
  assert(doc.includes("<Number>+12025550111</Number>"));
  assertEquals(
    twiml(message("a\u0007b")),
    '<?xml version="1.0" encoding="UTF-8"?><Response><Message>ab</Message></Response>',
  );
  assertEquals(escapeXml(`"'`), "&quot;&apos;");
});
