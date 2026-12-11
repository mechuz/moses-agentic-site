// A scripted stand-in for globalThis.fetch: every request is recorded (URL, method, headers, body) and answered by
// the first route whose test matches; an unmatched request fails the test. Also captures console output so a test
// can assert that no token text reaches the logs.

export interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}
export type Route = [
  test: (s: Seen) => boolean,
  answer: (s: Seen) => Response | Promise<Response>,
];

export const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

export function mockFetch(
  routes: Route[],
): { seen: Seen[]; restore: () => void } {
  const seen: Seen[] = [];
  const real = globalThis.fetch;
  globalThis.fetch =
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      const s: Seen = {
        url,
        method: (init?.method ?? "GET").toUpperCase(),
        headers: new Headers(init?.headers),
        body: init?.body == null
          ? ""
          : init.body instanceof URLSearchParams
          ? init.body.toString()
          : String(init.body),
      };
      seen.push(s);
      const r = routes.find(([t]) => t(s));
      if (!r) throw new Error(`unexpected fetch ${s.method} ${url}`);
      return await r[1](s);
    }) as typeof fetch;
  return { seen, restore: () => (globalThis.fetch = real) };
}

/** Everything console.log / warn / error print until restore(). */
export function captureConsole(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const keep = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
  };
  const grab = (...a: unknown[]) =>
    void lines.push(
      a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "),
    );
  console.log = grab;
  console.warn = grab;
  console.error = grab;
  console.info = grab;
  return { lines, restore: () => Object.assign(console, keep) };
}

/** A 32-byte AES key, base64 (fixed, test only). */
export const TEST_TOKEN_KEY = btoa(
  String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i + 1)),
);
