import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Clipboard, Copy, TriangleAlert } from "lucide-react";
import { cn } from "@txcanvas/ui";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";

export function EthMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#657ee9" />
      <path d="M12 2.7 6.6 12 12 9.5Z" fill="#fff" />
      <path d="m12 2.7 5.4 9.3L12 9.5Z" fill="#c0d0ff" />
      <path d="M12 9.5 6.6 12l5.4 3.2Z" fill="#dbe5ff" />
      <path d="m12 9.5 5.4 2.5-5.4 3.2Z" fill="#93aaff" />
      <path d="m6.6 13 5.4 8V16.2Z" fill="#fff" />
      <path d="m17.4 13-5.4 8V16.2Z" fill="#bed0ff" />
    </svg>
  );
}

export function ErrorNote({ children }: { children?: ReactNode }) {
  return children ? (
    <p role="alert" className="flex items-start gap-2 text-sm leading-5 text-[#ffada6]">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  ) : null;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied");
    } catch {
      setStatus("Select and copy manually");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(""), 2500);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={copy} aria-live="polite">
      {status === "Copied" ? <Check /> : <Copy />}
      {status || label}
    </Button>
  );
}

export function Field({
  label,
  labelAction,
  value,
  onChange,
  placeholder,
  suffix,
  multiline,
  numeric,
  paste,
}: {
  label: string;
  labelAction?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  suffix?: ReactNode;
  numeric?: boolean;
  paste?: boolean;
  multiline?: boolean;
}) {
  const id = useId();
  const [denied, setDenied] = useState(false);
  function update(next: string) {
    setDenied(false);
    onChange(next);
  }
  const props = {
    id,
    value,
    placeholder,
    spellCheck: false,
    autoComplete: "off",
    autoCapitalize: "none",
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update(event.target.value),
    className: cn(
      "min-w-0 flex-1 bg-transparent px-3.5 outline-none! placeholder:text-dim",
      multiline ? "py-3 font-mono text-[13px]" : "h-12",
      numeric && "text-lg tabular-nums",
    ),
  };
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <label htmlFor={id} className="font-medium text-[#dee2ed]">
          {label}
        </label>
        {labelAction}
      </div>
      <div className="flex items-center rounded-[9px] border border-line bg-inset transition-colors focus-within:border-[#6884ff] focus-within:ring-2 focus-within:ring-[#557aff]/15">
        {multiline ? (
          <textarea {...props} rows={4} />
        ) : (
          <input {...props} inputMode={numeric ? "decimal" : "text"} />
        )}
        {suffix}
        {paste && (
          <button
            type="button"
            className="mr-3 flex items-center gap-1.5 rounded p-1 text-[13px] font-medium text-accent hover:text-white"
            onClick={async () => {
              try {
                update((await navigator.clipboard.readText()).trim());
              } catch {
                setDenied(true);
              }
            }}
          >
            <Clipboard size={15} />
            Paste
          </button>
        )}
      </div>
      {denied && (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          Clipboard access denied. Paste directly into the field.
        </p>
      )}
    </div>
  );
}

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 [&_span]:align-middle">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function CodeOutput({ text, label }: { text: string; label?: string }) {
  return (
    <div className="grid min-w-0 gap-3">
      <pre className="max-h-80 overflow-auto rounded-lg border border-line bg-inset p-4 font-mono text-[13px] leading-6 break-all whitespace-pre-wrap text-blue-200">
        {text}
      </pre>
      <div className="flex justify-end">
        <CopyButton text={text} label={label} />
      </div>
    </div>
  );
}

// Editable drafts can change while an RPC call is in flight.
export function useRequest<T>() {
  const runId = useRef(0);
  useEffect(
    () => () => {
      runId.current++;
    },
    [],
  );
  const [state, setState] = useState<{ pending?: boolean; error?: string; result?: T }>({});
  function reset() {
    runId.current++;
    setState({});
  }
  async function run(request: () => Promise<T>) {
    const id = ++runId.current;
    setState({ pending: true });
    try {
      const result = await request();
      if (id === runId.current) {
        setState({ result });
        return result;
      }
    } catch (error) {
      if (id === runId.current) setState({ error: message(error) });
    }
  }
  return { ...state, reset, run };
}
