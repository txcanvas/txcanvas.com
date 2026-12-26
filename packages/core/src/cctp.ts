import {
  encodeFunctionData,
  erc20Abi,
  getAddress,
  hexToBigInt,
  hexToNumber,
  padHex,
  parseAbi,
  sliceHex,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import type { DraftChainId } from "./chains";
import { parseHex } from "./hex";
import { amountInUnits, parseAddress, type Transaction } from "./transaction";

// Native USDC and Circle's V2 mainnet contracts. Domains are not EVM chain IDs.
// Sources and the supported transfer profile are documented in docs/cctp.md.
export const cctpMessenger = getAddress("0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d");
export const cctpTransmitter = getAddress("0x81D40F21F12A8F0E3252Bccb954D722d4c464B64");

function deployment(chainId: DraftChainId, domain: number, usdc: Address) {
  return Object.freeze({ chainId, domain, usdc: getAddress(usdc) });
}

export const cctpChains = Object.freeze([
  deployment(1, 0, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
  deployment(10, 2, "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85"),
  deployment(8453, 6, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
  deployment(42161, 3, "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"),
  deployment(480, 14, "0x79A02482A880bCe3F13E09da970dC34dB4cD24D1"),
  deployment(130, 10, "0x078D782b760474a361dDA0AF3839290b0EF57AD6"),
  deployment(57073, 21, "0x2D270e6886d130D724215A266106e6832161EAEd"),
  deployment(2818, 30, "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b"),
  deployment(59144, 11, "0x176211869cA2b568f2A7D4EE941E073a821EE1ff"),
]);

const reserved = new Set([
  cctpMessenger,
  cctpTransmitter,
  getAddress("0xfd78EE919681417d192449715b2594ab58f5D002"), // TokenMinterV2
  getAddress("0x71f54F818671cD0D7ea140Da213e5C8b5C92a408"), // TokenMessengerWithFees
  getAddress("0xec546b6B005471ECf012e5aF77FBeC07e0FD8f78"), // MessageV2
  ...cctpChains.map((chain) => chain.usdc),
]);

const cctpAbi = parseAbi([
  "function depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)",
  "function receiveMessage(bytes,bytes) returns (bool)",
]);
const fastThreshold = 1000;
const standardThreshold = 2000;
const burnLimit = 10_000_000n * 1_000_000n;
const messageBytes = 376;
const signatureBytes = 65;
const signatureLimit = 32;

type Route = { source: DraftChainId; destination: DraftChainId };
type Burn = Route & { amount: string; maxFee: string; recipient: string; fast: boolean };

function checkAmount(amount: bigint, maxFee: bigint) {
  if (amount === 0n || amount > burnLimit)
    throw new Error("Burn between 0.000001 and 10,000,000 USDC per transfer.");
  if (maxFee >= amount) throw new Error("The maximum USDC fee must be below the burn amount.");
}

function mintRecipient(input: string) {
  const recipient = parseAddress(input);
  if (reserved.has(recipient)) throw new Error("Choose a recipient outside the USDC and CCTP contracts.");
  return recipient;
}

/** An exact allowance and a separate direct burn. No hook, forwarding or restricted relayer. */
export function buildCctpBurn(input: Burn) {
  const source = cctpChains.find((chain) => chain.chainId === input.source);
  const destination = cctpChains.find((chain) => chain.chainId === input.destination);
  if (!source || !destination || source === destination)
    throw new Error("Choose two different supported CCTP mainnets.");
  if (typeof input.fast !== "boolean") throw new Error("Choose Standard or Fast Transfer.");
  const amount = amountInUnits(input.amount, 6, "USDC amount");
  const maxFee = amountInUnits(input.maxFee, 6, "Maximum USDC fee");
  checkAmount(amount, maxFee);
  if (input.fast && maxFee === 0n) throw new Error("Enter a positive USDC fee cap for Fast Transfer.");
  const recipient = mintRecipient(input.recipient);
  const minFinalityThreshold = input.fast ? fastThreshold : standardThreshold;
  const approval: Transaction = {
    to: source.usdc,
    value: 0n,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [cctpMessenger, amount] }),
  };
  const tx: Transaction = {
    to: cctpMessenger,
    value: 0n,
    data: encodeFunctionData({
      abi: cctpAbi,
      functionName: "depositForBurn",
      args: [
        amount,
        destination.domain,
        padHex(recipient),
        source.usdc,
        zeroHash,
        maxFee,
        minFinalityThreshold,
      ],
    }),
  };
  return { tx, approval, amount, maxFee, recipient, minFinalityThreshold };
}

function checkedMessage(input: string) {
  const message = input.trim();
  if (message.length !== 2 + messageBytes * 2)
    throw new Error("Use a complete 376-byte CCTP V2 burn message without hooks.");
  return parseHex(message).toLowerCase() as Hex;
}

function parseMessage(message: Hex) {
  // Circle packs fields without ABI alignment. All offsets are absolute byte
  // offsets, with the nested BurnMessageV2 body starting at byte 148.
  const uint32 = (offset: number) => hexToNumber(sliceHex(message, offset, offset + 4));
  const word = (offset: number) => sliceHex(message, offset, offset + 32);
  const address = (offset: number) => {
    const value = word(offset);
    if (!value.startsWith("0x" + "0".repeat(24))) throw new Error("Invalid CCTP EVM address padding.");
    return parseAddress(sliceHex(value, 12));
  };
  if (uint32(0) !== 1 || uint32(148) !== 1) throw new Error("Expected CCTP V2 message and burn versions.");
  const sourceDomain = uint32(4);
  const destinationDomain = uint32(8);
  const source = cctpChains.find((chain) => chain.domain === sourceDomain);
  const destination = cctpChains.find((chain) => chain.domain === destinationDomain);
  if (!source || !destination || source === destination) throw new Error("Unsupported CCTP domain pair.");
  const nonce = word(12);
  if (nonce === zeroHash) throw new Error("Use the attested message with its assigned CCTP nonce.");
  if (address(44) !== cctpMessenger || address(76) !== cctpMessenger || word(108) !== zeroHash)
    throw new Error(
      "Only direct TokenMessengerV2 transfers with an unrestricted destination caller are supported.",
    );

  const minFinalityThreshold = uint32(140);
  const finalityThresholdExecuted = uint32(144);
  if (
    (minFinalityThreshold !== fastThreshold && minFinalityThreshold !== standardThreshold) ||
    (finalityThresholdExecuted !== fastThreshold && finalityThresholdExecuted !== standardThreshold) ||
    finalityThresholdExecuted < minFinalityThreshold
  )
    throw new Error("Unsupported or inconsistent CCTP finality thresholds.");

  if (address(152) !== source.usdc)
    throw new Error("The burn token must be native USDC on the source network.");
  const recipient = mintRecipient(address(184));
  const amount = hexToBigInt(word(216));
  const sender = address(248);
  if (reserved.has(sender)) throw new Error("Use a direct USDC burn without a CCTP wrapper.");
  const maxFee = hexToBigInt(word(280));
  const fee = hexToBigInt(word(312));
  const expirationBlock = hexToBigInt(word(344));
  checkAmount(amount, maxFee);
  if (fee > maxFee) throw new Error("The attested USDC fee exceeds the burn's fee cap.");
  if (finalityThresholdExecuted === fastThreshold && expirationBlock === 0n)
    throw new Error("A Fast Transfer attestation must include an expiration block.");

  return {
    source: source.chainId,
    destination: destination.chainId,
    sender,
    recipient,
    amount,
    maxFee,
    fee,
    nonce,
    expirationBlock,
    minFinalityThreshold,
    finalityThresholdExecuted,
  };
}

/** Parses the attested message format only. The decoded fields are untrusted. */
export function decodeCctpMessage(message: string) {
  return parseMessage(checkedMessage(message));
}

// Check the envelope only. The destination transmitter authenticates signatures,
// enforces the live signer threshold and rejects a previously used nonce.
function checkedAttestation(input: string): Hex {
  const text = input.trim();
  const length = (text.length - 2) / 2;
  if (length < signatureBytes || length > signatureLimit * signatureBytes || length % signatureBytes !== 0)
    throw new Error("Use a CCTP attestation containing 1 to 32 complete 65-byte signatures.");
  const attestation = parseHex(text).toLowerCase() as Hex;
  const seen = new Set<Hex>();
  for (let offset = 0; offset < length; offset += signatureBytes) {
    const signature = sliceHex(attestation, offset, offset + signatureBytes);
    const v = sliceHex(signature, 64);
    if (
      sliceHex(signature, 0, 32) === zeroHash ||
      sliceHex(signature, 32, 64) === zeroHash ||
      (v !== "0x1b" && v !== "0x1c") ||
      seen.has(signature)
    ) {
      throw new Error("Malformed or duplicate CCTP attestation signature.");
    }
    seen.add(signature);
  }
  return attestation;
}

export function buildCctpClaim(input: Route & { message: string; attestation: string }) {
  const message = checkedMessage(input.message);
  const decoded = parseMessage(message);
  if (decoded.source !== input.source || decoded.destination !== input.destination)
    throw new Error("The CCTP message does not match the selected source and destination.");
  const attestation = checkedAttestation(input.attestation);
  const tx: Transaction = {
    to: cctpTransmitter,
    value: 0n,
    data: encodeFunctionData({
      abi: cctpAbi,
      functionName: "receiveMessage",
      args: [message, attestation],
    }),
  };
  return { ...decoded, tx };
}

export type CctpClaim = ReturnType<typeof buildCctpClaim>;
