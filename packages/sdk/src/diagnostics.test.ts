import { chainRegistry, encodeCall, rpcDefaults, type DraftChainId, type Transaction } from "@txcanvas/core";
import { encodeErrorResult, parseAbi, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReadClient, createSepoliaClient, MAINNET_RPC_URL, SEPOLIA_RPC_URL } from "./index";

const sender = "0x1111111111111111111111111111111111111111";
const target = "0x2222222222222222222222222222222222222222";
const receiver = "0x3333333333333333333333333333333333333333";
const owner = "0x4444444444444444444444444444444444444444";
const tx: Transaction = { to: target, data: "0x", value: 5n };
const sepolia = "0xaa36a7";

type RequestBody = { id: number; method: string; params?: unknown[] };
function mockRpc(reply: (method: string) => unknown) {
  const requests: RequestBody[] = [];
  const urls = new Set<string>();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    urls.add(request.url);
    const body: RequestBody = await request.json();
    requests.push(body);
    const result = reply(body.method);
    const payload =
      result === undefined
        ? { error: { code: -32601, message: "internal URL and untrusted details" } }
        : { result };
    return Response.json({ jsonrpc: "2.0", id: body.id, ...payload });
  });
  return { requests, urls };
}

afterEach(() => vi.unstubAllGlobals());

const ok = (returnData = "0x") => ({ status: "0x1", gasUsed: "0x5208", returnData });
const word = (value: number) => ok(toHex(value, { size: 32 }));
function simulation(calls: unknown[]) {
  return mockRpc((method) => (method === "eth_chainId" ? sepolia : [{ calls }]));
}

describe("simulated changes", () => {
  it("uses the observed deltas, not the amount in the draft", async () => {
    const { requests, urls } = simulation([word(10), word(0), ok(), word(5), word(2)]);
    const report = await createSepoliaClient().diagnose(tx, sender);
    expect(report).toMatchObject({ failed: false, gasUsed: 21000n });
    expect(report.changes).toEqual([
      { kind: "ETH", address: sender, before: 10n, after: 5n, delta: -5n },
      { kind: "ETH", address: target, before: 0n, after: 2n, delta: 2n },
    ]);
    expect([...urls]).toEqual([new URL(SEPOLIA_RPC_URL).href]);
    expect(requests.map((r) => r.method)).toEqual(["eth_chainId", "eth_simulateV1"]);
    expect(requests[1].params).toMatchObject([
      {
        validation: false,
        blockStateCalls: [
          {
            calls: [
              expect.anything(),
              expect.anything(),
              { from: sender, to: target, value: "0x5", data: "0x" },
              expect.anything(),
              expect.anything(),
            ],
          },
        ],
      },
      "latest",
    ]);
  });

  it("flags a false token result and unavailable balance reads without manufacturing a zero", async () => {
    const data = encodeCall("transfer(address,uint256)", JSON.stringify([receiver, 9]));
    simulation([word(1), word(2), word(10), ok(), word(0), word(1), word(2), word(10), word(2)]);
    const report = await createSepoliaClient().diagnose({ ...tx, data }, sender);
    expect(report).toMatchObject({ method: "transfer", tokenResult: false, failed: false });
    expect(report.changes[2]).toMatchObject({ kind: "Token", address: sender, delta: 0n });
    expect(report.changes[3]).toMatchObject({ address: receiver, before: null, after: 2n, delta: null });
  });

  it.each([
    { fn: "approve(address,uint256)", args: [receiver, 10], holder: sender, spender: receiver },
    {
      fn: "transferFrom(address,address,uint256)",
      args: [owner, receiver, 15],
      holder: owner,
      spender: sender,
    },
  ])("checks the owner and spender for $fn", async ({ fn, args, holder, spender }) => {
    const data = encodeCall(fn, JSON.stringify(args));
    const { requests } = simulation([
      word(1),
      word(2),
      word(30),
      word(40),
      word(25),
      word(1),
      word(1),
      word(2),
      word(15),
      word(55),
      word(10),
    ]);
    const report = await createSepoliaClient().diagnose({ ...tx, data }, sender);
    expect(report.tokenResult).toBe(true);
    expect(report.changes[4]).toMatchObject({
      kind: "Allowance",
      address: holder,
      spender,
      delta: -15n,
    });
    const allowance = encodeCall("allowance(address,address)", JSON.stringify([holder, spender]));
    expect(JSON.stringify(requests[1].params).split(allowance)).toHaveLength(3);
  });

  it("decodes standard ERC-20 failures without surfacing a node's message", async () => {
    const data = encodeErrorResult({
      abi: parseAbi(["error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)"]),
      errorName: "ERC20InsufficientBalance",
      args: [sender, 1n, 200n],
    });
    const failure = { status: "0x0", error: { data, message: "spoof" }, gasUsed: "0xaaaa", returnData: "0x" };
    simulation([word(1), word(2), failure, word(1), word(2)]);
    const report = await createSepoliaClient().diagnose(tx, sender);
    expect(report.failed).toBe(true);
    expect(report.reason).toBe("ERC20InsufficientBalance · 1 available, 200 needed (base units).");
  });

  it("rejects incomplete blocks without inferring any changes", async () => {
    simulation([word(1), word(2), ok()]);
    await expect(createSepoliaClient().diagnose(tx, sender)).rejects.toThrow("No diagnostic result");
  });

  it("identifies unsupported RPCs without retrying or sending the draft elsewhere", async () => {
    const { requests } = mockRpc((method) => (method === "eth_chainId" ? sepolia : undefined));
    await expect(createSepoliaClient().diagnose(tx, sender)).rejects.toThrow(
      "This Sepolia RPC does not support eth_simulateV1. Try basic simulation.",
    );
    expect(requests).toHaveLength(2);
  });
});

const feeReplies: Record<string, unknown> = {
  eth_chainId: sepolia,
  eth_getTransactionCount: "0x7",
  eth_estimateGas: "0x5208",
  eth_maxPriorityFeePerGas: "0x1",
  eth_getBlockByNumber: { baseFeePerGas: "0x3b9aca00" },
};

describe("read client and fee suggestions", () => {
  it.each([
    1, 11155111, 10, 11155420, 8453, 84532, 42161, 421614, 130, 1301, 7777777, 999999999, 480, 4801, 34443,
    919, 57073, 59144, 763373, 59141, 1868, 4326, 1946, 6343, 2818, 360, 4663, 2910, 11011, 46630, 1750, 747474, 1740, 737373, 167000, 324, 5371, 167013, 312, 5373, 43111, 743111, 1890, 1891, 81224, 812242, 288, 28882, 3343, 33431,
  ] as const)(
    "uses the selected chain's endpoint, call fields and diagnostic contract on chain %i",
    async (chainId) => {
      const chain = chainRegistry[chainId];
      let reported = toHex(chainId);
      const { requests, urls } = mockRpc((method) => {
        if (method === "eth_chainId") return reported;
        if (method === "eth_call") return "0x1234";
        if (method === "eth_gasPrice") return "0x3";
        if (method === "eth_simulateV1") return [{ calls: [word(10), word(0), ok(), word(5), word(5)] }];
        return feeReplies[method];
      });
      const client = createReadClient(chainId);
      expect(requests).toHaveLength(0);
      await expect(client.simulate(tx, sender)).resolves.toEqual({
        gas: 21_000n,
        gasPrice: 3n,
        fee: 63_000n,
        result: "0x1234",
      });
      await expect(client.suggestFees(tx, sender)).resolves.toMatchObject({ nonce: "7", gasLimit: "21000" });
      const expected = { from: sender, to: target, data: tx.data, value: "0x5" };
      const calls = requests.filter((r) => ["eth_call", "eth_estimateGas"].includes(r.method));
      expect(calls).toHaveLength(3);
      for (const request of calls) expect(request.params?.[0]).toEqual(expected);
      const multicall = chain.contracts?.multicall3?.address;
      if (multicall) {
        await expect(client.diagnose(tx, sender)).resolves.toMatchObject({ failed: false, gasUsed: 21000n });
        const probe = { to: multicall };
        expect(requests.at(-1)?.params?.[0]).toMatchObject({
          blockStateCalls: [{ calls: [probe, probe, expected, probe, probe] }],
        });
      } else {
        await expect(client.diagnose(tx, sender)).rejects.toThrow(/No Multicall3/);
      }
      expect([...urls]).toEqual([new URL(rpcDefaults[chainId]).href]);
      expect(requests.filter((r) => r.method === "eth_chainId")).toHaveLength(multicall ? 3 : 2);
      reported = chainId === 1 ? "0xa" : "0x1";
      const before = requests.length;
      const name = chainId === 1 ? "Mainnet" : chain.name;
      await expect(client.simulate(tx, sender)).rejects.toThrow(name + " (chain ID " + chainId + ")");
      expect(requests.slice(before).map((r) => r.method)).toEqual(["eth_chainId"]);
    },
  );

  it("rejects unregistered chains without falling back to an Ethereum endpoint", () => {
    const { requests } = mockRpc(() => "0x1");
    expect(() => createReadClient(137 as DraftChainId)).toThrow("Unsupported network");
    expect(requests).toHaveLength(0);
  });

  it("raises the public Sepolia getBlockNumber estimate to the file export floor", async () => {
    mockRpc((method) => (method === "eth_estimateGas" ? "0x3c85" : feeReplies[method]));
    const result = await createSepoliaClient().suggestFees({ ...tx, value: 0n, data: "0x42cbb15c" }, sender);
    expect(result.gasLimit).toBe("21160");
  });
  it("checks mainnet, uses the pending nonce and keeps one wei of priority", async () => {
    const { requests, urls } = mockRpc((method) => (method === "eth_chainId" ? "0x1" : feeReplies[method]));
    const client = createReadClient(1);
    expect(requests).toEqual([]);
    await expect(client.suggestFees(tx, sender)).resolves.toEqual({
      nonce: "7",
      gasLimit: "21000",
      maxFeeGwei: "2.000000001",
      priorityFeeGwei: "0.000000001",
    });
    expect([...urls]).toEqual([new URL(MAINNET_RPC_URL).href]);
    expect(requests[0].method).toBe("eth_chainId");
    expect(requests).toHaveLength(5);
    expect(requests.find((r) => r.method === "eth_getTransactionCount")?.params).toEqual([sender, "pending"]);
    expect(requests.find((r) => r.method === "eth_estimateGas")?.params).toEqual([
      { from: sender, to: target, data: "0x", value: "0x5" },
    ]);
    expect(requests.find((r) => r.method === "eth_getBlockByNumber")?.params).toEqual(["latest", false]);
  });

  it.each([
    ["eth_getTransactionCount", "0x20000000000000"],
    ["eth_estimateGas", "0x1"],
    ["eth_getBlockByNumber", {}],
    ["eth_maxPriorityFeePerGas", 1],
  ])("rejects an invalid %s result", async (field, value) => {
    mockRpc((method) => (method === field ? value : feeReplies[method]));
    await expect(createSepoliaClient().suggestFees(tx, sender)).rejects.toThrow(
      "fee suggestions unavailable",
    );
  });

  it("rejects an unexpected network before disclosing any inputs", async () => {
    const { requests } = mockRpc(() => sepolia);
    const client = createReadClient(1);
    await expect(client.suggestFees(tx, sender)).rejects.toThrow("Mainnet (chain ID 1)");
    await expect(client.diagnose(tx, sender)).rejects.toThrow("Mainnet (chain ID 1)");
    await expect(client.getBalance(sender)).rejects.toThrow("Mainnet (chain ID 1)");
    expect(requests.map((r) => r.method)).toEqual(["eth_chainId", "eth_chainId", "eth_chainId"]);
  });

  it("stops after a network session ends during the chain check", async () => {
    const session = new AbortController();
    const { requests } = mockRpc(() => {
      session.abort();
      return "0x1";
    });
    const client = createReadClient(1, undefined, session.signal);
    await expect(client.suggestFees(tx, sender)).rejects.toThrow("network session has ended");
    await expect(client.diagnose(tx, sender)).rejects.toThrow("network session has ended");
    expect(requests.map((r) => r.method)).toEqual(["eth_chainId"]);
  });
});
