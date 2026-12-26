import { describe, expect, it } from "vitest";
import { opDeployments } from "./bridge";
import type { DraftChainId } from "./chains";
import { standardDeliveryRoute } from "./standard-delivery";

describe("Standard Bridge verification registry", () => {
  for (const l2 of [10, 8453, 130, 7777777, 480, 34443, 57073, 1868, 360, 1750, 5371, 43111, 288] as const)
    checkPair(1, l2);
  for (const l2 of [
    11155420, 84532, 1301, 999999999, 4801, 919, 763373, 1946, 11011, 1740, 5373, 743111, 28882,
  ] as const)
    checkPair(11155111, l2);
  function checkPair(eth: 1 | 11155111, l2: DraftChainId) {
    it("binds Standard Bridge deposits and withdrawals for " + l2, () => {
      const deposit = standardDeliveryRoute(eth, l2);
      const withdrawal = standardDeliveryRoute(l2, eth);
      expect(deposit.l1).toBe(opDeployments[l2]);
      expect(deposit.receivingMessenger).toBe("0x4200000000000000000000000000000000000007");
      expect(deposit.receivingBridge).toBe("0x4200000000000000000000000000000000000010");
      expect(withdrawal).toMatchObject({
        l2,
        deposit: false,
        sendingMessenger: deposit.receivingMessenger,
        receivingMessenger: deposit.sendingMessenger,
        sendingBridge: deposit.receivingBridge,
        receivingBridge: deposit.sendingBridge,
      });
      expect(deposit.alias).not.toBe(deposit.sendingMessenger);
      expect(() => standardDeliveryRoute(eth === 1 ? 11155111 : 1, l2)).toThrow();
      expect(() => standardDeliveryRoute(l2, l2)).toThrow();
    });
  }
  it("does not treat other protocols or L2 transfers as Standard Bridge deposits", () => {
    for (const [source, destination] of [
      [1, 1],
      [1, 11155111],
      [1, 42161],
      [1, 59144],
      [10, 8453],
      [42161, 1],
    ] as const) {
      expect(() => standardDeliveryRoute(source, destination)).toThrow();
    }
    expect(standardDeliveryRoute(1, 10).alias.toLowerCase()).toBe(
      "0x36bde71c97b33cc4729cf772ae268934f7ab70b2",
    );
  });
});
