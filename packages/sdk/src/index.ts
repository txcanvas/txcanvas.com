import {
  decodeCall,
  calldataFloor,
  chainRegistry,
  isSupportedChainId,
  rpcDefaults,
  type DraftChainId,
  type FeeInput,
  parseAddress,
  parseFunction,
  prepareSigningFile,
  safeAbi,
  safeOwners,
  safeProposal,
  issuanceFactory,
  issuanceFactoryCodeHash,
  type Transaction,
} from "@txcanvas/core";
import {
  BaseError,
  createPublicClient,
  decodeFunctionResult,
  erc20Abi,
  formatGwei,
  type Hex,
  http,
  isHex,
  keccak256,
  maxUint256,
  toHex,
} from "viem";
import { mainnet, sepolia } from "viem/chains";
import { rpcQuantity, simulationPlan } from "./diagnostics";
import { analyzeFees } from "./fees";
export { verifyBridgePair } from "./bridge-pair";
export { suggestArbFees } from "./arb-gas";
export * from "./cctp";
export * from "./oft";
export * from "./stargate";
export * from "./layerzero-status";
export * from "./layerzero-delivery";
export * from "./submission";
export * from "./standard-delivery";
export * from "./delivery-discovery";
export * from "./bridge-history";
export * from "./arb-deposit";
export { verifyArbWithdrawal } from "./arb-withdrawal";
export * from "./withdrawals";
export * from "./routes";

export const SEPOLIA_RPC_URL = rpcDefaults[sepolia.id];
export const MAINNET_RPC_URL = rpcDefaults[mainnet.id];

class SimulationUnsupported extends Error {}

function validatedCall(tx: Transaction): Transaction {
  const { value, data } = tx;
  if (typeof value !== "bigint" || value < 0n || value > maxUint256) {
    throw new Error("Value must be a non-negative uint256 in wei.");
  }
  if (!isHex(data, { strict: true }) || data.length % 2 !== 0) {
    throw new Error("Calldata must be whole hex bytes starting with 0x.");
  }
  return { to: parseAddress(tx.to), value, data };
}

export function createSepoliaClient(rpcUrl?: string) {
  return createReadClient(sepolia.id, rpcUrl);
}

/** No requests are made until the caller explicitly invokes a method. */
export function createReadClient(chainId: DraftChainId, rpcUrl?: string, signal?: AbortSignal) {
  if (!isSupportedChainId(chainId)) throw new Error("Unsupported network.");
  const chain = chainRegistry[chainId];
  const name = chainId === mainnet.id ? "Mainnet" : chain.name;
  const endpoint = rpcUrl || rpcDefaults[chainId];
  const client = createPublicClient({
    chain,
    ccipRead: false,
    cacheTime: 0,
    transport: http(endpoint, {
      timeout: 20_000,
      retryCount: 0,
      fetchOptions: { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal },
    }),
  });

  function ensureActive() {
    if (signal?.aborted) throw new Error("This network session has ended.");
  }

  async function onChain<T>(message: string, request: () => Promise<T>): Promise<T> {
    // Check before sending any address or calldata, even if a previous check passed.
    ensureActive();
    const reported = await client.request({ method: "eth_chainId" }).catch(() => {
      ensureActive();
      throw new Error(`Could not reach the ${name} RPC. Check your connection and try again.`);
    });
    ensureActive();
    if (typeof reported !== "string" || reported.toLowerCase() !== toHex(chainId)) {
      throw new Error(`The RPC endpoint did not report ${name} (chain ID ${chainId}).`);
    }
    try {
      const result = await request();
      ensureActive();
      return result;
    } catch (error) {
      ensureActive();
      if (error instanceof SimulationUnsupported) throw error;
      // RPC errors can contain the entire request, URL credentials, or untrusted revert text.
      throw new Error(message);
    }
  }

  return {
    async checkDeployment(predicted: string) {
      const address = parseAddress(predicted);
      return onChain(
        "Could not verify the deployment proxy and predicted address on " + name + ".",
        async () => {
          const blockNumber = await client.getBlockNumber();
          const block = toHex(blockNumber);
          const [runtime, code, nonce] = await Promise.all([
            client.request({ method: "eth_getCode", params: [issuanceFactory, block] }),
            client.request({ method: "eth_getCode", params: [address, block] }),
            client.request({ method: "eth_getTransactionCount", params: [address, block] }),
          ]);
          if (!isHex(runtime, { strict: true, even: true }) || !isHex(code, { strict: true, even: true }))
            throw new Error("Invalid bytecode.");
          return {
            blockNumber,
            factoryMatches: keccak256(runtime) === issuanceFactoryCodeHash,
            vacant: code === "0x" && rpcQuantity(nonce) === 0n,
          };
        },
      );
    },

    async readSafe(safe: string, tx: Transaction) {
      const address = parseAddress(safe);
      const draft = validatedCall(tx);
      return onChain(
        "Unable to verify the Safe configuration and transaction hash on " + name + ".",
        async () => {
          const blockNumber = await client.getBlockNumber();
          const config = { address, abi: safeAbi, blockNumber };
          const [owners, threshold, nonce] = await Promise.all([
            client.readContract({ ...config, functionName: "getOwners" }),
            client.readContract({ ...config, functionName: "getThreshold" }),
            client.readContract({ ...config, functionName: "nonce" }),
          ]);
          const setup = safeOwners(address, owners, threshold.toString());
          const proposal = safeProposal({ safe: address, tx: draft, nonce: nonce.toString(), chainId });
          const digest = await client.readContract({
            ...config,
            functionName: "getTransactionHash",
            args: [...proposal.args, nonce],
          });
          if (digest.toLowerCase() !== proposal.review.digest) throw new Error("Unexpected Safe digest.");
          return { ...setup, nonce: nonce.toString(), blockNumber, digest: proposal.review.digest };
        },
      );
    },

    async feeHistory() {
      return onChain("Recent block fees are unavailable. Enter the fee caps manually.", async () =>
        analyzeFees(
          await client.request({ method: "eth_feeHistory", params: ["0x5", "latest", [10, 50, 90]] }),
        ),
      );
    },

    async getStatus() {
      return onChain(`Could not read the ${name} network status.`, async () => {
        const [blockNumber, gasPrice] = await Promise.all([client.getBlockNumber(), client.getGasPrice()]);
        if (blockNumber < 0n || gasPrice < 0n) throw new Error("Invalid network status.");
        return { blockNumber, gasPrice };
      });
    },

    async getBalance(address: string, token?: string) {
      const owner = parseAddress(address);
      const contract = token === undefined ? undefined : parseAddress(token);
      return onChain(`Could not read the balance on ${name}.`, () =>
        contract
          ? client.readContract({
              address: contract,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [owner],
            })
          : client.getBalance({ address: owner }),
      );
    },

    async getToken(address: string) {
      const token = { address: parseAddress(address), abi: erc20Abi };
      return onChain(`Could not read the ERC-20 symbol and decimals on ${name}.`, async () => {
        const [symbol, decimals] = await Promise.all([
          client.readContract({ ...token, functionName: "symbol" }),
          client.readContract({ ...token, functionName: "decimals" }),
        ]);
        if (
          !symbol.trim() ||
          symbol.length > 64 ||
          /[\p{Cc}\p{Cf}]/u.test(symbol) ||
          !Number.isInteger(decimals) ||
          decimals < 0 ||
          decimals > 255
        ) {
          throw new Error("Invalid ERC-20 metadata.");
        }
        return { symbol, decimals };
      });
    },

    // A user-supplied ABI may return a scalar, tuple or array. Consumers must
    // narrow the decoded value before interpreting it as a quote or permission.
    async readContract(address: string, data: Hex, signature: string): Promise<unknown> {
      const to = parseAddress(address);
      const fn = parseFunction(signature);
      if (!["view", "pure"].includes(fn.stateMutability) || !fn.outputs.length) {
        throw new Error("Use a view or pure function with a returns clause.");
      }
      decodeCall(data, signature);
      return onChain(`Read failed. Check the ${name} contract, arguments and return types.`, async () => {
        const result = await client.call({ to, data });
        return decodeFunctionResult({ abi: [fn], data: result.data ?? "0x" });
      });
    },

    async suggestFees(tx: Transaction, from: string): Promise<FeeInput> {
      const draft = validatedCall(tx);
      const sender = parseAddress(from);
      const call = { ...draft, from: sender, value: toHex(draft.value) };
      return onChain(
        `${name} fee suggestions unavailable. Check the draft and sender or enter fees manually.`,
        async () => {
          const [count, gas, tip, block] = await Promise.all([
            client.request({ method: "eth_getTransactionCount", params: [sender, "pending"] }),
            client.request({ method: "eth_estimateGas", params: [call] }),
            client.request({ method: "eth_maxPriorityFeePerGas" }),
            client.request({ method: "eth_getBlockByNumber", params: ["latest", false] }),
          ]);
          const priority = rpcQuantity(tip);
          const maxFee = 2n * rpcQuantity(block?.baseFeePerGas) + priority;
          const estimate = rpcQuantity(gas);
          // Sepolia can report less than the conservative export floor for zero-value calls.
          // Preserve higher estimates and reject implausibly small quantities.
          const minimum = calldataFloor(draft.data);
          const applyFloor =
            chainId === sepolia.id && draft.value === 0n && estimate >= 15_000n && estimate < minimum;
          const fees = {
            nonce: rpcQuantity(count).toString(),
            gasLimit: (applyFloor ? minimum : estimate).toString(),
            maxFeeGwei: formatGwei(maxFee),
            priorityFeeGwei: formatGwei(priority),
          };
          // Apply the same calldata floor, nonce and total cost bounds as a manual draft.
          prepareSigningFile(draft, chainId, fees);
          return fees;
        },
      );
    },

    async diagnose(tx: Transaction, from: string) {
      const multicall = chain.contracts?.multicall3?.address;
      if (!multicall) {
        throw new SimulationUnsupported(
          `No Multicall3 address is configured for ${name}. Try basic simulation.`,
        );
      }
      const plan = simulationPlan(validatedCall(tx), parseAddress(from), multicall);
      return onChain(
        `No diagnostic result. Check sender funds and ${name} RPC support for eth_simulateV1.`,
        async () => {
          const blocks = await client
            .request({
              method: "eth_simulateV1",
              params: [{ blockStateCalls: [{ calls: plan.calls }], validation: false }, "latest"],
            })
            .catch((error: unknown) => {
              if (
                error instanceof BaseError &&
                error.walk(
                  (cause) =>
                    typeof cause === "object" &&
                    cause !== null &&
                    "code" in cause &&
                    (cause.code === -32601 || cause.code === -32004),
                )
              ) {
                throw new SimulationUnsupported(
                  `This ${name} RPC does not support eth_simulateV1. Try basic simulation.`,
                );
              }
              throw error;
            });
          if (!Array.isArray(blocks) || blocks.length !== 1) throw new Error("Invalid simulation block.");
          return plan.decode(blocks[0].calls);
        },
      );
    },

    /** Returns raw call output and gas × gas price in wei. L2 networks may charge additional fees. */
    async simulate(tx: Transaction, from?: string) {
      const call = {
        ...validatedCall(tx),
        account: from === undefined ? undefined : parseAddress(from),
      };
      return onChain("Simulation failed. Check sender funds, calldata and contract conditions.", async () => {
        const [response, gas, gasPrice] = await Promise.all([
          client.call(call),
          client.estimateGas(call),
          client.getGasPrice(),
        ]);
        // viem represents eth_call's empty bytes as undefined. A null RPC result is invalid.
        const result: Hex = response.data === undefined ? "0x" : response.data;
        if (!isHex(result, { strict: true }) || result.length % 2 !== 0 || gas <= 0n || gasPrice < 0n) {
          throw new Error("Invalid simulation response.");
        }
        return { result, gas, gasPrice, fee: gas * gasPrice };
      });
    },
  };
}
