import { useState } from "react";
import { ArrowRight, Landmark, Plus, WandSparkles } from "lucide-react";
import { formatEther } from "viem";
import {
  buildGovernorProposal,
  buildGovernorVote,
  governorChoices,
  MAX_GOVERNOR_CALLS,
  type DraftChainId,
  type GovernorAction,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, CopyButton, ErrorNote, Field, Row } from "./common";

type Draft = ReturnType<typeof buildGovernorVote | typeof buildGovernorProposal>;
const emptyCall: GovernorAction = { to: "", value: "", data: "" };
const blank = {
  governor: "",
  proposalId: "",
  reason: "",
  choice: "",
  calls: [emptyCall],
  description: "",
  expectedId: "",
};

export function GovernanceTool({
  chainId,
  openBuilder,
}: {
  chainId: DraftChainId;
  openBuilder: (draft: Transaction) => void;
}) {
  const { name } = useNetwork();
  const [mode, setMode] = useState<"Vote" | "Propose">("Vote");
  const [input, setInput] = useState(blank);
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const voting = mode === "Vote";
  function edit(patch: Partial<typeof blank>) {
    setInput((prev) => ({ ...prev, ...patch }));
    setDraft(undefined);
    setError("");
  }
  function updateCall(index: number, patch: Partial<GovernorAction>) {
    edit({ calls: input.calls.map((call, i) => (i === index ? { ...call, ...patch } : call)) });
  }
  function example() {
    edit({
      ...blank,
      governor: "0x1111111111111111111111111111111111111111",
      ...(voting
        ? { proposalId: "42", reason: "Review the revised budget." }
        : {
            description: "Fund two community grants",
            calls: [
              { to: "0x2222222222222222222222222222222222222222", value: "0.01", data: "0x" },
              { to: "0x3333333333333333333333333333333333333333", value: "0.02", data: "0x" },
            ],
          }),
    });
  }
  function preview() {
    try {
      setDraft(voting ? buildGovernorVote(input) : buildGovernorProposal(input));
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
          <h2>Governance</h2>
          <Button type="button" variant="ghost" size="sm" onClick={example}>
            <WandSparkles /> Use example
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <div
            role="group"
            aria-label="Governor action"
            className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-inset p-1"
          >
            {(["Vote", "Propose"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                className="min-h-9 rounded-md font-medium text-muted-foreground hover:text-white aria-pressed:bg-raised aria-pressed:text-white"
                onClick={() => {
                  setMode(value);
                  edit({});
                }}
              >
                {value}
              </button>
            ))}
          </div>
          <Field
            label="Governor address"
            value={input.governor}
            placeholder="0x…"
            onChange={(governor) => edit({ governor })}
          />
          {voting ? (
            <>
              <Field
                label="Proposal ID"
                value={input.proposalId}
                placeholder="Decimal or 0x-prefixed hex"
                onChange={(proposalId) => edit({ proposalId })}
              />
              <fieldset className="min-w-0">
                <legend className="mb-2 font-medium">Vote choice</legend>
                <div className="grid grid-cols-3 gap-2">
                  {governorChoices.map((choice) => (
                    <label
                      key={choice}
                      className="flex min-h-11 cursor-pointer flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-inset text-sm has-checked:border-accent has-checked:text-accent"
                    >
                      <input
                        type="radio"
                        name="choice"
                        checked={input.choice === choice}
                        onChange={() => edit({ choice })}
                      />
                      {choice}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field
                label="Public reason (optional)"
                value={input.reason}
                multiline
                onChange={(reason) => edit({ reason })}
              />
            </>
          ) : (
            <>
              <Field
                label="Proposal description"
                value={input.description}
                multiline
                onChange={(description) => edit({ description })}
              />
              {input.calls.map((call, i) => (
                <fieldset
                  key={i}
                  className="grid min-w-0 grid-cols-1 gap-3 rounded-lg border border-line p-4"
                >
                  <legend className="px-1 font-medium">Call {i + 1}</legend>
                  <Field
                    label="Target address"
                    value={call.to}
                    placeholder="0x…"
                    onChange={(to) => updateCall(i, { to })}
                  />
                  <Field
                    label="Value (ETH)"
                    value={call.value}
                    numeric
                    placeholder="0"
                    onChange={(value) => updateCall(i, { value })}
                  />
                  <Field
                    label="Calldata"
                    value={call.data}
                    placeholder="0x"
                    onChange={(data) => updateCall(i, { data })}
                  />
                  {input.calls.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="justify-self-end"
                      onClick={() => edit({ calls: input.calls.filter((_, index) => i !== index) })}
                    >
                      Remove call {i + 1}
                    </Button>
                  )}
                </fieldset>
              ))}
              <Button
                type="button"
                variant="outline"
                disabled={input.calls.length >= MAX_GOVERNOR_CALLS}
                onClick={() => edit({ calls: [...input.calls, emptyCall] })}
              >
                <Plus /> Add call
              </Button>
              <Field
                label="Expected proposal ID (optional)"
                value={input.expectedId}
                placeholder="Compare a known decimal or hex ID"
                onChange={(expectedId) => edit({ expectedId })}
              />
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">
            Preview draft <ArrowRight />
          </Button>
        </div>
      </form>

      <section className="panel" aria-label="Governor draft" aria-live="polite">
        <div className="panel-head">
          <h2>Governor draft</h2>
          <Landmark className="size-5 text-muted-foreground" />
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Network">
              {name} · {chainId}
            </Row>
            <Row label="Standard">OpenZeppelin Governor</Row>
            {draft && (
              <>
                <Row label="Governor">
                  <code className="text-xs">{draft.tx.to}</code>
                </Row>
                <Row label="Outer value">0 ETH</Row>
                {draft.kind === "vote" ? (
                  <Row label="Vote">
                    {governorChoices[draft.support]} ({draft.support})
                  </Row>
                ) : (
                  <Row label="At execution">
                    {draft.calls.length} {draft.calls.length === 1 ? "call" : "calls"} ·{" "}
                    {formatEther(draft.total)} ETH
                  </Row>
                )}
              </>
            )}
          </dl>
          <p className="rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            {voting
              ? "Confirm the proposal, voting window and Bravo vote options on this Governor. A reason becomes public on-chain."
              : "The standard proposal ID omits the chain and Governor address. Verify both separately. Call order and exact description text affect the ID."}
          </p>
          {!draft ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Preview locally without connecting a wallet. Check contract compatibility and your voting
              or proposal rights independently.
            </p>
          ) : (
            <>
              <div className="grid min-w-0 gap-2">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h3 className="font-medium">Proposal ID</h3>
                  <CopyButton text={String(draft.proposalId)} label="Copy ID" />
                </div>
                <code className="break-all text-sm text-accent">{String(draft.proposalId)}</code>
                <code className="break-all text-xs text-muted-foreground">{draft.idHex}</code>
                {draft.kind === "proposal" && draft.matches === true && (
                  <p className="text-accent">Proposal ID matches.</p>
                )}
                {draft.kind === "proposal" && draft.matches === false && (
                  <ErrorNote>
                    Proposal ID mismatch. Verify each call and the exact description.
                  </ErrorNote>
                )}
              </div>
              {draft.kind === "proposal" ? (
                <>
                  <dl className="grid grid-cols-1 gap-3">
                    <Row label="Description">
                      <code className="whitespace-pre-wrap">{JSON.stringify(draft.description)}</code>
                    </Row>
                    <Row label="Text hash">
                      <code className="text-xs">{draft.descriptionHash}</code>
                    </Row>
                  </dl>
                  {draft.calls.map((call, i) => (
                    <div
                      key={i}
                      className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-line p-3"
                    >
                      <h3 className="font-medium [overflow-wrap:anywhere]">
                        Call {i + 1} · {formatEther(call.value)} ETH
                      </h3>
                      <code className="break-all text-xs">{call.to}</code>
                      <code className="max-h-32 overflow-auto break-all text-xs text-muted-foreground">
                        {call.data}
                      </code>
                    </div>
                  ))}
                </>
              ) : (
                draft.reason && (
                  <p className="break-all whitespace-pre-wrap">
                    Reason · {JSON.stringify(draft.reason)}
                  </p>
                )
              )}
              <code className="break-all text-[13px] text-accent">{draft.signature}</code>
              <CodeOutput text={draft.tx.data} label="Copy calldata" />
              <Button
                type="button"
                disabled={draft.kind === "proposal" && draft.matches === false}
                onClick={() => openBuilder(draft.tx)}
              >
                Open in builder <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
