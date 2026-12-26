import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { encodeCall } from "./calldata";
import { safeProposal } from "./multisig";
import { prepareSafeBatch } from "./safe";
import {
  bridgeWithdrawalRoute,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  isArbitrumDeposit,
} from "./bridge";

const recipient = "0x1111111111111111111111111111111111111111";
const amount = "1.000000000000000001";
const wei = 1000000000000000001n;
const addressWord = recipient.slice(2).padStart(64, "0");
const arbSys = "0x0000000000000000000000000000000000000064";
const l2Bridge = "0x4200000000000000000000000000000000000010";
const word = (n: number) => n.toString(16).padStart(64, "0");

describe("OP and Base native ETH withdrawals", () => {
  it.each([
    [10, 1, "0x25ace71c97b33cc4729cf772ae268934f7ab5fa1"],
    [11155420, 11155111, "0x58cc85b8d04ea49cc6dbd3cbffd00b4b8d6cb3ef"],
    [8453, 1, "0x866e82a600a1414e583f7f13623f1ac5d58b0afa"],
    [84532, 11155111, "0xc34855f4de64f1840e5686e64278da901e261f20"],
  ] as const)("pairs source %d with its parent chain and L1 messenger", (chainId, l1, messenger) => {
    const fields = { chainId, amount, recipient, minGasLimit: "123456" };
    const result = buildBridgeWithdrawal(fields);
    expect(result.route.chainId).toBe(l1);
    expect(result.signature).toBe("bridgeETHTo(address,uint32,bytes)");
    expect(result.tx).toEqual({
      to: l2Bridge,
      value: wei,
      data: "0xe11013dd" + addressWord + word(123456) + word(96) + word(0),
    });
    expect(() => buildBridgeWithdrawal({ ...fields, recipient: messenger })).toThrow(/recipient/);
    expect(() => buildBridgeDeposit({ ...fields, destination: "optimism" })).toThrow(/source/);
  });

  it("requires a valid destination and relay gas, with no cross-environment fallback", () => {
    const fields = { chainId: 10, amount, recipient, minGasLimit: "200000" } as const;
    for (const minGasLimit of ["99999", "1000001", "", "2e5", "-200000", "123456.0"]) {
      expect(() => buildBridgeWithdrawal({ ...fields, minGasLimit })).toThrow(/L1 gas/);
    }
    for (const chainId of [1, 11155111, 42170, 999]) {
      expect(bridgeWithdrawalRoute(chainId)).toBeUndefined();
      expect(() => buildBridgeWithdrawal({ ...fields, chainId: chainId as never })).toThrow(/source/);
    }
    for (const bad of [zeroAddress, l2Bridge, "0x99c9fc46f92e8a1c0dec1b1747d010903e884be1"]) {
      expect(() => buildBridgeWithdrawal({ ...fields, recipient: bad })).toThrow();
    }
  });
});

describe("Arbitrum Inbox and ArbSys native ETH", () => {
  const fields = { amount, minGasLimit: "", recipient: "", destination: "arbitrum" } as const;
  it.each([
    [1, 42161, "0x4dbd4fc535ac27206064b68ffcf827b0a60bab3f"],
    [11155111, 421614, "0xaae29b0366299461418f5324a79afc425be5ae21"],
  ] as const)("targets the matching Inbox on chain %d and ArbSys for the return", (chainId, l2, inbox) => {
    const { tx, route, recipient: recipientField } = buildBridgeDeposit({ ...fields, chainId });
    expect(route.chainId).toBe(l2);
    expect(tx.to.toLowerCase()).toBe(inbox);
    expect(tx.value).toBe(wei);
    expect(tx.data).toBe("0x439370b1");
    expect(recipientField).toBeUndefined();
    expect(isArbitrumDeposit(chainId, tx)).toBe(true);
    for (const data of [tx.data, encodeCall("depositEth(uint256)", '["0"]')]) {
      const call = { ...tx, data };
      expect(() => prepareSafeBatch([call], chainId, 1)).toThrow(/aliased/);
      expect(() => safeProposal({ safe: recipient, nonce: "0", tx: call, chainId })).toThrow(/aliased/);
    }
    expect(isArbitrumDeposit(chainId === 1 ? 11155111 : 1, tx)).toBe(false);
    expect(isArbitrumDeposit(l2, tx)).toBe(false);
    expect(isArbitrumDeposit(chainId, { ...tx, data: "0x" })).toBe(false);
    expect(isArbitrumDeposit(chainId, { ...tx, to: recipient })).toBe(false);
    const withdrawal = buildBridgeWithdrawal({ chainId: l2, amount, minGasLimit: "", recipient });
    expect(withdrawal.route.chainId).toBe(chainId);
    expect(withdrawal.tx).toEqual({ to: arbSys, value: wei, data: "0x25e16063" + addressWord });
    expect(() => buildBridgeWithdrawal({ ...fields, chainId: l2, recipient: inbox })).toThrow(/recipient/);
  });

  it("rejects ignored recipient or gas fields and invalid ETH amounts", () => {
    const deposit = { ...fields, chainId: 1 } as const;
    expect(() => buildBridgeDeposit({ ...deposit, recipient })).toThrow(/recipient/);
    expect(() => buildBridgeDeposit({ ...deposit, minGasLimit: "200000" })).toThrow(/gas/);
    expect(() => buildBridgeDeposit({ ...deposit, destination: "constructor" as never })).toThrow(
      /destination/,
    );
    const withdrawal = { amount, chainId: 42161, recipient, minGasLimit: "" } as const;
    expect(() => buildBridgeWithdrawal({ ...withdrawal, minGasLimit: "200000" })).toThrow(/gas/);
    expect(() => buildBridgeWithdrawal({ ...withdrawal, recipient: arbSys })).toThrow(/recipient/);
    expect(() => buildBridgeWithdrawal({ ...withdrawal, recipient: "" })).toThrow(/address/);
    for (const invalid of ["0", "1e-6", "0.0000000000000000001", "-1"]) {
      expect(() => buildBridgeDeposit({ ...deposit, amount: invalid })).toThrow();
      expect(() => buildBridgeWithdrawal({ ...withdrawal, amount: invalid })).toThrow();
    }
  });
});
