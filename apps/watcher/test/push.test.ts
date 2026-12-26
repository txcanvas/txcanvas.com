import { afterEach, expect, it, vi } from "vitest";
import { identity, notify, pushEndpoint, checkPublicKey, subscriptionKeys } from "../src/push";

const token = "D".repeat(80);
const google = "https://fcm.googleapis.com/fcm/send/a_b-c:" + token;
afterEach(() => vi.unstubAllGlobals());

it.each([
  google,
  "https://updates.push.services.mozilla.com/wpush/v2/" + token + "==",
  "https://web.push.apple.com/" + token,
])("accepts pinned subscription services", (endpoint) => {
  expect(pushEndpoint(endpoint)).toBe(endpoint);
});

it.each([
  "http://localhost/" + token,
  google + "?key=x",
  google + "#x",
  google + "/more",
  google + "%2f",
  google.replace(".com/", ".com.evil.test/"),
  google.replace(".com/", ".com@127.0.0.1/"),
  google.replace("fcm/send", "other"),
  google.replace("https", "http"),
  google + "x".repeat(2048),
])("rejects alternate destinations before sending", async (endpoint) => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await expect(notify(endpoint, "invalid", "topic", new AbortController().signal)).rejects.toThrow(
    "Unsupported",
  );
  expect(request).not.toHaveBeenCalled();
});

async function fixtureKey() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const secret = JSON.stringify(await crypto.subtle.exportKey("jwk", keys.privateKey));
  return { secret, keys };
}
function decode(s: string) {
  return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
it("sends a bodyless, audience-bound, short-lived VAPID request with no redirects", async () => {
  const { keys, secret } = await fixtureKey();
  const { publicKey } = await identity(secret);
  expect(decode(publicKey)).toEqual(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
  const request = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.body).toHaveLength(0);
    expect(init.redirect).toBe("manual");
    expect(url).toBe(google);
    const headers = new Headers(init.headers);
    const jwt = headers.get("authorization")!.split("t=")[1].split(", k=");
    expect(jwt[1]).toBe(publicKey);
    const [typ, payload, sig] = jwt[0].split(".");
    const data = JSON.parse(new TextDecoder().decode(decode(payload)));
    expect(data.aud).toBe(new URL(google).origin);
    expect(data.exp).toBeGreaterThan(Date.now() / 1000);
    expect(data.exp).toBeLessThanOrEqual(Date.now() / 1000 + 3600);
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        keys.publicKey,
        decode(sig),
        new TextEncoder().encode(typ + "." + payload),
      ),
    ).toBe(true);
    expect(headers.get("ttl")).toBe("3600");
    return new Response(null, { status: 201 });
  });
  vi.stubGlobal("fetch", request);
  expect(await notify(google, secret, "random", new AbortController().signal)).toBe(true);
  expect(request).toHaveBeenCalledOnce();
});

it("encrypts a private device receipt and keeps identifiers out of push headers", async () => {
  const { secret } = await fixtureKey();
  const keyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const base64 = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  const keys = subscriptionKeys({
    auth: base64(crypto.getRandomValues(new Uint8Array(16))),
    p256dh: base64(new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey))),
  });
  await checkPublicKey(keys);
  await expect(checkPublicKey({ ...keys, p256dh: "BA" + "A".repeat(85) })).rejects.toThrow();
  const message = {
    link: "b".repeat(32),
    type: "delivery" as const,
    receipt: "d".repeat(32),
    device: "a".repeat(64),
    keys,
  };
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.body).toHaveLength(4096);
    const headers = new Headers(init.headers);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("ttl")).toBe("600");
    for (const value of [message.link, message.receipt, message.device, keys.auth, keys.p256dh]) {
      expect(JSON.stringify(init.headers)).not.toContain(value);
      expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain(value);
    }
    return new Response(null, { status: 201 });
  });
  vi.stubGlobal("fetch", request);
  await expect(notify(google, secret, "topic", new AbortController().signal, message, 600)).resolves.toBe(
    true,
  );
});
it.each([408, 429, 500, 502, 503, 404, 410])(
  "classifies push response %i without leaking provider details",
  async (status) => {
    const { secret } = await fixtureKey();
    const earliest = Date.now() + 120000;
    vi.stubGlobal(
      "fetch",
      async () => new Response("private", { status, headers: { "Retry-After": "120" } }),
    );
    const result = notify(google, secret, "topic", new AbortController().signal);
    if (status === 404 || status === 410)
      await expect(result).rejects.toMatchObject({ reason: "subscription" });
    else {
      await expect(result).rejects.toMatchObject({ reason: "transient" });
      await result.catch((e) => expect(e.retryAt).toBeGreaterThanOrEqual(earliest));
    }
  },
);
