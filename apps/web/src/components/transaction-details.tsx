import { decodeAssetCall, decodeCall, type FeeInput } from "@txcanvas/core";
import { formatEther, maxUint256, type Hex } from "viem";
import { Row } from "./common";

export function FeeSummary({
  fees,
  value,
  maxGasCost,
}: {
  fees: FeeInput;
  value: bigint;
  maxGasCost: bigint;
}) {
  return (
    <dl className="grid gap-2 text-[13px]">
      <Row label="Nonce">{fees.nonce}</Row>
      <Row label="Gas limit">{fees.gasLimit}</Row>
      <Row label="Max fee per gas">{fees.maxFeeGwei} Gwei</Row>
      <Row label="Priority fee per gas">{fees.priorityFeeGwei} Gwei</Row>
      <Row label="Maximum gas cost">{formatEther(maxGasCost)} ETH</Row>
      <Row label="Value + max gas cost">{formatEther(value + maxGasCost)} ETH</Row>
    </dl>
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

export function CalldataSummary({ data }: { data: Hex }) {
  if (data === "0x") return null;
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
  const args = Array.isArray(call.args) ? call.args : [];
  return (
    <div className="grid gap-3 rounded-lg border border-line bg-inset p-4 text-[13px]">
      <div>
        <p className="mb-1 text-muted-foreground">Possible token call</p>
        <code className="break-all text-accent">{call.signature}</code>
      </div>
      {args.length > 0 && (
        <dl className="grid gap-2">
          {args.map((arg, i) => (
            <Row key={i} label={labels[call.signature]?.[i] || "Argument " + (i + 1)}>
              <span className="font-mono text-xs">{String(arg)}</span>
            </Row>
          ))}
        </dl>
      )}
      {approval && (
        <p className="leading-relaxed text-amber-200">
          {args[1] === maxUint256.toString()
            ? "Maximum uint256 approval. This can grant an unlimited ERC-20 allowance."
            : args[1] === "0"
              ? "On ERC-20 this clears the allowance. On ERC-721 a nonzero spender can receive control of token ID 0."
              : "This can grant an ERC-20 allowance or approve control of an ERC-721 token with this ID."}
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
