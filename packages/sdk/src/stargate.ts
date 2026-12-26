import { buildStargateParams, buildStargateSend, type DraftChainId } from "@txcanvas/core";
import {
  createPublicClient,
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  http,
  padHex,
  parseAbi,
  parseAbiParameters,
  toHex,
  type Address,
  type Hex,
} from "viem";

type QuoteInput = {
  source: DraftChainId;
  destination: DraftChainId;
  amount: string;
  recipient: string;
  refund: string;
  sourceUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

const abi = parseAbi([
  "function token() view returns (address)",
  "function localEid() view returns (uint32)",
  "function status() view returns (uint8)",
  "function sharedDecimals() view returns (uint8)",
  "function paths(uint32) view returns (uint64)",
  "function getAddressConfig() view returns ((address,address,address,address,address,address))",
  "function assetIds(address) view returns (uint16)",
  "function peers(uint32) view returns (bytes32)",
  "function quoteOFT((uint32,bytes32,uint256,uint256,bytes,bytes,bytes)) view returns ((uint256,uint256),(int256,string)[],(uint256,uint256))",
  "function quoteSend((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),bool) view returns ((uint256,uint256))",
]);

const quoteOutput = parseAbiParameters("(uint256,uint256),(int256,string)[],(uint256,uint256)");
const unit = 10n ** 12n; // ETH has 18 local decimals and six shared decimals.
const unlimited = (1n << 64n) - 1n; // PathLib reserves this for OFT paths.
const word = (value: bigint) => toHex(value, { size: 32 });

function at(data: Hex, index: number) {
  const start = 2 + index * 64;
  return BigInt("0x" + data.slice(start, start + 64));
}

function receipt(data: Hex, amount: bigint, floor: bigint, capacity: bigint) {
  // StargateBase.quoteOFT clips the input to available credit. The actual send
  // consumes the output including any reward. Neither may exceed the path limit.
  if (data.length < 2 + 6 * 64) throw new Error("Incomplete Stargate quote.");
  const received = at(data, 4);
  if (received < floor || received > capacity || received % unit !== 0n) {
    throw new Error("The quoted ETH amount is outside the supported range or available credit.");
  }
  // Reconstruct the only acceptable ABI response. This checks both limits,
  // the full input, signed fee/reward and offsets without decoding untrusted strings.
  const delta = received - amount;
  const expected = encodeAbiParameters(quoteOutput, [
    [unit, capacity],
    delta === 0n ? [] : [[delta, delta < 0n ? "protocol fee" : "reward"]],
    [amount, received],
  ]);
  if (data !== expected) throw new Error("Inconsistent Stargate limits, receipt or fee details.");
  return formatEther(received);
}

function verifyMessaging(config: Hex, expected: Address) {
  // AddressConfig lists feeLib, planner, treasurer, tokenMessaging,
  // creditMessaging and lzToken. Never follow an address supplied by RPC.
  if (
    !/^0x(?:0{24}[0-9a-f]{40}){6}$/.test(config) ||
    at(config, 0) === 0n ||
    at(config, 3) !== BigInt(expected)
  )
    throw new Error("Unexpected Stargate messaging configuration.");
}

/** One source-chain snapshot. No destination RPC, discovery, signing or submission. */
export async function quoteStargate(input: QuoteInput) {
  const { source, destination, amount, recipient, refund, sourceUrl, signal } = input;
  signal.throwIfAborted();
  if (input.offline !== false || input.confirmed !== true) {
    throw new Error("Go online and confirm the source RPC lookup first.");
  }
  const fields = { source, destination, amount, recipient, refund };
  const initial = buildStargateParams(fields);
  const { pool, tokenMessaging } = initial.source;
  const dst = initial.destination;
  const url = URL.canParse(sourceUrl) ? new URL(sourceUrl) : undefined;
  if (!url || url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new Error("Check the HTTPS source RPC endpoint.");
  }

  const client = createPublicClient({
    ccipRead: false,
    cacheTime: 0,
    transport: http(sourceUrl, {
      retryCount: 0,
      timeout: 20_000,
      fetchOptions: { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" },
    }),
  });

  async function read<T>(request: () => Promise<T>) {
    signal.throwIfAborted();
    try {
      const result = await request();
      signal.throwIfAborted();
      return result;
    } catch {
      signal.throwIfAborted();
      throw new Error("The source RPC could not verify this Stargate route.");
    }
  }

  const chain = await read(() => client.request({ method: "eth_chainId" }));
  if (typeof chain !== "string" || chain.toLowerCase() !== toHex(source)) {
    throw new Error("Unexpected Stargate source RPC network.");
  }
  const block = await read(() => client.request({ method: "eth_blockNumber" }));
  if (typeof block !== "string" || !/^0x[1-9a-fA-F][0-9a-fA-F]{0,15}$/.test(block)) {
    throw new Error("Invalid Stargate source block.");
  }

  async function call(to: Address, data: Hex, words = 1): Promise<Hex> {
    const result = await read(() => client.request({ method: "eth_call", params: [{ to, data }, block] }));
    if (
      typeof result !== "string" ||
      result.length > 2 + 11 * 64 ||
      (words > 0 && result.length !== 2 + words * 64) ||
      !/^0x(?:[0-9a-fA-F]{64})+$/.test(result)
    )
      throw new Error("Invalid Stargate contract response.");
    return result.toLowerCase() as Hex;
  }

  if (
    (await call(pool, encodeFunctionData({ abi, functionName: "token" }))) !== word(0n) ||
    (await call(pool, encodeFunctionData({ abi, functionName: "localEid" }))) !==
      word(BigInt(initial.source.eid)) ||
    (await call(pool, encodeFunctionData({ abi, functionName: "status" }))) !== word(1n) ||
    (await call(pool, encodeFunctionData({ abi, functionName: "sharedDecimals" }))) !== word(6n)
  )
    throw new Error("Expected an active native ETH pool with six shared decimals on the source network.");

  const path = encodeFunctionData({ abi, functionName: "paths", args: [dst.eid] });
  const credit = BigInt(await call(pool, path));
  const capacity = credit * unit;
  if (credit >= unlimited || capacity < initial.amount) {
    throw new Error("A native pool path with enough credit is required.");
  }

  const config = await call(pool, encodeFunctionData({ abi, functionName: "getAddressConfig" }), 6);
  verifyMessaging(config, tokenMessaging);
  const asset = encodeFunctionData({ abi, functionName: "assetIds", args: [pool] });
  const peer = encodeFunctionData({ abi, functionName: "peers", args: [dst.eid] });
  if (
    (await call(tokenMessaging, asset)) !== word(13n) ||
    (await call(tokenMessaging, peer)) !== padHex(dst.tokenMessaging).toLowerCase()
  )
    throw new Error("Stargate ETH asset or destination messaging peer mismatch.");

  const quote = encodeFunctionData({ abi, functionName: "quoteOFT", args: [initial.sendParam] });
  const minimum = receipt(await call(pool, quote, 0), initial.amount, initial.minimum, capacity);
  const final = buildStargateParams({ ...fields, minimum });
  const messaging = encodeFunctionData({ abi, functionName: "quoteSend", args: [final.sendParam, false] });
  const fees = await call(pool, messaging, 2);
  signal.throwIfAborted();
  if (at(fees, 1) !== 0n) throw new Error("Expected a native-only Stargate messaging fee.");
  const nativeFeeWei = at(fees, 0).toString();
  buildStargateSend({ ...fields, minimum, nativeFeeWei });
  return { minimum, nativeFeeWei };
}
