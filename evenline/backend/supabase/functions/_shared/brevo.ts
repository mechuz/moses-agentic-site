// Brevo transactional email (https://developers.brevo.com/reference/sendtransacemail).
import { env, optEnv } from "./env.ts";

export class BrevoError extends Error {
  constructor(public status: number, detail: string) {
    super(`Brevo ${status}: ${detail}`);
    this.name = "BrevoError";
  }
}

export interface EmailInput {
  to: { email: string; name?: string };
  subject: string;
  text: string;
  html?: string;
  replyTo?: { email: string; name?: string };
  /** Extra headers, e.g. List-Unsubscribe for non-transactional mail (CAN-SPAM). */
  headers?: Record<string, string>;
  tags?: string[];
}

export async function sendEmail(e: EmailInput): Promise<{ messageId: string }> {
  const body: Record<string, unknown> = {
    sender: { email: env("BREVO_SENDER_EMAIL"), name: optEnv("BREVO_SENDER_NAME", "Family Concierge") },
    to: [e.to.name ? { email: e.to.email, name: e.to.name } : { email: e.to.email }],
    subject: e.subject.slice(0, 250),
    textContent: e.text,
    htmlContent: e.html ?? textToHtml(e.text),
  };
  if (e.replyTo) body.replyTo = e.replyTo;
  if (e.headers) body.headers = e.headers;
  if (e.tags?.length) body.tags = e.tags;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env("BREVO_API_KEY"), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new BrevoError(r.status, d?.message ?? d?.code ?? "request failed");
  return { messageId: String(d.messageId ?? "") };
}

function textToHtml(t: string): string {
  const esc = t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linked = esc.replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`);
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5">${
    linked.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")
  }</div>`;
}
