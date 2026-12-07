// Environment access. Secrets are set with `supabase secrets set` (never committed).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY are injected by the platform.

export class ConfigError extends Error {
  constructor(name: string, hint?: string) {
    super(
      `Missing required environment variable ${name}${hint ? `: ${hint}` : ""}`,
    );
    this.name = "ConfigError";
  }
}

/** Required variable: throws ConfigError (callers turn it into a 503, never a crash loop). */
export function env(name: string, hint?: string): string {
  const v = Deno.env.get(name);
  if (!v || !v.trim()) throw new ConfigError(name, hint);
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

/**
 * Model the concierge calls. Required, with no default in code: set ANTHROPIC_MODEL to the model your account
 * uses. Like ANTHROPIC_API_KEY it is read on first use; when it is missing the turn fails with a ConfigError
 * and the caller is handed to a person (the concierge's normal model-failure path).
 */
export function anthropicModel(): string {
  return env(
    "ANTHROPIC_MODEL",
    "set it to the model your account uses (supabase secrets set ANTHROPIC_MODEL=...)",
  );
}
