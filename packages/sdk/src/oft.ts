import { buildOftParams, buildOftSend, type DraftChainId } from "@txcanvas/core";
import {
  createPublicClient,
  decodeAbiParameters,
  encodeFunctionData,
  formatUnits,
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
  recipient: string;
  amount: string;
  refund: string;
  sourceUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

const abi = parseAbi([
  "function peers(uint32) view returns (bytes32)",
  "function token() view returns (address)",
  "function decimals() view returns (uint8)",
  "function quoteOFT((uint32,bytes32,uint256,uint256,bytes,bytes,bytes)) view returns ((uint256,uint256),(int256,string)[],(uint256,uint256))",
  "function quoteSend((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),bool) view returns ((uint256,uint256))",
]);

const output = parseAbiParameters("(uint256,uint256),(int256,string)[],(uint256,uint256)");
const inconsistent = "The USDT0 quote is inconsistent with the selected amount or route.";

function receiveAmount(data: Hex, amount: bigint) {
  // Only accept an empty token fee array. Check its offset and length
  // before decoding so malformed dynamic offsets never enter the decoder.
  if (
    data.length !== 2 + 6 * 64 ||
    BigInt("0x" + data.slice(130, 194)) !== 160n ||
    BigInt("0x" + data.slice(322)) !== 0n
  )
    throw new Error(inconsistent);
  const [[lower, upper], , [sent, received]] = decodeAbiParameters(output, data);
  if (lower > amount || upper < amount || sent !== amount || received !== amount) {
    throw new Error("Expected a supported 1:1 USDT0 quote with no token loss.");
  }
  return received;
}

/** Source reads only. No approval, endpoint discovery, off-chain lookups or submission. */
export async function quoteOft(input: QuoteInput) {
  const { source, destination, recipient, amount, refund, signal, sourceUrl } = input;
  signal.throwIfAborted();
  if (input.offline !== false || input.confirmed !== true) {
    throw new Error("Go online and confirm the source RPC lookup first.");
  }
  const fields = { source, destination, recipient, amount, refund };
  const initial = buildOftParams(fields);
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

  async function read<T>(method: () => Promise<T>) {
    signal.throwIfAborted();
    try {
      const result = await method();
      signal.throwIfAborted();
      return result;
    } catch {
      signal.throwIfAborted();
      throw new Error("The source RPC could not verify this USDT0 route.");
    }
  }

  const chain = await read(() => client.request({ method: "eth_chainId" }));
  if (typeof chain !== "string" || chain.toLowerCase() !== toHex(source)) {
    throw new Error("Unexpected USDT0 source RPC network.");
  }
  const block = await read(() => client.request({ method: "eth_blockNumber" }));
  if (typeof block !== "string" || !/^0x[1-9a-fA-F][0-9a-fA-F]{0,15}$/.test(block)) {
    throw new Error("Invalid USDT0 source block.");
  }

  async function call(to: Address, data: Hex): Promise<Hex> {
    const result = await read(() => client.request({ method: "eth_call", params: [{ to, data }, block] }));
    if (
      typeof result !== "string" ||
      result.length > 2 + 8192 * 2 ||
      !/^0x(?:[0-9a-fA-F]{64})+$/.test(result)
    )
      throw new Error("Invalid USDT0 contract response.");
    return result.toLowerCase() as Hex;
  }

  const { oft, token } = initial.source;
  const peer = encodeFunctionData({ abi, functionName: "peers", args: [initial.destination.eid] });
  if (
    (await call(oft, peer)) !== padHex(initial.destination.oft).toLowerCase() ||
    (await call(oft, encodeFunctionData({ abi, functionName: "token" }))) !== padHex(token).toLowerCase() ||
    (await call(token, encodeFunctionData({ abi, functionName: "decimals" }))) !== toHex(6, { size: 32 })
  )
    throw new Error("The configured USDT0 peer, token or decimals did not match.");

  // TENET's direct send flow uses the receipt as the exact minimum for quoteSend.
  const quote = encodeFunctionData({ abi, functionName: "quoteOFT", args: [initial.sendParam] });
  const received = receiveAmount(await call(oft, quote), initial.amount);
  const minimum = formatUnits(received, 6);
  const final = buildOftParams({ ...fields, minimum });
  const messaging = encodeFunctionData({ abi, functionName: "quoteSend", args: [final.sendParam, false] });
  const fees = await call(oft, messaging);
  signal.throwIfAborted();
  if (fees.length !== 130 || BigInt("0x" + fees.slice(66)) !== 0n) {
    throw new Error("Expected a native-only USDT0 messaging fee.");
  }
  const nativeFeeWei = BigInt("0x" + fees.slice(2, 66)).toString();
  // Apply the same fee cap and amount checks as the transaction preview.
  buildOftSend({ ...fields, minimum, nativeFeeWei });
  return { minimum, nativeFeeWei };
}
