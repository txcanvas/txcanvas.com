import { useState } from "react";
import { ArrowRight, Shuffle, WandSparkles } from "lucide-react";
import { bytesToHex } from "viem";
import {
  buildIssuance,
  issuanceFactory,
  issuanceFactoryCodeHash,
  type DraftChainId,
  type IssuanceInput,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message, networks } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

const example = {
  name: "Example Token",
  symbol: "EXT",
  decimals: "6",
  supply: "123.456789",
  recipient: "0x2222222222222222222222222222222222222222",
  salt: "0x" + "01".repeat(32),
};

export function IssuanceTool({
  chainId,
  openBuilder,
}: {
  chainId: DraftChainId;
  openBuilder: (draft: Transaction) => void;
}) {
  const [input, setInput] = useState<IssuanceInput>({
    name: "",
    symbol: "",
    decimals: "18",
    supply: "",
    recipient: "",
    salt: "",
  });
  const [review, setReview] = useState<ReturnType<typeof buildIssuance>>();
  const [error, setError] = useState("");
  const { offline, rpc, name: network } = useNetwork();
  const check = useRequest<Awaited<ReturnType<typeof rpc.checkDeployment>>>();
  const result = check.result;
  const blocked = result && (!result.factoryMatches || !result.vacant);
  function edit(change: Partial<IssuanceInput>) {
    check.reset();
    setInput((current) => ({ ...current, ...change }));
    setReview(undefined);
    setError("");
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            setReview(buildIssuance(input));
            setError("");
          } catch (cause) {
            setReview(undefined);
            setError(message(cause));
          }
        }}
      >
        <div className="panel-head">
          <h2>Issue token</h2>
          <Button type="button" variant="ghost" size="sm" onClick={() => edit(example)}>
            <WandSparkles />
            Use example
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <p className="text-sm leading-6 text-muted-foreground">
            Draft a fixed-supply ERC-20 on {networks[chainId].name}. The entire supply goes to one address at
            creation. No owner, upgrade or further minting.
          </p>
          <Field
            label="Token name"
            value={input.name}
            onChange={(name) => edit({ name })}
            placeholder="Example Token"
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Symbol"
              value={input.symbol}
              onChange={(symbol) => edit({ symbol })}
              placeholder="EXT"
            />
            <Field
              label="Decimals"
              numeric
              value={input.decimals}
              onChange={(decimals) => edit({ decimals })}
              placeholder="0–18"
            />
          </div>
          <Field
            label="Initial supply (tokens)"
            numeric
            value={input.supply}
            onChange={(supply) => edit({ supply })}
            placeholder="1000000"
          />
          <Field
            label="Supply recipient"
            paste
            value={input.recipient}
            onChange={(recipient) => edit({ recipient })}
            placeholder="0x…"
          />
          {input.recipient.toLowerCase().trim() === example.recipient && (
            <p className="text-sm text-amber-200">
              Example recipient. Replace it with an address you control before signing.
            </p>
          )}
          <Field
            label="CREATE2 salt"
            value={input.salt}
            onChange={(salt) => edit({ salt })}
            placeholder="0x… (32 bytes)"
            labelAction={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => edit({ salt: bytesToHex(crypto.getRandomValues(new Uint8Array(32))) })}
              >
                <Shuffle />
                Generate salt
              </Button>
            }
          />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">
            Preview token
            <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Token preview">
        <div className="panel-head">
          <h2>Token preview</h2>
          <a
            className="text-sm text-accent hover:underline"
            href="https://github.com/txcanvas/txcanvas.com/blob/main/docs/issuance.md"
            target="_blank"
            rel="noreferrer"
          >
            Source &amp; build
          </a>
        </div>
        <div className="panel-body grid min-w-0 grid-cols-1 gap-5">
          <div aria-live="polite">
            {review ? (
              <div className="grid min-w-0 grid-cols-1 gap-4">
                <div className="rounded-lg border border-line bg-inset p-4">
                  <h3 className="text-sm text-muted-foreground">Predicted token address</h3>
                  <p className="mt-2 break-all font-mono text-base text-blue-200">{review.predicted}</p>
                </div>
                <dl className="grid grid-cols-1 gap-3 text-sm">
                  <Row label="Network">{networks[chainId].name}</Row>
                  <Row label="Name">
                    <span className="whitespace-pre-wrap">{review.name}</span>
                  </Row>
                  <Row label="Symbol">{review.symbol}</Row>
                  <Row label="Decimals">{review.decimals}</Row>
                  <Row label="Total supply">
                    {review.supply} {review.symbol}
                  </Row>
                  <Row label="Base units">{review.baseUnits.toString()}</Row>
                  <Row label="Recipient">{review.recipient}</Row>
                  <Row label="Salt">{review.salt}</Row>
                  <Row label="Init code hash">{review.initCodeHash}</Row>
                </dl>
              </div>
            ) : (
              <p className="text-sm leading-6 text-muted-foreground">
                Preview to see the exact allocation, predicted address and calldata. A different salt or
                constructor input changes the address. The sender and chain ID do not affect this prediction.
              </p>
            )}
          </div>
          <dl className="grid grid-cols-1 gap-3 border-t border-line pt-4 text-sm">
            <Row label="Target proxy">{issuanceFactory}</Row>
            <Row label="Value">0 ETH + gas</Row>
          </dl>
          <p className="text-sm leading-6 text-amber-200">
            Verify the proxy code and address availability before signing. Anyone can submit the same
            deployment first. The recipient cannot be changed after creation.
          </p>
          <details className="text-sm">
            <summary className="cursor-pointer text-accent">How to verify the proxy</summary>
            <p className="my-3 leading-6">
              Compare the Keccak-256 hash of the target proxy’s deployed code on {networks[chainId].name} with
              the expected hash below. Stop if the code is missing or differs.
            </p>
            <code className="break-all text-blue-200">{issuanceFactoryCodeHash}</code>
            <p className="mt-3 leading-6">
              Simulate in Builder. A successful proxy call should return the predicted address as exactly 20
              bytes. Previewing here makes no wallet or RPC requests.
            </p>
          </details>
          {review && (
            <>
              <details className="min-w-0 text-sm">
                <summary className="mb-3 cursor-pointer text-accent">Factory calldata</summary>
                <CodeOutput text={review.draft.data} label="Copy calldata" />
              </details>
              {offline ? (
                <p className="text-sm text-muted-foreground">Deployment checks are unavailable offline.</p>
              ) : (
                <div className="grid gap-3 rounded-xl border border-line p-4 text-sm">
                  <p className="leading-6 text-muted-foreground">
                    An optional check sends the proxy and predicted token addresses to the {network} RPC.
                    Results apply only to the reported block.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={check.pending}
                    onClick={() => check.run(() => rpc.checkDeployment(review.predicted))}
                  >
                    {check.pending ? "Checking…" : "Check deployment"}
                  </Button>
                  <ErrorNote>
                    {check.error && "Check failed. Retry before continuing. " + check.error}
                  </ErrorNote>
                  {result && (
                    <div role="status" className="grid gap-2">
                      <dl className="grid gap-2">
                        <Row label="Block">{result.blockNumber.toString()}</Row>
                        <Row label="Proxy code">
                          {result.factoryMatches ? "Matches" : "Missing or different"}
                        </Row>
                        <Row label="Token address">{result.vacant ? "Vacant" : "Occupied"}</Row>
                      </dl>
                      <ErrorNote>
                        {blocked &&
                          (!result.factoryMatches
                            ? "Stop. The proxy code does not match the expected runtime."
                            : "The address is occupied. Verify the existing deployment or choose another salt.")}
                      </ErrorNote>
                    </div>
                  )}
                </div>
              )}
              <Button
                type="button"
                size="lg"
                disabled={check.pending || !!check.error || blocked}
                onClick={() => openBuilder(review.draft)}
              >
                Open in builder
                <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
