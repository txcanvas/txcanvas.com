import { beforeEach, describe, it, expect, vi } from "vitest";
import { bridgeTransfer } from "@txcanvas/core";
import { checkBridgeTransfer } from "./bridge-history";
import { trackCctp } from "./cctp";
import { trackWithdrawal } from "./withdrawals";
import { verifyArbDeposit } from "./arb-deposit";
import { verifyStandardDelivery } from "./standard-delivery";

vi.mock("./cctp", () => ({ trackCctp: vi.fn() }));
vi.mock("./withdrawals", () => ({ trackWithdrawal: vi.fn() }));
vi.mock("./arb-deposit", () => ({ verifyArbDeposit: vi.fn() }));
vi.mock("./standard-delivery", () => ({ verifyStandardDelivery: vi.fn() }));

const hash = "0x" + "cd".repeat(32),
  receipt = ("0x" + "ab".repeat(32)) as `0x${string}`;
const recipient = "0x1111111111111111111111111111111111111111";
function request(source: number, destination: number, kind: string, destinationHash?: string) {
  return {
    transfer: bridgeTransfer({ source, destination, hash, kind, destinationHash, addedAt: 1 }),
    sourceUrl: "https://a.invalid",
    destinationUrl: "https://b.invalid",
    signal: new AbortController().signal,
    confirmed: true,
    offline: false,
  };
}
beforeEach(() => vi.clearAllMocks());
describe("read-only history snapshots", () => {
  it("rejects stale sessions, missing consent and unsupported routes before access", async () => {
    const base = request(10, 8453, "USDC");
    for (const delta of [
      { offline: true },
      { confirmed: false },
      { signal: AbortSignal.abort() },
      { transfer: { ...base.transfer, destination: 10 as const } },
    ])
      await expect(checkBridgeTransfer({ ...base, ...delta })).rejects.toThrow();
    expect(trackCctp).not.toHaveBeenCalled();
  });
  it("keeps consumed nonces distinct from independently matched payments", async () => {
    const base = request(10, 8453, "USDC");
    vi.mocked(trackCctp)
      .mockResolvedValueOnce({ status: "claimed" })
      .mockResolvedValueOnce({ status: "paid", receipt, paid: 1000001n, fee: 9n, nonce: receipt, recipient });
    expect((await checkBridgeTransfer(base)).status).toBe("executed");
    expect(await checkBridgeTransfer({ ...base, historical: false })).toMatchObject({
      status: "delivered",
      amount: 1000001n,
      symbol: "USDC",
      decimals: 6,
      recipient,
      destinationHash: receipt,
    });
    expect(trackCctp).toHaveBeenLastCalledWith(
      expect.objectContaining({ discover: true, historical: false }),
    );
  });
  it("drops transaction drafts and uses the L1 receipt verifier only for linked standard withdrawals", async () => {
    vi.mocked(trackWithdrawal).mockResolvedValue({
      status: "ready-to-claim",
      detail: "Ready",
      action: { kind: "claim", tx: { to: recipient, data: "0x", value: 0n } },
    });
    for (const t of [request(10, 1, "standard"), request(42161, 1, "arbitrum")]) {
      const result = await checkBridgeTransfer(t);
      expect(result.status).toBe("ready-to-claim");
      expect(result).not.toHaveProperty("action");
    }
    vi.mocked(verifyStandardDelivery).mockResolvedValue({
      status: "delivered",
      detail: "Matched",
      destinationHash: receipt,
    });
    expect((await checkBridgeTransfer(request(10, 1, "standard", receipt))).status).toBe("delivered");
    expect(trackWithdrawal).toHaveBeenCalledTimes(2);
  });
  it.each(["pending", "executed", "failed", "delivered"] as const)(
    "preserves Arbitrum deposit evidence for %s",
    async (status) => {
      vi.mocked(verifyArbDeposit).mockResolvedValue({ status, detail: "Observed" });
      expect((await checkBridgeTransfer(request(1, 42161, "arbitrum"))).status).toBe(status);
      expect(trackWithdrawal).not.toHaveBeenCalled();
    },
  );
});
