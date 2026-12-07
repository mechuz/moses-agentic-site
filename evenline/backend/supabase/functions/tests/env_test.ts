// Configuration: the concierge's model has no default in code. ANTHROPIC_MODEL must be set, and a missing
// value is a ConfigError that names the variable (the concierge then hands the caller to a person).
import {
  assertEquals,
  assertStringIncludes,
  assertThrows,
} from "jsr:@std/assert@1";
import { anthropicModel, ConfigError, env } from "../_shared/env.ts";

function withEnv(name: string, value: string | undefined, fn: () => void) {
  const before = Deno.env.get(name);
  if (value === undefined) Deno.env.delete(name);
  else Deno.env.set(name, value);
  try {
    fn();
  } finally {
    if (before === undefined) Deno.env.delete(name);
    else Deno.env.set(name, before);
  }
}

Deno.test("ANTHROPIC_MODEL is required: missing or blank is a ConfigError that names it", () => {
  for (const value of [undefined, "", "   "]) {
    withEnv("ANTHROPIC_MODEL", value, () => {
      const e = assertThrows(() => anthropicModel(), ConfigError);
      assertStringIncludes(e.message, "ANTHROPIC_MODEL");
      assertStringIncludes(e.message, "set it to the model your account uses");
      assertEquals(e.name, "ConfigError");
    });
  }
});

Deno.test("ANTHROPIC_MODEL is used exactly as set (trimmed)", () => {
  withEnv("ANTHROPIC_MODEL", "  example-model-id  ", () => {
    assertEquals(anthropicModel(), "example-model-id");
  });
});

Deno.test("other required variables keep their plain message", () => {
  withEnv("EVENLINE_TEST_REQUIRED", undefined, () => {
    const e = assertThrows(() => env("EVENLINE_TEST_REQUIRED"), ConfigError);
    assertEquals(
      e.message,
      "Missing required environment variable EVENLINE_TEST_REQUIRED",
    );
  });
});
