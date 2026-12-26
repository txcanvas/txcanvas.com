import {
  bridgeTokenPairs,
  bridgeWithdrawalRoute,
  chainRegistry,
  isSupportedChainId,
  type DraftChainId,
} from "@txcanvas/core";
import {
  encodeFunctionData,
  padHex,
  parseAbi,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { BridgeReadError, checkedBridgeClient, verifyArbPair } from "./arb-gas";
import { rpcQuantity } from "./diagnostics";

type PairRequest = {
  l2: DraftChainId;
  symbol: string;
  l1Url: string;
  l2Url: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

const erc165 = parseAbi(["function supportsInterface(bytes4) view returns (bool)"]);
const zero = toHex(0, { size: 32 });
const one = toHex(1, { size: 32 });

// Every getter here must return one complete ABI word. Do not accept truncation,
// extra data or non-zero padding in an address, bool or uint8 response.
function reader(client: PublicClient, to: Address, blockNumber: bigint, signal: AbortSignal) {
  return async (data: Hex) => {
    signal.throwIfAborted();
    const result = await client.call({ to, data, blockNumber });
    signal.throwIfAborted();
    if (!result.data || !/^0x[\da-fA-F]{64}$/.test(result.data)) {
      throw new BridgeReadError("The token contract returned an invalid response.");
    }
    return result.data.toLowerCase();
  };
}

async function checkOptimism(read: ReturnType<typeof reader>, token: Address, bridge: Address) {
  async function supports(id: Hex) {
    const word = await read(
      encodeFunctionData({ abi: erc165, functionName: "supportsInterface", args: [id] }),
    );
    if (word !== one && word !== zero) throw new BridgeReadError("The ERC-165 response is invalid.");
    return word === one;
  }

  if (!(await supports("0x01ffc9a7")) || (await supports("0xffffffff"))) {
    throw new BridgeReadError("The L2 token failed the ERC-165 interface check.");
  }
  // StandardBridge._isCorrectTokenPair uses the legacy getter first, including
  // on tokens implementing both ILegacyMintableERC20 and IOptimismMintableERC20.
  const legacy = await supports("0x1d1d8b63");
  if (!legacy && !(await supports("0xec4fc8e3"))) {
    throw new BridgeReadError("The L2 token does not advertise a supported mintable token interface.");
  }
  const [remote, authority] = await Promise.all([
    read(toFunctionSelector(legacy ? "l1Token()" : "remoteToken()")),
    read(toFunctionSelector(legacy ? "l2Bridge()" : "bridge()")),
  ]);
  if (remote !== padHex(token).toLowerCase() || authority !== padHex(bridge).toLowerCase()) {
    throw new BridgeReadError("The L2 token reports a different Ethereum token or standard bridge.");
  }
}

async function snapshot(client: PublicClient) {
  const block = rpcQuantity(await client.request({ method: "eth_blockNumber" }));
  if (block === 0n) throw new BridgeReadError("The RPC returned an invalid block number.");
  return block;
}

/** An explicit, wallet-free consistency check against the selected endpoints. */
export async function verifyBridgePair(input: PairRequest): Promise<void> {
  const { l2: id, symbol, l1Url, l2Url, offline, confirmed, signal } = input;
  signal.throwIfAborted();
  if (offline !== false || confirmed !== true || !l1Url.trim() || !l2Url.trim()) {
    throw new Error("Confirm online access to both bridge RPC endpoints.");
  }
  const route = isSupportedChainId(id) && bridgeWithdrawalRoute(id);
  if (!route || route.chainId !== 1) throw new Error("Choose a supported mainnet token route.");
  const selected = bridgeTokenPairs(id).find((entry) => entry.symbol === symbol);
  if (!selected) throw new Error("Choose a listed token pair for this network.");
  const pair = { ...selected };
  try {
    const [l1, l2] = await Promise.all([
      checkedBridgeClient(chainRegistry[1], l1Url, signal),
      checkedBridgeClient(chainRegistry[id], l2Url, signal),
    ]);
    signal.throwIfAborted();
    const [parentBlock, childBlock] = await Promise.all([snapshot(l1), snapshot(l2)]);
    const parent = reader(l1, pair.l1, parentBlock, signal);
    const child = reader(l2, pair.l2, childBlock, signal);
    const selector = toFunctionSelector("decimals()");
    const decimals = await Promise.all([parent(selector), child(selector)]);
    if (decimals.some((word) => word !== toHex(pair.decimals, { size: 32 }))) {
      throw new BridgeReadError("Token decimals differ from the selected pair.");
    }
    if (route.protocol === "arbitrum") {
      await verifyArbPair(l1, l2, pair, signal, { l1: parentBlock, l2: childBlock });
      if ((await child(toFunctionSelector("l1Address()"))) !== padHex(pair.l1).toLowerCase()) {
        throw new BridgeReadError("The Arbitrum token reports a different Ethereum token.");
      }
    } else {
      await checkOptimism(child, pair.l1, route.bridge);
      if (id === 7777777 && symbol === "USDzC" && (await child(toFunctionSelector("paused()"))) !== zero) {
        throw new BridgeReadError("Could not confirm that USDzC on Zora is unpaused.");
      }
    }
    signal.throwIfAborted();
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof BridgeReadError) throw error;
    throw new Error("Could not verify the token pair. Check both RPC endpoints and the selected networks.");
  }
}
