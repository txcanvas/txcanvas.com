import {
  concatHex,
  createPublicClient,
  custom,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  stringToHex,
  toFunctionSelector,
  toHex,
  zeroHash,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { arbitrum, arbitrumSepolia, mainnet, sepolia } from "viem/chains";
import type { WithdrawalInput } from "../withdrawal-shared";

const word = (n: bigint) => toHex(n, { size: 32 });
const signature = (text: string) => keccak256(stringToHex(text));
const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const arbSys = "0x0000000000000000000000000000000000000064";
const node = "0x00000000000000000000000000000000000000c8";
const hash = word(100n);
const originHash = word(110n);
const assertionHash = word(120n);
const blockHash = word(130n);
// Independent wire fixtures for the official standard gateways and the canonical WBTC pair.
const gatewayL1 = "0xa3a7b6f88361f48403514059f1f16c8e78d60eec";
const gatewayL2 = "0x09e9222e96e7b4ae2a407b98d48e330053351eee";
const routerL1 = "0x72ce9c846789fdb6fc1f34ac4ad25dd9ef7031ef";
const routerL2 = "0x5288c571fd7ad117bea99bf60fe0846c4e84f933";
const tokenL1 = "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599";
const tokenL2 = "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f";
const exitNum = 1n;
const position = 2n;
const siblings = [word(10n), word(20n)];
const created = signature(
  "AssertionCreated(bytes32,bytes32,((bytes32,bytes32,(bytes32,uint256,address,uint64,uint64)),((bytes32[2],uint64[2]),uint8,bytes32),((bytes32[2],uint64[2]),uint8,bytes32)),bytes32,uint256,bytes32,uint256,address,uint64)",
);

type Request = { method: string; params?: unknown[] };
function mockClient(chain: Chain, answer: (request: Request) => unknown): PublicClient {
  return createPublicClient({
    chain,
    ccipRead: false,
    cacheTime: 0,
    transport: custom({ request: async (request: Request) => answer(request) }, { retryCount: 0 }),
  });
}

export function arbitrumFixture(
  chainId: 42161 | 421614 = 421614,
  token = false,
  finalRecipient: Address = recipient,
) {
  const amount = token ? 123456789n : 1_000_000_000_000_000_001n;
  const value = token ? 0n : amount;
  const caller = token ? gatewayL2 : sender;
  const destination = token ? gatewayL1 : recipient;
  const payload = token
    ? concatHex([
        toFunctionSelector("finalizeInboundTransfer(address,address,address,uint256,bytes)"),
        encodeAbiParameters(parseAbiParameters("address,address,address,uint256,bytes"), [
          tokenL1,
          sender,
          finalRecipient,
          amount,
          concatHex([word(exitNum), word(64n), word(0n)]),
        ]),
      ])
    : "0x";
  const message = keccak256(
    concatHex([caller, destination, word(50n), word(44n), word(12345n), word(value), payload]),
  );
  // Message 2 in a four-leaf tree is on the left at the first level and right at the next.
  const branch = keccak256(concatHex([keccak256(message), siblings[0]]));
  const root = keccak256(concatHex([siblings[1], branch]));
  const parent = chainId === 42161 ? 1 : 11155111;
  const rollup =
    chainId === 42161
      ? "0x4dceb440657f21083db8add07665f8ddbe1dcfc0"
      : "0x042b2e6c5e99d4c521bd49beed5e99651d9b0cf4";
  const outbox =
    chainId === 42161
      ? "0x0b9857ae2d4a3dbe74ffe1d7df045bb7f96e4840"
      : "0x65f07c7d521164a4d5dac6eb8fac8da067a3b78f";
  const controller = new AbortController();
  const calls: Request[] = [];
  const log = {
    address: arbSys,
    blockHash: originHash,
    blockNumber: "0x32",
    transactionHash: hash,
    transactionIndex: "0x0",
    logIndex: "0x4",
    removed: false,
    topics: [
      signature("L2ToL1Tx(address,address,uint256,uint256,uint256,uint256,uint256,uint256,bytes)"),
      word(BigInt(destination)),
      message,
      word(position),
    ],
    data: encodeAbiParameters(parseAbiParameters("address, uint256, uint256, uint256, uint256, bytes"), [
      caller,
      50n,
      44n,
      12345n,
      value,
      payload,
    ]),
  };
  const routed = {
    ...log,
    address: routerL2,
    logIndex: "0x1",
    topics: [
      signature("TransferRouted(address,address,address,address)"),
      word(BigInt(tokenL1)),
      word(BigInt(sender)),
      word(BigInt(recipient)),
    ],
    data: word(BigInt(gatewayL2)),
  };
  const burn = {
    ...log,
    address: tokenL2,
    logIndex: "0x2",
    topics: [signature("Transfer(address,address,uint256)"), word(BigInt(sender)), zeroHash],
    data: word(amount),
  };
  const forwarded = {
    ...log,
    address: gatewayL2,
    logIndex: "0x5",
    topics: [
      signature("TxToL1(address,address,uint256,bytes)"),
      word(BigInt(sender)),
      word(BigInt(gatewayL1)),
      word(position),
    ],
    data: encodeAbiParameters(parseAbiParameters("bytes"), [payload]),
  };
  const initiated = {
    ...log,
    address: gatewayL2,
    logIndex: "0x6",
    topics: [
      signature("WithdrawalInitiated(address,address,address,uint256,uint256,uint256)"),
      word(BigInt(sender)),
      word(BigInt(recipient)),
      word(position),
    ],
    data: concatHex([word(BigInt(tokenL1)), word(exitNum), word(amount)]),
  };
  const receipt = {
    to: token ? routerL2 : arbSys,
    from: sender,
    transactionHash: hash,
    transactionIndex: "0x0",
    status: "0x1",
    blockNumber: log.blockNumber,
    blockHash: originHash,
    logs: token ? [routed, burn, log, forwarded, initiated] : [log],
  };
  const tx = {
    to: receipt.to,
    from: sender,
    hash,
    transactionIndex: "0x0",
    chainId: toHex(chainId),
    value: toHex(value),
    blockHash: originHash,
    blockNumber: log.blockNumber,
    input: token
      ? concatHex([
          toFunctionSelector("outboundTransfer(address,address,uint256,bytes)"),
          word(BigInt(tokenL1)),
          word(BigInt(recipient)),
          word(amount),
          word(128n),
          word(0n),
        ])
      : concatHex([toFunctionSelector("withdrawEth(address)"), word(BigInt(recipient))]),
  };
  const state = {
    missing: false,
    spent: false,
    status: 2,
    registered: blockHash,
    reported: root,
    returnedSend: message,
    proof: [...siblings],
    hidden: false,
    cancel: false,
    payout: recipient as Address,
    hook: "0x" as Hex,
    original: tokenL1 as Address,
    gatewayL1: gatewayL1 as Address,
    gatewayL2: gatewayL2 as Address,
    mapped: tokenL2 as Address,
    block: { hash: blockHash, number: "0x40", sendRoot: root, sendCount: "0x4" },
  };
  const lookup = concatHex([toFunctionSelector("getGateway(address)"), word(BigInt(tokenL1))]);
  const calculate = concatHex([
    toFunctionSelector("calculateL2TokenAddress(address)"),
    word(BigInt(tokenL1)),
  ]);
  const payout = concatHex([
    toFunctionSelector("getExternalCall(uint256,address,bytes)"),
    word(exitNum),
    word(BigInt(recipient)),
    word(96n),
    word(0n),
  ]);
  const replyL2 = (request: Request) => {
    calls.push(request);
    const { method, params = [] } = request;
    if (method === "eth_chainId") return toHex(chainId);
    if (method === "eth_blockNumber" && token) return "0x80";
    if (method === "eth_getTransactionReceipt" && params[0] === hash) return state.missing ? null : receipt;
    if (method === "eth_getTransactionByHash" && params[0] === hash) return tx;
    if (method === "eth_getBlockByNumber" && params[0] === "0x32") {
      return {
        number: "0x32",
        hash: originHash,
        timestamp: "0x3039",
        l1BlockNumber: "0x2c",
        transactions: [hash],
      };
    }
    if (method === "eth_getBlockByHash" && params[0] === blockHash) return state.block;
    if (method === "eth_call") {
      const { to, data } = params[0] as { to: string; data: string };
      if (token && params[1] === "0x80") {
        if (to.toLowerCase() === routerL2 && data === lookup) return word(BigInt(state.gatewayL2));
        if (to.toLowerCase() === gatewayL2 && data === calculate) return word(BigInt(state.mapped));
        if (to.toLowerCase() === tokenL2 && data === toFunctionSelector("l1Address()"))
          return word(BigInt(state.original));
      }
      if (
        to.toLowerCase() === node &&
        data ===
          concatHex([toFunctionSelector("constructOutboxProof(uint64,uint64)"), word(4n), word(position)])
      ) {
        if (state.cancel) controller.abort();
        return encodeAbiParameters(parseAbiParameters("bytes32,bytes32,bytes32[]"), [
          state.returnedSend,
          state.reported,
          state.proof,
        ]);
      }
    }
    throw new Error("Unexpected L2 request");
  };
  const replyL1 = (request: Request) => {
    calls.push(request);
    const { method, params = [] } = request;
    if (method === "eth_chainId") return toHex(parent);
    if (method === "eth_blockNumber") return "0x100";
    if (method === "eth_call" && params[1] === "0x100") {
      const { to, data } = params[0] as { to: string; data: string };
      if (token) {
        if (to.toLowerCase() === routerL1 && data === lookup) return word(BigInt(state.gatewayL1));
        if (to.toLowerCase() === gatewayL1 && data === calculate) return word(BigInt(state.mapped));
        if (to.toLowerCase() === gatewayL1 && data === payout)
          return encodeAbiParameters(parseAbiParameters("address,bytes"), [state.payout, state.hook]);
      }
      if (to.toLowerCase() === rollup && data === toFunctionSelector("latestConfirmed()"))
        return assertionHash;
      if (
        to.toLowerCase() === rollup &&
        data === concatHex([toFunctionSelector("getAssertion(bytes32)"), assertionHash])
      ) {
        return encodeAbiParameters(parseAbiParameters("uint64,uint64,uint64,bool,uint8,bytes32"), [
          0n,
          0n,
          55n,
          true,
          state.status,
          zeroHash,
        ]);
      }
      if (to.toLowerCase() === outbox && data === concatHex([toFunctionSelector("roots(bytes32)"), root]))
        return state.registered;
      if (
        to.toLowerCase() === outbox &&
        data === concatHex([toFunctionSelector("isSpent(uint256)"), word(position)])
      )
        return word(state.spent ? 1n : 0n);
    }
    if (method === "eth_getLogs") {
      const filter = params[0] as { address: string; topics: string[]; fromBlock: string; toBlock: string };
      if (
        filter.address.toLowerCase() !== rollup ||
        filter.fromBlock !== "0x37" ||
        filter.toBlock !== "0x37" ||
        filter.topics[0] !== created ||
        filter.topics[1] !== assertionHash ||
        state.hidden
      )
        return [];
      // The first 13 static words are the assertion's before-state data and before state.
      return [
        {
          ...log,
          address: rollup,
          blockNumber: "0x37",
          topics: [created, assertionHash, word(1n)],
          data: concatHex([
            ...Array<Hex>(13).fill(zeroHash),
            blockHash,
            root,
            ...Array<Hex>(10).fill(zeroHash),
          ]),
        },
      ];
    }
    throw new Error("Unexpected L1 request");
  };
  const l1 = mockClient(parent === 1 ? mainnet : sepolia, replyL1);
  const l2 = mockClient(chainId === 42161 ? arbitrum : arbitrumSepolia, replyL2);
  const input: WithdrawalInput = { chainId, hash, l1, l2, signal: controller.signal };
  const data = concatHex([
    toFunctionSelector(
      "executeTransaction(bytes32[],uint256,address,address,uint256,uint256,uint256,uint256,bytes)",
    ),
    encodeAbiParameters(
      parseAbiParameters("bytes32[],uint256,address,address,uint256,uint256,uint256,uint256,bytes"),
      [siblings, position, caller, destination, 50n, 44n, 12345n, value, payload],
    ),
  ]);
  return {
    input,
    log,
    routed,
    burn,
    forwarded,
    initiated,
    state,
    tx,
    receipt,
    calls,
    outbox,
    data,
    replyL1,
    replyL2,
    sender,
    recipient,
    message,
    amount,
  };
}
