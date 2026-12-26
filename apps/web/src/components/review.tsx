import { useState } from "react";
import { ArrowLeft, ArrowRight, Download, FileCode2, Pencil } from "lucide-react";
import { formatEther } from "viem";
import {
  isArbitrumDeposit,
  isProductionChain,
  prepareSigningFile,
  serializeTransaction,
  type DraftChainId,
  type FeeInput,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { DialogContent } from "@txcanvas/ui/dialog";
import { message, networks, networkSlug } from "@/lib/ethereum";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";
import { useNetwork } from "@/lib/network";
import { downloadText } from "@/lib/download";
import { SafeExport } from "./safe-export";
import { FeeAnalysis } from "./fee-analysis";
import { WalletSign } from "./wallet-sign";
import { CalldataSummary, FeeSummary, Layer2FeeNote } from "./transaction-details";

type SigningFile = ReturnType<typeof prepareSigningFile>;
type Step = "draft" | "fees" | "preview";

const details = {
  draft: {
    title: "Review transaction",
    description: "Check the destination, value and calldata. This draft still needs a nonce and fees.",
  },
  fees: {
    title: "Prepare signing file",
    description:
      "Enter the next nonce for the intended signer and verify the gas limit and fee caps independently.",
  },
  preview: {
    title: "Unsigned transaction",
    description: "Verify these fields and the intended signer before authorizing a transaction.",
  },
};

const inputs = [
  ["nonce", "Nonce", "Account nonce"],
  ["gasLimit", "Gas limit", "Gas units"],
  ["maxFeeGwei", "Max fee (Gwei)", "Per gas"],
  ["priorityFeeGwei", "Priority fee (Gwei)", "Per gas"],
] as const;

function download(file: SigningFile, format: "json" | "hex", chainId: DraftChainId, nonce: string) {
  const filename =
    ["txcanvas", networkSlug(chainId), "unsigned", BigInt(nonce).toString()].join("-") + "." + format;
  downloadText(filename, file[format]);
}

export function Review({
  tx,
  chainId,
  sender,
  openMultisig,
  openBroadcast,
  token,
}: {
  tx: Transaction;
  chainId: DraftChainId;
  sender?: string;
  openMultisig: (draft: Transaction) => void;
  openBroadcast: (raw: string) => void;
  token?: { recipient: string; amount: string; decimals: string };
}) {
  const { rpc, offline, name } = useNetwork();
  const suggestion = useRequest<FeeInput>();
  const [step, setStep] = useState<Step>("draft");
  const [fees, setFees] = useState<FeeInput>({
    nonce: "",
    gasLimit: "",
    maxFeeGwei: "",
    priorityFeeGwei: "",
  });
  const [file, setFile] = useState<SigningFile>();
  const [error, setError] = useState("");
  const [format, setFormat] = useState<"json" | "hex">("json");

  function preview() {
    try {
      setFile(prepareSigningFile(tx, chainId, fees));
      setFormat("json");
      setStep("preview");
    } catch (cause) {
      setError(message(cause));
    }
  }

  return (
    <DialogContent
      key={step}
      {...details[step]}
      className={step === "preview" ? "max-w-[920px] max-sm:p-4" : "max-w-xl max-sm:p-4"}
    >
      <div className={step === "preview" ? "grid gap-5 md:grid-cols-[1fr_1.15fr]" : undefined}>
        <div className="min-w-0">
          <dl className="mb-5 grid gap-3">
            <Row label="Network">
              <span className={isProductionChain(chainId) ? "text-amber-200" : "text-accent"}>
                {networks[chainId].name} · {chainId}
              </span>
            </Row>
            {!offline && sender && (
              <Row label="Sender">
                <span className="font-mono text-[13px]">{sender}</span>
              </Row>
            )}
            <Row label={token ? "Token contract" : "To"}>
              <span className="font-mono text-[13px]">{tx.to}</span>
            </Row>
            {token && (
              <>
                <Row label="Recipient">
                  <span className="font-mono text-[13px]">{token.recipient}</span>
                </Row>
                <Row label="Token amount">{token.amount}</Row>
                <Row label="Decimals">{token.decimals}</Row>
              </>
            )}
            <Row label="Native value">{formatEther(tx.value)} ETH</Row>
          </dl>
          {!token && tx.data !== "0x" && step !== "fees" && (
            <div className="mb-4">
              <CalldataSummary data={tx.data} tx={tx} />
            </div>
          )}
          {step === "draft" && (
            <>
              <CodeOutput text={serializeTransaction(tx, chainId)} label="Copy JSON" />
              <Button type="button" size="lg" className="mt-5 w-full" onClick={() => setStep("fees")}>
                <FileCode2 /> Prepare signing file <ArrowRight />
              </Button>
              {!isArbitrumDeposit(chainId, tx) && (
                <>
                  <SafeExport chainId={chainId} transactions={[tx]} />
                  <Button
                    type="button"
                    className="mt-3 w-full"
                    variant="outline"
                    onClick={() => openMultisig(tx)}
                  >
                    Build multisig proposal
                  </Button>
                </>
              )}
            </>
          )}
          {step === "fees" && (
            <form
              className="grid gap-4 border-t border-line pt-5"
              onSubmit={(event) => {
                event.preventDefault();
                preview();
              }}
            >
              <h3 className="font-medium">EIP-1559 · Type 2</h3>
              {!offline &&
                (sender ? (
                  <div className="grid gap-2">
                    <p className="text-[13px] text-muted-foreground">
                      Send the sender and draft to the {name} RPC for a pending nonce and gas estimate.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={suggestion.pending}
                      onClick={async () => {
                        setError("");
                        const values = await suggestion.run(() => rpc.suggestFees(tx, sender));
                        if (values) setFees(values);
                      }}
                    >
                      {suggestion.pending ? "Estimating…" : "Suggest fees"}
                    </Button>
                    <ErrorNote>{suggestion.error}</ErrorNote>
                    {suggestion.result && (
                      <p role="status" className="text-xs text-muted-foreground">
                        Gas estimate subject to the export minimum, pending nonce and twice the latest base
                        fee plus priority. Verify before signing.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    To suggest fees, set a sender under Simulation settings or connect a wallet before review.
                  </p>
                ))}
              <div className="grid grid-cols-2 gap-4 max-[420px]:grid-cols-1">
                {inputs.map(([name, label, placeholder]) => (
                  <Field
                    key={name}
                    label={label}
                    placeholder={placeholder}
                    numeric
                    value={fees[name]}
                    onChange={(value) => {
                      suggestion.reset();
                      setError("");
                      setFees((current) => ({ ...current, [name]: value }));
                    }}
                  />
                ))}
              </div>
              <FeeAnalysis fees={fees} />
              <Layer2FeeNote chainId={chainId} />
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {offline && "No live account or fee checks. "}A contract call may require more gas than the
                minimum for its calldata.
              </p>
              <ErrorNote>{error}</ErrorNote>
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    suggestion.reset();
                    setStep("draft");
                    setError("");
                  }}
                >
                  <ArrowLeft />
                  Back
                </Button>
                <Button type="submit" disabled={suggestion.pending}>
                  Preview signing file <ArrowRight />
                </Button>
              </div>
            </form>
          )}
          {step === "preview" && file && (
            <div className="rounded-xl border border-line bg-inset p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-medium">EIP-1559 · Type 2</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFile(undefined);
                    setStep("fees");
                  }}
                >
                  <Pencil />
                  Edit fees
                </Button>
              </div>
              <FeeSummary chainId={chainId} fees={fees} value={tx.value} maxGasCost={file.maxGasCost} />
            </div>
          )}
        </div>
        {step === "preview" && file && (
          <div className="min-w-0">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-medium">File contents</h3>
              <div className="flex gap-1" role="group" aria-label="Preview format">
                {(["json", "hex"] as const).map((kind) => (
                  <Button
                    type="button"
                    size="sm"
                    key={kind}
                    variant={format === kind ? "outline" : "ghost"}
                    aria-pressed={format === kind}
                    onClick={() => setFormat(kind)}
                  >
                    {kind.toUpperCase()}
                  </Button>
                ))}
              </div>
            </div>
            <CodeOutput key={format} text={file[format]} label={"Copy " + format.toUpperCase()} />
          </div>
        )}
      </div>
      {step === "preview" && file && !offline && (
        <WalletSign hex={file.hex} sender={sender} openBroadcast={openBroadcast} />
      )}
      {step === "preview" && file && (
        <div className="sticky -bottom-6 -mx-6 -mb-6 mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-card px-6 py-4 max-sm:-bottom-4 max-sm:-mx-4 max-sm:-mb-4 max-sm:px-4">
          <p className="max-w-md flex-1 text-xs leading-relaxed text-muted-foreground max-sm:hidden">
            JSON uses wei for value and fee caps. HEX is the same unsigned type 2 transaction as 0x-prefixed
            text.
          </p>
          <div className="grid grid-cols-2 gap-2 max-sm:w-full [&_button]:max-sm:px-1 [&_button]:max-sm:text-[13px] [&_svg]:max-[380px]:hidden">
            <Button type="button" onClick={() => download(file, "json", chainId, fees.nonce)}>
              <Download />
              Download JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => download(file, "hex", chainId, fees.nonce)}
            >
              <Download />
              Download HEX
            </Button>
          </div>
        </div>
      )}
    </DialogContent>
  );
}
