import { useState } from "react";
import { ArrowRight, FileCode2, Search, WandSparkles } from "lucide-react";
import { isAddress, maxUint256, zeroAddress } from "viem";
import {
  buildApprovalQuery,
  buildAssetCall,
  type AssetRequest,
  type DraftChainId,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

type Action = AssetRequest["action"];
const groups: { label: string; actions: Action[] }[] = [
  { label: "NFT transfer", actions: ["erc721", "erc1155"] },
  { label: "Approvals", actions: ["revoke", "approve", "revokeOperator", "revokeToken"] },
  { label: "Mint & burn", actions: ["mint", "burn"] },
];
const transferHint =
  "Verify the owner, token ID and recipient. A receiving contract must support this transfer.";
const actions = {
  erc721: {
    label: "ERC-721 safe transfer",
    fields: ["Owner", "Recipient", "Token ID", "Receiver data"],
    hint: transferHint,
  },
  erc1155: {
    label: "ERC-1155 safe transfer",
    fields: ["Owner", "Recipient", "Token ID", "Quantity", "Receiver data"],
    hint: transferHint,
  },
  revoke: {
    label: "Revoke ERC-20 allowance",
    fields: ["Spender", "Base units"],
    hint: "Verify this is an ERC-20 contract. These same bytes can grant control of token ID 0 on ERC-721.",
  },
  approve: {
    label: "Set ERC-20 allowance",
    fields: ["Spender", "Base units"],
    hint: "The spender can use the approved tokens. Before replacing an existing allowance, revoke it and verify that it reached zero.",
  },
  revokeOperator: {
    label: "Revoke NFT operator",
    fields: ["Operator", "Approved for all"],
    hint: "This revokes the operator across the signing account’s ERC-721 or ERC-1155 collection. Check individual ERC-721 token approvals separately.",
  },
  revokeToken: {
    label: "Revoke ERC-721 token approval",
    fields: ["Clear to", "Token ID"],
    hint: "Clear the approved address for one ERC-721 token. Collection-wide operators keep their permissions.",
  },
  mint: {
    label: "Mint tokens",
    fields: ["Recipient", "Base units"],
    hint: "Verify that the token implements mint(address,uint256) and the signer has permission to mint.",
  },
  burn: {
    label: "Burn tokens",
    fields: ["Base units"],
    hint: "Verify the token’s burn(uint256) implementation. Burning can permanently destroy the signer’s tokens.",
  },
};

const empty = { contract: "", owner: "", recipient: "", spender: "", tokenId: "", amount: "", data: "" };
const sample = {
  ...empty,
  contract: "0x1111111111111111111111111111111111111111",
  owner: "0x2222222222222222222222222222222222222222",
  recipient: "0x3333333333333333333333333333333333333333",
  spender: "0x4444444444444444444444444444444444444444",
  tokenId: "42",
  amount: "3",
};

export function AssetsTool({
  chainId,
  openBuilder,
}: {
  chainId: DraftChainId;
  openBuilder: (tx: Transaction) => void;
}) {
  const { rpc, offline, name } = useNetwork();
  const [action, setAction] = useState<Action>("erc721");
  const [input, setInput] = useState(empty);
  const [draft, setDraft] = useState<ReturnType<typeof buildAssetCall>>();
  const [error, setError] = useState("");
  const query = useRequest<string>();
  const group = groups.find((item) => item.actions.includes(action))!;
  const { label, fields, hint } = actions[action];
  const nft = action === "erc721" || action === "erc1155";
  const operator = action === "revokeOperator";
  const individual = action === "revokeToken";
  const approval = individual || operator || action === "approve" || action === "revoke";

  function edit(patch: Partial<typeof empty>) {
    setInput((prev) => ({ ...prev, ...patch }));
    setDraft(undefined);
    setError("");
    if ("contract" in patch || "owner" in patch || "spender" in patch || "tokenId" in patch) query.reset();
  }

  function choose(next: Action) {
    if (next === action) return;
    const sameAllowance =
      (action === "approve" || action === "revoke") && (next === "approve" || next === "revoke");
    edit(sameAllowance ? { amount: "" } : empty);
    setAction(next);
  }

  function checkApproval() {
    if (offline || !approval) return;
    void query.run(async () => {
      const read = individual
        ? buildApprovalQuery({ ...input, kind: "token" })
        : buildApprovalQuery({ ...input, kind: operator ? "operator" : "allowance" });
      const result = await rpc.readContract(read.to, read.data, read.signature);
      if (individual && typeof result === "string" && isAddress(result))
        return result === zeroAddress ? "No individual approval" : "Approved address " + result;
      if (operator && typeof result === "boolean")
        return result ? "Approved for all" : "Not approved for all";
      if (!operator && typeof result === "bigint") {
        return result + " base units" + (result === maxUint256 ? " (maximum allowance)" : "");
      }
      throw new Error("The contract returned an unexpected approval result.");
    });
  }

  function preview() {
    try {
      setDraft(buildAssetCall({ action, ...input }));
    } catch (cause) {
      setError(message(cause));
    }
  }

  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          preview();
        }}
      >
        <div className="panel-head">
          <h2>Assets</h2>
          <Button type="button" variant="ghost" size="sm" onClick={() => edit(sample)}>
            <WandSparkles /> Use example
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <div
            role="group"
            aria-label="Asset tools"
            className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-inset p-1"
          >
            {groups.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={item === group}
                onClick={() => item !== group && choose(item.actions[0])}
                className="min-h-9 rounded-md text-[13px] font-medium text-muted-foreground hover:text-white aria-pressed:bg-raised aria-pressed:text-white max-sm:text-xs"
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="grid min-w-0 gap-2 font-medium">
            Asset action
            <select
              className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
              value={action}
              onChange={(event) => choose(event.target.value as Action)}
            >
              {group.actions.map((id) => (
                <option key={id} value={id}>
                  {actions[id].label}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Token contract"
            value={input.contract}
            onChange={(contract) => edit({ contract })}
            placeholder="0x…"
          />
          {nft && (
            <Field
              label="Owner address"
              value={input.owner}
              onChange={(owner) => edit({ owner })}
              placeholder="0x…"
            />
          )}
          {(nft || action === "mint") && (
            <Field
              label="Recipient address"
              value={input.recipient}
              onChange={(recipient) => edit({ recipient })}
              placeholder="0x…"
            />
          )}
          {nft && (
            <>
              <div className={action === "erc1155" ? "grid grid-cols-2 gap-4" : undefined}>
                <Field
                  label="Token ID"
                  numeric
                  value={input.tokenId}
                  onChange={(tokenId) => edit({ tokenId })}
                  placeholder="0"
                />
                {action === "erc1155" && (
                  <Field
                    label="Quantity"
                    numeric
                    value={input.amount}
                    onChange={(amount) => edit({ amount })}
                    placeholder="1"
                  />
                )}
              </div>
              <Field
                label="Receiver data (optional)"
                value={input.data}
                onChange={(data) => edit({ data })}
                placeholder="0x"
              />
            </>
          )}
          {individual && (
            <Field
              label="Token ID"
              numeric
              value={input.tokenId}
              onChange={(tokenId) => edit({ tokenId })}
              placeholder="0"
            />
          )}
          {approval && !individual && (
            <Field
              label={operator ? "Operator address" : "Spender address"}
              value={input.spender}
              onChange={(spender) => edit({ spender })}
              placeholder="0x…"
            />
          )}
          {(action === "approve" || action === "mint" || action === "burn") && (
            <Field
              label="Amount (base units)"
              numeric
              value={input.amount}
              onChange={(amount) => edit({ amount })}
              placeholder="Whole units"
            />
          )}
          {approval &&
            (offline ? (
              <p className="text-[13px] text-muted-foreground">Approval checks are unavailable offline.</p>
            ) : (
              <div className="grid min-w-0 gap-3 rounded-xl border border-line p-4">
                {!individual && (
                  <Field
                    label="Owner for lookup"
                    value={input.owner}
                    onChange={(owner) => edit({ owner })}
                    placeholder="Required only for the check"
                  />
                )}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Checking sends {individual ? "the collection and token ID" : "these addresses"} to the{" "}
                  {name} RPC. The draft applies to its signer.
                </p>
                <Button type="button" variant="outline" disabled={query.pending} onClick={checkApproval}>
                  <Search />{" "}
                  {query.pending
                    ? "Checking…"
                    : individual
                      ? "Check token approval"
                      : operator
                        ? "Check operator"
                        : "Check allowance"}
                </Button>
                <ErrorNote>{query.error}</ErrorNote>
                {query.result && (
                  <p role="status" className="text-accent [overflow-wrap:anywhere]">
                    {query.result}
                  </p>
                )}
              </div>
            ))}
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">
            Preview draft <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Asset draft" aria-live="polite">
        <div className="panel-head">
          <h2>Asset draft</h2>
          <FileCode2 className="size-5 text-muted-foreground" />
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Network">
              {name} · {chainId}
            </Row>
            <Row label="Action">{label}</Row>
            {draft && (
              <>
                <Row label="Contract">
                  <span className="font-mono text-xs">{draft.tx.to}</span>
                </Row>
                {draft.args.map((arg, i) => (
                  <Row key={fields[i]} label={fields[i]}>
                    <span className="font-mono text-xs">{String(arg)}</span>
                  </Row>
                ))}
                <Row label="Native value">0 ETH</Row>
              </>
            )}
          </dl>
          <div className="grid gap-2 rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            {action === "approve" && draft?.args[1] === maxUint256.toString() && (
              <strong>Maximum allowance. This can grant unlimited access to this token.</strong>
            )}
            <p>{hint}</p>
          </div>
          {draft ? (
            <>
              <code className="break-all text-[13px] text-accent">{draft.signature}</code>
              <CodeOutput key={draft.tx.data} text={draft.tx.data} label="Copy calldata" />
              <Button type="button" onClick={() => openBuilder(draft.tx)}>
                Open in builder <ArrowRight />
              </Button>
            </>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Preview the encoded call locally. Open it in Builder to review fees and download an unsigned
              transaction.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
