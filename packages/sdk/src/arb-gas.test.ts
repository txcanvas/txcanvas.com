import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  parseAbiParameters,
  size,
  toFunctionSelector,
  toHex,
  type Hex,
} from "viem";
import { arbGateways, arbTokenPairs, buildArbTokenDeposit } from "@txcanvas/core";
import { suggestArbFees } from "./arb-gas";

const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const pair = arbTokenPairs[0];
const amount = 25000000n;
const baseFee = 12500000000n;
const price = 12345678n;
const gas = 175000n;
const nodeAbi = parseAbi([
  "function estimateRetryableTicket(address,uint256,address,uint256,address,address,bytes)",
]);

function setup() {
  const controller = new AbortController();
  const request = {
    pair,
    sender,
    recipient,
    amount,
    l1Url: "https://l1.invalid/",
    l2Url: "https://l2.invalid/",
    offline: false,
    confirmed: true,
    signal: controller.signal,
  };
  const replies = {
    l1: "0x1",
    l2: "0xa4b1",
    l1Gateway: arbGateways.l1,
    l2Gateway: arbGateways.l2,
    mapping: pair.l2,
    token: pair.l1,
    decimals: pair.decimals,
    hook: "0x" as Hex,
    code: "0x",
    feeDelta: 0n,
    gas,
    price,
  };
  const methods: string[] = [];
  const outbound = () => {
    const deploy = encodeAbiParameters(parseAbiParameters("bytes,bytes,bytes"), [
      "0x1234",
      "0x4321",
      toHex(pair.decimals, { size: 32 }),
    ]);
    const data = encodeAbiParameters(parseAbiParameters("bytes,bytes"), [deploy, replies.hook]);
    return encodeFunctionData({
      abi: parseAbi(["function finalizeInboundTransfer(address,address,address,uint256,bytes) payable"]),
      args: [pair.l1, sender, recipient, amount, data],
    });
  };
  const submission = () => (1400n + 6n * BigInt(size(outbound()))) * baseFee;
  let estimateData: Hex = "0x";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { id, method, params } = await new Request(url, init).json();
    methods.push(method);
    const l1 = String(url) === request.l1Url;
    const result = (() => {
      if (method === "eth_chainId") return l1 ? replies.l1 : replies.l2;
      if (method === "eth_getBlockByNumber" && l1)
        return { number: "0x15", baseFeePerGas: toHex(baseFee), transactions: [] };
      if (method === "eth_blockNumber" && !l1) return "0x17";
      if (method === "eth_getCode" && l1) return replies.code;
      if (method === "eth_gasPrice" && !l1) return toHex(replies.price);
      if (method === "eth_estimateGas" && !l1) {
        expect(params[0].to.toLowerCase()).toBe("0x00000000000000000000000000000000000000c8");
        estimateData = params[0].data;
        return toHex(replies.gas);
      }
      if (method === "eth_call") {
        expect(params[1]).toBe(l1 ? "0x15" : "0x17");
        const selector = params[0].data.slice(0, 10);
        const to = params[0].to.toLowerCase();
        const address = (value: Hex) => encodeAbiParameters(parseAbiParameters("address"), [value]);
        if (selector === toFunctionSelector("getGateway(address)")) {
          expect(to).toBe((l1 ? arbGateways.l1Router : arbGateways.l2Router).toLowerCase());
          return address(l1 ? replies.l1Gateway : replies.l2Gateway);
        }
        if (selector === toFunctionSelector("calculateL2TokenAddress(address)")) {
          expect(to).toBe((l1 ? arbGateways.l1 : arbGateways.l2).toLowerCase());
          return address(replies.mapping);
        }
        if (!l1 && selector === toFunctionSelector("l1Address()")) return address(replies.token);
        if (!l1 && selector === toFunctionSelector("decimals()"))
          return toHex(replies.decimals, { size: 32 });
        if (
          l1 &&
          selector === toFunctionSelector("getOutboundCalldata(address,address,address,uint256,bytes)")
        ) {
          return encodeAbiParameters(parseAbiParameters("bytes"), [outbound()]);
        }
        if (l1 && selector === toFunctionSelector("calculateRetryableSubmissionFee(uint256,uint256)")) {
          expect(to).toBe("0x4dbd4fc535ac27206064b68ffcf827b0a60bab3f");
          return toHex(submission() + replies.feeDelta, { size: 32 });
        }
      }
      throw new Error("Unexpected RPC method.");
    })();
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  return { request, methods, controller, replies, submission, outbound, estimate: () => estimateData };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Arbitrum retryable fee suggestions", () => {
  it("checks both chains and estimates the exact destination gateway payload without approvals", async () => {
    const f = setup();
    const fees = await suggestArbFees(f.request);
    expect(f.methods.slice(0, 2)).toEqual(["eth_chainId", "eth_chainId"]);
    expect(fees).toEqual({
      gasLimit: "175000",
      maxFeeGwei: "0.074074068",
      maxSubmissionCostWei: String(f.submission() * 4n),
    });
    expect(buildArbTokenDeposit({ ...f.request, fees }).tx.value).toBe(
      gas * price * 6n + f.submission() * 4n,
    );
    const args = decodeFunctionData({ abi: nodeAbi, data: f.estimate() }).args;
    expect(args).toEqual([arbGateways.l1, 10n ** 18n, arbGateways.l2, 0n, recipient, sender, f.outbound()]);
    expect(f.methods.some((name) => /send|sign/i.test(name))).toBe(false);
  });

  it("does not disclose fields without validated input, online consent and matching chains", async () => {
    const f = setup();
    for (const patch of [
      { offline: true },
      { confirmed: false },
      { recipient: "" },
      { sender: "" },
      { amount: 0n },
    ]) {
      await expect(suggestArbFees({ ...f.request, ...patch })).rejects.toThrow();
    }
    expect(f.methods).toEqual([]);
    f.replies.l2 = "0x1";
    await expect(suggestArbFees(f.request)).rejects.toThrow(/chain ID/);
    expect(f.methods).toEqual(["eth_chainId", "eth_chainId"]);
    f.controller.abort();
    await expect(suggestArbFees(f.request)).rejects.toThrow();
    expect(f.methods).toHaveLength(2);
  });

  it("stops before gas estimation on a migrated gateway, altered metadata, alias or unexpected hook", async () => {
    for (const patch of [
      { l1Gateway: recipient },
      { l2Gateway: sender },
      { mapping: recipient },
      { decimals: 18 },
      { token: recipient },
      { hook: "0x12" },
      { code: "0xef0100" },
      { code: "" },
    ]) {
      const f = setup();
      Object.assign(f.replies, patch);
      await expect(suggestArbFees(f.request)).rejects.toThrow();
      expect(f.methods).not.toContain("eth_estimateGas");
    }
  });

  it("rejects inconsistent Inbox responses and excessive or missing gas estimates", async () => {
    for (const patch of [{ feeDelta: 1n }, { gas: 0n }, { price: 0n }, { price: 10n ** 18n }]) {
      const f = setup();
      Object.assign(f.replies, patch);
      await expect(suggestArbFees(f.request)).rejects.toThrow();
    }
  });
});
