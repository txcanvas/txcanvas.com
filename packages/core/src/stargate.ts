import { encodeFunctionData, getAddress, padHex, parseAbi, type Address } from "viem";
import type { DraftChainId } from "./chains";
import { amountInUnits, parseAddress, type Transaction } from "./transaction";

// Only native ETH pools on both ends. See docs/stargate.md for the registry,
// contract deployment records and the chain support exclusions.
function deployment(chainId: DraftChainId, eid: number, pool: Address, tokenMessaging: Address) {
  return Object.freeze({
    chainId,
    eid,
    pool: getAddress(pool),
    tokenMessaging: getAddress(tokenMessaging),
  });
}

export const stargateChains = Object.freeze([
  deployment(
    1,
    30101,
    "0x77b2043768d28E9C9aB44E1aBfC95944bcE57931",
    "0x6d6620eFa72948C5f68A3C8646d58C00d3f4A980",
  ),
  deployment(
    10,
    30111,
    "0xe8CDF27AcD73a434D661C84887215F7598e7d0d3",
    "0xF1fCb4CBd57B67d683972A59B6a7b1e2E8Bf27E6",
  ),
  deployment(
    42161,
    30110,
    "0xA45B5130f36CDcA45667738e2a258AB09f4A5f7F",
    "0x19cFCE47eD54a88614648DC3f19A5980097007dD",
  ),
  deployment(
    8453,
    30184,
    "0xdc181Bd607330aeeBEF6ea62e03e5e1Fb4B6F7C7",
    "0x5634c4a5FEd09819E3c46D86A965Dd9447d86e47",
  ),
  deployment(
    59144,
    30183,
    "0x81F6138153d473E8c5EcebD3DC8Cd4903506B075",
    "0x5f688F563Dc16590e570f97b542FA87931AF2feD",
  ),
  deployment(
    130,
    30320,
    "0xe9aBA835f813ca05E50A6C0ce65D0D74390F7dE7",
    "0xB1EeAD6959cb5bB9B20417d6689922523B2B86C3",
  ),
  deployment(
    1868,
    30340,
    "0x2F6F07CDcf3588944Bf4C42aC74ff24bF56e7590",
    "0xAF54BE5B6eEc24d6BFACf1cce4eaF680A8239398",
  ),
]);
export type StargateChain = (typeof stargateChains)[number];

const reserved = new Set(
  [
    ...stargateChains.flatMap(({ pool, tokenMessaging }) => [pool, tokenMessaging]),
    // LayerZero EndpointV2 constructor arguments in the pool deployment records.
    "0x1a44076050125825900e736c501f859c50fE728c",
    "0x6F475642a6e85809B1c36Fa62763669b1b48DD5B",
    "0x4bcb6a963a9563c33569d7a512d35754221f3a19",
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", // Ethereum WETH
    // Arbitrum and Linea WETH, Linea's L2 message service, legacy ETH sentinels.
    "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
    "0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f",
    "0x508ca82df566dcd1b0de8296e70a96332cd644ec",
    "0xdeaddeaddeaddeaddeaddeaddeaddeaddead0000",
    "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  ].map((address) => address.toLowerCase()),
);

const opPredeployBase = 0x4200000000000000000000000000000000000000n;
const sharedUnit = 10n ** 12n; // ETH has 18 local and 6 shared decimals.
const taxiAbi = parseAbi([
  "function sendToken((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address) payable",
]);

type StargateInput = {
  source: DraftChainId;
  destination: DraftChainId;
  amount: string;
  recipient: string;
  refund: string;
};

function account(value: string, label: string) {
  const address = parseAddress(value);
  const id = BigInt(address);
  // Exclude low system/precompile addresses (including ArbSys) and the OP
  // predeploy range (including WETH, bridges, messengers and fee vaults).
  if (
    id < 0x10000n ||
    (id >= opPredeployBase && id < opPredeployBase + 2048n) ||
    reserved.has(address.toLowerCase())
  )
    throw new Error(label + " must be outside the system, WETH and Stargate contracts.");
  return address;
}

function sharedAmount(value: string, label: string) {
  const wei = amountInUnits(value, 18, label);
  if (wei === 0n || wei % sharedUnit !== 0n)
    throw new Error(label + " must be a positive multiple of 0.000001 ETH.");
  const units = wei / sharedUnit;
  if (units >= 1n << 64n) throw new Error(label + " exceeds the Stargate uint64 shared-unit limit.");
  return units;
}

/** Return local amounts in wei. Omit the minimum only for a preliminary quote. */
export function buildStargateParams(input: StargateInput & { minimum?: string }) {
  const source = stargateChains.find(({ chainId }) => chainId === input.source);
  const destination = stargateChains.find(({ chainId }) => chainId === input.destination);
  if (!source || !destination || source === destination)
    throw new Error("Choose two different supported Stargate ETH mainnets.");
  const recipient = account(input.recipient, "Recipient");
  const refund = account(input.refund, "Refund address");
  const units = sharedAmount(input.amount, "Transfer amount");
  // Round the 99% floor up in shared units. A liquidity reward can legitimately
  // put the quoted minimum above the transfer amount.
  const floor = units - units / 100n;
  const minimumUnits = input.minimum === undefined ? floor : sharedAmount(input.minimum, "Minimum received");
  if (minimumUnits < floor) throw new Error("Set the minimum received to at least 99% of the ETH amount.");
  const amount = units * sharedUnit;
  const minimum = minimumUnits * sharedUnit;
  const sendParam = [destination.eid, padHex(recipient), amount, minimum, "0x", "0x", "0x"] as const;
  return { source, destination, amount, minimum, recipient, refund, sendParam };
}

/** Direct Taxi only. The empty command selects Taxi and the pool receives ETH plus the native fee. */
export function buildStargateSend(input: StargateInput & { minimum: string; nativeFeeWei: string }) {
  if (typeof input.minimum !== "string") throw new Error("Enter an explicit minimum received.");
  const params = buildStargateParams(input);
  const nativeFeeWei = amountInUnits(input.nativeFeeWei, 0, "LayerZero messaging fee in wei");
  if (nativeFeeWei === 0n || nativeFeeWei > 10n ** 18n)
    throw new Error("Use a LayerZero messaging fee from 1 wei to 1 ETH.");
  const tx: Transaction = {
    to: params.source.pool,
    value: params.amount + nativeFeeWei,
    data: encodeFunctionData({
      abi: taxiAbi,
      functionName: "sendToken",
      args: [params.sendParam, [nativeFeeWei, 0n], params.refund],
    }),
  };
  return { ...params, nativeFeeWei, tx };
}
