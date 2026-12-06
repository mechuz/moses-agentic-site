// Environment access. Secrets are set with `supabase secrets set` (never committed).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY are injected by the platform.

export class ConfigError extends Error {
  constructor(name: string) {
    super(`Missing required environment variable ${name}`);
    this.name = "ConfigError";
  }
}

/** Required variable: throws ConfigError (callers turn it into a 503, never a crash loop). */
export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v || !v.trim()) throw new ConfigError(name);
  return v.trim();
}

/** Optional variable with fallback. */
export function optEnv(name: string, fallback?: string): string | undefined {
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : fallback;
}

/** Public base URL of the functions, e.g. https://<ref>.supabase.co/functions/v1 (no trailing slash). */
export function functionsBaseUrl(): string {
  return env("PUBLIC_FUNCTIONS_URL").replace(/\/+$/, "");
}

/** Model used by the concierge. Overridable for staged roll-outs, defaults to the spec'd model. */
export function anthropicModel(): string {
  return optEnv("ANTHROPIC_MODEL", "claude-sonnet-5-5")!;
}
