import { arbGateways, arbTokenPairs, buildArbTokenDeposit, parseAddress } from "@txcanvas/core";
import {
  concatHex,
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  getAddress,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  sliceHex,
  toFunctionSelector,
  toEventSelector,
  isHash,
  toHex,
  toRlp,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { request, record, type Read } from "./delivery-discovery-rpc";
import { rpcQuantity } from "./diagnostics";
import { checkArbLog, locateArbEvent } from "./arb-discovery";
import { arbReaders, check, receipt, same, type ArbRequest, type Receipt } from "./arb-receipts";

type Request = ArbRequest & { discover?: boolean };
export type ArbDeposit = {
  status: "pending" | "delivered" | "failed" | "executed";
  detail: string;
  destinationHash?: Hex;
  sender?: Address;
  recipient?: Address;
  amount?: bigint;
  decimals?: number;
  symbol?: string;
};

const networks = {
  42161: {
    parent: 1,
    bridge: getAddress("0x8315177ab297ba92a06054ce80a67ed4dbd7ed3a"),
    inbox: getAddress("0x4dbd4fc535ac27206064b68ffcf827b0a60bab3f"),
  },
  421614: {
    parent: 11155111,
    bridge: getAddress("0x38f918d0e9f1b721edaa41302e399fa1b79333a9"),
    inbox: getAddress("0xaae29b0366299461418f5324a79afc425be5ae21"),
  },
} as const;
const precompile = getAddress("0x000000000000000000000000000000000000006e");
const finalize = parseAbi([
  "function finalizeInboundTransfer(address,address,address,uint256,bytes) payable",
]);
const word = (n: bigint) => toHex(n, { size: 32 });
const alias = (account: Address) =>
  getAddress(
    toHex(BigInt.asUintN(160, BigInt(account) + 0x1111000000000000000000000000000000001111n), { size: 20 }),
  );
// Nitro transaction IDs include the type byte. Only the request number is
// always padded to 32 bytes. Numeric RLP zero is the empty byte string.
function transactionId(type: "0x64" | "0x69", fields: (Hex | bigint)[]) {
  const values = fields.map((value) =>
    typeof value === "bigint" ? (value === 0n ? ("0x" as const) : toHex(value)) : value,
  );
  return keccak256(concatHex([type, toRlp(values)]));
}

function message(sent: Receipt, network: (typeof networks)[keyof typeof networks]) {
  const envelope = sent.event(
    network.bridge,
    "MessageDelivered(uint256,bytes32,address,uint8,address,bytes32,uint256,uint64)",
    2,
  );
  const delivered = sent.event(network.inbox, "InboxMessageDelivered(uint256,bytes)", 1);
  check(
    envelope && delivered && envelope.index < delivered.index && envelope.topics[1] === delivered.topics[1],
    "Expected one matching Bridge and Inbox message.",
  );
  const types = parseAbiParameters("address,uint8,address,bytes32,uint256,uint64");
  const values = decodeAbiParameters(types, envelope.data);
  const [inbox, kind, poster, digest, baseFee] = values;
  const bytes = parseAbiParameters("bytes");
  const [body] = decodeAbiParameters(bytes, delivered.data);
  check(
    inbox === network.inbox &&
      encodeAbiParameters(types, values) === envelope.data &&
      encodeAbiParameters(bytes, [body]) === delivered.data &&
      keccak256(body) === digest,
    "The Inbox payload does not match the bridge commitment.",
  );
  return { id: envelope.topics[1], kind, poster, baseFee, body, index: delivered.index };
}
type Message = ReturnType<typeof message>;

async function ethDeposit(
  destination: 42161 | 421614,
  sent: Receipt,
  msg: Message,
  read: Read,
  target?: Hex,
): Promise<ArbDeposit> {
  check(
    msg.kind === 12 && msg.poster === alias(sent.from) && msg.body.length === 106,
    "Expected an ETH deposit from the Inbox.",
  );
  const recipient = parseAddress(sliceHex(msg.body, 0, 20));
  const amount = BigInt(sliceHex(msg.body, 20));
  const { data, value } = await sent.transaction();
  check(
    (data === toFunctionSelector("depositEth()") ||
      (data.startsWith(toFunctionSelector("depositEth(uint256)")) && data.length === 74)) &&
      (recipient === sent.from || recipient === msg.poster) &&
      amount > 0n &&
      amount === value,
    "The ETH deposit does not match the source transaction.",
  );
  const id = transactionId("0x64", [BigInt(destination), msg.id, msg.poster, recipient, amount]);
  check(!target || target === id, "The supplied destination hash differs from the Nitro ETH deposit ID.");
  const info = { sender: sent.from, recipient, amount, symbol: "ETH", decimals: 18, destinationHash: id };
  const received = await receipt(read, id);
  if (!received)
    return {
      ...info,
      status: "pending",
      detail: "The source deposit is recorded. Its L2 deposit receipt is not available yet.",
    };
  check(
    received.type === "0x64" && received.from === msg.poster && received.to === recipient,
    "The Arbitrum receipt does not match the native deposit.",
  );
  if (!received.success)
    return {
      ...info,
      status: "failed",
      detail: "The Arbitrum RPC reported a failed ETH deposit transaction.",
    };
  const tx = await received.transaction();
  check(
    tx.type === "0x64" &&
      tx.value === amount &&
      tx.data === "0x" &&
      (tx.requestId === undefined || tx.requestId === msg.id),
    "The L2 deposit transaction does not credit the expected amount.",
  );
  return {
    ...info,
    status: "delivered",
    detail: "The canonical Nitro ETH deposit receipt matches the message, recipient and amount.",
  };
}

function ticket(sent: Receipt, msg: Message) {
  check(
    msg.kind === 9 && msg.poster === alias(arbGateways.l1) && msg.body.length > 578,
    "Expected a standard gateway retryable ticket.",
  );
  const layout = parseAbiParameters(
    "address,uint256,uint256,uint256,address,address,uint256,uint256,uint256",
  );
  const fields = decodeAbiParameters(layout, sliceHex(msg.body, 0, 288));
  const [gateway, callValue, deposit, submission, excess, refund, gas, price, length] = fields;
  const data = sliceHex(msg.body, 288);
  check(
    gateway === arbGateways.l2 &&
      callValue === 0n &&
      length === BigInt((data.length - 2) / 2) &&
      encodeAbiParameters(layout, fields) === sliceHex(msg.body, 0, 288),
    "Invalid gateway ticket payload.",
  );
  const { args } = decodeFunctionData({ abi: finalize, data });
  const [token, sender, recipient, amount, extra] = args;
  const pair = arbTokenPairs.find((p) => p.l1 === token);
  const extraTypes = parseAbiParameters("bytes,bytes");
  const details = decodeAbiParameters(extraTypes, extra);
  check(
    sender === sent.from &&
      pair &&
      (refund === sender || refund === alias(sender)) &&
      (excess === recipient || excess === alias(recipient)) &&
      details[1] === "0x" &&
      encodeAbiParameters(extraTypes, details) === extra &&
      encodeFunctionData({ abi: finalize, args }) === data,
    "Expected a supported direct Arbitrum One gateway deposit.",
  );
  const request = buildArbTokenDeposit({
    pair,
    recipient,
    amount,
    fees: {
      gasLimit: String(gas),
      maxFeeGwei: formatUnits(price, 9),
      maxSubmissionCostWei: String(submission),
    },
  });
  check(deposit === request.maxCost, "The retryable fee deposit is inconsistent.");
  const initiated = sent.event(
    arbGateways.l1,
    "DepositInitiated(address,address,address,uint256,uint256)",
    3,
  );
  const escrow = sent.event(token, "Transfer(address,address,uint256)", 2);
  check(
    initiated &&
      escrow &&
      escrow.index < msg.index &&
      msg.index < initiated.index &&
      same(escrow.topics[1], padHex(sender)) &&
      same(escrow.topics[2], padHex(arbGateways.l1)) &&
      escrow.data === word(amount) &&
      same(initiated.topics[1], padHex(sender)) &&
      same(initiated.topics[2], padHex(recipient)) &&
      initiated.topics[3] === msg.id &&
      initiated.data === encodeAbiParameters(parseAbiParameters("address,uint256"), [token, amount]),
    "Missing or inconsistent gateway escrow and deposit evidence.",
  );
  const id = transactionId("0x69", [
    42161n,
    msg.id,
    msg.poster,
    msg.baseFee,
    deposit,
    price,
    gas,
    gateway,
    callValue,
    refund,
    submission,
    excess,
    data,
  ]);
  return { id, pair, sender, recipient, amount, data, request };
}

const scheduleEvent = "RedeemScheduled(bytes32,bytes32,uint64,uint64,address,uint256,uint256)";
function readSchedule(source: Receipt, id: Hex) {
  const log = source.event(precompile, scheduleEvent, 3);
  if (log) {
    const fields = parseAbiParameters("uint64,address,uint256,uint256");
    check(
      log.topics[1] === id &&
        log.topics[2] !== zeroHash &&
        log.topics[2] !== id &&
        log.data.length === 258 &&
        BigInt(log.topics[3]) < 1n << 64n &&
        encodeAbiParameters(fields, decodeAbiParameters(fields, log.data)) === log.data,
      "Mismatched Arbitrum automatic redemption.",
    );
  }
  return log;
}

// After creation getTimeout returns a timestamp for a live ticket. The
// specific NoTicketWithID revert also covers cancellation or expiry. Only a
// separately verified retry and token mint can establish payment.
async function findRetry(input: Request, read: Read, id: Hex, creation: Receipt, automatic?: Hex) {
  const head = rpcQuantity(await read("eth_blockNumber"));
  const data = concatHex([toFunctionSelector("getTimeout(bytes32)"), id]);
  let next = 200;
  async function disappeared(block: bigint) {
    const query = {
      jsonrpc: "2.0",
      id: ++next,
      method: "eth_call",
      params: [{ to: precompile, data }, toHex(block)],
    };
    const reply = await request(input.destinationUrl, input.signal, JSON.stringify(query));
    check(record(reply) && reply.jsonrpc === "2.0" && reply.id === query.id, "Invalid ticket lookup.");
    if ("error" in reply) {
      check(
        !("result" in reply) &&
          record(reply.error) &&
          (reply.error.code === 3 || reply.error.code === -32000 || reply.error.code === -32015) &&
          reply.error.data === toFunctionSelector("NoTicketWithID()"),
        "The RPC cannot verify the historical ticket. Supply its retry hash.",
      );
      return true;
    }
    check(
      typeof reply.result === "string" &&
        isHash(reply.result) &&
        BigInt(reply.result) > 0n &&
        BigInt(reply.result) < 1n << 64n,
      "Invalid ticket timeout.",
    );
    return false;
  }
  const found = await locateArbEvent({
    read,
    address: precompile,
    topics: [toEventSelector(scheduleEvent), id],
    first: creation.blockNumber,
    head,
    transitioned: input.historical !== false ? disappeared : undefined,
  });
  if (!found || found.hash === id) return;
  const source = await receipt(read, found.hash);
  check(
    source?.success &&
      source.blockNumber >= creation.blockNumber &&
      (source.blockNumber !== creation.blockNumber ||
        (source.blockHash === creation.blockHash && source.transactionIndex > creation.transactionIndex)),
    "Expected a successful redemption schedule after ticket creation.",
  );
  const schedule = readSchedule(source, id);
  checkArbLog(found, source, schedule);
  check(schedule && schedule.topics[2] !== automatic, "The retry schedule duplicates an earlier attempt.");
  return { hash: schedule.topics[2], source };
}

async function tokenDeposit(
  input: Request,
  sent: Receipt,
  msg: Message,
  read: Read,
  target?: Hex,
): Promise<ArbDeposit> {
  const { id, pair, sender, recipient, amount, data, request } = ticket(sent, msg);
  const sourceTx = await sent.transaction();
  check(
    sourceTx.data === request.tx.data.toLowerCase() && sourceTx.value === request.maxCost,
    "The source router transaction does not match the ticket.",
  );
  const info = { sender, recipient, amount, decimals: pair.decimals, symbol: pair.symbol };
  const creation = await receipt(read, id);
  if (!creation)
    return {
      ...info,
      status: "pending",
      detail: "The gateway deposit is recorded. The retryable ticket is not visible yet.",
    };
  check(
    creation.type === "0x69" && creation.from === msg.poster && creation.to === precompile,
    "Unexpected retryable ticket creation receipt.",
  );
  if (!creation.success)
    return {
      ...info,
      status: "failed",
      detail: "Retryable ticket creation failed. Check the source deposit before taking further action.",
    };
  const created = creation.event(precompile, "TicketCreated(bytes32)", 1);
  check(
    created && created.topics[1] === id && created.data === "0x",
    "Missing or mismatched retryable ticket creation.",
  );
  const schedule = readSchedule(creation, id);
  check(!schedule || schedule.index > created.index, "Unexpected retryable event order.");
  const chosen = target === id || !target ? schedule?.topics[2] : target;
  const executed: ArbDeposit = {
    ...info,
    status: "executed",
    detail:
      "The ticket was created. Provide a successful retry transaction hash to verify the token payment.",
  };
  const { blockNumber, blockHash, transactionIndex } = creation;
  const first = chosen ? await retryResult(chosen) : executed;
  if (input.discover !== true || (target && target !== id) || first.status === "delivered") return first;
  const retry = await findRetry(input, read, id, creation, chosen);
  return retry ? retryResult(retry.hash, retry.source) : first;

  async function retryResult(chosen: Hex, scheduled?: Receipt): Promise<ArbDeposit> {
    const payment = await receipt(read, chosen);
    if (!payment) return executed;
    if (scheduled)
      check(
        payment.blockNumber === scheduled.blockNumber &&
          payment.blockHash === scheduled.blockHash &&
          payment.transactionIndex > scheduled.transactionIndex,
        "The retry does not follow its schedule in the same block.",
      );
    check(
      payment.type === "0x68" &&
        payment.from === msg.poster &&
        payment.to === arbGateways.l2 &&
        (payment.blockNumber > blockNumber ||
          (payment.blockNumber === blockNumber &&
            payment.blockHash === blockHash &&
            payment.transactionIndex > transactionIndex)),
      "Expected a retry transaction for the L2 standard gateway.",
    );
    const tx = await payment.transaction();
    check(
      tx.type === "0x68" &&
        tx.data === data &&
        tx.value === 0n &&
        (tx.ticketId === id || (tx.ticketId === undefined && (scheduled || schedule?.topics[2] === chosen))),
      "The redemption is not linked to this ticket and gateway call.",
    );
    if (!payment.success)
      return {
        ...info,
        status: "failed",
        detail:
          "This redemption reverted. A later redemption may still succeed. Check its retry hash separately.",
      };
    const mint = payment.event(pair.l2, "Transfer(address,address,uint256)", 2);
    const paid = payment.event(arbGateways.l2, "DepositFinalized(address,address,address,uint256)", 3);
    if (!mint && !paid)
      return {
        ...executed,
        detail:
          "The gateway call executed without evidence of a token payment. Check for a forced withdrawal.",
      };
    check(
      mint &&
        paid &&
        mint.index < paid.index &&
        mint.topics[1] === zeroHash &&
        same(mint.topics[2], padHex(recipient)) &&
        mint.data === word(amount) &&
        same(paid.topics[1], padHex(pair.l1)) &&
        same(paid.topics[2], padHex(sender)) &&
        same(paid.topics[3], padHex(recipient)) &&
        paid.data === word(amount),
      "The destination token mint and gateway event do not match this deposit.",
    );
    return {
      ...info,
      status: "delivered",
      destinationHash: chosen,
      detail: "The retry transaction links the deposit to the destination gateway and the exact token mint.",
    };
  }
}

/** Read-only Nitro deposit verification for the two supported parent chains. */
export async function verifyArbDeposit(options: Request): Promise<ArbDeposit> {
  // Keep later archive probes on the endpoint checked before the first read.
  const input = { ...options };
  const { source, destination } = input;
  check(
    (destination === 42161 || destination === 421614) && networks[destination].parent === source,
    "Choose a supported Ethereum to Arbitrum deposit route.",
  );
  const network = networks[destination];
  const { hash, target, signal, src, dst } = await arbReaders(input);
  const sent = await receipt(src.read, hash);
  if (!sent) return { status: "pending", detail: "No source transaction receipt is available yet." };
  check(
    sent.to === network.inbox || (destination === 42161 && sent.to === arbGateways.l1Router),
    "Expected a direct Inbox or standard gateway router transaction.",
  );
  if (!sent.success)
    return { status: "failed", detail: "The source transaction reverted. No deposit can be verified." };
  const msg = message(sent, network);
  const result =
    sent.to === network.inbox
      ? await ethDeposit(destination, sent, msg, dst.read, target)
      : await tokenDeposit({ ...input, signal }, sent, msg, dst.read, target);
  signal.throwIfAborted();
  return result;
}
