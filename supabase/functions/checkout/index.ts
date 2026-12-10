// Moses Agentic cart checkout: one Stripe Checkout for everything in the cart (public/vendor/cart.js).
// Deployed as "checkout" in the Moses Supabase project (organization Moses; never the Kirby organization).
// Secrets (set in that project's dashboard, never in this file):
//   STRIPE_SECRET_KEY  a restricted key that can only write Checkout Sessions
//   BUNDLE_COUPON      optional; defaults to AGENTBUNDLE15, the live 15%-off coupon limited to the agent products
// Then set CHECKOUT_API in public/vendor/cart.js to this function's URL.

const PRICES: Record<string, { price: string; kind: "agent" | "website" | "smm"; build?: string }> = {
  "agent-dealdesk": { price: "price_1UfAtEBBXItDCj6zkor1eFxO", kind: "agent" },
  "agent-surveypass": { price: "price_1UiF4wBBXItDCj6zxtsYXoMR", kind: "agent" },
  "agent-cmo": { price: "price_1UfAtKBBXItDCj6zcG0MHx6V", kind: "agent" },
  "agent-cfo": { price: "price_1UfAtRBBXItDCj6z8Dey7bLt", kind: "agent" },
  "agent-acq": { price: "price_1UfAtYBBXItDCj6zmRMLW35J", kind: "agent" },
  "agent-cre": { price: "price_1UfAtUBBXItDCj6zn87nqHXU", kind: "agent" },
  "agent-senior": { price: "price_1UfAtbBBXItDCj6z65UpZ8b8", kind: "agent" },
  "agent-abk": { price: "price_1UiF52BBXItDCj6zz3GoNZEo", kind: "agent" },
  "website-24": { price: "price_1UfAtnBBXItDCj6zsfoU7TkA", kind: "website" },
  "website-12": { price: "price_1UfAuNBBXItDCj6zhUKizupt", kind: "website" },
  "website-m2m": { price: "price_1UfAuQBBXItDCj6znxHZX6FQ", kind: "website", build: "price_1UfAtrBBXItDCj6zy2EjBm2t" },
  "smm-24": { price: "price_1UfAtuBBXItDCj6zLgpZFyZC", kind: "smm" },
  "smm-12": { price: "price_1UfAuVBBXItDCj6zMQbmipZu", kind: "smm" },
  "smm-m2m": { price: "price_1UfAucBBXItDCj6zP4HujMGP", kind: "smm" },
};
const ORIGIN = "https://mosesagentic.com";
const TRIAL_DAYS = 7;
const CORS = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!Deno.env.get("STRIPE_SECRET_KEY")) return json({ error: "not configured" }, 503);
  let codes: string[] = [], email = "";
  try {
    const b = await req.json();
    codes = (b.items || []).filter((c: string) => PRICES[c]);
    if (typeof b.email === "string" && /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(b.email.trim())) email = b.email.trim();
  } catch { return json({ error: "bad request" }, 400); }
  codes = [...new Set(codes)].slice(0, 20);
  // one website plan and one social plan at most; the CMO includes the website (no charge, no build fee)
  const pick = (k: string) => codes.filter((c) => PRICES[c].kind === k);
  const agents = pick("agent"), website = pick("website").slice(-1), smm = pick("smm").slice(-1);
  const cmo = agents.includes("agent-cmo");
  const lines: { price: string; quantity: number }[] = [];
  for (const c of [...agents, ...(cmo ? [] : website), ...smm]) {
    lines.push({ price: PRICES[c].price, quantity: 1 });
    if (PRICES[c].build) lines.push({ price: PRICES[c].build!, quantity: 1 });
  }
  if (!lines.length) return json({ error: "empty cart" }, 400);

  const f = new URLSearchParams();
  f.set("mode", "subscription");
  f.set("managed_payments[enabled]", "false");   // Moses Agentic is the seller, as on every payment link
  lines.forEach((l, i) => { f.set(`line_items[${i}][price]`, l.price); f.set(`line_items[${i}][quantity]`, "1"); });
  f.set("success_url", ORIGIN + "/marketplace/?paid=1");
  f.set("cancel_url", ORIGIN + "/marketplace/");
  f.set("automatic_tax[enabled]", "true");
  f.set("billing_address_collection", "required");
  f.set("phone_number_collection[enabled]", "true");
  f.set("name_collection[business][enabled]", "true");
  f.set("consent_collection[terms_of_service]", "required");
  // Max, December 10, 2026: every product starts with a free 7-day trial. Monthly fees start on day 8;
  // a one-time build fee (month-to-month website) is still charged at checkout.
  f.set("subscription_data[trial_period_days]", String(TRIAL_DAYS));
  f.set("payment_method_collection", "always");
  if (email) f.set("customer_email", email);
  f.set("subscription_data[metadata][cart]", codes.join(","));
  f.set("metadata[cart]", codes.join(","));
  if (cmo && website.length) f.set("subscription_data[metadata][website]", "included with the CMO");
  const coupon = Deno.env.get("BUNDLE_COUPON") || "AGENTBUNDLE15";
  if (agents.length >= 3 && coupon) f.set("discounts[0][coupon]", coupon); else f.set("allow_promotion_codes", "true");

  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: "Bearer " + Deno.env.get("STRIPE_SECRET_KEY"), "Content-Type": "application/x-www-form-urlencoded" },
    body: f,
  });
  const d = await r.json();
  if (!r.ok || !d.url) return json({ error: "stripe", detail: d?.error?.message }, 502);
  return json({ url: d.url });
});
