import {
  cctpChains,
  cctpTestChains,
  cctpNetwork,
  stargateChains,
  decodeCctpMessage,
  decodeAssetCall,
  decodeCall,
  decodeIssuance,
  protocolParameters,
  type DraftChainId,
  type Transaction,
  type FeeInput,
} from "@txcanvas/core";
import {
  decodeAbiParameters,
  encodeAbiParameters,
  parseAbiParameters,
  formatEther,
  formatUnits,
  maxUint256,
  zeroAddress,
  type Hex,
} from "viem";
import { networks } from "@/lib/ethereum";
import { Row } from "./common";

export function Layer2FeeNote({ chainId }: { chainId: DraftChainId }) {
  // Arbitrum's chain metadata omits sourceId. Both Ethereum networks are L1.
  if (chainId === 1 || chainId === 11155111) return null;
  return (
    <p className="mt-2 text-xs leading-relaxed text-amber-200">
      {chainId === 42161 || chainId === 421614
        ? "Arbitrum gas estimates include the L1 data component. Use a fresh Arbitrum estimate even for ETH transfers. The data cost can change."
        : chainId === 4326 || chainId === 6343
          ? "Use a fresh MegaETH fee estimate. Gas and resource limits are chain-specific. Verify the full cost before signing."
          : [2818, 2910, 4663, 46630, 747474, 737373, 167000, 167013, 324, 312].includes(chainId)
            ? chainId === 324 || chainId === 312
              ? "Use a fresh estimate on this network. Check ZKsync gas and pubdata costs and set the priority fee to zero. Only type 2 transactions are supported."
              : "Use a fresh estimate on this network. Verify the total cost in your wallet, including any settlement fees."
            : chainId === 59144 || chainId === 59141
              ? "Use a fresh Linea fee estimate and confirm the total in your wallet. Fees can change before submission."
              : "Gas figures cover L2 execution only. Allow extra ETH for L1 data and any operator fee. Check the total in your wallet."}
    </p>
  );
}

export function FeeSummary({
  chainId,
  fees,
  value,
  maxGasCost,
}: {
  chainId: DraftChainId;
  fees: FeeInput;
  value: bigint;
  maxGasCost: bigint;
}) {
  return (
    <>
      <dl className="grid gap-2 text-[13px]">
        <Row label="Nonce">{fees.nonce}</Row>
        <Row label="Gas limit">{fees.gasLimit}</Row>
        <Row label="Max fee per gas">{fees.maxFeeGwei} Gwei</Row>
        <Row label="Priority fee per gas">{fees.priorityFeeGwei} Gwei</Row>
        <Row label="Maximum gas cost">{formatEther(maxGasCost)} ETH</Row>
        <Row label="Value + max gas cost">{formatEther(value + maxGasCost)} ETH</Row>
      </dl>
      <Layer2FeeNote chainId={chainId} />
    </>
  );
}

const labels: Record<string, string[]> = {
  "transfer(address,uint256)": ["Recipient", "Base units"],
  "approve(address,uint256)": ["Spender", "Units or token ID"],
  "transferFrom(address,address,uint256)": ["From", "Recipient", "Units or token ID"],
  "balanceOf(address)": ["Account"],
  "allowance(address,address)": ["Owner", "Spender"],
  "safeTransferFrom(address,address,uint256)": ["From", "Recipient", "Token ID"],
  "safeTransferFrom(address,address,uint256,bytes)": ["From", "Recipient", "Token ID", "Data"],
  "safeTransferFrom(address,address,uint256,uint256,bytes)": [
    "From",
    "Recipient",
    "Token ID",
    "Quantity",
    "Data",
  ],
  "setApprovalForAll(address,bool)": ["Operator", "Approved"],
  "mint(address,uint256)": ["Recipient", "Units or ID"],
  "burn(uint256)": ["Units or ID"],
};

// Only expand recognized argument layouts. Keep the original bytes visible.
function NestedCall({ signature, args, tx }: { signature: string; args: unknown[]; tx?: Transaction }) {
  const taxi =
    signature === "sendToken((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)";
  if (
    (taxi ||
      signature === "send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)") &&
    Array.isArray(args[0]) &&
    Array.isArray(args[1])
  ) {
    const [eid, recipient, amount, minimum, options, compose, command] = args[0];
    const [native, lz] = args[1];
    if (
      typeof recipient === "string" &&
      /^0x0{24}[0-9a-f]{40}$/i.test(recipient) &&
      options === "0x" &&
      compose === "0x" &&
      command === "0x" &&
      lz === "0"
    ) {
      const pool =
        taxi && tx ? stargateChains.find((c) => c.pool.toLowerCase() === tx.to.toLowerCase()) : undefined;
      const target = taxi ? stargateChains.find((c) => c.eid === Number(eid)) : undefined;
      const eth = pool && target && pool.chainId !== target.chainId;
      return (
        <dl className="grid gap-2 border-t border-line pt-3">
          {eth && (
            <Row label="Pool route">
              {networks[pool.chainId].short} → {networks[target.chainId].short}
            </Row>
          )}
          <Row label="Destination endpoint">{String(eid)}</Row>
          <Row label="Recipient on destination">{"0x" + recipient.slice(-40)}</Row>
          {eth ? (
            <>
              <Row label="ETH to bridge">{formatEther(BigInt(amount))} ETH</Row>
              <Row label="Minimum on destination">{formatEther(BigInt(minimum))} ETH</Row>
              {tx && tx.value !== BigInt(amount) + BigInt(native) && (
                <Row label="Value check">
                  <span className="text-amber-200">Value differs from the amount plus messaging fee.</span>
                </Row>
              )}
            </>
          ) : (
            <>
              <Row label="Amount (units)">{String(amount)}</Row>
              <Row label="Minimum (units)">{String(minimum)}</Row>
            </>
          )}
          <Row label="Messaging fee (wei)">{String(native)}</Row>
          <Row label="Refund on source">{String(args[2])}</Row>
        </dl>
      );
    }
  }
  if (signature === "receiveMessage(bytes,bytes)" && typeof args[0] === "string") {
    let transfer;
    try {
      transfer = decodeCctpMessage(args[0]);
      if (tx && tx.to.toLowerCase() !== cctpNetwork(transfer.destination).transmitter.toLowerCase())
        return null;
    } catch {
      return null;
    }
    return (
      <dl className="grid gap-2 border-t border-line pt-3">
        <Row label="USDC route">
          {networks[transfer.source].short} → {networks[transfer.destination].short}
        </Row>
        <Row label="Burn sender">{transfer.sender}</Row>
        <Row label="Mint recipient">{transfer.recipient}</Row>
        <Row label="Fee">{formatUnits(transfer.fee, 6)} USDC</Row>
        <Row label="Mint amount">{formatUnits(transfer.amount - transfer.fee, 6)} USDC</Row>
        <Row label="Attestation">Verify with destination contract</Row>
      </dl>
    );
  }
  if (signature === "depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)") {
    const token = [...cctpChains, ...cctpTestChains].find((c) => c.usdc === args[3]);
    const chain = token && cctpNetwork(token.chainId).chains.find((c) => c.domain === args[1]);
    if (
      chain &&
      token &&
      chain !== token &&
      (!tx || tx.to.toLowerCase() === cctpNetwork(token.chainId).messenger.toLowerCase()) &&
      typeof args[2] === "string" &&
      /^0x0{24}[0-9a-f]{40}$/i.test(args[2])
    ) {
      const units = BigInt(String(args[0]));
      const cap = BigInt(String(args[5]));
      if (cap >= units) return null;
      return (
        <dl className="grid gap-2 border-t border-line pt-3">
          <Row label="USDC route">
            {networks[token.chainId].short} → {networks[chain.chainId].short}
          </Row>
          <Row label="Burn amount">{formatUnits(units, 6)} USDC</Row>
          <Row label="Recipient on destination">{"0x" + args[2].slice(-40)}</Row>
          <Row label="USDC fee cap">{formatUnits(cap, 6)} USDC</Row>
          <Row label="Minimum mint">{formatUnits(units - cap, 6)} USDC</Row>
        </dl>
      );
    }
  }
  if (
    signature === "multicall(uint256,bytes[])" &&
    Array.isArray(args[1]) &&
    args[1].length === 1 &&
    typeof args[1][0] === "string"
  ) {
    let swap;
    try {
      swap = decodeCall(
        args[1][0],
        "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))",
      );
    } catch {
      return null;
    }
    if (!Array.isArray(swap.args) || !Array.isArray(swap.args[0])) return null;
    const fields = swap.args[0];
    return (
      <div className="grid gap-2 border-t border-line pt-3">
        <h3 className="text-accent">Inner call · exactInputSingle</h3>
        <dl className="grid gap-2">
          {[
            "Input token",
            "Output token",
            "Pool fee (millionths)",
            "Swap recipient",
            "Input units",
            "Minimum output units",
            "Sqrt price limit X96",
          ].map((label, i) => (
            <Row label={label} key={label}>
              {String(fields[i])}
            </Row>
          ))}
        </dl>
      </div>
    );
  }
  if (
    signature === "outboundTransfer(address,address,uint256,uint256,uint256,bytes)" &&
    typeof args[5] === "string" &&
    args[5].length === 194
  ) {
    const types = parseAbiParameters("uint256,bytes");
    let fees;
    try {
      fees = decodeAbiParameters(types, args[5] as Hex);
    } catch {
      return null;
    }
    if (fees[1] === "0x" && encodeAbiParameters(types, fees) === args[5]) {
      const total = fees[0] + BigInt(String(args[3])) * BigInt(String(args[4]));
      return (
        <dl className="grid gap-2">
          <Row label="Max submission cost (wei)">{String(fees[0])}</Row>
          <Row label="Retryable fee cap">{formatEther(total)} ETH</Row>
        </dl>
      );
    }
  }
  return null;
}

export function CalldataSummary({ data, tx }: { data: Hex; tx?: Transaction }) {
  if (data === "0x") return null;
  const token = tx && decodeIssuance(tx);
  if (token)
    return (
      <div className="grid gap-3 rounded-lg border border-line bg-inset p-4 text-[13px]">
        <h3 className="text-accent">Fixed-supply ERC-20 deployment</h3>
        <dl className="grid gap-2">
          <Row label="Token">
            {token.name} ({token.symbol})
          </Row>
          <Row label="Supply">{token.supply}</Row>
          <Row label="Decimals">{token.decimals}</Row>
          <Row label="Recipient">{token.recipient}</Row>
          <Row label="Predicted address">{token.predicted}</Row>
          <Row label="Salt">{token.salt}</Row>
        </dl>
        <p className="text-amber-200">
          The local template matches. Verify the factory code and destination on the selected chain.
        </p>
      </div>
    );
  let call;
  try {
    call = decodeCall(data);
  } catch {
    try {
      call = decodeAssetCall(data);
    } catch {
      return (
        <p className="rounded-lg border border-line bg-inset px-3 py-2.5 text-[13px] leading-relaxed text-muted-foreground">
          {data.length < 10
            ? "Calldata is shorter than a selector."
            : "No built-in match for " + data.slice(0, 10) + "."}{" "}
          Inspect the raw bytes with a trusted ABI in Decoder.
        </p>
      );
    }
  }
  const approval = call.signature === "approve(address,uint256)";
  const protocol = protocolParameters[call.signature];
  const args = Array.isArray(call.args) ? call.args : [];
  return (
    <div className="grid gap-3 rounded-lg border border-line bg-inset p-4 text-[13px]">
      <div>
        <p className="mb-1 text-muted-foreground">
          {protocol ? "Possible protocol call" : "Possible token call"}
        </p>
        <code className="break-all text-accent">{call.signature}</code>
      </div>
      {args.length > 0 && (
        <dl className="grid gap-2">
          {args.map((arg, i) => (
            <Row key={i} label={protocol?.[i] || labels[call.signature]?.[i] || "Argument " + (i + 1)}>
              <span className="font-mono text-xs">
                {Array.isArray(arg) ? JSON.stringify(arg) : String(arg)}
              </span>
            </Row>
          ))}
        </dl>
      )}
      <NestedCall signature={call.signature} args={args} tx={tx} />
      {call.signature.startsWith("depositEth(") && (
        <p className="text-amber-200">
          For Arbitrum Inbox deposits, send directly from an account without code. A Safe, contract or
          delegated account may credit an aliased L2 address.
        </p>
      )}
      {approval && (
        <p className="leading-relaxed text-amber-200">
          {args[0] === zeroAddress
            ? "On ERC-721 this clears the individual approval for the token ID shown. Operator permissions remain unchanged."
            : args[1] === maxUint256.toString()
              ? "Maximum uint256 approval. This can grant an unlimited ERC-20 allowance."
              : args[1] === "0"
                ? "On ERC-20 this clears the allowance. On ERC-721 a nonzero spender can receive control of token ID 0."
                : "This can grant an ERC-20 allowance or approve control of an ERC-721 token with this ID."}
        </p>
      )}
      {call.signature.startsWith("execTransaction(") && (
        <p className="text-amber-200">
          {Number(args[3]) !== 0 && "Non-CALL operation. Check delegatecall permissions. "}
          These bytes include Safe approvals. An RPC that receives them may be able to execute the call.
        </p>
      )}
      {call.signature === "setApprovalForAll(address,bool)" && args[1] === true && (
        <p className="text-amber-200">This can grant control of every NFT in this collection.</p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        A matching selector does not verify the contract or its behavior.
      </p>
    </div>
  );
}
