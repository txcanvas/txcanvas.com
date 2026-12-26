import { afterEach, describe, expect, it, vi } from "vitest";
import { trackWithdrawal } from "./withdrawals";

const request = {
  parent: 1,
  source: 130,
  hash: "0x" + "1".repeat(64),
  parentUrl: "https://l1.example.test/",
  sourceUrl: "https://l2.example.test/",
  confirmed: true,
  offline: false,
  signal: new AbortController().signal,
} as const;

afterEach(() => vi.unstubAllGlobals());

function mockRpc(l1: string, l2: string) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const { id, method, params } = await req.json();
    const parent = req.url === request.parentUrl;
    calls.push([parent ? "L1" : "L2", method, ...(params ?? [])].join(" "));
    const result = method === "eth_chainId" ? (parent ? l1 : l2) : null;
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  return calls;
}

describe("two-network withdrawal consent", () => {
  it("rejects stale, malformed, mismatched and unconfirmed requests before contacting providers", async () => {
    const calls = mockRpc("0x1", "0x82");
    for (const override of [
      { offline: true },
      { confirmed: false },
      { parent: 11155111 },
      { source: 1 },
      { signal: AbortSignal.abort() },
      { hash: "0x1234" },
      { hash: "0x" + "0".repeat(64) },
      { proofSubmitter: "not an address" },
      { source: 43111, proofSubmitter: "0x" + "1".repeat(40) },
      { source: 42161, proofSubmitter: "0x" + "1".repeat(40) },
    ] as const)
      await expect(trackWithdrawal({ ...request, ...override })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it.each([
    ["0x1", "0xa"],
    ["0xaa36a7", "0x82"],
  ])("stops before sending a hash to %s / %s", async (l1, l2) => {
    const calls = mockRpc(l1, l2);
    await expect(trackWithdrawal(request)).rejects.toThrow(/network/);
    expect(calls.sort()).toEqual(["L1 eth_chainId", "L2 eth_chainId"]);
  });

  it.each([
    [130, "0x82"],
    [42161, "0xa4b1"],
    [43111, "0xa867"],
  ] as const)("sends the hash only to the chosen L2 on %d", async (source, id) => {
    const calls = mockRpc("0x1", id);
    const report = await trackWithdrawal({ ...request, source });
    expect(report.status).toBe("pending");
    expect(report.action).toBeUndefined();
    expect(calls.slice(0, 2).sort()).toEqual(["L1 eth_chainId", "L2 eth_chainId"]);
    expect(calls.slice(2)).toEqual(["L2 eth_getTransactionReceipt " + request.hash]);
  });
});
