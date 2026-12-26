import { encodeFunctionData, erc20Abi, getAddress, padHex, parseAbi, type Address } from "viem";
import type { DraftChainId } from "./chains";
import { amountInUnits, parseAddress, type Transaction } from "./transaction";

// Ethereum USDT adapter and native L2 USDT0 deployments. LayerZero EIDs and EVM chain IDs are separate.
// See docs/oft.md for the registry and the supported direct routes.
function deployment(chainId: DraftChainId, eid: number, token: Address, oft: Address) {
  return Object.freeze({ chainId, eid, token: getAddress(token), oft: getAddress(oft) });
}

export const oftChains = Object.freeze([
  deployment(
    42161,
    30110,
    "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    "0x14E4A1B13bf7F943c8ff7C51fb60FA964A298D92",
  ),
  deployment(
    57073,
    30339,
    "0x0200C29006150606B650577BBE7B6248F58470c1",
    "0x1cB6De532588fCA4a21B7209DE7C456AF8434A65",
  ),
  deployment(
    10,
    30111,
    "0x01bFF41798a0BcF287b996046Ca68b395DbC1071",
    "0xF03b4d9AC1D5d1E7c4cEf54C2A313b9fe051A0aD",
  ),
  deployment(
    4326,
    30398,
    "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb",
    "0x9151434b16b9763660705744891fa906f660ecc5",
  ),
  deployment(
    2818,
    30322,
    "0xe7cd86e13ac4309349f30b3435a9d337750fc82d",
    "0xcb768e263fb1c62214e7cab4aa8d036d76dc59cc",
  ),
  deployment(
    1,
    30101,
    "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    "0x6C96dE32CEa08842dcc4058c14d3aaAD7Fa41dee",
  ),
]);
export type OftChain = (typeof oftChains)[number];

const reserved = new Set([
  ...oftChains.flatMap(({ token, oft }) => [token, oft]),
  getAddress("0x759BA420bF1ded1765F18C2DC3Fc57A1964A2Ad1"), // Arbitrum MultiHop Composer
  getAddress("0x4DFF9b5b0143E642a3F63a5bcf2d1C328e600bf8"), // TENET Safe
]);

const oftAbi = parseAbi([
  "function send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address) payable",
]);

type OftInput = {
  source: DraftChainId;
  destination: DraftChainId;
  amount: string;
  recipient: string;
  refund: string;
};

function account(value: string, label: string) {
  const address = parseAddress(value);
  if (reserved.has(address)) throw new Error(label + " must be outside the USDT0 bridge contracts.");
  return address;
}

/** Shared quote inputs. The preliminary quote uses the lowest permitted minimum. */
export function buildOftParams(input: OftInput & { minimum?: string }) {
  const source = oftChains.find(({ chainId }) => chainId === input.source);
  const destination = oftChains.find(({ chainId }) => chainId === input.destination);
  if (!source || !destination || source === destination)
    throw new Error("Choose two different supported USDT0 mainnets.");
  const recipient = account(input.recipient, "Recipient");
  const refund = account(input.refund, "Refund address");
  const amount = amountInUnits(input.amount, 6, "USDT0 amount");
  if (amount === 0n || amount >= 1n << 64n)
    throw new Error("Enter a positive USDT0 amount that fits the uint64 shared-unit limit.");
  // Calculate the floor in integer micro-USDT0, rounding up to protect small transfers.
  const floor = amount - amount / 100n;
  const minimum = input.minimum === undefined ? floor : amountInUnits(input.minimum, 6, "Minimum received");
  if (minimum < floor || minimum > amount)
    throw new Error("Set the minimum received between 99% and 100% of the USDT0 amount.");
  const sendParam = [destination.eid, padHex(recipient), amount, minimum, "0x", "0x", "0x"] as const;
  return { source, destination, amount, minimum, recipient, refund, sendParam };
}

/** Only Ethereum locks USDT in an adapter and needs a separate ERC-20 approval. */
export function buildOftSend(
  input: OftInput & { minimum: string; nativeFeeWei: string },
): ReturnType<typeof buildOftParams> & { nativeFeeWei: bigint; tx: Transaction; approval?: Transaction } {
  if (typeof input.minimum !== "string") throw new Error("Enter an explicit minimum received.");
  const params = buildOftParams(input);
  const nativeFeeWei = amountInUnits(input.nativeFeeWei, 0, "LayerZero messaging fee in wei");
  if (nativeFeeWei === 0n || nativeFeeWei > 10n ** 18n)
    throw new Error("Use a LayerZero messaging fee from 1 wei to 1 ETH.");
  const tx: Transaction = {
    to: params.source.oft,
    value: nativeFeeWei,
    data: encodeFunctionData({
      abi: oftAbi,
      functionName: "send",
      args: [params.sendParam, [nativeFeeWei, 0n], params.refund],
    }),
  };
  if (params.source.chainId !== 1) return { ...params, nativeFeeWei, tx };
  const approval: Transaction = {
    to: params.source.token,
    value: 0n,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [params.source.oft, params.amount],
    }),
  };
  return { ...params, nativeFeeWei, tx, approval };
}
