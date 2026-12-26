import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  toEventSelector,
  toFunctionSelector,
  toHex,
  toRlp,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";

type Request = { method: string; params?: unknown[] };
const messenger = "0x4200000000000000000000000000000000000007";
const bridge = "0x4200000000000000000000000000000000000010";
const passer = "0x4200000000000000000000000000000000000016";
const portal = "0xbeb5fc579115071764c7423a4f12edde41f106ed";
const l1Messenger = "0x25ace71c97b33cc4729cf772ae268934f7ab5fa1";
const alias = "0x36bde71c97b33cc4729cf772ae268934f7ab70b2";
const l1Bridge = "0x99c9fc46f92e8a1c0dec1b1747d010903e884be1";
const l1Token = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const l2Token = "0x7f5c764cbc14f9669b88837ca1490cca17c31607";
const sender: Address = "0x1111111111111111111111111111111111111111";
const recipient: Address = "0x2222222222222222222222222222222222222222";
const submitter = "0x3333333333333333333333333333333333333333";
const word = (n: bigint) => toHex(n, { size: 32 });
const pad = (a: Address) => padHex(a);
function log(address: Address, signature: string, topics: Hex[], data: Hex = "0x") {
  return { address, data, topics: [toEventSelector(signature), ...topics] };
}

function receipt(
  transactionHash: Hex,
  from: Address,
  to: Address,
  type: Hex,
  logs: ReturnType<typeof log>[],
) {
  const metadata = {
    transactionHash,
    blockHash: keccak256(transactionHash),
    blockNumber: "0x50",
    transactionIndex: "0x0",
  };
  return {
    ...metadata,
    status: "0x1",
    from,
    to,
    type,
    logs: logs.map((event, i) => ({ ...event, ...metadata, removed: false, logIndex: toHex(i + 5) })),
  };
}

/** Synthetic Ethereum ↔ OP Mainnet receipts. Compute the L2 deposit independently of viem/op-stack. */
export function standardFixture(
  asset: "ETH" | "USDC.e" = "ETH",
  direction: "deposit" | "withdrawal" = "deposit",
  state: "delivered" | "failed" | "pending" = "delivered",
) {
  const deposit = direction === "deposit",
    token = asset === "USDC.e";
  const source: 1 | 10 = deposit ? 1 : 10,
    destination: 1 | 10 = deposit ? 10 : 1;
  const [src, dst] = deposit ? ([l1Bridge, bridge] as const) : ([bridge, l1Bridge] as const);
  const [sm, dm] = deposit ? ([l1Messenger, messenger] as const) : ([messenger, l1Messenger] as const);
  const [local, remote] = deposit ? ([l1Token, l2Token] as const) : ([l2Token, l1Token] as const);
  const amount = token ? 12345678n : 10n ** 16n,
    value = token ? 0n : amount;
  const hash = word(1234n);
  const nonce = (1n << 240n) + 9n,
    passerNonce = nonce + 2n,
    gas = 520000n,
    minGas = 200000n;
  const payload = token
    ? encodeFunctionData({
        abi: parseAbi(["function finalizeBridgeERC20(address,address,address,address,uint256,bytes)"]),
        args: [remote, local, sender, recipient, amount, "0x"],
      })
    : encodeFunctionData({
        abi: parseAbi(["function finalizeBridgeETH(address,address,uint256,bytes)"]),
        args: [sender, recipient, amount, "0x"],
      });
  const relay = encodeFunctionData({
    abi: parseAbi(["function relayMessage(uint256,address,address,uint256,uint256,bytes)"]),
    args: [nonce, src, dst, value, minGas, payload],
  });
  const relayHash = keccak256(relay);
  const withdrawalHash = keccak256(
    encodeAbiParameters(parseAbiParameters("uint256,address,address,uint256,uint256,bytes"), [
      passerNonce,
      messenger,
      l1Messenger,
      value,
      gas,
      relay,
    ]),
  );
  const opaque = encodePacked(
    ["uint256", "uint256", "uint64", "bool", "bytes"],
    [value, value, gas, false, relay],
  );
  const ethData = encodeAbiParameters(parseAbiParameters("uint256,bytes"), [amount, "0x"]);
  const tokenData = encodeAbiParameters(parseAbiParameters("address,uint256,bytes"), [
    recipient,
    amount,
    "0x",
  ]);
  const transfer = "Transfer(address,address,uint256)";
  const sourceReceipt = receipt(hash, sender, src, "0x2", [
    ...(token ? [log(local, transfer, [pad(sender), pad(deposit ? src : zeroAddress)], word(amount))] : []),
    token
      ? log(
          src,
          "ERC20BridgeInitiated(address,address,address,address,uint256,bytes)",
          [pad(local), pad(remote), pad(sender)],
          tokenData,
        )
      : log(src, "ETHBridgeInitiated(address,address,uint256,bytes)", [pad(sender), pad(recipient)], ethData),
    deposit
      ? log(
          portal,
          "TransactionDeposited(address,address,uint256,bytes)",
          [pad(alias), pad(messenger), zeroHash],
          encodeAbiParameters(parseAbiParameters("bytes"), [opaque]),
        )
      : log(
          passer,
          "MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)",
          [word(passerNonce), pad(messenger), pad(l1Messenger)],
          encodeAbiParameters(parseAbiParameters("uint256,uint256,bytes,bytes32"), [
            value,
            gas,
            relay,
            withdrawalHash,
          ]),
        ),
    log(
      sm,
      "SentMessage(address,address,bytes,uint256,uint256)",
      [pad(dst)],
      encodeAbiParameters(parseAbiParameters("address,bytes,uint256,uint256"), [src, payload, nonce, minGas]),
    ),
    log(sm, "SentMessageExtension1(address,uint256)", [pad(src)], word(value)),
  ]);
  const idHash = keccak256(concatHex([sourceReceipt.blockHash, word(token ? 7n : 6n)]));
  const sourceHash = keccak256(concatHex([zeroHash, idHash]));
  const eth = value ? toHex(value) : "0x";
  const destinationHash = deposit
    ? keccak256(concatHex(["0x7e", toRlp([sourceHash, alias, messenger, eth, eth, toHex(gas), "0x", relay])]))
    : word(5678n);
  const paid = [
    ...(token
      ? [log(remote, transfer, [pad(deposit ? zeroAddress : dst), pad(recipient)], word(amount))]
      : []),
    token
      ? log(
          dst,
          "ERC20BridgeFinalized(address,address,address,address,uint256,bytes)",
          [pad(remote), pad(local), pad(sender)],
          tokenData,
        )
      : log(dst, "ETHBridgeFinalized(address,address,uint256,bytes)", [pad(sender), pad(recipient)], ethData),
    log(dm, "RelayedMessage(bytes32)", [relayHash]),
  ];
  const destinationReceipt = receipt(
    destinationHash,
    deposit ? alias : submitter,
    deposit ? messenger : portal,
    deposit ? "0x7e" : "0x2",
    [
      ...(state === "failed" ? [log(dm, "FailedRelayedMessage(bytes32)", [relayHash])] : paid),
      ...(deposit ? [] : [log(portal, "WithdrawalFinalized(bytes32,bool)", [withdrawalHash], word(1n))]),
    ],
  );
  const calls: Request[] = [];
  function rpc(origin: boolean, request: Request): unknown {
    calls.push(request);
    const { method, params = [] } = request;
    const rec = origin ? sourceReceipt : destinationReceipt;
    if (method === "eth_chainId") return toHex(origin ? source : destination);
    if (method === "eth_getTransactionReceipt")
      return params[0] === rec.transactionHash && (origin || state !== "pending") ? rec : null;
    if (method === "eth_getBlockByNumber" && params[0] === rec.blockNumber)
      return { hash: rec.blockHash, number: rec.blockNumber, transactions: [rec.transactionHash] };
    if (!origin && method === "eth_blockNumber") return "0x51";
    if (!origin && method === "eth_call") {
      const { to, data } = params[0] as { to: Address; data: Hex };
      if (params[1] !== "0x51") throw new Error("Unpinned state read");
      const matches = (fn: string, key: Hex) =>
        data === concatHex([toFunctionSelector(fn + "(bytes32)"), key]);
      if (to.toLowerCase() === dm && matches("successfulMessages", relayHash))
        return word(state === "delivered" ? 1n : 0n);
      if (to.toLowerCase() === dm && matches("failedMessages", relayHash))
        return word(state === "failed" ? 1n : 0n);
      if (!deposit && to.toLowerCase() === portal && matches("finalizedWithdrawals", withdrawalHash))
        return word(state === "pending" ? 0n : 1n);
    }
    throw new Error("Unexpected Standard Bridge RPC method.");
  }
  return {
    source,
    destination,
    hash,
    destinationHash,
    sender,
    recipient,
    amount,
    sourceReceipt,
    destinationReceipt,
    calls,
    relay,
    relayHash,
    withdrawalHash,
    sourceRpc: (request: Request) => rpc(true, request),
    destinationRpc: (request: Request) => rpc(false, request),
  };
}
