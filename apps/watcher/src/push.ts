import { encryptNotification, type PushSubscription } from "@block65/webcrypto-web-push";
const encoder = new TextEncoder();
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
function json(value: object) {
  return encode(encoder.encode(JSON.stringify(value)));
}

// Only issue VAPID requests to known browser services. Match the entire
// canonical endpoint, including its token path, before any outbound request.
export function pushEndpoint(input: unknown): string {
  if (
    typeof input !== "string" ||
    input.length > 2048 ||
    !/^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/)[A-Za-z0-9_:-]{20,}={0,2}$/.test(
      input,
    )
  )
    throw new Error("Unsupported push service.");
  return input;
}

export async function identity(secret: string) {
  const jwk: JsonWebKey = JSON.parse(secret);
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);
  const unpack = (s: string) =>
    Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const publicKey = encode(new Uint8Array([4, ...unpack(jwk.x!), ...unpack(jwk.y!)]));
  return { key, publicKey };
}

export type Keys = PushSubscription["keys"];
export type Receipt = {
  link?: string;
  device: string;
  receipt: string;
  type: "delivery" | "test";
  keys: Keys;
};

function unpack(s: string) {
  return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

export function subscriptionKeys(data: unknown): Keys {
  const { auth, p256dh } = (data ?? {}) as Partial<Keys>;
  if (
    typeof auth !== "string" ||
    typeof p256dh !== "string" ||
    !/^[a-zA-Z0-9_-]{22}$/.test(auth) ||
    !/^[a-zA-Z0-9_-]{87}$/.test(p256dh) ||
    encode(unpack(auth)) !== auth ||
    encode(unpack(p256dh)) !== p256dh ||
    unpack(p256dh)[0] !== 4
  )
    throw new Error("Invalid subscription.");
  return { auth, p256dh };
}
export async function checkPublicKey(keys: Keys) {
  await crypto.subtle.importKey("raw", unpack(keys.p256dh), { name: "ECDH", namedCurve: "P-256" }, false, []);
}

export class PushFailure extends Error {
  constructor(
    readonly reason: "transient" | "subscription" | "rejected",
    readonly retryAt = 0,
  ) {
    super("Push unavailable.");
  }
}
function retryAt(header: string | null) {
  if (!header) return 0;
  if (/^\d+$/.test(header)) return Math.min(Number.MAX_SAFE_INTEGER, Date.now() + Number(header) * 1000);
  return Date.parse(header) || 0;
}

// Legacy watches received only an endpoint. New subscriptions get an
// encrypted receipt capability, never a hash, address or management token.
export async function notify(
  input: string,
  secret: string,
  topic: string,
  signal: AbortSignal,
  message?: Receipt,
  ttl = 3600,
) {
  const endpoint = pushEndpoint(input);
  const body = message
    ? await encryptNotification(
        { endpoint, keys: message.keys, expirationTime: null },
        encoder.encode(
          JSON.stringify({
            v: 1,
            type: message.type,
            link: message.link,
            device: message.device,
            receipt: message.receipt,
          }),
        ),
      )
    : new Uint8Array(0);
  const { key, publicKey } = await identity(secret);
  const token =
    json({ typ: "JWT", alg: "ES256" }) +
    "." +
    json({
      aud: new URL(endpoint).origin,
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: "https://github.com/txcanvas/txcanvas.com/issues",
    });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(token));
  const proof = token + "." + encode(new Uint8Array(signature));
  signal.throwIfAborted();
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    headers: {
      Authorization: "vapid t=" + proof + ", k=" + publicKey,
      TTL: String(ttl),
      ...(message ? { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" } : {}),
      Topic: topic,
      Urgency: "normal",
    },
    body,
  });
  void response.body?.cancel().catch(() => undefined);
  if (response.status === 429 || response.status >= 500 || response.status === 408)
    throw new PushFailure("transient", retryAt(response.headers.get("Retry-After")));
  if (response.status === 404 || response.status === 410) throw new PushFailure("subscription");
  return response.ok;
}
