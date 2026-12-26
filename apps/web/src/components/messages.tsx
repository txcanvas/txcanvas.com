import { useState } from "react";
import { useConnection, type Connector } from "wagmi";
import { ArrowRight, FileCheck2, RotateCcw, WandSparkles } from "lucide-react";
import { zeroAddress, type Address } from "viem";
import {
  parseAddress,
  reviewMessage,
  verifyMessageSignature,
  type DraftChainId,
  type MessageFormat,
  type MessageReview,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";
import { MessageWallet } from "./messages-wallet";

type Wallet = { address?: Address; chainId?: number; connector?: Connector };

function example(format: MessageFormat, chainId: DraftChainId) {
  if (format === "text") return "TxCanvas example";
  return JSON.stringify(
    {
      domain: { name: "TxCanvas example", version: "1", chainId },
      primaryType: "Note",
      types: {
        Note: [
          { name: "text", type: "string" },
          { name: "id", type: "uint256" },
        ],
      },
      message: { text: "Local review", id: "9007199254740993" },
    },
    null,
    2,
  );
}

function SignatureCheck({ review, account }: { review: MessageReview; account: Address }) {
  const [signature, setSignature] = useState("");
  const check = useRequest<Awaited<ReturnType<typeof verifyMessageSignature>>>();
  return (
    <form
      className="grid min-w-0 gap-3 border-t border-line pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        void check.run(() => verifyMessageSignature(review, signature, account));
      }}
    >
      <Field
        label="Existing signature"
        multiline
        value={signature}
        placeholder="0x… · 65 bytes"
        onChange={(value) => {
          setSignature(value);
          check.reset();
        }}
      />
      <Button type="submit" variant="outline" disabled={check.pending || !signature.trim()}>
        <FileCheck2 /> {check.pending ? "Checking…" : "Verify locally"}
      </Button>
      <ErrorNote>{check.error}</ErrorNote>
      {check.result && (
        <>
          {check.result.matches ? (
            <p role="status" className="text-emerald-300">
              Signature matches the expected signer.
            </p>
          ) : (
            <ErrorNote>Signature does not match the expected signer.</ErrorNote>
          )}
          <dl>
            <Row label="Recovered EOA">
              <code className="text-xs">{check.result.signer}</code>
            </Row>
          </dl>
        </>
      )}
    </form>
  );
}

function Preview({
  review,
  account,
  wallet,
}: {
  review: MessageReview;
  account?: Address;
  wallet?: Wallet;
}) {
  const network = useNetwork();
  const typed = review.format === "typed";
  return (
    <>
      <dl className="grid gap-3">
        <Row label="Method">{typed ? "eth_signTypedData_v4" : "personal_sign"}</Row>
        <Row label="Expected signer">
          <code className="text-xs">{account ?? "Not set"}</code>
        </Row>
        {typed && (
          <Row label="Primary type">
            <code>{review.primaryType}</code>
          </Row>
        )}
        <Row label="Digest">
          <code className="text-xs text-accent">{review.digest}</code>
        </Row>
      </dl>
      {typed ? (
        <div className="grid min-w-0 gap-2">
          <h3 className="font-medium">Domain</h3>
          <pre className="rounded-lg border border-line bg-inset p-3 text-xs break-all whitespace-pre-wrap">
            {JSON.stringify(review.domain, null, 2)}
          </pre>
          {(!review.domain.verifyingContract || review.domain.verifyingContract === zeroAddress) && (
            <p className="text-[13px] text-amber-200">No nonzero verifying contract is specified.</p>
          )}
          <h3 className="mt-2 font-medium">Complete typed payload</h3>
          <CodeOutput text={review.payload} label="Copy typed data" />
        </div>
      ) : (
        <div className="grid min-w-0 gap-2">
          <h3 className="font-medium">Exact text · {(review.payload.length - 2) / 2} UTF-8 bytes</h3>
          <pre className="max-h-80 overflow-auto rounded-lg border border-line bg-inset p-3 text-[13px] break-all whitespace-pre-wrap">
            {review.text}
          </pre>
          <details className="min-w-0 text-[13px]">
            <summary className="mb-2">UTF-8 bytes</summary>
            <CodeOutput text={review.payload} label="Copy HEX" />
          </details>
          <p className="text-[13px] leading-relaxed text-amber-200">
            Personal signatures have no built-in chain restriction. They may be used on other networks.
          </p>
        </div>
      )}
      {!account ? (
        <p className="text-muted-foreground">
          Enter the expected signer and review again to verify a signature.
        </p>
      ) : (
        <>
          <SignatureCheck review={review} account={account} />
          {network.offline ? (
            <p className="text-amber-200">Offline mode. Wallet signing is unavailable.</p>
          ) : !wallet?.address || !wallet.connector ? (
            <p className="text-muted-foreground">Connect a compatible wallet to request a signature.</p>
          ) : wallet.chainId !== review.chainId ||
            wallet.address.toLowerCase() !== account.toLowerCase() ? (
            <ErrorNote>Signing disabled. Check the wallet network and expected signer.</ErrorNote>
          ) : (
            <MessageWallet connector={wallet.connector} review={review} account={account} />
          )}
        </>
      )}
    </>
  );
}

function MessageForm({ wallet }: { wallet?: Wallet }) {
  const network = useNetwork();
  const [format, setFormat] = useState<MessageFormat>("text");
  const [source, setSource] = useState("");
  const [expected, setExpected] = useState<string>(wallet?.address ?? "");
  const [result, setResult] = useState<{ review: MessageReview; account?: Address }>();
  const [error, setError] = useState("");
  function invalidate() {
    setError("");
    setResult(undefined);
  }
  function preview() {
    invalidate();
    try {
      const review = reviewMessage(format, source, network.chainId);
      const account = expected.trim() ? parseAddress(expected) : undefined;
      setResult({ review, account });
    } catch (e) {
      setError(message(e));
    }
  }
  const typed = format === "typed";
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
          <h2>Messages</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              invalidate();
              setSource("");
              setExpected(wallet?.address ?? "");
            }}
          >
            <RotateCcw /> Reset
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <div
            className="grid grid-cols-2 gap-2 max-[380px]:grid-cols-1"
            role="group"
            aria-label="Message format"
          >
            {(["text", "typed"] as const).map((kind) => (
              <Button
                key={kind}
                type="button"
                variant="outline"
                aria-pressed={kind === format}
                className="px-2 aria-pressed:border-primary aria-pressed:bg-[#172344] aria-pressed:text-accent"
                onClick={() => {
                  if (kind !== format) {
                    invalidate();
                    setFormat(kind);
                    setSource("");
                  }
                }}
              >
                {kind === "text" ? "Text · EIP-191" : "Typed · EIP-712"}
              </Button>
            ))}
          </div>
          <div className="grid min-w-0 gap-2">
            <Field
              label={typed ? "Typed data (JSON)" : "Message text"}
              value={source}
              multiline
              placeholder={
                typed ? "Enter types, primaryType, domain and message" : "Enter readable text"
              }
              labelAction={
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => {
                    invalidate();
                    setSource(example(format, network.chainId));
                  }}
                >
                  <WandSparkles /> Use example
                </Button>
              }
              onChange={(value) => {
                invalidate();
                setSource(value);
              }}
            />
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {typed
                ? "Set domain.chainId to " +
                  network.chainId +
                  ". Quote large integers as decimal strings."
                : "Spaces and line breaks are preserved. Avoid secrets, opaque bytes and unreadable requests."}
            </p>
          </div>
          <Field
            label="Expected signer"
            value={expected}
            placeholder="0x… · EOA address"
            onChange={(value) => {
              invalidate();
              setExpected(value);
            }}
          />
          <p className="leading-relaxed text-muted-foreground">
            Review up to 64 KiB locally. Verify an existing EOA signature without a wallet.
            {network.offline && " Wallet signing is disabled offline."}
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={!!result}>
            Review message <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Message review">
        <div className="panel-head">
          <h2>Message review</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl>
            <Row label="Network">
              {network.name} · {network.chainId}
            </Row>
          </dl>
          {result ? (
            <Preview {...result} wallet={wallet} />
          ) : (
            <p className="rounded-lg border border-dashed border-line p-5 leading-relaxed text-muted-foreground">
              Review the full message and digest before verifying or requesting a signature. Nothing is
              broadcast.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function ConnectedMessages() {
  const { address, chainId, connector } = useConnection();
  return (
    <MessageForm
      key={[address, chainId, connector?.uid].join("/")}
      wallet={{ address, chainId, connector }}
    />
  );
}

export function MessagesTool() {
  const { offline } = useNetwork();
  return offline ? <MessageForm /> : <ConnectedMessages />;
}
