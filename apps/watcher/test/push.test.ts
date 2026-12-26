import { afterEach, expect, it, vi } from "vitest";
import { identity, notify, pushEndpoint } from "../src/push";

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
