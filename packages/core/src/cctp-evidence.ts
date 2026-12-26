import {
  concatHex,
  encodeAbiParameters,
  padHex,
  parseAbiParameters,
  sliceHex,
  toEventSelector,
  toHex,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { cctpNetwork, decodeCctpMessage } from "./cctp";

export type CctpEvidence = { address: Address; topics: (Hex | null)[]; data: Hex };

function event(address: Address, signature: string, indexed: (Hex | null)[], data: Hex): CctpEvidence {
  return { address, topics: [toEventSelector(signature), ...indexed], data };
}

/** Rebuild the exact log encodings. Circle fills four initially empty fields after the burn. */
export function cctpEvidence(message: Hex) {
  const claim = decodeCctpMessage(message);
  const { chains, messenger, transmitter } = cctpNetwork(claim.source);
  const destination = cctpNetwork(claim.destination);
  const source = chains.find((c) => c.chainId === claim.source)!;
  const token = chains.find((c) => c.chainId === claim.destination)!.usdc;
  const recipient = padHex(claim.recipient);
  const net = claim.amount - claim.fee;
  const sent = concatHex([
    sliceHex(message, 0, 12),
    zeroHash,
    sliceHex(message, 44, 144),
    toHex(0, { size: 4 }),
    sliceHex(message, 148, 312),
    zeroHash,
    zeroHash,
  ]);
  return {
    sent: event(transmitter, "MessageSent(bytes)", [], encodeAbiParameters([{ type: "bytes" }], [sent])),
    mint: event(token, "Transfer(address,address,uint256)", [zeroHash, recipient], toHex(net, { size: 32 })),
    payout: event(
      destination.messenger,
      "MintAndWithdraw(address,uint256,address,uint256)",
      [recipient, padHex(token)],
      encodeAbiParameters(parseAbiParameters("uint256,uint256"), [net, claim.fee]),
    ),
    received: event(
      destination.transmitter,
      "MessageReceived(address,uint32,bytes32,bytes32,uint32,bytes)",
      [null, claim.nonce, toHex(claim.finalityThresholdExecuted, { size: 32 })],
      encodeAbiParameters(parseAbiParameters("uint32,bytes32,bytes"), [
        source.domain,
        padHex(messenger),
        sliceHex(message, 148),
      ]),
    ),
  };
}
