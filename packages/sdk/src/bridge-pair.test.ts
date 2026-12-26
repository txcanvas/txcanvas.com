import { arbGateways, bridgeTokenPairs, type DraftChainId } from "@txcanvas/core";
import { padHex, toFunctionSelector, toHex, type Hex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyBridgePair } from "./bridge-pair";

const bridge = "0x4200000000000000000000000000000000000010";
const word = (value: number) => toHex(value, { size: 32 });
const iface = (...methods: string[]) =>
  toHex(
    methods.reduce((value, method) => value ^ BigInt(toFunctionSelector(method)), 0n),
    { size: 4 },
  );
const mint = "mint(address,uint256)";
const burn = "burn(address,uint256)";
const legacy = iface("l1Token()", mint, burn);
const modern = iface("remoteToken()", "bridge()", mint, burn);
const erc165 = toFunctionSelector("supportsInterface(bytes4)");

function setup(l2: DraftChainId = 10) {
  const controller = new AbortController();
  const pair = bridgeTokenPairs(l2)[0];
  const request = {
    l2,
    symbol: pair.symbol,
    signal: controller.signal,
    l1Url: "https://l1.invalid/",
    l2Url: "https://l2.invalid/",
    offline: false,
    confirmed: true,
  };
  const replies = {
    chain: toHex(l2),
    l1Decimals: word(pair.decimals),
    l2Decimals: word(pair.decimals),
    legacy: word(1),
    modern: word(1),
    erc165: word(1),
    invalid: word(0),
    token: padHex(pair.l1),
    authority: padHex(bridge),
    paused: word(0),
    l1Gateway: padHex(arbGateways.l1),
    l2Gateway: padHex(arbGateways.l2),
    mapping: padHex(pair.l2),
  };
  const methods: string[] = [];
  const probes: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const req = new Request(url, init);
    const { id, method, params } = await req.json();
    methods.push(method);
    const parent = req.url === request.l1Url;
    const block = parent ? "0x21" : "0x42";
    function call(to: Hex, data: Hex) {
      const selector = data.slice(0, 10);
      probes.push(selector);
      if (selector === toFunctionSelector("getGateway(address)")) {
        expect(to.toLowerCase()).toBe((parent ? arbGateways.l1Router : arbGateways.l2Router).toLowerCase());
        expect(data.slice(10)).toBe(padHex(pair.l1).slice(2).toLowerCase());
        return parent ? replies.l1Gateway : replies.l2Gateway;
      }
      if (selector === toFunctionSelector("calculateL2TokenAddress(address)")) {
        expect(to.toLowerCase()).toBe((parent ? arbGateways.l1 : arbGateways.l2).toLowerCase());
        return replies.mapping;
      }
      expect(to.toLowerCase()).toBe((parent ? pair.l1 : pair.l2).toLowerCase());
      if (selector === toFunctionSelector("decimals()"))
        return parent ? replies.l1Decimals : replies.l2Decimals;
      expect(parent).toBe(false);
      if (selector === erc165) {
        const id = "0x" + data.slice(10, 18);
        probes.push(id);
        if (id === erc165) return replies.erc165;
        if (id === "0xffffffff") return replies.invalid;
        if (id === legacy) return replies.legacy;
        if (id === modern) return replies.modern;
      }
      if (selector === toFunctionSelector("paused()")) return replies.paused;
      if (
        selector === toFunctionSelector("l1Address()") ||
        selector === toFunctionSelector("remoteToken()") ||
        selector === toFunctionSelector("l1Token()")
      )
        return replies.token;
      if (selector === toFunctionSelector("bridge()") || selector === toFunctionSelector("l2Bridge()"))
        return replies.authority;
      throw new Error("Unexpected token read.");
    }
    const result = (() => {
      if (method === "eth_chainId") return parent ? "0x1" : replies.chain;
      if (method === "eth_blockNumber") return block;
      expect(method).toBe("eth_call");
      expect(params[1]).toBe(block);
      return call(params[0].to, params[0].data);
    })();
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  return { methods, probes, request, controller, replies };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bridge pair verification", () => {
  it("requires consent, registered mainnet routing and matching chain IDs before token reads", async () => {
    const f = setup();
    for (const patch of [
      { offline: true },
      { confirmed: false },
      { l2: 11155420 },
      { l2: 1 },
      { symbol: "ETH" },
      { l1Url: "" },
      { l2Url: "" },
      { signal: AbortSignal.abort() },
    ] as const)
      await expect(verifyBridgePair({ ...f.request, ...patch })).rejects.toThrow();
    expect(f.methods).toEqual([]);
    f.replies.chain = "0x1";
    await expect(verifyBridgePair(f.request)).rejects.toThrow(/chain ID/);
    expect(f.methods).toEqual(["eth_chainId", "eth_chainId"]);
  });

  it("pins reads to each chain and checks the legacy getters first for dual-interface tokens", async () => {
    const f = setup();
    await verifyBridgePair(f.request);
    expect(f.methods.slice(0, 4)).toEqual([
      "eth_chainId",
      "eth_chainId",
      "eth_blockNumber",
      "eth_blockNumber",
    ]);
    expect(f.probes).toContain(legacy);
    expect(f.probes).toContain(toFunctionSelector("l1Token()"));
    expect(f.probes).toContain(toFunctionSelector("l2Bridge()"));
    expect(f.probes).not.toContain(modern);
    expect(f.probes).not.toContain(toFunctionSelector("paused()"));
  });

  it("accepts a modern mintable token only after checking its remote token and bridge", async () => {
    const f = setup(8453);
    f.replies.legacy = word(0);
    await verifyBridgePair(f.request);
    expect(f.probes).toContain(modern);
    expect(f.probes).toContain(toFunctionSelector("remoteToken()"));
    expect(f.probes).toContain(toFunctionSelector("bridge()"));
    expect(f.probes).not.toContain(toFunctionSelector("l1Token()"));
  });

  it("rejects mismatched, malformed, unsupported and ambiguous token responses", async () => {
    for (const patch of [
      { l1Decimals: word(6) },
      { l2Decimals: word(6) },
      { l2Decimals: "0x12" },
      { erc165: word(0) },
      { invalid: word(1) },
      { legacy: word(2) },
      { legacy: word(0), modern: word(0) },
      { authority: word(1) },
      { token: word(1) },
      { legacy: word(0), authority: word(1) },
      { legacy: word(0), token: word(1) },
      { legacy: word(1) + "00" },
    ]) {
      const f = setup(130);
      Object.assign(f.replies, patch);
      await expect(verifyBridgePair(f.request)).rejects.toThrow();
    }
  });

  it("checks pause status for USDzC on Zora", async () => {
    const f = setup(7777777);
    await verifyBridgePair(f.request);
    expect(f.probes).toContain(toFunctionSelector("paused()"));
    f.replies.paused = word(1);
    await expect(verifyBridgePair(f.request)).rejects.toThrow(/USDzC/);
  });

  it("checks both Arbitrum gateway mappings and the deployed token's Ethereum reference", async () => {
    const f = setup(42161);
    await verifyBridgePair(f.request);
    expect(
      f.probes.filter((selector) => selector === toFunctionSelector("getGateway(address)")),
    ).toHaveLength(2);
    expect(f.probes).toContain(toFunctionSelector("l1Address()"));
    expect(f.probes).not.toContain(erc165);
    for (const patch of [
      { token: word(1) },
      { mapping: word(1) },
      { l1Gateway: word(1) },
      { l2Gateway: word(1) },
    ]) {
      const fixture = setup(42161);
      Object.assign(fixture.replies, patch);
      await expect(verifyBridgePair(fixture.request)).rejects.toThrow(/Arbitrum/);
    }
  });
});
