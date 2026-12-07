// Push senders: JWT signing verified against generated keys; FCM / APNs requests checked against a mocked fetch.
// (The live Google and Apple endpoints are not called from tests.)
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import {
  apnsPayload,
  ApnsSender,
  fcmMessage,
  FcmSender,
  importEcKey,
  importRsaKey,
  type PushSender,
  pushSender,
  pushStatus,
  setPushSender,
  signJwt,
} from "../_shared/push.ts";

const dec = new TextDecoder();
const enc = new TextEncoder();

function unb64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(
    s.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (s.length % 4)) % 4),
  );
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const part = (jwt: string, i: number) =>
  JSON.parse(dec.decode(unb64url(jwt.split(".")[i])));

async function pkcs8Pem(key: CryptoKey): Promise<string> {
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", key));
  let bin = "";
  for (const b of der) bin += String.fromCharCode(b);
  return `-----BEGIN PRIVATE KEY-----\n${
    btoa(bin).match(/.{1,64}/g)!.join("\n")
  }\n-----END PRIVATE KEY-----\n`;
}

const rsa = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const ec = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
);
const rsaPem = await pkcs8Pem(rsa.privateKey);
const ecPem = await pkcs8Pem(ec.privateKey);

async function verifies(
  jwt: string,
  alg: AlgorithmIdentifier | EcdsaParams,
  key: CryptoKey,
): Promise<boolean> {
  const [h, c, s] = jwt.split(".");
  return await crypto.subtle.verify(
    alg,
    key,
    unb64url(s),
    enc.encode(`${h}.${c}`),
  );
}

type Call = { url: string; init: RequestInit };
function mockFetch(
  handler: (url: string, init: RequestInit) => Response,
): { fn: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fn = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init: init ?? {} });
    return Promise.resolve(handler(url, init ?? {}));
  }) as typeof fetch;
  return { fn, calls };
}
const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const headersOf = (c: Call) => c.init.headers as Record<string, string>;

Deno.test("RS256 JWT verifies with the matching public key (PEM, escaped PEM, base64 PEM)", async () => {
  for (const pem of [rsaPem, rsaPem.replace(/\n/g, "\\n"), btoa(rsaPem)]) {
    const jwt = await signJwt({ alg: "RS256", typ: "JWT" }, {
      iss: "svc@example.com",
      iat: 1,
    }, await importRsaKey(pem));
    assertEquals(part(jwt, 0), { alg: "RS256", typ: "JWT" });
    assertEquals(part(jwt, 1), { iss: "svc@example.com", iat: 1 });
    assert(await verifies(jwt, { name: "RSASSA-PKCS1-v1_5" }, rsa.publicKey));
  }
});

Deno.test("ES256 JWT is a raw r||s signature that verifies (APNs format)", async () => {
  const jwt = await signJwt({ alg: "ES256", kid: "KEY1234567" }, {
    iss: "TEAM123456",
    iat: 1,
  }, await importEcKey(ecPem));
  assertEquals(unb64url(jwt.split(".")[2]).length, 64);
  assert(await verifies(jwt, { name: "ECDSA", hash: "SHA-256" }, ec.publicKey));
  const tampered = jwt.slice(0, -2) + (jwt.endsWith("A") ? "BB" : "AA");
  assert(
    !(await verifies(
      tampered,
      { name: "ECDSA", hash: "SHA-256" },
      ec.publicKey,
    )),
  );
});

const serviceAccount = {
  client_email: "push@evenline-demo.iam.gserviceaccount.com",
  private_key: rsaPem,
  project_id: "evenline-demo",
  token_uri: "https://oauth2.example.test/token",
};

Deno.test("FCM: service-account token exchange (cached) and HTTP v1 send", async () => {
  const m = mockFetch((url) =>
    url.startsWith("https://oauth2.example.test")
      ? jsonRes(200, { access_token: "ya29.test", expires_in: 3600 })
      : jsonRes(200, { name: "projects/evenline-demo/messages/1" })
  );
  const s = new FcmSender(m.fn, () => serviceAccount);
  assert(s.configured());
  const msg = {
    title: "P1 — Test",
    body: "Emergency page",
    urgent: true,
    collapseId: "case-1",
    data: { kind: "p1", case_id: "c1" },
  };
  assertEquals((await s.send("fcm-token-1", msg)).status, "sent");
  assertEquals((await s.send("fcm-token-2", msg)).status, "sent");

  const oauth = m.calls.filter((c) =>
    c.url.startsWith("https://oauth2.example.test")
  );
  assertEquals(oauth.length, 1, "access token is cached");
  const form = new URLSearchParams(String(oauth[0].init.body));
  assertEquals(
    form.get("grant_type"),
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
  );
  const assertion = form.get("assertion")!;
  assert(
    await verifies(assertion, { name: "RSASSA-PKCS1-v1_5" }, rsa.publicKey),
  );
  assertEquals(
    part(assertion, 1).scope,
    "https://www.googleapis.com/auth/firebase.messaging",
  );
  assertEquals(part(assertion, 1).aud, "https://oauth2.example.test/token");

  const send = m.calls.find((c) => c.url.includes("fcm.googleapis.com"))!;
  assertEquals(
    send.url,
    "https://fcm.googleapis.com/v1/projects/evenline-demo/messages:send",
  );
  assertEquals(headersOf(send).Authorization, "Bearer ya29.test");
  const body = JSON.parse(String(send.init.body));
  assertEquals(body.message.token, "fcm-token-1");
  assertEquals(body.message.android.priority, "HIGH");
  assertEquals(body.message.android.collapse_key, "case-1");
  assertEquals(body.message.data, { kind: "p1", case_id: "c1" });
});

Deno.test("FCM: dead tokens are reported as invalid, other errors as failed", async () => {
  const cases: [Response, string][] = [
    [
      jsonRes(404, {
        error: {
          status: "NOT_FOUND",
          details: [{ errorCode: "UNREGISTERED" }],
        },
      }),
      "invalid_token",
    ],
    [
      jsonRes(400, {
        error: {
          status: "INVALID_ARGUMENT",
          message:
            "The registration token is not a valid FCM registration token",
        },
      }),
      "invalid_token",
    ],
    [
      jsonRes(400, {
        error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload" },
      }),
      "failed",
    ],
    [jsonRes(503, { error: { status: "UNAVAILABLE" } }), "failed"],
  ];
  for (const [res, expected] of cases) {
    const m = mockFetch((url) =>
      url.startsWith("https://oauth2.example.test")
        ? jsonRes(200, { access_token: "t", expires_in: 3600 })
        : res.clone()
    );
    assertEquals(
      (await new FcmSender(m.fn, () => serviceAccount).send("tok", {
        title: "t",
        body: "b",
      })).status,
      expected,
    );
  }
  const unconfigured = new FcmSender(
    mockFetch(() => jsonRes(200, {})).fn,
    () => null,
  );
  assertEquals(
    (await unconfigured.send("tok", { title: "t", body: "b" })).status,
    "not_configured",
  );
});

const apnsEnv: Record<string, string> = {
  APNS_KEY_ID: "KEY1234567",
  APNS_TEAM_ID: "TEAM123456",
  APNS_PRIVATE_KEY: ecPem,
  APNS_BUNDLE_ID: "com.example.evenline",
  APNS_ENV: "sandbox",
};

Deno.test("APNs: token-based request with topic, push type, priority and a verifiable provider token", async () => {
  const m = mockFetch(() => new Response(null, { status: 200 }));
  const a = new ApnsSender(m.fn, (k) => apnsEnv[k]);
  assertEquals(
    (await a.send("abcdef0123456789", {
      title: "P1",
      body: "Emergency",
      urgent: true,
      collapseId: "case-1",
    })).status,
    "sent",
  );
  const c = m.calls[0];
  assertEquals(
    c.url,
    "https://api.sandbox.push.apple.com/3/device/abcdef0123456789",
  );
  const h = headersOf(c);
  assertEquals(h["apns-topic"], "com.example.evenline");
  assertEquals(h["apns-push-type"], "alert");
  assertEquals(h["apns-priority"], "10");
  assertEquals(h["apns-collapse-id"], "case-1");
  const jwt = h.authorization.replace(/^bearer /, "");
  assertEquals(part(jwt, 0), { alg: "ES256", kid: "KEY1234567" });
  assertEquals(part(jwt, 1).iss, "TEAM123456");
  assert(await verifies(jwt, { name: "ECDSA", hash: "SHA-256" }, ec.publicKey));
  assertEquals(
    JSON.parse(String(c.init.body)).aps["interruption-level"],
    "time-sensitive",
  );
});

Deno.test("APNs: provider token reused for 50 minutes, then refreshed", async () => {
  const a = new ApnsSender(
    mockFetch(() => new Response(null, { status: 200 })).fn,
    (k) => apnsEnv[k],
  );
  const t0 = await a.providerToken(1_000_000);
  assertEquals(await a.providerToken(1_000_000 + 49 * 60), t0);
  assertNotEquals(await a.providerToken(1_000_000 + 51 * 60), t0);
});

Deno.test("APNs: unregistered / bad tokens are invalid; throttling is a transient failure", async () => {
  const cases: [Response, string][] = [
    [jsonRes(410, { reason: "Unregistered" }), "invalid_token"],
    [jsonRes(400, { reason: "BadDeviceToken" }), "invalid_token"],
    [jsonRes(400, { reason: "DeviceTokenNotForTopic" }), "invalid_token"],
    [jsonRes(429, { reason: "TooManyRequests" }), "failed"],
  ];
  for (const [res, expected] of cases) {
    const a = new ApnsSender(
      mockFetch(() => res.clone()).fn,
      (k) => apnsEnv[k],
    );
    assertEquals(
      (await a.send("abcdef0123456789", { title: "t", body: "b" })).status,
      expected,
    );
  }
  assertEquals(
    (await new ApnsSender(mockFetch(() => jsonRes(200, {})).fn, () => undefined)
      .send("x", { title: "t", body: "b" })).status,
    "not_configured",
  );
});

Deno.test("payloads: routine vs urgent", () => {
  assertEquals(apnsPayload({ title: "t", body: "b" }), {
    aps: {
      alert: { title: "t", body: "b" },
      sound: "default",
      "interruption-level": "active",
    },
  });
  const fcm = fcmMessage("tok", { title: "t", body: "b" });
  assertEquals((fcm.android as { priority: string }).priority, "NORMAL");
  assertEquals(
    (fcm.webpush as { headers: { Urgency: string } }).headers.Urgency,
    "normal",
  );
});

Deno.test("sender registry is pluggable", async () => {
  const original = pushSender("web");
  const sent: string[] = [];
  const fake: PushSender = {
    name: "fake",
    configured: () => true,
    send: (token) => {
      sent.push(token);
      return Promise.resolve({ status: "sent" });
    },
  };
  try {
    setPushSender("web", fake);
    assertEquals(pushStatus().web, true);
    assertEquals(
      (await pushSender("web").send("w1", { title: "t", body: "b" })).status,
      "sent",
    );
    assertEquals(sent, ["w1"]);
  } finally {
    setPushSender("web", original);
  }
});
