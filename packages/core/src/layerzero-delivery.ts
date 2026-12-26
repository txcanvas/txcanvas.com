import {
  concatHex,
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  getAddress,
  isHash,
  isHex,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  sliceHex,
  toEventSelector,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import type { DraftChainId } from "./chains";
import { oftChains } from "./oft";
import { stargateChains } from "./stargate";
import { parseAddress, type Transaction } from "./transaction";

type Route = { source: DraftChainId; destination: DraftChainId; asset: "ETH" | "USDT0" };
type Side = {
  chainId: DraftChainId;
  eid: number;
  endpoint: Address;
  app: Address;
  pool?: Address;
  token?: Address;
};
type Log = { address: Address; data: Hex; topics: readonly Hex[]; removed?: boolean };

// EndpointV2 deployments are pinned independently of the RPC and of PacketSent.
// See docs/layerzero-delivery.md for the deployment records and event layouts.
const common = getAddress("0x1a44076050125825900e736c501f859c50fE728c");
const endpoints: Partial<Record<DraftChainId, Address>> = {
  1: common,
  10: common,
  42161: common,
  8453: common,
  59144: common,
  130: getAddress("0x6f475642a6e85809b1c36fa62763669b1b48dd5b"),
  1868: getAddress("0x4bcb6a963a9563c33569d7a512d35754221f3a19"),
  57073: getAddress("0xca29f3a6f966cb2fc0de625f8f325c0c46dbe958"),
  4326: getAddress("0x6f475642a6e85809b1c36fa62763669b1b48dd5b"),
  2818: getAddress("0x6f475642a6e85809b1c36fa62763669b1b48dd5b"),
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

export function layerZeroRoute({ source, destination, asset }: Route) {
  function side(chainId: DraftChainId): Side {
    const endpoint = endpoints[chainId];
    if (endpoint && asset === "ETH") {
      const c = stargateChains.find((x) => x.chainId === chainId);
      if (c) return { chainId, eid: c.eid, endpoint, app: c.tokenMessaging, pool: c.pool };
    }
    if (endpoint && asset === "USDT0") {
      const c = oftChains.find((x) => x.chainId === chainId);
      if (c) return { chainId, eid: c.eid, endpoint, app: c.oft, token: c.token };
    }
    throw new Error("Unsupported direct LayerZero network or asset.");
  }
  check(source !== destination, "Choose two different LayerZero networks.");
  return { asset, source: side(source), destination: side(destination) };
}

const events = {
  packet: toEventSelector("PacketSent(bytes,bytes,address)"),
  sent: toEventSelector("OFTSent(bytes32,uint32,address,uint256,uint256)"),
  transfer: toEventSelector("Transfer(address,address,uint256)"),
  delivered: toEventSelector("PacketDelivered((uint32,bytes32,uint64),address)"),
  received: toEventSelector("OFTReceived(bytes32,uint32,address,uint256)"),
  cached: toEventSelector("UnreceivedTokenCached(bytes32,uint8,uint32,address,uint256,bytes)"),
  alert: toEventSelector(
    "LzReceiveAlert(address,address,(uint32,bytes32,uint64),bytes32,uint256,uint256,bytes,bytes,bytes)",
  ),
};

function receipt(logs: readonly Log[]) {
  check(
    Array.isArray(logs) && logs.length > 0 && logs.length <= 256,
    "Expected one bounded LayerZero receipt.",
  );
  for (const log of logs) {
    check(
      log.removed !== true &&
        /^0x[0-9a-f]{40}$/i.test(log.address) &&
        Array.isArray(log.topics) &&
        log.topics.length <= 4 &&
        log.topics.every(isHash) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length <= 32770,
      "Malformed or removed receipt log.",
    );
  }
  // Reject ambiguous evidence including batches with a second event from the same deployment.
  return (contract: Address, event: keyof typeof events, topics: number) => {
    const matches = logs.filter(
      (l) =>
        l.address.toLowerCase() === contract.toLowerCase() && l.topics[0]?.toLowerCase() === events[event],
    );
    check(
      matches.length <= 1,
      "Multiple LayerZero events of the same type. Only single transfers are supported.",
    );
    if (!matches.length) return;
    const [log] = matches;
    check(log.topics.length === topics + 1, "Unexpected LayerZero event topics.");
    return {
      index: logs.indexOf(log),
      topics: log.topics.slice(1).map((t: Hex) => t.toLowerCase() as Hex),
      data: log.data.toLowerCase() as Hex,
    };
  };
}

const padded = (address: Address) => padHex(address).toLowerCase() as Hex;
function account(bytes: Hex) {
  check(/^0x0{24}[a-f0-9]{40}$/.test(bytes), "Invalid EVM address in LayerZero message.");
  return parseAddress(sliceHex(bytes, 12));
}
// Ethereum USDT moves to or from the adapter. Native L2 USDT0 burns or mints.
const tokenCounterparty = (side: Side) => (side.chainId === 1 ? side.app : zeroAddress);
function tokenMovement(
  log: ReturnType<ReturnType<typeof receipt>>,
  from: Address,
  to: Address,
  units: bigint,
  before: number,
) {
  check(
    log &&
      log.index < before &&
      log.topics[0] === padded(from) &&
      log.topics[1] === padded(to) &&
      log.data === toHex(units, { size: 32 }),
    "The token transfer does not match the packet.",
  );
}

const ethUnit = 10n ** 12n;

function derive(
  route: ReturnType<typeof layerZeroRoute>,
  nonce: bigint,
  sender: Address,
  recipient: Address,
  amount: bigint,
  received: bigint,
) {
  const { source, destination, asset } = route;
  const unit = asset === "ETH" ? ethUnit : 1n;
  check(
    nonce > 0n &&
      amount > 0n &&
      received > 0n &&
      amount % unit === 0n &&
      received % unit === 0n &&
      amount / unit < 1n << 64n &&
      received / unit < 1n << 64n &&
      (asset === "ETH" || amount === received),
    "Invalid LayerZero nonce or transfer amount.",
  );
  const path = encodePacked(
    ["uint64", "uint32", "bytes32", "uint32", "bytes32"],
    [nonce, source.eid, padded(source.app), destination.eid, padded(destination.app)],
  );
  const guid = keccak256(path);
  const body = encodePacked(["bytes32", "uint64"], [padded(recipient), received / unit]);
  // Empty compose data only. TaxiCodec prefix is type 1 followed by asset ID 13.
  const message = asset === "ETH" ? concatHex(["0x01000d", body]) : body;
  const packet = concatHex(["0x01", path, guid, message]);
  const payloadHash = keccak256(concatHex([guid, message]));
  const cacheHash =
    asset === "ETH"
      ? keccak256(
          encodePacked(["uint32", "address", "uint256", "bytes"], [source.eid, recipient, received, "0x"]),
        )
      : undefined;
  return {
    ...route,
    nonce,
    sender,
    recipient,
    amount,
    received,
    guid,
    message,
    packet,
    payloadHash,
    cacheHash,
  };
}

export type LayerZeroTransfer = ReturnType<typeof derive>;

/** Reconstruct the complete packet from the configured pathway, source send event and recipient. */
export function extractLayerZeroTransfer(input: Route & { logs: readonly Log[] }): LayerZeroTransfer {
  const route = layerZeroRoute(input);
  const { source, destination, asset } = route;
  const event = receipt(input.logs);
  const encoded = event(source.endpoint, "packet", 0);
  const sent = event(source.pool ?? source.app, "sent", 2);
  check(
    encoded && sent && encoded.index < sent.index && sent.data.length === 194,
    "Expected one PacketSent followed by its OFTSent event.",
  );
  const params = parseAbiParameters("bytes,bytes,address");
  const values = decodeAbiParameters(params, encoded.data);
  const [packet, , lib] = values;
  check(
    encodeAbiParameters(params, values) === encoded.data &&
      lib !== zeroAddress &&
      packet.length === (asset === "ETH" ? 314 : 308),
    "Expected a direct LayerZero V1 packet without hooks.",
  );
  const sender = account(sent.topics[1]);
  const start = asset === "ETH" ? 116 : 113;
  const recipient = account(sliceHex(packet, start, start + 32));
  const nonce = BigInt(sliceHex(packet, 1, 9));
  const [eid, amount, received] = decodeAbiParameters(
    parseAbiParameters("uint32,uint256,uint256"),
    sent.data,
  );
  const transfer = derive(route, nonce, sender, recipient, amount, received);
  check(
    eid === destination.eid &&
      sliceHex(sent.data, 0, 32) === toHex(eid, { size: 32 }) &&
      transfer.guid === sent.topics[0] &&
      transfer.packet === packet,
    "LayerZero packet, GUID, amounts or pathway do not match.",
  );
  if (source.token)
    tokenMovement(
      event(source.token, "transfer", 2),
      sender,
      tokenCounterparty(source),
      amount,
      encoded.index,
    );
  return transfer;
}

function rederive(t: LayerZeroTransfer) {
  const route = layerZeroRoute({
    asset: t.asset,
    source: t.source.chainId,
    destination: t.destination.chainId,
  });
  const checked = derive(
    route,
    t.nonce,
    parseAddress(t.sender),
    parseAddress(t.recipient),
    t.amount,
    t.received,
  );
  check(
    checked.packet === t.packet &&
      checked.message === t.message &&
      checked.guid === t.guid &&
      checked.payloadHash === t.payloadHash &&
      checked.cacheHash === t.cacheHash,
    "Inconsistent LayerZero transfer.",
  );
  return checked;
}

const originOf = (t: LayerZeroTransfer) => [t.source.eid, padded(t.source.app), t.nonce] as const;
const payoutOf = (t: LayerZeroTransfer) => [t.guid, 0, t.source.eid, t.recipient, t.received, "0x"] as const;

/** Match an individual destination receipt. The SDK checks live state and, for a
 * standalone ETH retry, the exact retry call before accepting a payment. */
export function verifyLayerZeroDelivery(input: { transfer: LayerZeroTransfer; logs: readonly Log[] }) {
  const t = rederive(input.transfer);
  const { source, destination: dst, guid, recipient, received } = t;
  const event = receipt(input.logs);
  const origin = originOf(t);
  const delivered = event(dst.endpoint, "delivered", 0);
  const paid = event(dst.pool ?? dst.app, "received", 2);
  const cached = dst.pool ? event(dst.pool, "cached", 0) : undefined;
  const alert = event(dst.endpoint, "alert", 2);
  const payout = dst.token ? event(dst.token, "transfer", 2) : undefined;
  if (delivered) {
    const expected = encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint64),address"), [
      origin,
      dst.app,
    ]);
    check(delivered.data === expected, "Wrong destination application, origin or nonce.");
  }
  if (alert) {
    // Anyone can emit an alert through the endpoint. This is never authority
    // for a payment or retry. Only accept the exact non-composed packet.
    const params = parseAbiParameters("(uint32,bytes32,uint64),bytes32,uint256,uint256,bytes,bytes,bytes");
    const [, , gas, value, , extra, reason] = decodeAbiParameters(params, alert.data);
    check(
      !paid &&
        !cached &&
        !delivered &&
        !payout &&
        value === 0n &&
        alert.topics[0] === padded(dst.app) &&
        alert.data === encodeAbiParameters(params, [origin, guid, gas, value, t.message, extra, reason]),
      "Mismatched or conflicting LayerZero alert.",
    );
    account(alert.topics[1]);
    return { kind: "failed", retry: false } as const;
  }
  if (cached) {
    const expected = encodeAbiParameters(
      parseAbiParameters("bytes32,uint8,uint32,address,uint256,bytes"),
      payoutOf(t),
    );
    check(
      !paid && delivered && cached.index < delivered.index && cached.data === expected,
      "The failed ETH payout does not match this packet.",
    );
    return { kind: "cached", retry: false } as const;
  }
  check(
    paid &&
      (delivered ? paid.index < delivered.index : dst.pool) &&
      paid.topics[0] === guid &&
      paid.topics[1] === padded(recipient) &&
      paid.data === encodeAbiParameters(parseAbiParameters("uint32,uint256"), [source.eid, received]),
    "Missing or inconsistent destination OFT payment.",
  );
  if (dst.token) tokenMovement(payout, tokenCounterparty(dst), recipient, received, paid.index);
  return { kind: "delivered", retry: !delivered } as const;
}

const retryAbi = parseAbi([
  "function lzReceive((uint32,bytes32,uint64),address,bytes32,bytes,bytes) payable",
  "function retryReceiveToken(bytes32,uint8,uint32,address,uint256,bytes)",
]);

/** Rebuild a destination-only draft. Never copy calldata from a failed transaction or explorer. */
export function buildLayerZeroRetry(input: {
  transfer: LayerZeroTransfer;
  kind: "retryReceiveToken" | "lzReceive";
  hash: Hex;
}): Transaction {
  const t = rederive(input.transfer);
  if (input.kind === "retryReceiveToken") {
    const to = t.destination.pool;
    check(to && input.hash !== zeroHash && input.hash === t.cacheHash, "No matching Stargate payment cache.");
    return {
      to,
      value: 0n,
      data: encodeFunctionData({ abi: retryAbi, functionName: "retryReceiveToken", args: payoutOf(t) }),
    };
  }
  check(
    input.kind === "lzReceive" && input.hash !== zeroHash && input.hash === t.payloadHash,
    "No matching verified LayerZero payload.",
  );
  return {
    to: t.destination.endpoint,
    value: 0n,
    data: encodeFunctionData({
      abi: retryAbi,
      functionName: "lzReceive",
      args: [originOf(t), t.destination.app, t.guid, t.message, "0x"],
    }),
  };
}
