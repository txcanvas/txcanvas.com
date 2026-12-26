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
import { isProductionChain, isSupportedChainId, type DraftChainId } from "./chains";
import { parseHex } from "./hex";
import { amountInUnits, parseAddress, type Transaction } from "./transaction";

// Native USDC and Circle's V2 contracts. Domains are not EVM chain IDs.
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
  deployment(81224, 12, "0xd996633a415985DBd7D6D12f4A4343E31f5037cf"),
  deployment(3343, 28, "0x98d2919b9A214E6Fa5384AC81E6864bA686Ad74c"),
]);

// Circle reuses the same domain IDs in the sandbox. Never resolve a domain
// outside its source environment or infer the environment from a domain ID.
export const cctpTestChains = Object.freeze([
  deployment(11155111, 0, "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"),
  deployment(11155420, 2, "0x5fd84259d66Cd46123540766Be93DFE6D43130D7"),
  deployment(84532, 6, "0x036CbD53842c5426634e7929541eC2318f3dCF7e"),
  deployment(421614, 3, "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d"),
  deployment(4801, 14, "0x66145f38cBAC35Ca6F1Dfb4914dF98F1614aeA88"),
  deployment(1301, 10, "0x31d0220469e10c4E71834a79b1f276d740d3768F"),
  deployment(763373, 21, "0xFabab97dCE620294D2B0b0e46C68964e326300Ac"),
  deployment(2910, 30, "0x7433b41C6c5e1d58D4Da99483609520255ab661B"),
  deployment(59141, 11, "0xFEce4462D57bD51A6A552365A011b95f0E16d9B7"),
  deployment(812242, 12, "0x6d7f141b6819C2c9CC2f818e6ad549E7Ca090F8f"),
  deployment(33431, 28, "0x2d9F7CAD728051AA35Ecdc472a14cf8cDF5CFD6B"),
]);

const mainnet = Object.freeze({
  chains: cctpChains,
  messenger: cctpMessenger,
  transmitter: cctpTransmitter,
  iris: "https://iris-api.circle.com",
  testnet: false,
});
// Edge mainnet has distinct V2 deployments. Its testnet uses Circle's shared addresses.
const edge = Object.freeze({
  ...mainnet,
  messenger: getAddress("0x98706A006bc632Df31CAdFCBD43F38887ce2ca5c"),
  transmitter: getAddress("0x5b61381Fc9e58E70EfC13a4A97516997019198ee"),
});
const sandbox = Object.freeze({
  chains: cctpTestChains,
  messenger: getAddress("0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA"),
  transmitter: getAddress("0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275"),
  iris: "https://iris-api-sandbox.circle.com",
  testnet: true,
});

export function cctpNetwork(id: DraftChainId) {
  if (!isSupportedChainId(id)) throw new Error("Unsupported CCTP network.");
  if (id === 3343) return edge;
  return isProductionChain(id) ? mainnet : sandbox;
}

const reserved = new Set([
  edge.messenger,
  edge.transmitter,
  getAddress("0x338Dfd607855BeEc17f33e539Ac2479853cC8384"), // Edge TokenMinterV2
  getAddress("0x88ba38dbB2117879E500c11A0772e2B84Be000B3"), // Edge MessageV2
  sandbox.messenger,
  sandbox.transmitter,
  getAddress("0xb43db544E2c27092c107639Ad201b3dEfAbcF192"), // TokenMinterV2
  getAddress("0x8745D906D67C346E5eb1aEEED38Eb87F34DF0C0A"), // TokenMessengerWithFees
  getAddress("0xbaC0179bB358A8936169a63408C8481D582390C4"), // MessageV2
  ...cctpTestChains.map((chain) => chain.usdc),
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
  const { chains, messenger } = cctpNetwork(input.source);
  const source = chains.find((chain) => chain.chainId === input.source);
  const destination = chains.find((chain) => chain.chainId === input.destination);
  if (!source || !destination || source === destination)
    throw new Error("Choose two different supported CCTP networks in the same environment.");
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
    data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [messenger, amount] }),
  };
  const tx: Transaction = {
    to: messenger,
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
  const senderContract = address(44);
  const { chains } = senderContract === sandbox.messenger ? sandbox : mainnet;
  const source = chains.find((chain) => chain.domain === sourceDomain);
  const destination = chains.find((chain) => chain.domain === destinationDomain);
  if (!source || !destination || source === destination) throw new Error("Unsupported CCTP domain pair.");
  const nonce = word(12);
  if (nonce === zeroHash) throw new Error("Use the attested message with its assigned CCTP nonce.");
  if (
    senderContract !== cctpNetwork(source.chainId).messenger ||
    address(76) !== cctpNetwork(destination.chainId).messenger ||
    word(108) !== zeroHash
  )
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
    to: cctpNetwork(decoded.destination).transmitter,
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
