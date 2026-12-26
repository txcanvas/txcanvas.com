import { useState } from "react";
import { useConnection } from "wagmi";
import { formatEther } from "viem";
import { ArrowRight, Download } from "lucide-react";
import {
  assembleSafeExecution,
  buildTransaction,
  safeOwners,
  safeProposal,
  type SafeInput,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { downloadText } from "@/lib/download";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";
import { MessageWallet } from "./messages-wallet";
import { CalldataSummary } from "./transaction-details";

type Proposal = {
  input: SafeInput;
  owners: string[];
  threshold: string;
  checkedAt?: bigint;
};
type OpenBuilder = (draft: Transaction) => void;

function ApprovalPanel({ proposal, openBuilder }: { proposal: Proposal; openBuilder: OpenBuilder }) {
  const { input, owners, threshold, checkedAt } = proposal;
  const { review, address: safe, nonce } = safeProposal(input);
  const { offline, name } = useNetwork();
  const wallet = useConnection();
  const [approvals, setApprovals] = useState("");
  const request = useRequest<Awaited<ReturnType<typeof assembleSafeExecution>>>();
  const result = request.result;
  const tx = result?.tx;
  return (
    <div className="grid min-w-0 gap-4 text-[13px]">
      <dl className="grid gap-2">
        <Row label="Network">
          {name} · {input.chainId}
        </Row>
        <Row label="Safe">{safe}</Row>
        <Row label="Safe nonce">{String(nonce)}</Row>
        <Row label="Required">
          {threshold} of {owners.length} owners
        </Row>
        <Row label="Call target">{input.tx.to}</Row>
        <Row label="Value">{formatEther(input.tx.value)} ETH</Row>
        <Row label="Safe tx hash">
          <code className="text-accent">{review.digest}</code>
        </Row>
      </dl>
      <p className="text-amber-200">
        {checkedAt !== undefined
          ? "Owners, threshold, nonce and digest checked at block " + checkedAt + "."
          : "Manual settings. Confirm the owner list, nonce, threshold and hash independently."}{" "}
        Any holder of enough approvals can execute this call. Keep signatures private.
      </p>
      <CalldataSummary data={input.tx.data} tx={input.tx} />
      <h3 className="font-medium">SafeTx · EIP-712</h3>
      <CodeOutput text={review.payload} label="Copy typed data" />
      <Button
        variant="outline"
        onClick={() => downloadText("txcanvas-safe-" + input.chainId + "-" + nonce + ".json", review.payload)}
      >
        <Download /> Download proposal
      </Button>
      {!offline &&
        wallet.address &&
        wallet.connector &&
        (wallet.chainId === input.chainId && owners.includes(wallet.address) ? (
          <div>
            <p className="mb-2 break-all">Approving owner {wallet.address}</p>
            <MessageWallet
              key={wallet.connector.uid + wallet.address}
              connector={wallet.connector}
              account={wallet.address}
              review={review}
            />
          </div>
        ) : (
          <ErrorNote>Use an owner account on the selected network to sign.</ErrorNote>
        ))}
      <Field
        label="Owner signatures"
        multiline
        value={approvals}
        placeholder="One EIP-712 HEX signature per line"
        onChange={(value) => {
          request.reset();
          setApprovals(value);
        }}
      />
      <Button
        variant="outline"
        disabled={request.pending}
        onClick={() =>
          request.run(() => {
            if (approvals.length > 10000) throw new Error("Use up to 64 owner signatures.");
            return assembleSafeExecution(
              input,
              owners,
              threshold,
              approvals.trim().split(/\s+/).filter(Boolean),
            );
          })
        }
      >
        Verify approvals
      </Button>
      <ErrorNote>{request.error}</ErrorNote>
      {result && (
        <>
          <p role="status">
            {result.signers.length} of {threshold} required signatures verified
          </p>
          {result.signers.map((signer) => (
            <code key={signer} className="break-all">
              {signer}
            </code>
          ))}
        </>
      )}
      {tx && (
        <>
          <p className="text-amber-200">
            Execution calldata contains signatures. Simulating it shares them with the RPC. The outer
            transaction requires separate fees and a separate signature.
          </p>
          <Button onClick={() => openBuilder(tx)}>
            Open execution in Builder <ArrowRight />
          </Button>
        </>
      )}
    </div>
  );
}

export function MultisigTool({ initial, openBuilder }: { initial?: Transaction; openBuilder: OpenBuilder }) {
  const { rpc, offline, chainId, name } = useNetwork();
  const [safe, setSafe] = useState("");
  const [to, setTo] = useState<string>(initial?.to ?? "");
  const [value, setValue] = useState(formatEther(initial?.value ?? 0n));
  const [data, setData] = useState<string>(initial?.data ?? "");
  const [nonce, setNonce] = useState("");
  const [accounts, setAccounts] = useState("");
  const [threshold, setThreshold] = useState("");
  const [proposal, setProposal] = useState<Proposal>();
  const [error, setError] = useState("");
  const check = useRequest<Awaited<ReturnType<typeof rpc.readSafe>>>();
  function invalidate() {
    check.reset();
    setError("");
    setProposal(undefined);
  }
  function change(set: (value: string) => void) {
    return (value: string) => {
      if (check.result) {
        setAccounts("");
        setNonce("");
        setThreshold("");
      }
      invalidate();
      set(value);
    };
  }
  function review() {
    setError("");
    setProposal(undefined);
    try {
      if (accounts.length > 4000) throw new Error("List at most 64 owners.");
      const input = { safe, nonce, chainId, tx: buildTransaction({ to, value, data }) };
      const built = safeProposal(input);
      const config = safeOwners(
        safe,
        accounts
          .trim()
          .split(/[,\s]+/)
          .filter(Boolean),
        threshold,
      );
      if (check.result && check.result.digest !== built.review.digest)
        throw new Error("Check the Safe again.");
      setProposal({ input, owners: config.accounts, threshold, checkedAt: check.result?.blockNumber });
    } catch (e) {
      setError(message(e));
    }
  }
  async function lookup() {
    if (offline) return;
    invalidate();
    const config = await check.run(async () => rpc.readSafe(safe, buildTransaction({ to, value, data })));
    if (config) {
      setAccounts(config.accounts.join("\n"));
      setThreshold(String(config.threshold));
      setNonce(config.nonce);
    }
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          review();
        }}
      >
        <div className="panel-head">
          <h2>Safe multisig</h2>
          <span className="text-muted-foreground">{name}</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <p className="leading-relaxed text-muted-foreground">
            One Safe 1.3 or 1.4 CALL. EOA approvals only. The executor pays gas with no Safe refund.
          </p>
          <Field label="Safe address" placeholder="0x…" value={safe} onChange={change(setSafe)} />
          <Field label="Call target" placeholder="0x…" value={to} onChange={change(setTo)} />
          <Field label="Value (ETH)" numeric value={value} onChange={change(setValue)} />
          <Field label="Call data" multiline value={data} placeholder="0x" onChange={change(setData)} />
          {!offline && (
            <>
              <p className="text-[13px] text-muted-foreground">
                Send the Safe address and call to the {name} RPC to read configuration and cross-check the
                digest.
              </p>
              <Button type="button" variant="outline" onClick={lookup} disabled={check.pending}>
                Check Safe on chain
              </Button>
              <ErrorNote>{check.error}</ErrorNote>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Safe nonce"
              numeric
              value={nonce}
              onChange={(v) => {
                invalidate();
                setNonce(v);
              }}
            />
            <Field
              label="Threshold"
              numeric
              value={threshold}
              onChange={(v) => {
                invalidate();
                setThreshold(v);
              }}
            />
          </div>
          <Field
            label="Owner addresses"
            multiline
            placeholder="One address per line"
            value={accounts}
            onChange={(v) => {
              invalidate();
              setAccounts(v);
            }}
          />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={!!proposal || check.pending}>
            Review proposal <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Safe proposal">
        <div className="panel-head">
          <h2>Proposal review</h2>
        </div>
        <div className="panel-body">
          {proposal ? (
            <ApprovalPanel proposal={proposal} openBuilder={openBuilder} />
          ) : (
            <p className="rounded-lg border border-dashed border-line p-5 leading-relaxed text-muted-foreground">
              Review the Safe transaction hash and typed data here. Collect signatures from the listed owners
              before preparing execution.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
