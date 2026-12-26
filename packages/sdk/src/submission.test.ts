import { inspectSignedTransaction, type DraftChainId, type SignedReview } from "@txcanvas/core";
import { serializeTransaction, toHex, zeroHash } from "viem";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSubmissionClient, signWithWallet } from "./submission";

// Synthetic envelope with placeholder signature components. No signing credentials are used.
const tx = {
  chainId: 11155111,
  type: "eip1559",
  to: "0x1111111111111111111111111111111111111111",
  value: 1n,
  data: "0x",
  gas: 21_000n,
  nonce: 7,
  maxFeePerGas: 30_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
} as const;
const raw = serializeTransaction(tx, { r: "0x01", s: "0x01", yParity: 0 });
const chain = "0xaa36a7";
const endpoint = "https://mock.invalid/private";
let review: SignedReview;

beforeAll(async () => {
  review = await inspectSignedTransaction(raw);
});
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
});
afterEach(() => vi.unstubAllGlobals());

type WalletRequest = { method: string; params?: unknown[] };
function mockWallet(reply: () => unknown = () => raw, file = review) {
  const state = { account: file.from, chain: toHex(file.unsigned.chainId) };
  const requests: WalletRequest[] = [];
  const provider = {
    async request(req: WalletRequest) {
      requests.push(req);
      if (req.method === "eth_chainId") return state.chain;
      if (req.method === "eth_accounts") return [state.account];
      if (req.method === "eth_signTransaction") return reply();
      throw new Error("Unexpected wallet method");
    },
  };
  const controller = new AbortController();
  const sign = (hex: string = file.unsigned.hex) =>
    signWithWallet(provider, file.unsigned.chainId, state.account, hex, controller.signal);
  return { state, requests, sign, controller };
}

describe("sign-only wallet boundary", () => {
  it("checks the wallet before and after requesting the exact reviewed fields", async () => {
    const { requests, sign } = mockWallet(() => ({ raw }));
    await expect(sign()).resolves.toEqual(review);
    expect(requests.map(({ method }) => method)).toEqual([
      "eth_chainId",
      "eth_accounts",
      "eth_signTransaction",
      "eth_chainId",
      "eth_accounts",
    ]);
    expect(requests[2].params).toEqual([{ ...JSON.parse(review.unsigned.json), from: review.from }]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a wrong draft or wallet chain before requesting a signature", async () => {
    const { state, requests, sign } = mockWallet();
    await expect(sign(serializeTransaction({ ...tx, chainId: 1 }))).rejects.toThrow(/another network/);
    expect(requests).toHaveLength(0);
    state.chain = "0x1";
    await expect(sign()).rejects.toThrow(/network or account changed/);
    expect(requests.map(({ method }) => method)).toEqual(["eth_chainId", "eth_accounts"]);
  });

  it("rejects a different nonce, signer or account changed during the prompt", async () => {
    const other = mockWallet();
    await expect(other.sign(serializeTransaction({ ...tx, nonce: 8 }))).rejects.toThrow(/differs/);
    other.state.account = tx.to;
    await expect(other.sign()).rejects.toThrow(/differs/);
    const changed = mockWallet(() => {
      changed.state.account = tx.to;
      return raw;
    });
    await expect(changed.sign()).rejects.toThrow(/network or account changed/);
  });

  it("discards otherwise valid signed bytes if the wallet moved to a different supported chain", async () => {
    const wallet = mockWallet(() => {
      wallet.state.chain = toHex(84532);
      return raw;
    });
    await expect(wallet.sign()).rejects.toThrow(/network or account changed/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("discards late results and skips prompts for cancelled reviews", async () => {
    const before = mockWallet();
    before.controller.abort();
    await expect(before.sign()).rejects.toThrow(/cancelled/);
    expect(before.requests).toHaveLength(0);
    const during = mockWallet(() => {
      during.controller.abort();
      return raw;
    });
    await expect(during.sign()).rejects.toThrow(/cancelled/);
    expect(during.requests).toHaveLength(3);
  });

  it("does not fall back to sending on rejection, unsupported signing or missing HEX", async () => {
    for (const [code, message] of [
      [4001, /Signature declined/],
      [-32601, /without sending/],
    ] as const) {
      const { sign, requests } = mockWallet(() => {
        throw { code, message: "private wallet error" };
      });
      await expect(sign()).rejects.toThrow(message);
      expect(requests.map(({ method }) => method)).toEqual([
        "eth_chainId",
        "eth_accounts",
        "eth_signTransaction",
      ]);
    }
    await expect(mockWallet(() => ({ hash: zeroHash })).sign()).rejects.toThrow(/signed HEX/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

type RpcRequest = { jsonrpc: string; id: number; method: string; params: unknown[] };
function mockRpc(reply: (req: RpcRequest) => unknown, chainId: DraftChainId = tx.chainId) {
  const requests: RpcRequest[] = [];
  const session = new AbortController();
  const cancelled = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const request: RpcRequest = JSON.parse(String(init.body));
      requests.push(request);
      const result = reply(request);
      return result instanceof Response ? result : Response.json({ jsonrpc: "2.0", id: request.id, result });
    }),
  );
  const client = createSubmissionClient(chainId, endpoint, session.signal);
  const broadcast = (file = review) => client.broadcast(file, cancelled.signal);
  return { requests, session, cancelled, broadcast, client };
}

describe("mocked raw submission and receipt checks", () => {
  it.each([1, 11155111, 10, 11155420, 8453, 84532, 42161, 421614, 130, 1301, 7777777, 999999999, 480, 4801, 34443, 919, 57073, 59144, 763373, 59141, 1868, 4326, 1946, 6343, 2818, 360, 4663, 2910, 11011, 46630, 1750, 747474, 1740, 737373, 167000, 324, 5371, 167013, 312, 5373, 43111, 743111, 1890, 1891, 81224, 812242, 288, 28882, 3343, 33431] as const)(
    "binds the wallet, reviewed type 2 bytes, broadcast and receipt to chain %i",
    async (chainId) => {
      const bytes = serializeTransaction({ ...tx, chainId }, { r: "0x01", s: "0x01", yParity: 0 });
      const selected = await inspectSignedTransaction(bytes);
      const wallet = mockWallet(() => bytes, selected);
      await expect(wallet.sign()).resolves.toEqual(selected);
      expect(wallet.requests.map((r) => r.method)).toEqual([
        "eth_chainId",
        "eth_accounts",
        "eth_signTransaction",
        "eth_chainId",
        "eth_accounts",
      ]);
      expect(wallet.requests[2].params).toEqual([
        { ...JSON.parse(selected.unsigned.json), from: selected.from, chainId: toHex(chainId) },
      ]);
      expect(fetch).not.toHaveBeenCalled();

      let reported = toHex(chainId);
      const rpc = mockRpc(({ method }) => {
        if (method === "eth_chainId") return reported;
        if (method === "eth_sendRawTransaction") return selected.hash;
        if (method === "eth_getTransactionReceipt")
          return { transactionHash: selected.hash, status: "0x1", blockNumber: "0x7", l1Fee: "0x10" };
      }, chainId);
      await expect(rpc.broadcast(selected)).resolves.toBe(selected.hash);
      await expect(rpc.client.receipt(selected.hash)).resolves.toEqual({ success: true, block: 7n });
      expect(rpc.requests.map(({ method, params }) => [method, params])).toEqual([
        ["eth_chainId", []],
        ["eth_sendRawTransaction", [bytes]],
        ["eth_chainId", []],
        ["eth_getTransactionReceipt", [selected.hash]],
      ]);
      reported = chainId === 1 ? "0xa" : "0x1";
      await expect(rpc.broadcast(selected)).rejects.toThrow("network mismatch");
      await expect(rpc.client.receipt(selected.hash)).rejects.toThrow("network mismatch");
      expect(rpc.requests.slice(4).map((r) => r.method)).toEqual(["eth_chainId", "eth_chainId"]);
    },
  );

  it("rejects unregistered networks before requesting wallet or network access", async () => {
    const id = 137 as DraftChainId;
    const provider = { request: vi.fn() };
    const signal = new AbortController().signal;
    expect(() => createSubmissionClient(id, endpoint, signal)).toThrow("Unsupported network");
    await expect(signWithWallet(provider, id, review.from, review.unsigned.hex, signal)).rejects.toThrow(
      "Unsupported network",
    );
    expect(provider.request).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("submits only once when two requests for the same hash overlap", async () => {
    const { broadcast, requests } = mockRpc(({ method }) => (method === "eth_chainId" ? chain : review.hash));
    const first = broadcast();
    await expect(broadcast()).rejects.toThrow("already in progress");
    await expect(first).resolves.toBe(review.hash);
    expect(requests.map((r) => r.method)).toEqual(["eth_chainId", "eth_sendRawTransaction"]);
  });

  it("checks the network first, submits only the reviewed bytes and confirms the local hash", async () => {
    const { broadcast, requests } = mockRpc(({ method }) => (method === "eth_chainId" ? chain : review.hash));
    await expect(broadcast()).resolves.toBe(review.hash);
    expect(requests).toEqual([
      { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
      { jsonrpc: "2.0", id: 2, method: "eth_sendRawTransaction", params: [raw] },
    ]);
    expect(fetch).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({
        method: "POST",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      }),
    );
  });

  it("rechecks the network, sender, hash and unsigned bytes before contacting the RPC", async () => {
    const { requests, broadcast } = mockRpc(() => chain);
    const signal = new AbortController().signal;
    const mainnet = createSubmissionClient(1, endpoint, signal);
    await expect(mainnet.broadcast(review, signal)).rejects.toThrow(/reviewed/);
    await expect(broadcast({ ...review, from: tx.to })).rejects.toThrow(/reviewed/);
    await expect(broadcast({ ...review, hash: zeroHash })).rejects.toThrow(/reviewed/);
    const unsigned = { ...review.unsigned, hex: serializeTransaction({ ...tx, nonce: 8 }) };
    await expect(broadcast({ ...review, unsigned })).rejects.toThrow(/reviewed/);
    expect(requests).toHaveLength(0);
  });

  it("stops on a wrong-chain endpoint without disclosing the transaction or hash", async () => {
    const { client, broadcast, requests } = mockRpc(() => "0x1");
    await expect(broadcast()).rejects.toThrow(/network mismatch/);
    await expect(client.receipt(review.hash)).rejects.toThrow(/network mismatch/);
    expect(requests.map(({ method }) => method)).toEqual(["eth_chainId", "eth_chainId"]);
  });

  it("stops when a network session ends or the review is cancelled during chain verification", async () => {
    const ended = mockRpc(() => chain);
    ended.session.abort();
    await expect(ended.broadcast()).rejects.toThrow(/cancelled/);
    expect(ended.requests).toHaveLength(0);
    const during = mockRpc(() => {
      during.cancelled.abort();
      return chain;
    });
    await expect(during.broadcast()).rejects.toThrow(/cancelled/);
    expect(during.requests.map(({ method }) => method)).toEqual(["eth_chainId"]);
  });

  it("never retries an ambiguous submission or exposes a provider error", async () => {
    for (const result of [
      zeroHash,
      null,
      Response.json({ id: 7, jsonrpc: "2.0", result: review.hash }),
      Response.json({ id: 2, jsonrpc: "2.0", error: { message: "private RPC details" } }),
      new Response("private response", { status: 503 }),
      new Error("private transport details"),
    ]) {
      const { requests, broadcast } = mockRpc(({ method }) => {
        if (method === "eth_chainId") return chain;
        if (result instanceof Error) throw result;
        return result;
      });
      await expect(broadcast()).rejects.toThrow(
        /^(RPC returned a different hash|Submission was not confirmed)\..*retry\.$/,
      );
      expect(requests.map(({ method }) => method)).toEqual(["eth_chainId", "eth_sendRawTransaction"]);
    }
  });

  it("distinguishes pending, success and revert while checking the chain on every lookup", async () => {
    const receipt = { transactionHash: review.hash, blockNumber: "0x2a" };
    const results = [null, { ...receipt, status: "0x1" }, { ...receipt, status: "0x0" }];
    const { client, requests } = mockRpc(({ method }) =>
      method === "eth_chainId" ? chain : results.shift(),
    );
    await expect(client.receipt(review.hash)).resolves.toBeNull();
    await expect(client.receipt(review.hash)).resolves.toEqual({ success: true, block: 42n });
    await expect(client.receipt(review.hash)).resolves.toEqual({ success: false, block: 42n });
    expect(requests.map(({ method, params }) => [method, params])).toEqual(
      Array(3)
        .fill([
          ["eth_chainId", []],
          ["eth_getTransactionReceipt", [review.hash]],
        ])
        .flat(),
    );
  });

  it("rejects malformed hashes and unexpected or incomplete receipt fields", async () => {
    const receipt = { transactionHash: review.hash, status: "0x1", blockNumber: "0x1" };
    let response = receipt;
    const { client, requests } = mockRpc(({ method }) => (method === "eth_chainId" ? chain : response));
    await expect(client.receipt("0x1234")).rejects.toThrow(/32-byte/);
    expect(requests).toHaveLength(0);
    for (const patch of [
      { transactionHash: zeroHash },
      { status: "0x2" },
      { blockNumber: "0x01" },
      { blockNumber: "0x10000000000000000" },
      { blockNumber: "" },
    ]) {
      response = { ...receipt, ...patch };
      await expect(client.receipt(review.hash)).rejects.toThrow(/valid receipt/);
    }
  });
});
