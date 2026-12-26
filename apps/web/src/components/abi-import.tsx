import { useId, useRef, useState } from "react";
import { FileJson2, Upload } from "lucide-react";
import { importAbi, parseFunction, type ImportedFunction } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@txcanvas/ui/dialog";
import { ErrorNote, Field, useRequest } from "./common";

export function AbiImport({
  readOnly,
  writeOnly,
  calldata,
  onSelect,
}: {
  readOnly: boolean;
  writeOnly?: boolean;
  calldata?: string;
  onSelect: (declaration: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [json, setJson] = useState("");
  const [selected, setSelected] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const pickerId = useId();
  const load = useRequest<ImportedFunction[]>();
  const methods = load.result ?? [];
  const selector = calldata?.trim().slice(0, 10).toLowerCase();
  const matches = methods.filter((fn) => fn.selector === selector);
  const current =
    methods.find((fn) => fn.signature === selected) ?? (matches.length === 1 ? matches[0] : methods[0]);

  function changeOpen(show: boolean) {
    if (!show && load.pending) load.reset();
    setOpen(show);
  }

  function parse(file?: File) {
    setSelected("");
    if (file) setJson("");
    void load.run(async () => {
      if (file && file.size > 2 * 1024 * 1024) {
        throw new Error("Choose a file up to 2 MiB or paste only its ABI array.");
      }
      const functions = importAbi(file ? await file.text() : json, readOnly);
      if (!writeOnly) return functions;
      const writes = functions.filter((fn) =>
        ["payable", "nonpayable"].includes(parseFunction(fn.declaration).stateMutability),
      );
      if (!writes.length) throw new Error("No payable or nonpayable functions found.");
      return writes;
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="link" size="sm" type="button" className="h-6 gap-1.5 px-0">
          <FileJson2 /> Import ABI
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Import JSON ABI"
        description="Paste an ABI array or choose a JSON artifact with an abi field. The file stays in this tab."
      >
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Field
            label="ABI JSON"
            multiline
            value={json}
            placeholder='[{"type":"function","name":"balanceOf",…}]'
            onChange={(value) => {
              load.reset();
              setJson(value);
            }}
          />
          <div className="flex flex-wrap justify-between gap-2">
            <input
              ref={fileInput}
              hidden
              aria-label="ABI file"
              type="file"
              accept=".json,.abi,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) parse(file);
              }}
            />
            <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
              <Upload /> Choose file
            </Button>
            <Button type="button" disabled={!json.trim()} onClick={() => parse()}>
              Load functions
            </Button>
          </div>
          {load.pending && <p role="status">Reading ABI…</p>}
          <ErrorNote>{load.error}</ErrorNote>
          {current && (
            <div className="grid min-w-0 gap-3 border-t border-line pt-4">
              <label htmlFor={pickerId} className="font-medium">
                {readOnly ? "Read-only function" : writeOnly ? "Write function" : "ABI function"}
              </label>
              <select
                id={pickerId}
                className="h-11 w-full min-w-0 truncate rounded-lg border border-line bg-inset px-3 font-mono text-[13px]"
                value={current.signature}
                onChange={(event) => setSelected(event.target.value)}
              >
                {methods.map((fn) => (
                  <option key={fn.signature} value={fn.signature}>
                    {fn.signature}
                  </option>
                ))}
              </select>
              <code className="break-all text-[13px] leading-relaxed text-blue-200">
                {current.declaration}
              </code>
              <p className="text-[13px] text-muted-foreground">
                Selector {current.selector}
                {selector && selector !== current.selector && " · Does not match the calldata"}
              </p>
              <Button
                type="button"
                onClick={() => {
                  onSelect(current.declaration);
                  changeOpen(false);
                }}
              >
                Use function
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
