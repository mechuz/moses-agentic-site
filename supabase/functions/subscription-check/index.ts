// Moses Agentic: tells a checkout page whether this email, or this client's proposal, already has a subscription.
// Deployed as "subscription-check" in the Moses Supabase project (never the Kirby organization).
// Uses the same restricted STRIPE_SECRET_KEY as "checkout" and "plan-checkout". Answers yes or no only; never returns client details.

const ORIGIN = "https://mosesagentic.com";
const CORS = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const get = async (path: string) => {
  const r = await fetch("https://api.stripe.com/v1/" + path, { headers: { Authorization: "Bearer " + Deno.env.get("STRIPE_SECRET_KEY") } });
  return { ok: r.ok, status: r.status, d: await r.json() };
};
const ENDED = ["canceled", "incomplete", "incomplete_expired"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  const email = typeof body.email === "string" && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(body.email.trim()) ? body.email.trim().slice(0, 200) : "";
  const ref = typeof body.ref === "string" ? body.ref.replace(/[^a-z0-9-]/gi, "").slice(0, 80) : "";
  if (!email && !ref) return json({ error: "bad request" }, 400);

  const found = new Map<string, string>();   // subscription id -> "email" or "client"
  const emails = email ? [...new Set([email, email.toLowerCase()])] : [];
  for (const e of emails) {
    const r = await get("checkout/sessions?limit=100&status=complete&customer_details[email]=" + encodeURIComponent(e));
    if (!r.ok) { console.error("sessions by email", r.status, r.d?.error?.message); return json({ error: "stripe" }, 502); }
    for (const s of r.d.data) if (s.mode === "subscription" && s.subscription) found.set(s.subscription, "email");
  }
  if (ref) {
    let after = "";
    for (let i = 0; i < 5; i++) {
      const r = await get("checkout/sessions?limit=100&status=complete" + (after ? "&starting_after=" + after : ""));
      if (!r.ok) { console.error("sessions by client", r.status, r.d?.error?.message); return json({ error: "stripe" }, 502); }
      for (const s of r.d.data) if (s.mode === "subscription" && s.subscription && s.metadata?.reference === ref && !found.has(s.subscription)) found.set(s.subscription, "client");
      if (!r.d.has_more) break;
      after = r.d.data[r.d.data.length - 1].id;
    }
  }
  // A subscription that has ended does not count. If the key may not read subscriptions, a completed checkout counts.
  let match = "", exact = true;
  for (const [id, how] of found) {
    const r = await get("subscriptions/" + id);
    if (!r.ok) { exact = false; console.error("subscription read", r.status, r.d?.error?.message); }
    if (r.ok && ENDED.includes(r.d.status)) continue;
    if (how === "email") { match = "email"; break; }
    match = match || how;
  }
  return json({ already: !!match, match: match || undefined, exact });
});
