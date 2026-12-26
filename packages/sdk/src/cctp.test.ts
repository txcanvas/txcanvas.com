import {
  buildCctpClaim,
  cctpEvidence,
  cctpNetwork,
  type DraftChainId,
  cctpMessenger,
  cctpTransmitter,
  chainRegistry,
} from "@txcanvas/core";
import { concatHex, padHex, toFunctionSelector, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteCctpFee, trackCctp, requestCctpReattestation } from "./cctp";

const hash = "0x" + "ab".repeat(32);
const nonce = toHex(77n, { size: 32 });
const attestation = "0x" + "11".repeat(64) + "1b";
const destinationUrl = "https://rpc.invalid";
const iris = "https://iris-api.circle.com/v2";
const route = { source: 1, destination: 8453, offline: false, confirmed: true } as const;
const fee = { ...route, fast: true, amount: "123.456789", signal: new AbortController().signal };
const track = { ...route, hash, destinationUrl, signal: new AbortController().signal };
const word = (value: bigint) => toHex(value, { size: 32 });
const uint32 = (value: number) => toHex(value, { size: 4 });

function complete(destination: DraftChainId = 8453, expiry = 100n, sourceDomain = 0) {
  const { chains, messenger } = cctpNetwork(destination);
  const source = chains.find((c) => c.domain === sourceDomain)!;
  const target = chains.find((c) => c.chainId === destination)!;
  const message = concatHex([
    uint32(1),
    uint32(source.domain),
    uint32(target.domain),
    nonce,
    padHex(cctpNetwork(source.chainId).messenger),
    padHex(messenger),
    word(0n),
    uint32(1000),
    uint32(1000),
    uint32(1),
    padHex(source.usdc),
    padHex("0x1111111111111111111111111111111111111111"),
    word(1_000_000n),
    padHex("0x2222222222222222222222222222222222222222"),
    word(100n),
    word(50n),
    word(expiry),
  ]);
  return { cctpVersion: 2, status: "complete", message, attestation, eventNonce: nonce };
}

it("quotes, renews and simulates only against Circle sandbox and test deployments", async () => {
  const network = cctpNetwork(11155111),
    sandbox = "https://iris-api-sandbox.circle.com/v2";
  const pair = { source: 11155111, destination: 84532 } as const;
  const payload = complete(pair.destination);
  const send = mock(
    Response.json([{ finalityThreshold: 1000, minimumFee: 1 }]),
    toHex(84532),
    irisMessage(payload),
    "0x12",
    word(0n),
    word(1n),
  );
  await quoteCctpFee({ ...fee, ...pair });
  const report = await trackCctp({ ...track, ...pair });
  expect(report).toMatchObject({ status: "ready", claim: { tx: { to: network.transmitter } } });
  expect(send.mock.calls[0][0]).toBe(sandbox + "/burn/USDC/fees/0/6");
  expect(send.mock.calls[2][0]).toBe(sandbox + "/messages/0?transactionHash=" + hash);
  expect(
    send.mock.calls
      .slice(-2)
      .every(
        ([, init]) =>
          JSON.parse(String(init.body)).params[0].to.toLowerCase() === network.transmitter.toLowerCase(),
      ),
  ).toBe(true);
  const mismatch = mock(toHex(84532), irisMessage(complete()));
  await expect(trackCctp({ ...track, ...pair })).rejects.toThrow(/selected/);
  expect(mismatch).toHaveBeenCalledTimes(2);
  const renewal = mock(Response.json({ nonce }));
  await requestCctpReattestation({ ...track, ...pair, nonce });
  expect(renewal.mock.calls[0][0]).toBe(sandbox + "/reattest/" + nonce);
});
// All cases stub fetch. A missing fixture fails the test instead of reaching a network.
function mock(...responses: (Response | string)[]) {
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const result = responses.shift();
    if (!result) throw new Error("Unexpected request");
    if (result instanceof Response) return result;
    const { id } = JSON.parse(String(init.body));
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  vi.stubGlobal("fetch", send);
  return send;
}

const irisMessage = (message: unknown) => Response.json({ sourceTxHash: hash, messages: [message] });
const chain = toHex(8453);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CCTP receipt evidence and destination-only retries", () => {
  const destinationHash = word(320n);
  const sourceUrl = "https://source.invalid";
  const request = { ...track, destinationHash, sourceUrl };
  function fixture(sourceId: DraftChainId = 1, destinationId: DraftChainId = 8453) {
    const sourceDomain = cctpNetwork(sourceId).chains.find((c) => c.chainId === sourceId)!.domain;
    const irisData = complete(destinationId, 100n, sourceDomain);
    const evidence = cctpEvidence(irisData.message);
    const claim = buildCctpClaim({ source: sourceId, destination: destinationId, ...irisData });
    function receipt(source: boolean) {
      const fields = {
        blockHash: word(source ? 31n : 32n),
        blockNumber: "0x51",
        transactionHash: source ? hash : destinationHash,
        transactionIndex: "0x0",
      };
      const logs = (source ? [evidence.sent] : [evidence.mint, evidence.payout, evidence.received]).map(
        (event, i) => ({
          ...fields,
          ...event,
          topics: event.topics.map((t) => (t ?? padHex(claim.recipient)).toLowerCase() as `0x${string}`),
          logIndex: toHex(i),
          removed: false,
        }),
      );
      return {
        ...fields,
        status: "0x1",
        from: claim.sender,
        to: source ? cctpNetwork(sourceId).messenger : cctpNetwork(destinationId).transmitter,
        logs,
      };
    }
    const burn = receipt(true),
      mint = receipt(false);
    const failed = {
      hash: destinationHash,
      input: claim.tx.data,
      to: claim.tx.to,
      value: "0x0",
      blockHash: mint.blockHash,
      blockNumber: mint.blockNumber,
      transactionIndex: mint.transactionIndex,
      from: mint.from,
    };
    const header = (tx: typeof burn) => ({
      number: tx.blockNumber,
      hash: tx.blockHash,
      transactions: [tx.transactionHash],
    });
    const burnBlock = header(burn),
      mintBlock = header(mint);
    function serve(used = 1n, height = "0x63", simulate = 1n) {
      const send = vi.fn(async (url: string, init: RequestInit) => {
        if (url === iris + "/messages/" + sourceDomain + "?transactionHash=" + hash)
          return irisMessage(irisData);
        const { id, method, params } = JSON.parse(String(init.body));
        const src = url === sourceUrl;
        if (!src && url !== destinationUrl) throw Error("Unexpected URL");
        const result =
          method === "eth_chainId"
            ? toHex(src ? sourceId : destinationId)
            : method === "eth_blockNumber"
              ? height
              : method === "eth_getTransactionReceipt"
                ? src
                  ? burn
                  : mint
                : method === "eth_getBlockByNumber"
                  ? src
                    ? burnBlock
                    : mintBlock
                  : method === "eth_getTransactionByHash"
                    ? failed
                    : method === "eth_call"
                      ? word(params[0].data === claim.tx.data ? simulate : used)
                      : undefined;
        return Response.json({ jsonrpc: "2.0", id, result });
      });
      vi.stubGlobal("fetch", send);
      return send;
    }
    return { serve, burn, mint, burnBlock, mintBlock, claim, failed };
  }
  it.each([
    [3343, 8453],
    [8453, 3343],
  ] as const)(
    "checks both deployments for %i to %i and rejects the wrong event contract",
    async (source, destination) => {
      const pair = { ...request, source, destination };
      const f = fixture(source, destination);
      const send = f.serve();
      await expect(trackCctp(pair)).resolves.toMatchObject({ status: "paid", paid: 999950n });
      const params = JSON.parse(String(send.mock.calls.at(-1)![1].body)).params;
      expect(params[0].to.toLowerCase()).toBe(cctpNetwork(destination).transmitter.toLowerCase());
      const log = source === 3343 ? f.burn.logs[0] : f.mint.logs[2];
      log.address = cctpTransmitter;
      await expect(trackCctp(pair)).rejects.toThrow(/matching transfer/);
    },
  );
  const discovery = { ...track, sourceUrl, discover: true };
  function serveDiscovery(
    f: ReturnType<typeof fixture>,
    options: { height?: string; used?: bigint; hint?: string; logs?: unknown; historicalState?: string } = {},
  ) {
    const send = f.serve(options.used ?? 1n, options.height);
    const filters: { address: string; topics: (string | null)[]; fromBlock: string; toBlock: string }[] = [];
    const pastBlocks: bigint[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.startsWith(iris) && options.hint)
        return irisMessage({ ...complete(), forwardTxHash: options.hint });
      if (url !== destinationUrl) return send(url, init);
      const { method, id, params } = JSON.parse(String(init.body));
      const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
      if (method === "eth_getLogs") {
        const [filter] = params;
        filters.push(filter);
        const at = BigInt(f.mint.blockNumber);
        return reply(
          options.logs ??
            (BigInt(filter.fromBlock) <= at && at <= BigInt(filter.toBlock) ? [f.mint.logs[2]] : []),
        );
      }
      if (
        method === "eth_call" &&
        params[0].data !== f.claim.tx.data &&
        params[1] !== (options.height ?? "0x63")
      ) {
        const height = BigInt(params[1]);
        pastBlocks.push(height);
        return reply(options.historicalState ?? word(height >= BigInt(f.mint.blockNumber) ? 1n : 0n));
      }
      return send(url, init);
    });
    return { filters, pastBlocks, send };
  }

  it("limits receipt discovery to consented paired RPCs after a consumed nonce", async () => {
    const f = fixture();
    const { filters, send } = serveDiscovery(f, { used: 0n });
    await expect(trackCctp({ ...discovery, sourceUrl: undefined })).rejects.toThrow(/Both RPCs/);
    await expect(trackCctp({ ...discovery, confirmed: false })).rejects.toThrow();
    await expect(trackCctp({ ...discovery, offline: true })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    expect((await trackCctp(discovery)).status).toBe("ready");
    expect(filters).toEqual([]);
    const defaults = serveDiscovery(f);
    expect((await trackCctp({ ...discovery, discover: false })).status).toBe("claimed");
    expect(defaults.filters).toEqual([]);
  });
  it("locates the exact MessageReceived by indexed nonce and rechecks both canonical receipts", async () => {
    const f = fixture();
    const { filters, send } = serveDiscovery(f);
    expect(await trackCctp(discovery)).toMatchObject({
      status: "paid",
      receipt: destinationHash,
      recipient: f.claim.recipient,
      paid: 999950n,
    });
    expect(filters).toEqual([
      {
        address: cctpTransmitter,
        topics: [f.mint.logs[2].topics[0], null, nonce, word(1000n)],
        fromBlock: "0x1",
        toBlock: "0x63",
      },
    ]);
    expect(
      send.mock.calls.filter(([, init]) => String(init.body).includes("eth_getBlockByNumber")),
    ).toHaveLength(2);
  });

  it("uses a forwarding hash only as a candidate for receipt verification", async () => {
    const f = fixture();
    const { filters } = serveDiscovery(f, { hint: destinationHash });
    expect((await trackCctp(discovery)).status).toBe("paid");
    expect(filters).toEqual([]);
    f.mint.logs[0].data = word(1n);
    await expect(trackCctp(discovery)).rejects.toThrow(/event/);
  });

  it("bounds historical nonce searches and allows shallow recurring checks", async () => {
    const f = fixture();
    const height = toHex(900_000_000n);
    const { filters, pastBlocks } = serveDiscovery(f, { height });
    expect((await trackCctp({ ...discovery, historical: false })).status).toBe("claimed");
    expect(pastBlocks).toEqual([]);
    expect(filters).toHaveLength(1);
    expect((await trackCctp(discovery)).status).toBe("paid");
    expect(filters).toHaveLength(3);
    expect(pastBlocks.length).toBeGreaterThan(0);
    expect(pastBlocks.length).toBeLessThanOrEqual(22);
    for (const f of filters) expect(BigInt(f.toBlock) - BigInt(f.fromBlock)).toBeLessThan(1000n);
    const oversized = serveDiscovery(f, { height: "0xffffffffffffffff" });
    expect((await trackCctp(discovery)).status).toBe("claimed");
    expect(oversized.pastBlocks).toHaveLength(22);
    expect(oversized.filters).toHaveLength(1);
    serveDiscovery(f, { height, historicalState: word(2n) });
    await expect(trackCctp(discovery)).rejects.toThrow(/historical/);
  });

  it("rejects polluted, removed, ambiguous and stale event hints even when a real mint exists", async () => {
    const f = fixture();
    const event = f.mint.logs[2];
    for (const logs of [
      [event, event],
      {},
      [{ ...event, removed: true }],
      [{ ...event, blockNumber: "0x70" }],
      [{ ...event, logIndex: "0x40" }],
      [{ ...event, blockHash: word(212n) }],
      [{ ...event, transactionIndex: "0x10" }],
      [{ ...event, data: "0x00" }],
      [{ ...event, topics: [event.topics[0], event.topics[1], word(9n), event.topics[3]] }],
      [{ ...event, address: cctpMessenger }],
      [{ ...event, transactionHash: word(0n) }],
    ]) {
      serveDiscovery(f, { logs });
      await expect(trackCctp(discovery)).rejects.toThrow();
    }
    f.burn.logs[0].removed = true;
    const { filters } = serveDiscovery(f);
    await expect(trackCctp(discovery)).rejects.toThrow();
    expect(filters).toEqual([]);
  });
  it("matches both canonical receipts, the attested message and exact net payment", async () => {
    const f = fixture();
    const send = f.serve();
    await expect(trackCctp(request)).resolves.toEqual({
      status: "paid",
      recipient: f.claim.recipient,
      nonce,
      fee: 50n,
      paid: 999950n,
      receipt: destinationHash,
    });
    await expect(trackCctp({ ...request, destinationHash: "" })).resolves.toEqual({ status: "claimed" });
    expect(
      send.mock.calls.every(([url, init]) => url.startsWith(iris) || !String(init.body).includes("eth_send")),
    ).toBe(true);
  });
  it("rejects mismatched burns, amounts, mint contracts, receipts, event order and reorgs", async () => {
    for (const change of [
      (f: ReturnType<typeof fixture>) => {
        f.burn.logs[0].data = word(1n);
      },
      (f: ReturnType<typeof fixture>) => {
        f.burnBlock.hash = word(0n);
      },
      (f: ReturnType<typeof fixture>) => {
        f.mintBlock.transactions = [];
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs[0].data = word(1000000n);
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs[1].address = cctpTransmitter;
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs[1].removed = true;
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs[2].topics[2] = word(5n);
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs[2].logIndex = "0x0";
      },
      (f: ReturnType<typeof fixture>) => {
        f.mint.logs.push(f.mint.logs[1]);
      },
    ]) {
      const f = fixture();
      change(f);
      f.serve();
      await expect(trackCctp(request)).rejects.toThrow();
    }
  });
  it("only offers a reverted direct mint again for the same unused, simulated message", async () => {
    const f = fixture();
    f.mint.status = "0x0";
    f.mint.logs = [];
    f.serve(0n);
    await expect(trackCctp(request)).resolves.toMatchObject({ status: "retry", claim: { tx: f.claim.tx } });
    f.serve(1n);
    await expect(trackCctp(request)).resolves.toEqual({ status: "claimed" });
    f.serve(0n, "0x63", 0n);
    await expect(trackCctp(request)).rejects.toThrow(/accept/);
    f.serve(0n, "0x64");
    await expect(trackCctp(request)).resolves.toEqual({ status: "expired", nonce });
    f.failed.input = "0x";
    await expect(trackCctp(request)).rejects.toThrow(/failed transaction/);
  });
  it("requires a separate request for renewal and checks the returned nonce", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ nonce: "77" }))
      .mockResolvedValueOnce(Response.json({ nonce: "78" }));
    vi.stubGlobal("fetch", send);
    const args = { ...route, signal: track.signal, nonce };
    for (const edit of [{ confirmed: false }, { offline: true }, { nonce: word(0n) }])
      await expect(requestCctpReattestation({ ...args, ...edit })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await expect(requestCctpReattestation(args)).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith(
      iris + "/reattest/" + nonce,
      expect.objectContaining({ method: "POST", credentials: "omit", redirect: "error" }),
    );
    await expect(requestCctpReattestation(args)).rejects.toThrow(/renewal/);
  });
});

describe("CCTP online controls", () => {
  it("validates consent, routes, transfer precision, hash and endpoint before any request", async () => {
    const send = mock();
    for (const changes of [
      { offline: true },
      { confirmed: false },
      { source: 8453 },
      { destination: 11155111 },
      { signal: AbortSignal.abort() },
    ] as const) {
      await expect(quoteCctpFee({ ...fee, ...changes })).rejects.toThrow();
      await expect(trackCctp({ ...track, ...changes })).rejects.toThrow();
    }
    for (const amount of ["0", "0.0000001", "10000000.01", "1e6"]) {
      await expect(quoteCctpFee({ ...fee, amount })).rejects.toThrow();
    }
    await expect(trackCctp({ ...track, hash: hash + "&nonce=1" })).rejects.toThrow();
    await expect(trackCctp({ ...track, destinationUrl: "https://secret@rpc.invalid" })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it("quotes decimal bps with integer ceiling and keeps amounts off the wire", async () => {
    const tiers = [
      { finalityThreshold: 2000, minimumFee: 0.01 },
      { finalityThreshold: 1000, minimumFee: 1.25 },
    ];
    const send = mock(Response.json(tiers), Response.json(tiers));
    await expect(quoteCctpFee(fee)).resolves.toEqual({ maxFee: "0.015433", bps: "1.25" });
    await expect(quoteCctpFee({ ...fee, fast: false })).resolves.toEqual({ maxFee: "0.000124", bps: "0.01" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(
      iris + "/burn/USDC/fees/0/6",
      expect.objectContaining({
        method: "GET",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        body: undefined,
      }),
    );
  });

  it("accepts a zero standard fee and refuses to substitute it for a missing fast tier", async () => {
    const tiers = [{ finalityThreshold: 2000, minimumFee: 0 }];
    mock(Response.json(tiers), Response.json(tiers));
    await expect(quoteCctpFee({ ...fee, fast: false })).resolves.toEqual({ maxFee: "0", bps: "0" });
    await expect(quoteCctpFee(fee)).rejects.toThrow();
  });

  it("rejects oversized, ambiguous, imprecise or invalid fees without retries", async () => {
    for (const data of [
      " ".repeat(65536) + '[{"finalityThreshold":1000,"minimumFee":1}]',
      '[{"finalityThreshold":1000,"minimumFee":1,"minimumFee":2}]',
      '[{"finalityThreshold":1000,"minimumFee":1.000000000000000001}]',
      '[{"finalityThreshold":1000,"minimumFee":"1"}]',
      '[{"finalityThreshold":1000,"minimumFee":-1}]',
      '[{"finalityThreshold":1000,"minimumFee":1},{"finalityThreshold":1000,"minimumFee":2}]',
    ]) {
      const send = mock(new Response(data));
      await expect(quoteCctpFee(fee)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
});

describe("one-shot CCTP tracking", () => {
  it("binds the requested hash, nonce, block and simulated calldata to the returned draft", async () => {
    const send = mock(chain, irisMessage(complete()), "0x63", word(0n), word(1n));
    const result = await trackCctp(track);
    expect(result).toMatchObject({
      status: "ready",
      claim: { nonce, amount: 1_000_000n, fee: 50n, tx: { to: cctpTransmitter, value: 0n } },
    });
    const calls = send.mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls[1][0]).toBe(iris + "/messages/0?transactionHash=" + hash);
    expect(
      calls
        .filter(([url]) => url === destinationUrl)
        .map(([, init]) => {
          expect(init).toMatchObject({ credentials: "omit", redirect: "error", method: "POST" });
          const { method, params } = JSON.parse(String(init.body));
          return [method, params];
        }),
    ).toEqual([
      ["eth_chainId", []],
      ["eth_blockNumber", []],
      [
        "eth_call",
        [
          {
            to: cctpTransmitter,
            data: toFunctionSelector("usedNonces(bytes32)") + nonce.slice(2),
          },
          "0x63",
        ],
      ],
      [
        "eth_call",
        [{ to: cctpTransmitter, data: result.status === "ready" ? result.claim.tx.data : undefined }, "0x63"],
      ],
    ]);
  });

  it.each([
    [1, 42161],
    [11155111, 421614],
  ] as const)("uses Nitro's L1 height from %i to %i for expiry", async (source, destination) => {
    const send = mock(
      toHex(destination),
      irisMessage(complete(destination)),
      "0xffff",
      word(0n),
      word(99n),
      word(1n),
    );
    expect((await trackCctp({ ...track, source, destination })).status).toBe("ready");
    expect(JSON.parse(String(send.mock.calls[4][1].body)).params).toEqual([
      {
        to: chainRegistry[destination].contracts.multicall3.address,
        data: toFunctionSelector("getBlockNumber()"),
      },
      "0xffff",
    ]);
  });

  it("does not disclose a hash to Circle on a mismatched RPC or after cancellation", async () => {
    const wrong = mock("0x1");
    await expect(trackCctp(track)).rejects.toThrow(/network/);
    expect(wrong).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    const send = mock().mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ jsonrpc: "2.0", id: 1, result: chain });
    });
    await expect(trackCctp({ ...track, signal: controller.signal })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("returns pending without polling or simulating a draft", async () => {
    for (const response of [
      new Response(null, { status: 404 }),
      Response.json({ sourceTxHash: hash, messages: [] }),
      irisMessage({ cctpVersion: 2, status: "pending_confirmations" }),
    ]) {
      const send = mock(chain, response);
      await expect(trackCctp(track)).resolves.toEqual({ status: "pending" });
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("rejects mismatches, unsupported messages and broken attestations before contract calls", async () => {
    const item = complete();
    for (const response of [
      Response.json({ messages: [item], sourceTxHash: word(8n) }),
      Response.json({ messages: [item, item], sourceTxHash: hash }),
      irisMessage({ ...item, cctpVersion: 1 }),
      irisMessage({ ...item, status: "unknown" }),
      irisMessage({ ...item, eventNonce: word(42n) }),
      irisMessage({ ...item, attestation: "0x" }),
      irisMessage(complete(10)),
      irisMessage({ ...item, decodedMessage: { sourceDomain: "0", destinationDomain: "2" } }),
      new Response(null, { status: 429 }),
    ]) {
      const send = mock(chain, response);
      await expect(trackCctp(track)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("does not offer a claim for used nonces or the first expired block", async () => {
    for (const used of [0n, 1n]) {
      const send = mock(chain, irisMessage(complete()), "0x64", word(used));
      await expect(trackCctp(track)).resolves.toEqual({ status: used ? "claimed" : "expired" });
      expect(send).toHaveBeenCalledTimes(4);
    }
  });

  it("requires a canonical unused nonce and a full true result from receiveMessage", async () => {
    for (const calls of [
      [word(2n)],
      ["0x00"],
      [word(0n), "0x1"],
      [word(0n), word(0n)],
      [word(0n), word(2n)],
    ]) {
      const send = mock(chain, irisMessage(complete()), "0x63", ...calls);
      await expect(trackCctp(track)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(3 + calls.length);
    }
  });
});
