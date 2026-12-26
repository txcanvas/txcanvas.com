import { describe, expect, it } from "vitest";
import { decodeFunctionData, padHex, parseAbi, zeroAddress } from "viem";
import { decodeCall } from "./calldata";
import { buildStargateParams, buildStargateSend, stargateChains } from "./stargate";

const recipient = "0x1111111111111111111111111111111111111111";
const refund = "0x2222222222222222222222222222222222222222";
const input = {
  source: 10,
  destination: 42161,
  amount: "0.123456",
  minimum: "0.1234",
  recipient,
  refund,
  nativeFeeWei: "9007199254740993",
} as const;
const abi = parseAbi([
  "function sendToken((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address) payable",
]);

describe("Stargate V2 native ETH Taxi", () => {
  it("pins the native pool addresses and LayerZero endpoint IDs", () => {
    expect(stargateChains.map(({ chainId, eid, pool }) => [chainId, eid, pool.toLowerCase()])).toEqual([
      [1, 30101, "0x77b2043768d28e9c9ab44e1abfc95944bce57931"],
      [10, 30111, "0xe8cdf27acd73a434d661c84887215f7598e7d0d3"],
      [42161, 30110, "0xa45b5130f36cdca45667738e2a258ab09f4a5f7f"],
      [8453, 30184, "0xdc181bd607330aeebef6ea62e03e5e1fb4b6f7c7"],
      [59144, 30183, "0x81f6138153d473e8c5ecebd3dc8cd4903506b075"],
      [130, 30320, "0xe9aba835f813ca05e50a6c0ce65d0d74390f7de7"],
      [1868, 30340, "0x2f6f07cdcf3588944bf4c42ac74ff24bf56e7590"],
    ]);
  });

  it("pays the source pool the exact amount plus native fee and selects Taxi in all 42 directions", () => {
    for (const src of stargateChains) {
      for (const dst of stargateChains) {
        const request = { ...input, source: src.chainId, destination: dst.chainId };
        if (src === dst) {
          expect(() => buildStargateSend(request)).toThrow();
          continue;
        }
        const result = buildStargateSend(request);
        const amount = 123456000000000000n;
        const minimum = 123400000000000000n;
        const nativeFeeWei = 9007199254740993n;
        expect(result).toMatchObject({
          amount,
          minimum,
          nativeFeeWei,
          recipient,
          refund,
          tx: { to: src.pool, value: amount + nativeFeeWei },
        });
        expect(result).not.toHaveProperty("approval");
        const call = decodeFunctionData({ abi, data: result.tx.data });
        expect(call.args).toEqual([
          [dst.eid, padHex(recipient), amount, minimum, "0x", "0x", "0x"],
          [nativeFeeWei, 0n],
          refund,
        ]);
        expect(buildStargateParams(request).sendParam).toEqual(call.args[0]);
        expect(decodeCall(result.tx.data).signature).toBe(
          "sendToken((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)",
        );
      }
    }
  });

  it("rounds the quote floor up in shared units and preserves rewards", () => {
    expect(buildStargateParams({ ...input, minimum: undefined }).minimum).toBe(122222000000000000n);
    expect(buildStargateSend({ ...input, minimum: "0.122222" }).minimum).toBe(122222000000000000n);
    expect(() => buildStargateSend({ ...input, minimum: "0.122221" })).toThrow(/99%/);
    expect(buildStargateSend({ ...input, minimum: "0.123466" }).minimum).toBe(123466000000000000n);
    expect(
      buildStargateSend({
        ...input,
        amount: "0.000001000000000000",
        minimum: "0.000001",
        nativeFeeWei: "1",
      }).tx.value,
    ).toBe(1000000000001n);
    const limit = "18446744073709.551615";
    expect(
      buildStargateSend({ ...input, amount: limit, minimum: limit, nativeFeeWei: "1000000000000000000" })
        .amount,
    ).toBe(((1n << 64n) - 1n) * 10n ** 12n);
  });

  it("rejects dust, rounding, overflow, unsafe minimums and incorrect fee units", () => {
    for (const patch of [
      { amount: "0" },
      { amount: "-1" },
      { amount: "1e-6" },
      { amount: "0.123456000000000001" },
      { amount: "0.1234560000000000000" },
      { amount: "18446744073709.551616" },
      { minimum: "18446744073709.551616" },
      { minimum: "0.1234559" },
      { minimum: "" },
      { minimum: "0" },
      { nativeFeeWei: "0" },
      { nativeFeeWei: "-1" },
      { nativeFeeWei: "0.1" },
      { nativeFeeWei: "1000000000000000001" },
    ])
      expect(() => buildStargateSend({ ...input, ...patch })).toThrow();
  });

  it("excludes unsupported, sunset, Hydra and testnet routes", () => {
    for (const id of [11155111, 480, 34443, 7777777, 57073, 4326, 11155420, 84532] as const) {
      expect(() => buildStargateSend({ ...input, source: id })).toThrow();
      expect(() => buildStargateSend({ ...input, destination: id })).toThrow();
    }
  });

  it("rejects both recipient and refund mistakes before quoting or building", () => {
    for (const address of [
      zeroAddress,
      "not an address",
      ...stargateChains.flatMap(({ pool, tokenMessaging }) => [pool, tokenMessaging]),
      "0x0000000000000000000000000000000000000064",
      "0x4200000000000000000000000000000000000006",
      "0x4200000000000000000000000000000000000010",
      "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
      "0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f",
      "0x1a44076050125825900e736c501f859c50fe728c",
      "0x6f475642a6e85809b1c36fa62763669b1b48dd5b",
      "0x4bcb6a963a9563c33569d7a512d35754221f3a19",
    ]) {
      expect(() => buildStargateParams({ ...input, recipient: address })).toThrow();
      expect(() => buildStargateSend({ ...input, refund: address })).toThrow();
    }
  });
});
