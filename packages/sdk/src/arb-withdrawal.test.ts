import { concatHex, slice, toHex, zeroHash } from "viem";
import { describe, expect, it } from "vitest";
import { arbitrumOutbox, trackArbitrum } from "./arb-withdrawal";
import { arbitrumFixture as fixture } from "./fixtures/arb-withdrawal";

describe("Nitro ETH claims", () => {
  it.each([42161, 421614] as const)(
    "verifies the confirmed tree and drafts a zero-value claim for %i",
    async (chainId) => {
      const { input, calls, outbox, data, amount, sender, recipient, message } = fixture(chainId);
      const result = await trackArbitrum(input);
      expect(result).toMatchObject({
        status: "ready-to-claim",
        amount,
        sender,
        recipient,
        messageHash: message,
        symbol: "ETH",
        decimals: 18,
      });
      expect(arbitrumOutbox(chainId)?.toLowerCase()).toBe(outbox);
      expect(result.action).toEqual({ kind: "claim", tx: { to: arbitrumOutbox(chainId), value: 0n, data } });
      expect(
        calls.every(
          (call) =>
            call.method.startsWith("eth_get") ||
            call.method === "eth_call" ||
            call.method === "eth_blockNumber",
        ),
      ).toBe(true);
    },
  );

  it("keeps missing, reverted, waiting and claimed withdrawals out of Builder", async () => {
    for (const status of ["pending", "failed", "waiting", "claimed"]) {
      const { input, receipt, state } = fixture();
      if (status === "pending") state.missing = true;
      if (status === "failed") receipt.status = "0x0";
      if (status === "waiting") {
        state.block.sendCount = "0x2";
        state.block.number = "0x31";
      }
      if (status === "claimed") state.spent = true;
      const result = await trackArbitrum(input);
      expect(result.status).toBe(status);
      expect(result.action).toBeUndefined();
    }
  });

  it("rejects an unpaired client before looking up the withdrawal", async () => {
    const { input, calls } = fixture();
    expect(arbitrumOutbox(1)).toBeUndefined();
    await expect(trackArbitrum({ ...input, chainId: 42161 })).rejects.toThrow("networks do not match");
    expect(calls).toEqual([]);
  });

  it("rejects another sender, target, amount, chain, message or duplicate event", async () => {
    const { sender, recipient } = fixture();
    for (const mutate of [
      ({ tx }) => {
        tx.from = recipient;
      },
      ({ tx }) => {
        tx.to = recipient;
      },
      ({ tx }) => {
        tx.chainId = "0x1";
      },
      ({ tx }) => {
        tx.value = "0x1";
      },
      ({ tx }) => {
        tx.input = concatHex([tx.input, "0x00"]);
      },
      ({ log }) => {
        log.topics[1] = toHex(BigInt(sender), { size: 32 });
      },
      ({ log }) => {
        log.topics[2] = zeroHash;
      },
      ({ log }) => {
        log.address = sender;
      },
      ({ log }) => {
        log.removed = true;
      },
      ({ log }) => {
        log.data = concatHex([log.data, "0x01"]);
      },
      ({ receipt, log }) => {
        receipt.logs.push(log);
      },
    ] satisfies ((sample: ReturnType<typeof fixture>) => void)[]) {
      const sample = fixture();
      mutate(sample);
      await expect(trackArbitrum(sample.input)).rejects.toThrow();
      expect(sample.calls.some((r) => r.method === "eth_blockNumber")).toBe(false);
    }
  });

  it("rejects incorrect assertions, block metadata and inconsistent proof nodes", async () => {
    for (const mutate of [
      (state) => {
        state.status = 1;
      },
      (state) => {
        state.hidden = true;
      },
      (state) => {
        state.registered = zeroHash;
      },
      (state) => {
        state.block.sendRoot = zeroHash;
      },
      (state) => {
        state.block.sendCount = "0x10000000000000000";
      },
      (state) => {
        state.returnedSend = zeroHash;
      },
      (state) => {
        state.reported = zeroHash;
      },
      (state) => {
        state.proof.reverse();
      },
      (state) => {
        state.proof.pop();
      },
    ] satisfies ((state: ReturnType<typeof fixture>["state"]) => void)[]) {
      const sample = fixture();
      mutate(sample.state);
      await expect(trackArbitrum(sample.input)).rejects.toThrow();
    }
  });

  it("discards a result cancelled during proof generation", async () => {
    const { input, state } = fixture();
    state.cancel = true;
    await expect(trackArbitrum(input)).rejects.toThrow("cancelled");
  });
});

describe("Arbitrum One standard gateway withdrawals", () => {
  const other = "0x3333333333333333333333333333333333333333";

  it("binds both gateways, the original WBTC amount, exit and payout to an exact claim", async () => {
    const { input, sender, recipient, message, data } = fixture(42161, true);
    const result = await trackArbitrum(input);
    expect(result).toMatchObject({
      status: "ready-to-claim",
      sender,
      recipient,
      amount: 123456789n,
      symbol: "WBTC",
      decimals: 8,
      messageHash: message,
      action: { kind: "claim", tx: { to: arbitrumOutbox(42161), value: 0n, data } },
    });
    expect(result.evidence).toContainEqual({ label: "Gateway exit number", value: "1" });
    expect(result.evidence).toContainEqual({ label: "L2 message index", value: "2" });
  });

  it("does not draft a second claim or an unconfirmed claim", async () => {
    const claimed = fixture(42161, true);
    claimed.state.spent = true;
    const done = await trackArbitrum(claimed.input);
    expect(done.status).toBe("claimed");
    expect(done.action).toBeUndefined();
    const waiting = fixture(42161, true);
    waiting.state.block.sendCount = "0x2";
    waiting.state.block.number = "0x31";
    const pending = await trackArbitrum(waiting.input);
    expect(pending.status).toBe("waiting");
    expect(pending.action).toBeUndefined();
  });

  it("rejects a valid proof for a different payout and disallows token routes on Sepolia", async () => {
    const injected = fixture(42161, true, other);
    await expect(trackArbitrum(injected.input)).rejects.toThrow(/gateway finalization/);
    await expect(trackArbitrum(fixture(421614, true).input)).rejects.toThrow();
  });

  const invalid: [string, (sample: ReturnType<typeof fixture>) => void][] = [
    [
      "another router",
      ({ receipt }) => {
        receipt.to = other;
      },
    ],
    [
      "native value",
      ({ tx }) => {
        tx.value = "0x1";
      },
    ],
    [
      "an altered source call",
      ({ tx }) => {
        tx.input = concatHex([tx.input, "0x01"]);
      },
    ],
    [
      "a different routed token",
      ({ routed }) => {
        routed.topics[1] = zeroHash;
      },
    ],
    [
      "a different gateway",
      ({ routed }) => {
        routed.data = zeroHash;
      },
    ],
    [
      "a burn on a different contract",
      ({ burn }) => {
        burn.address = other;
      },
    ],
    [
      "an incorrect burn amount",
      ({ burn }) => {
        burn.data = zeroHash;
      },
    ],
    [
      "a missing burn",
      ({ receipt, burn }) => {
        receipt.logs = receipt.logs.filter((log) => log !== burn);
      },
    ],
    [
      "a duplicate withdrawal",
      ({ receipt, initiated }) => {
        receipt.logs.push(initiated);
      },
    ],
    [
      "an altered event order",
      ({ forwarded }) => {
        forwarded.logIndex = "0x1";
      },
    ],
    [
      "an injected forwarding payload",
      ({ forwarded }) => {
        forwarded.data = concatHex([forwarded.data, "0x00"]);
      },
    ],
    [
      "a wrong L1 destination",
      ({ log }) => {
        log.topics[1] = zeroHash;
      },
    ],
    [
      "a different exit number",
      ({ initiated }) => {
        initiated.data = concatHex([slice(initiated.data, 0, 32), zeroHash, slice(initiated.data, 64)]);
      },
    ],
    [
      "an unknown L1 token",
      ({ initiated }) => {
        initiated.data = concatHex([zeroHash, slice(initiated.data, 32)]);
      },
    ],
    [
      "a different message index",
      ({ initiated }) => {
        initiated.topics[3] = zeroHash;
      },
    ],
    [
      "a wrong sender",
      ({ initiated }) => {
        initiated.topics[1] = zeroHash;
      },
    ],
    [
      "a mismatched original token",
      ({ state }) => {
        state.original = other;
      },
    ],
    [
      "a changed L1 gateway",
      ({ state }) => {
        state.gatewayL1 = other;
      },
    ],
    [
      "a changed L2 gateway",
      ({ state }) => {
        state.gatewayL2 = other;
      },
    ],
    [
      "a changed token mapping",
      ({ state }) => {
        state.mapped = other;
      },
    ],
    [
      "a redirected payout",
      ({ state }) => {
        state.payout = other;
      },
    ],
    [
      "nonempty exit data",
      ({ state }) => {
        state.hook = "0xff";
      },
    ],
  ];
  it.each(invalid)("rejects %s", async (_case, mutate) => {
    const sample = fixture(42161, true);
    mutate(sample);
    await expect(trackArbitrum(sample.input)).rejects.toThrow();
  });
});
