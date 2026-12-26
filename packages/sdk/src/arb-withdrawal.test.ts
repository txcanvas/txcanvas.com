import { concatHex, toHex, zeroHash } from "viem";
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
