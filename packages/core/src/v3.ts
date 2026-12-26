import { getAddress, type Address } from "viem";
import { encodeCall } from "./calldata";

// Only SwapRouter02 supports the seven-field tuple and deadline-bearing multicall used here.
function deployment(router: Address, quoter: Address) {
  return { router: getAddress(router), quoter: getAddress(quoter) };
}

const canonical = deployment(
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45",
  "0x61ffe014ba17989e743c5f6cb21bf9697530b21e",
);
const deployments = {
  1: canonical,
  10: canonical,
  288: deployment("0x759e8b0cb9d65291e258ae3e043258ae1dd0df16", "0x483fc90ddc7ac847d4a752055dcf73483b6d97fd"),
  1890: deployment(
    "0xaa52bb8110fe38d0d2d2af0b85c3a3ee622ca455",
    "0x5911cb3633e764939edc2d92b7e1ad375bb57649",
  ),
  43111: deployment(
    "0x864ddc9b50b9a0df676d826c9b9ede9f8913a160",
    "0xcba55304013187d49d4012f4d7e4b63a04405cd5",
  ),
  167000: deployment(
    "0xdd489c75be1039ec7d843a6ac2fd658350b067cf",
    "0x807f4e281b7a3b324825c64ca53c69f0b418de40",
  ),
  324: deployment("0x99c56385dabce3e81d8499d0b8d0257abc07e8a3", "0x8cb537fc92e26d8ebbb760e632c95484b6ea3e28"),
  42161: canonical,
  1868: deployment(
    "0x7e40db01736f88464e5f4e42394f3d5bbb6705b9",
    "0x3e6c707d0125226ff60f291b6bd1404634f00aba",
  ),
  4326: deployment(
    "0x48020de9208bafc183f5cad5118ffbe8f0f913f5",
    "0x31db60c6a4c71909674094b404597762df424ae7",
  ),
  4663: deployment(
    "0xcaf681a66d020601342297493863e78c959e5cb2",
    "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",
  ),
  57073: deployment(
    "0x177778f19e89dd1012bdbe603f144088a95c4b53",
    "0x96b572d2d880cf2fa2563651bd23ade6f5516652",
  ),
  // The Linea registry also lists the older Quoter. Use its distinct QuoterV2 deployment.
  59144: deployment(
    "0x3d4e44eb1374240ce5f1b871ab261cd16335b76a",
    "0x42be4d6527829fefa1493e1fb9f3676d2425c3c1",
  ),
  8453: deployment(
    "0x2626664c2603336e57b271c5c0b26f421741e481",
    "0x3d4e44eb1374240ce5f1b871ab261cd16335b76a",
  ),
  7777777: deployment(
    "0x7de04c96be5159c3b5ceffc82aa176dc81281557",
    "0x11867e1b3348f3ce4fcc170bc5af3d23e07e64df",
  ),
  130: deployment("0x73855d06de49d0fe4a9c42636ba96c62da12ff9c", "0x385a5cf5f83e99f7bb2852b6a19c3538b9fa7658"),
  480: deployment("0x091ad9e2e6e5ed44c1c66db50e49a601f9f36cf6", "0x10158d43e6cc414dee1bd1eb0efc6a5cbcff244c"),
};

export function v3Deployment(chainId: number) {
  return Object.hasOwn(deployments, chainId) ? deployments[chainId as keyof typeof deployments] : undefined;
}

export const V3_FEES = [100, 500, 3000, 10000] as const;
export type V3Fee = (typeof V3_FEES)[number];

export function v3Query(path: Address[], amountIn: bigint, fee: V3Fee) {
  if (path.length !== 2 || !V3_FEES.includes(fee)) throw new Error("Choose a supported direct V3 pool fee.");
  // QuoterV2 internally simulates a swap. This read ABI restricts it to eth_call in our SDK.
  // The view modifier changes neither the selector nor the encoded arguments.
  const signature =
    "quoteExactInputSingle((address,address,uint256,uint24,uint160)) view returns (uint256,uint160,uint32,uint256)";
  const data = encodeCall(signature, JSON.stringify([[path[0], path[1], String(amountIn), fee, 0]]));
  return { signature, data };
}

export function v3Swap(
  path: Address[],
  fee: V3Fee,
  recipient: Address,
  amountIn: bigint,
  minimumOut: bigint,
  deadline: number,
) {
  const innerSignature = "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))";
  const args = [path[0], path[1], fee, recipient, String(amountIn), String(minimumOut), 0];
  const innerData = encodeCall(innerSignature, JSON.stringify([args]));
  const signature = "multicall(uint256,bytes[])";
  const data = encodeCall(signature, JSON.stringify([deadline, [innerData]]));
  return { signature, data };
}
