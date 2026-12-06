// Small HTTP helpers shared by the edge functions.
import { optEnv } from "./env.ts";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function xml(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const enc = new TextEncoder();

/** Constant-time comparison of two strings (length leak only). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Server-to-server calls (pg_cron/pg_net, database webhooks, other functions) authenticate with the
 * shared secret EVENLINE_INTERNAL_SECRET in the `x-evenline-secret` header.
 */
export function hasInternalSecret(req: Request): boolean {
  const secret = optEnv("EVENLINE_INTERNAL_SECRET");
  const got = req.headers.get("x-evenline-secret");
  return !!secret && secret.length >= 32 && !!got && timingSafeEqual(got, secret);
}

/** Bearer token from the Authorization header, if any. */
export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

/** Runs `p` after the response is sent when the runtime supports it (Supabase EdgeRuntime), else awaits it. */
export async function background(p: Promise<unknown>): Promise<void> {
  const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) {
    rt.waitUntil(p.catch(() => {}));
    return;
  }
  await p.catch(() => {});
}

/**
 * Starts `p` without waiting for it: kept alive past the response with EdgeRuntime.waitUntil when available
 * (Supabase), otherwise left running on the event loop (plain Deno keeps serving, so it still completes).
 */
export function detach(p: Promise<unknown>): void {
  const guarded = p.catch(() => {});
  const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  rt?.waitUntil?.(guarded);
}
