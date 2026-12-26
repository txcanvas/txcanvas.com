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

// RFC 8292 restricted subscriptions. The service worker needs only a wake-up.
// Never include a transaction identifier, even in a topic or URL parameter.
export async function notify(input: string, secret: string, topic: string, signal: AbortSignal) {
  const endpoint = pushEndpoint(input);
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
      TTL: "3600",
      Topic: topic,
      Urgency: "normal",
    },
    body: new Uint8Array(0),
  });
  void response.body?.cancel().catch(() => undefined);
  if (response.status === 429 || response.status >= 500 || response.status === 408)
    throw new Error("Push temporarily unavailable.");
  return response.ok;
}
