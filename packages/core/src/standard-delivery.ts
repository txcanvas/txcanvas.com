import {
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  getAddress,
  isHash,
  isHex,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  toEventSelector,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { getL2TransactionHashes, opaqueDataToDepositData } from "viem/op-stack";
import { bridgeTokenPairs, bridgeWithdrawalRoute, isBridgeDepositSource, opDeployments } from "./bridge";
import { parseAddress, type DraftChainId } from "./transaction";

const l2Messenger = "0x4200000000000000000000000000000000000007";
const messagePasser = "0x4200000000000000000000000000000000000016";
const relayAbi = parseAbi(["function relayMessage(uint256,address,address,uint256,uint256,bytes) payable"]);
const finalizeAbi = parseAbi([
  "function finalizeBridgeETH(address,address,uint256,bytes) payable",
  "function finalizeBridgeERC20(address,address,address,address,uint256,bytes)",
]);
const sentParams = parseAbiParameters("address,bytes,uint256,uint256");
const passedParams = parseAbiParameters("uint256,uint256,bytes,bytes32");
const versionedWithdrawal = parseAbiParameters("uint256,address,address,uint256,uint256,bytes");
const ethParams = parseAbiParameters("uint256,bytes");
const tokenParams = parseAbiParameters("address,uint256,bytes");
const portalParams = parseAbiParameters("bytes");
const word = (n: bigint) => toHex(n, { size: 32 });
const padded = (a: Address) => padHex(a).toLowerCase() as Hex;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
function check(ok: unknown, reason = "Inconsistent Standard Bridge message or receipt."): asserts ok {
  if (!ok) throw new Error(reason);
}

export function standardDeliveryRoute(source: DraftChainId, destination: DraftChainId) {
  const deposit = isBridgeDepositSource(source);
  const l2 = deposit ? destination : source;
  const l1 = opDeployments[l2];
  const parent = bridgeWithdrawalRoute(l2);
  check(
    l1 && parent?.protocol === "standard" && parent.chainId === (deposit ? source : destination),
    "Choose an Ethereum and OP Stack Standard Bridge pair on the same network tier.",
  );
  // OP's AddressAliasHelper adds a fixed offset modulo 2^160 to contract senders.
  const alias = getAddress(
    toHex(BigInt.asUintN(160, BigInt(l1.messenger) + 0x1111000000000000000000000000000000001111n), {
      size: 20,
    }),
  );
  return {
    deposit,
    l2,
    l1,
    alias,
    sendingBridge: deposit ? l1.bridge : parent.bridge,
    receivingBridge: deposit ? parent.bridge : l1.bridge,
    sendingMessenger: deposit ? l1.messenger : l2Messenger,
    receivingMessenger: deposit ? l2Messenger : l1.messenger,
  } as const;
}

const events = {
  deposit: "TransactionDeposited(address,address,uint256,bytes)",
  withdrawal: "MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)",
  sent: "SentMessage(address,address,bytes,uint256,uint256)",
  value: "SentMessageExtension1(address,uint256)",
  eth: "ETHBridgeInitiated(address,address,uint256,bytes)",
  token: "ERC20BridgeInitiated(address,address,address,address,uint256,bytes)",
  finalizedEth: "ETHBridgeFinalized(address,address,uint256,bytes)",
  finalizedToken: "ERC20BridgeFinalized(address,address,address,address,uint256,bytes)",
  transfer: "Transfer(address,address,uint256)",
  relayed: "RelayedMessage(bytes32)",
  failed: "FailedRelayedMessage(bytes32)",
  finalized: "WithdrawalFinalized(bytes32,bool)",
};

function evidence(logs: Log[]) {
  check(logs.length > 0 && logs.length <= 256);
  let last = -1;
  for (const log of logs) {
    check(
      !log.removed &&
        Number.isSafeInteger(log.logIndex) &&
        log.logIndex !== null &&
        log.logIndex > last &&
        log.blockHash !== null &&
        isHash(log.blockHash) &&
        log.blockHash !== zeroHash &&
        log.blockHash === logs[0].blockHash &&
        log.transactionHash !== null &&
        isHash(log.transactionHash) &&
        log.transactionHash === logs[0].transactionHash &&
        log.blockNumber === logs[0].blockNumber &&
        log.transactionIndex === logs[0].transactionIndex &&
        log.topics.length <= 4 &&
        log.topics.every(isHash) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length <= 32770,
    );
    last = log.logIndex;
  }
  function find(contract: Address, event: keyof typeof events) {
    const topic = toEventSelector(events[event]);
    const found = logs.filter((l) => same(l.address, contract) && same(l.topics[0] ?? "", topic));
    check(found.length <= 1, "Expected a single Standard Bridge message and payment.");
    return found.at(0);
  }
  function exact(contract: Address, event: keyof typeof events, topics: Hex[], data: Hex) {
    const log = find(contract, event);
    check(
      log &&
        log.topics.length === 1 + topics.length &&
        topics.every((t, i) => same(t, log.topics[i + 1])) &&
        same(data, log.data),
    );
    return logs.indexOf(log);
  }
  return { find, exact };
}

type Route = ReturnType<typeof standardDeliveryRoute>;

/** Verify the portal or message passer envelope against a reconstructed relay call. */
function envelope(
  route: Route,
  proof: ReturnType<typeof evidence>,
  data: Hex,
  value: bigint,
  minGas: bigint,
) {
  const { l1, alias } = route;
  if (route.deposit) {
    const log = proof.find(l1.portal, "deposit");
    check(log, "Expected a single TransactionDeposited event from the paired portal.");
    const [opaque] = decodeAbiParameters(portalParams, log.data);
    const { gas } = opaqueDataToDepositData(opaque);
    check(gas > minGas);
    const expected = encodePacked(
      ["uint256", "uint256", "uint64", "bool", "bytes"],
      [value, value, gas, false, data],
    );
    const index = proof.exact(
      l1.portal,
      "deposit",
      [padded(alias), padded(l2Messenger), zeroHash],
      encodeAbiParameters(portalParams, [expected]),
    );
    const [depositHash] = getL2TransactionHashes({ logs: [log] });
    check(isHash(depositHash));
    return { index, depositHash };
  }
  const passed = proof.find(messagePasser, "withdrawal");
  check(passed?.topics[1], "Expected a single MessagePassed event.");
  const nonce = BigInt(passed.topics[1]);
  const [, gas] = decodeAbiParameters(passedParams, passed.data);
  check(nonce >> 240n === 1n && gas > minGas);
  const withdrawalHash = keccak256(
    encodeAbiParameters(versionedWithdrawal, [nonce, l2Messenger, l1.messenger, value, gas, data]),
  );
  const index = proof.exact(
    messagePasser,
    "withdrawal",
    [word(nonce), padded(l2Messenger), padded(l1.messenger)],
    encodeAbiParameters(passedParams, [value, gas, data, withdrawalHash]),
  );
  return { index, withdrawalHash };
}

export function extractStandardTransfer(source: DraftChainId, destination: DraftChainId, logs: Log[]) {
  const route = standardDeliveryRoute(source, destination);
  const { sendingBridge, receivingBridge, sendingMessenger, deposit, l2 } = route;
  const proof = evidence(logs);
  const sent = proof.find(sendingMessenger, "sent");
  check(sent, "Expected one Standard Bridge messenger event.");
  const [, payload, nonce, minGas] = decodeAbiParameters(sentParams, sent.data);
  check(nonce >> 240n === 1n && minGas > 0n && minGas < 1n << 32n);
  const call = decodeFunctionData({ abi: finalizeAbi, data: payload });
  const transfer = (() => {
    if (call.functionName === "finalizeBridgeETH") {
      const [sender, recipient, amount, extra] = call.args;
      check(
        extra === "0x" &&
          same(
            payload,
            encodeFunctionData({ abi: finalizeAbi, functionName: call.functionName, args: call.args }),
          ),
      );
      return { sender, recipient, amount, symbol: "ETH", decimals: 18, token: undefined };
    }
    const [remote, local, sender, recipient, amount, extra] = call.args;
    const pair = bridgeTokenPairs(l2).find(
      (p) => p.l1 === (deposit ? local : remote) && p.l2 === (deposit ? remote : local),
    );
    check(
      pair &&
        extra === "0x" &&
        same(
          payload,
          encodeFunctionData({ abi: finalizeAbi, functionName: call.functionName, args: call.args }),
        ),
      "Unknown Standard Bridge token pair or unsupported message.",
    );
    return {
      sender,
      recipient,
      amount,
      symbol: deposit ? pair.symbol : pair.l1Symbol,
      decimals: pair.decimals,
      token: { local, remote },
    };
  })();
  const { sender, recipient, amount, token } = transfer;
  check(
    amount > 0n &&
      parseAddress(sender) === sender &&
      parseAddress(recipient) === recipient &&
      recipient !== receivingBridge &&
      recipient !== route.receivingMessenger,
  );
  const value = token ? 0n : amount;
  const data = encodeFunctionData({
    abi: relayAbi,
    functionName: "relayMessage",
    args: [nonce, sendingBridge, receivingBridge, value, minGas, payload],
  });
  const transport = envelope(route, proof, data, value, minGas);
  const start = token
    ? proof.exact(
        sendingBridge,
        "token",
        [padded(token.local), padded(token.remote), padded(sender)],
        encodeAbiParameters(tokenParams, [recipient, amount, "0x"]),
      )
    : proof.exact(
        sendingBridge,
        "eth",
        [padded(sender), padded(recipient)],
        encodeAbiParameters(ethParams, [amount, "0x"]),
      );
  check(!proof.find(sendingBridge, token ? "eth" : "token"));
  if (token) {
    const escrow = proof.exact(
      token.local,
      "transfer",
      [padded(sender), padded(deposit ? sendingBridge : zeroAddress)],
      word(amount),
    );
    check(escrow < start);
  }
  const forward = proof.exact(
    sendingMessenger,
    "sent",
    [padded(receivingBridge)],
    encodeAbiParameters(sentParams, [sendingBridge, payload, nonce, minGas]),
  );
  const extension = proof.exact(sendingMessenger, "value", [padded(sendingBridge)], word(value));
  check(start < transport.index && transport.index < forward && forward < extension);
  return {
    ...transfer,
    route,
    relay: data,
    relayHash: keccak256(data),
    depositHash: transport.depositHash,
    withdrawalHash: transport.withdrawalHash,
  };
}

export type StandardTransfer = ReturnType<typeof extractStandardTransfer>;

/** A messenger relay can fail even when the outer transaction was successful. */
export function standardPayout(transfer: StandardTransfer, logs: Log[], replay: boolean) {
  const { route, relayHash, withdrawalHash, sender, recipient, amount, token } = transfer;
  const { receivingBridge: bridge, receivingMessenger: messenger, deposit } = route;
  const { find, exact } = evidence(logs);
  const failed = find(messenger, "failed");
  const relayed = find(messenger, "relayed");
  const portal = find(route.l1.portal, "finalized");
  const eth = find(bridge, "finalizedEth");
  const erc20 = find(bridge, "finalizedToken");
  let end = logs.length;
  if (withdrawalHash && !replay) {
    check(
      portal && (same(portal.data, word(1n)) || same(portal.data, zeroHash)),
      "Expected a matching withdrawal finalization.",
    );
    end = exact(route.l1.portal, "finalized", [withdrawalHash], portal.data);
    if (same(portal.data, zeroHash)) {
      check(!failed && !relayed && !eth && !erc20);
      return "portal-failed";
    }
  } else check(!portal);
  if (failed) {
    check(!relayed && !eth && !erc20 && exact(messenger, "failed", [relayHash], "0x") < end);
    return "relay-failed";
  }
  const success = exact(messenger, "relayed", [relayHash], "0x");
  check(success < end && !(eth && erc20));
  if (token) {
    const paid = exact(
      token.remote,
      "transfer",
      [padded(deposit ? zeroAddress : bridge), padded(recipient)],
      word(amount),
    );
    const finalized = exact(
      bridge,
      "finalizedToken",
      [padded(token.remote), padded(token.local), padded(sender)],
      encodeAbiParameters(tokenParams, [recipient, amount, "0x"]),
    );
    check(paid < finalized && finalized < success);
  } else {
    check(
      exact(
        bridge,
        "finalizedEth",
        [padded(sender), padded(recipient)],
        encodeAbiParameters(ethParams, [amount, "0x"]),
      ) < success,
    );
  }
  return "delivered";
}
