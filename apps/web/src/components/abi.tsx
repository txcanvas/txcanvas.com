import { useState } from "react";
import { ArrowRight, Braces, FileCode2, ScanLine, WandSparkles } from "lucide-react";
import {
  buildTransaction,
  encodeCall,
  decodeCall,
  parseFunction,
  serializeTransaction,
  type Transaction,
  chainRegistry,
  type DraftChainId,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { pretty, type RecordResult } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, useRequest } from "./common";
import { AbiImport } from "./abi-import";

export type AbiMode = "contract" | "encoder" | "decoder";
const config = {
  write: {
    title: "Write contract",
    action: "Build contract call",
    output: "Contract draft",
    icon: FileCode2,
    hint: "Choose a payable or nonpayable function. Build the request locally, then open Builder to review the address, ETH value and encoded arguments.",
  },
  contract: {
    title: "Read contract",
    action: "Read contract",
    output: "Contract result",
    icon: FileCode2,
    hint: "Import an ABI or enter a view or pure function with its return type. Reading sends the address and encoded call to the selected RPC.",
  },
  encoder: {
    title: "ABI encoder",
    action: "Encode calldata",
    output: "Encoded calldata",
    icon: Braces,
    hint: "Import an ABI or enter a function signature. Supply arguments as a JSON array and quote large integers to keep their full precision.",
  },
  decoder: {
    title: "Calldata decoder",
    action: "Decode calldata",
    output: "Decoded arguments",
    icon: ScanLine,
    hint: "Paste calldata to match common ERC-20 methods locally. For other methods, import an ABI or enter a signature. A matching selector cannot verify contract behavior.",
  },
};
const transfer = "transfer(address,uint256)";
const exampleArgs = '["0x1111111111111111111111111111111111111111", "1250000"]';
const empty = { to: "", signature: "", args: "", data: "", value: "" };

export function AbiTool({
  mode,
  chainId,
  record,
  openBuilder,
}: {
  mode: AbiMode;
  chainId: DraftChainId;
  record: RecordResult;
  openBuilder: (data: string | Transaction) => void;
}) {
  const { rpc, offline } = useNetwork();
  const [write, setWrite] = useState(mode === "contract" && offline);
  const [input, setInput] = useState(empty);
  const { title, action, output, icon: Icon, hint } = config[write ? "write" : mode];
  const request = useRequest<{ text: string; draft?: Transaction }>();
  const contract = mode === "contract";
  const multicall = chainRegistry[chainId].contracts?.multicall3?.address;
  const decode = mode === "decoder";

  function edit(changes: Partial<typeof empty>) {
    request.reset();
    setInput((prev) => ({ ...prev, ...changes }));
  }
  function example() {
    if (write) {
      edit({
        ...empty,
        to: "0x2222222222222222222222222222222222222222",
        signature: transfer,
        args: exampleArgs,
      });
    } else if (contract) {
      // The Multicall3 getBlockNumber helper needs no account or arguments.
      edit({
        to: multicall ?? "",
        signature: "getBlockNumber() view returns (uint256)",
        args: "[]",
      });
    } else if (decode) {
      edit({ data: encodeCall(transfer, exampleArgs), signature: "" });
    } else {
      edit({ signature: transfer, args: exampleArgs });
    }
  }
  async function submit() {
    const result = await request.run(async () => {
      if (decode) return { text: pretty(decodeCall(input.data, input.signature)) };
      const data = encodeCall(input.signature, input.args);
      if (write) {
        const { stateMutability } = parseFunction(input.signature);
        if (["view", "pure"].includes(stateMutability)) throw new Error("Select a writable function.");
        const draft = buildTransaction({ to: input.to, value: input.value, data });
        if (draft.value && stateMutability !== "payable")
          throw new Error("Only a function declared payable can receive ETH.");
        return { text: serializeTransaction(draft, chainId), draft };
      }
      if (contract) {
        if (offline) throw new Error("Contract reads require an online network.");
        return { text: pretty(await rpc.readContract(input.to, data, input.signature)) };
      }
      return { text: data };
    });
    if (result) record(output, result.text);
  }
  return (
    <div className="workspace">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="panel-head">
          <h2>{title}</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={contract && !write && !multicall}
            onClick={example}
          >
            <WandSparkles />
            Use example
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          {contract && (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Contract mode">
              {["Read", "Write"].map((label, i) => (
                <Button
                  key={label}
                  type="button"
                  variant={write === !!i ? "outline" : "ghost"}
                  disabled={!i && offline}
                  aria-pressed={write === !!i}
                  onClick={() => {
                    if (write === !!i) return;
                    edit({ ...empty, to: input.to });
                    setWrite(!!i);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          {contract && (
            <Field
              label="Contract address"
              paste
              value={input.to}
              onChange={(to) => edit({ to })}
              placeholder="0x…"
            />
          )}
          {decode && (
            <Field
              label="Calldata"
              multiline
              value={input.data}
              onChange={(data) => edit({ data })}
              placeholder="0xa9059cbb…"
            />
          )}
          <Field
            label={decode ? "Function signature (optional)" : "Function signature"}
            value={input.signature}
            onChange={(signature) => edit({ signature })}
            placeholder={contract && !write ? "balanceOf(address) view returns (uint256)" : transfer}
            labelAction={
              <AbiImport
                key={String(write)}
                readOnly={contract && !write}
                writeOnly={write}
                calldata={decode ? input.data : undefined}
                onSelect={(signature) =>
                  edit({ signature, args: signature === input.signature ? input.args : "", value: "" })
                }
              />
            }
          />
          {!decode && (
            <Field
              label="Arguments (JSON array)"
              multiline
              value={input.args}
              onChange={(args) => edit({ args })}
              placeholder={contract && !write ? "[]" : '["0x…", "1250000"]'}
            />
          )}
          {write && (
            <Field
              label="ETH value (payable only)"
              numeric
              value={input.value}
              onChange={(value) => edit({ value })}
              placeholder="0"
            />
          )}
          <ErrorNote>{request.error}</ErrorNote>
          <Button size="lg" type="submit" disabled={request.pending}>
            {request.pending ? "Working…" : action}
            <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-live="polite">
        <div className="panel-head">
          <h2>{output}</h2>
          <Icon className="size-5 text-muted-foreground" />
        </div>
        <div className="panel-body grid min-w-0 gap-5">
          <p className="leading-relaxed text-muted-foreground">{hint}</p>
          {request.result && (
            <>
              <CodeOutput text={request.result.text} />
              {(mode === "encoder" || write) && (
                <Button
                  variant="outline"
                  onClick={() => openBuilder(request.result!.draft ?? request.result!.text)}
                >
                  Open in builder <ArrowRight />
                </Button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
