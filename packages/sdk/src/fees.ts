import { rpcQuantity } from "./diagnostics";

function median(values: bigint[]) {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2n;
}

// Percentiles are gas-weighted by the node within each block. Take a median
// across blocks to keep a single unusually busy block from dominating the view.
export function analyzeFees(result: {
  oldestBlock: unknown;
  reward?: readonly (readonly unknown[])[];
  baseFeePerGas: readonly unknown[];
}) {
  const { reward, baseFeePerGas } = result;
  if (
    !Array.isArray(reward) ||
    !reward.length ||
    reward.length > 5 ||
    !Array.isArray(baseFeePerGas) ||
    baseFeePerGas.length !== reward.length + 1
  )
    throw new Error("Incomplete fee history.");
  const base = baseFeePerGas.map(rpcQuantity);
  const rewards = reward.map((row) => {
    if (!Array.isArray(row) || row.length !== 3) throw new Error("Missing fee percentiles.");
    const fees = row.map(rpcQuantity);
    if (fees[0] > fees[1] || fees[1] > fees[2]) throw new Error("Unordered fee percentiles.");
    return fees;
  });
  const oldest = rpcQuantity(result.oldestBlock);
  return {
    oldest,
    latest: oldest + BigInt(reward.length - 1),
    nextBaseFee: base[base.length - 1],
    tips: [0, 1, 2].map((i) => median(rewards.map((row) => row[i]))),
  };
}
