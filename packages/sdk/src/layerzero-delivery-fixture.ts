import {
  concatHex,
  encodeAbiParameters,
  encodePacked,
  keccak256,
  padHex,
  parseAbiParameters,
  toEventSelector,
  toFunctionSelector,
  toHex,
  zeroHash,
  type Address,
  type Hex,
} from "viem";

const word = (n: bigint) => toHex(n, { size: 32 });
const app = "0xF1fCb4CBd57B67d683972A59B6a7b1e2E8Bf27E6";
const sourcePool = "0xe8CDF27AcD73a434D661C84887215F7598e7d0d3";
const destinationPool = "0xdc181Bd607330aeeBEF6ea62e03e5e1Fb4B6F7C7";
const destinationApp = "0x5634c4a5FEd09819E3c46D86A965Dd9447d86e47";
const sourceOft = "0xF03b4d9AC1D5d1E7c4cEf54C2A313b9fe051A0aD";
const sourceToken = "0x01bFF41798a0BcF287b996046Ca68b395DbC1071";
const sourceEndpoint = "0x1a44076050125825900e736c501f859c50fE728c";
const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const executor = "0x3333333333333333333333333333333333333333";
const library = "0x4444444444444444444444444444444444444444";
type Request = { method: string; params?: unknown[] };
type State = "delivered" | "cached" | "verified" | "pending" | "retried" | "failed";

function log(address: Address, event: string, data: Hex, ...topics: Hex[]) {
  return { address, topics: [toEventSelector(event), ...topics], data };
}

function receipt(hash: Hex, from: Address, to: Address, logs: ReturnType<typeof log>[]) {
  const metadata = {
    transactionHash: hash,
    blockHash: keccak256(hash),
    blockNumber: "0x42",
    transactionIndex: "0x0",
  };
  return {
    ...metadata,
    from,
    to,
    status: "0x1",
    logs: logs.map((event, i) => ({ ...metadata, ...event, logIndex: toHex(i), removed: false })),
  };
}

/** Synthetic OP → Base ETH and OP → Arbitrum or Morph USDT0 receipts. */
export function deliveryFixture(
  asset: "ETH" | "USDT0",
  state: State,
  tokenNetwork: "Arbitrum" | "Morph" = "Arbitrum",
) {
  const native = asset === "ETH";
  const morph = !native && tokenNetwork === "Morph";
  const endpoint = morph ? "0x6F475642a6e85809B1c36Fa62763669b1b48DD5B" : sourceEndpoint;
  const destinationOft = morph
    ? "0xcb768e263FB1C62214E7cab4AA8d036D76dc59CC"
    : "0x14E4A1B13bf7F943c8ff7C51fb60FA964A298D92";
  const destinationToken = morph
    ? "0xe7cd86e13AC4309349F30B3435a9d337750fC82D"
    : "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9";
  const source = 10 as const;
  const destination: 8453 | 2818 | 42161 = native ? 8453 : morph ? 2818 : 42161;
  const srcEid = 30111;
  const dstEid = native ? 30184 : morph ? 30322 : 30110;
  const src = native ? app : sourceOft;
  const dst = native ? destinationApp : destinationOft;
  const nonce = 7n;
  const hash = word(0x101n);
  const destinationHash = word(0x202n);
  const amount = native ? 10n ** 18n : 1_000_000n;
  const received = native ? 999900n * 10n ** 12n : amount;
  const payload = encodePacked(["bytes32", "uint64"], [padHex(recipient), native ? 999900n : amount]);
  const message = native ? concatHex(["0x01000d", payload]) : payload;
  const path = encodePacked(
    ["uint64", "uint32", "bytes32", "uint32", "bytes32"],
    [nonce, srcEid, padHex(src), dstEid, padHex(dst)],
  );
  const guid = keccak256(path);
  const packet = concatHex(["0x01", path, guid, message]);
  const payloadHash = keccak256(concatHex([guid, message]));
  const cacheHash = keccak256(
    encodePacked(["uint32", "address", "uint256", "bytes"], [srcEid, recipient, received, "0x"]),
  );
  const transfer = "Transfer(address,address,uint256)";
  const origin = [srcEid, padHex(src), nonce] as const;
  const sourceReceipt = receipt(hash, sender, native ? sourcePool : sourceOft, [
    ...(native ? [] : [log(sourceToken, transfer, word(amount), padHex(sender), zeroHash)]),
    log(
      sourceEndpoint,
      "PacketSent(bytes,bytes,address)",
      encodeAbiParameters(parseAbiParameters("bytes,bytes,address"), [packet, "0x0003", library]),
    ),
    log(
      native ? sourcePool : sourceOft,
      "OFTSent(bytes32,uint32,address,uint256,uint256)",
      encodeAbiParameters(parseAbiParameters("uint32,uint256,uint256"), [dstEid, amount, received]),
      guid,
      padHex(sender),
    ),
  ]);
  const destinationLogs = [
    ...(native ? [] : [log(destinationToken, transfer, word(received), zeroHash, padHex(recipient))]),
    state === "cached"
      ? log(
          destinationPool,
          "UnreceivedTokenCached(bytes32,uint8,uint32,address,uint256,bytes)",
          encodeAbiParameters(parseAbiParameters("bytes32,uint8,uint32,address,uint256,bytes"), [
            guid,
            0,
            srcEid,
            recipient,
            received,
            "0x",
          ]),
        )
      : log(
          native ? destinationPool : destinationOft,
          "OFTReceived(bytes32,uint32,address,uint256)",
          encodeAbiParameters(parseAbiParameters("uint32,uint256"), [srcEid, received]),
          guid,
          padHex(recipient),
        ),
  ];
  if (state !== "retried") {
    destinationLogs.push(
      log(
        endpoint,
        "PacketDelivered((uint32,bytes32,uint64),address)",
        encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint64),address"), [origin, dst]),
      ),
    );
  }
  const alert = log(
    endpoint,
    "LzReceiveAlert(address,address,(uint32,bytes32,uint64),bytes32,uint256,uint256,bytes,bytes,bytes)",
    encodeAbiParameters(
      parseAbiParameters("(uint32,bytes32,uint64),bytes32,uint256,uint256,bytes,bytes,bytes"),
      [origin, guid, 200000n, 0n, message, "0x", "0xabcd"],
    ),
    padHex(dst),
    padHex(executor),
  );
  const destinationReceipt = receipt(
    destinationHash,
    executor,
    state === "retried" ? destinationPool : endpoint,
    state === "failed" ? [alert] : destinationLogs,
  );

  const retryData = concatHex([
    toFunctionSelector("retryReceiveToken(bytes32,uint8,uint32,address,uint256,bytes)"),
    encodeAbiParameters(parseAbiParameters("bytes32,uint8,uint32,address,uint256,bytes"), [
      guid,
      0,
      srcEid,
      recipient,
      received,
      "0x",
    ]),
  ]);
  const verified = state === "verified" || state === "failed";
  const calls: Request[] = [];
  function rpc(isSource: boolean, request: Request): unknown {
    calls.push(request);
    const { method, params = [] } = request;
    const rec = isSource ? sourceReceipt : destinationReceipt;
    if (method === "eth_chainId") return toHex(isSource ? source : destination);
    if (method === "eth_blockNumber") return "0x50";
    if (method === "eth_getTransactionReceipt") return params[0] === rec.transactionHash ? rec : null;
    if (method === "eth_getBlockByNumber") {
      return { number: rec.blockNumber, hash: rec.blockHash, transactions: [rec.transactionHash] };
    }
    if (isSource) throw new Error("Unexpected source RPC method");
    if (method === "eth_getTransactionByHash") {
      return {
        hash: destinationHash,
        to: destinationPool,
        value: "0x0",
        input: retryData,
        from: executor,
        blockHash: rec.blockHash,
        blockNumber: rec.blockNumber,
        transactionIndex: rec.transactionIndex,
      };
    }
    if (method === "eth_getCode") return "0x60016000";
    if (method === "eth_call") {
      const { data } = params[0] as { data: Hex };
      const matches = (name: string) => data.startsWith(toFunctionSelector(name));
      if (matches("inboundPayloadHash(address,uint32,bytes32,uint64)"))
        return verified ? payloadHash : zeroHash;
      if (matches("lazyInboundNonce(address,uint32,bytes32)")) {
        return word(verified || state === "pending" ? nonce - 1n : nonce);
      }
      if (matches("inboundNonce(address,uint32,bytes32)")) return word(nonce);
      if (matches("unreceivedTokens(bytes32,uint8)")) return state === "cached" ? cacheHash : zeroHash;
      if (matches("peers(uint32)")) return padHex(src);
      if (matches("stargateImpls(uint16)")) return padHex(destinationPool);
      if (matches("token()")) return native ? zeroHash : padHex(destinationToken);
      if (data === retryData || matches("lzReceive((uint32,bytes32,uint64),address,bytes32,bytes,bytes)"))
        return "0x";
    }
    throw new Error("Unexpected destination RPC request");
  }
  return {
    source,
    destination,
    hash,
    destinationHash,
    guid,
    nonce,
    payloadHash,
    cacheHash,
    amount,
    received,
    message,
    origin,
    destinationApp: dst as Address,
    recipient,
    sender,
    endpoint,
    destinationPool,
    sourceReceipt,
    destinationReceipt,
    calls,
    retryData,
    sourceRpc: (request: Request) => rpc(true, request),
    destinationRpc: (request: Request) => rpc(false, request),
  };
}
