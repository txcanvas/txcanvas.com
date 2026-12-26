import { describe, expect, it } from "vitest";
import { decodeFunctionData, erc20Abi, padHex, parseAbi, zeroAddress } from "viem";
import { buildOftParams, buildOftSend, oftChains } from "./oft";
import { decodeCall } from "./calldata";

const recipient = "0x1111111111111111111111111111111111111111";
const refund = "0x2222222222222222222222222222222222222222";
const input = {
  source: 42161,
  destination: 57073,
  amount: "123.000001",
  minimum: "123.000001",
  recipient,
  refund,
  nativeFeeWei: "9007199254740993",
} as const;
const signature = "send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)";
const abi = parseAbi([
  "function send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address) payable",
]);

describe("USDT0 direct OFT sends", () => {
  it("pins native and adapter deployments and endpoint IDs separately from the EVM chain IDs", () => {
    expect(
      oftChains.map(({ chainId, eid, token, oft }) => [chainId, eid, token.toLowerCase(), oft.toLowerCase()]),
    ).toEqual([
      [
        42161,
        30110,
        "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
        "0x14e4a1b13bf7f943c8ff7c51fb60fa964a298d92",
      ],
      [
        57073,
        30339,
        "0x0200c29006150606b650577bbe7b6248f58470c1",
        "0x1cb6de532588fca4a21b7209de7c456af8434a65",
      ],
      [10, 30111, "0x01bff41798a0bcf287b996046ca68b395dbc1071", "0xf03b4d9ac1d5d1e7c4cef54c2a313b9fe051a0ad"],
      [
        4326,
        30398,
        "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb",
        "0x9151434b16b9763660705744891fa906f660ecc5",
      ],
      [
        2818,
        30322,
        "0xe7cd86e13ac4309349f30b3435a9d337750fc82d",
        "0xcb768e263fb1c62214e7cab4aa8d036d76dc59cc",
      ],
      [1, 30101, "0xdac17f958d2ee523a2206206994597c13d831ec7", "0x6c96de32cea08842dcc4058c14d3aaad7fa41dee"],
    ]);
  });

  it("encodes a direct native-fee send with an exact approval only on Ethereum", () => {
    for (const source of oftChains) {
      for (const destination of oftChains) {
        const request = { ...input, source: source.chainId, destination: destination.chainId };
        if (source === destination) {
          expect(() => buildOftSend(request)).toThrow();
          continue;
        }
        const draft = buildOftSend(request);
        if (source.chainId === 1) {
          expect(draft.approval).toMatchObject({ to: source.token, value: 0n });
          expect(decodeFunctionData({ abi: erc20Abi, data: draft.approval!.data })).toEqual({
            functionName: "approve",
            args: [source.oft, 123000001n],
          });
        } else expect(draft).not.toHaveProperty("approval");
        expect(draft.tx.to).toBe(source.oft);
        expect(draft.tx.value).toBe(9007199254740993n);
        expect(decodeCall(draft.tx.data).signature).toBe(signature);
        const decoded = decodeFunctionData({ abi, data: draft.tx.data });
        expect(decoded.args).toEqual([
          [destination.eid, padHex(recipient), 123000001n, 123000001n, "0x", "0x", "0x"],
          [9007199254740993n, 0n],
          refund,
        ]);
        expect(buildOftParams(request).sendParam).toEqual(decoded.args[0]);
      }
    }
  });

  it("rounds the quote floor up and requires an explicit protected minimum in a draft", () => {
    expect(buildOftParams({ ...input, minimum: undefined }).minimum).toBe(121770001n);
    expect(buildOftSend({ ...input, minimum: "121.770001" }).minimum).toBe(121770001n);
    expect(() => buildOftSend({ ...input, minimum: "121.77" })).toThrow(/99%/);
    expect(
      buildOftSend({ ...input, amount: "0.000001", minimum: "0.000001", nativeFeeWei: "1" }).amount,
    ).toBe(1n);
    const limit = "18446744073709.551615";
    expect(
      buildOftSend({ ...input, amount: limit, minimum: limit, nativeFeeWei: "1000000000000000000" }).amount,
    ).toBe((1n << 64n) - 1n);
  });

  it("rejects unsupported routes, unsafe recipients and invalid refunds", () => {
    for (const id of [130, 8453, 11155111, 421614] as const) {
      expect(() => buildOftSend({ ...input, source: id })).toThrow();
      expect(() => buildOftSend({ ...input, destination: id })).toThrow();
    }
    for (const address of [zeroAddress, "invalid", ...oftChains.flatMap(({ oft, token }) => [oft, token])]) {
      expect(() => buildOftSend({ ...input, recipient: address })).toThrow();
      expect(() => buildOftSend({ ...input, refund: address })).toThrow();
    }
  });

  it("rejects overflows, precision loss, missing protections and incorrect fee units", () => {
    for (const patch of [
      { amount: "0" },
      { amount: "1e6" },
      { amount: "-1" },
      { amount: "123.0000001" },
      { amount: "18446744073709.551616", minimum: "18446744073709.551616" },
      { minimum: "" },
      { minimum: "0" },
      { minimum: "123.000002" },
      { minimum: "123.0000001" },
      { nativeFeeWei: "0" },
      { nativeFeeWei: "-5" },
      { nativeFeeWei: "1.0" },
      { nativeFeeWei: "1e8" },
      { nativeFeeWei: "1000000000000000001" },
    ])
      expect(() => buildOftSend({ ...input, ...patch })).toThrow();
  });
});
