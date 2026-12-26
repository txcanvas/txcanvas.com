import { parseUnits, type Address } from "viem";
import {
  buildTransfer,
  parseAddress,
  prepareSigningFile,
  type DraftChainId,
  type FeeInput,
  type Transaction,
} from "./transaction";

export const MAX_BATCH_ROWS = 200;

export type BatchInput = {
  chainId: DraftChainId;
  csv: string;
  token?: { address: string; decimals: number };
  fees: Omit<FeeInput, "nonce">;
} & ({ mode: "distribute"; startNonce: string } | { mode: "collect"; destination: string });

type BatchItem = {
  line: number;
  source?: Address;
  recipient: Address;
  amount: bigint;
  fees: FeeInput;
  tx: Transaction;
} & ReturnType<typeof prepareSigningFile>;

export type BatchPlan = {
  chainId: DraftChainId;
  mode: BatchInput["mode"];
  decimals: number;
  items: BatchItem[];
  totalAmount: bigint;
  maxGasCost: bigint;
  json: string;
  hexLines: string;
};

// Only addresses, amounts and nonces are supported. Embedded delimiters and multiline cells
// are invalid for all three, so a spreadsheet paste and plain CSV share the same parser.
function parseRows(csv: string, collect: boolean) {
  if (csv.length > 131_072) throw new Error("Use at most 131072 characters per batch.");
  const header = collect ? "source,amount,nonce" : "recipient,amount";
  const rows = [];
  let first = true;
  for (const [index, text] of csv.split(/\r\n?|\n/).entries()) {
    if (!text.trim()) continue;
    const cells = text.split(text.includes("\t") ? "\t" : ",").map((cell) =>
      cell
        .trim()
        .replace(/^"([^"]*)"$/, "$1")
        .trim(),
    );
    const isHeader = first && cells.join(",").toLowerCase() === header;
    first = false;
    if (isHeader) continue;
    if (cells.length !== (collect ? 3 : 2) || cells.some((cell) => !cell)) {
      throw new Error("Line " + (index + 1) + " expects " + header + ".");
    }
    rows.push({ line: index + 1, cells });
    if (rows.length > MAX_BATCH_ROWS)
      throw new Error("Use at most " + MAX_BATCH_ROWS + " transfers per batch.");
  }
  if (!rows.length) throw new Error("Enter at least one transfer using " + header + ".");
  return rows;
}

export function prepareBatch(input: BatchInput): BatchPlan {
  const { mode, chainId, token, fees } = input;
  if (mode !== "collect" && mode !== "distribute") throw new Error("Select a batch mode.");
  const rows = parseRows(input.csv, mode === "collect");
  const destination = mode === "collect" ? parseAddress(input.destination) : undefined;
  let nextNonce = mode === "distribute" ? input.startNonce : "";
  const seen = new Map<Address, number>();
  const items: BatchItem[] = [];
  let totalAmount = 0n;
  let maxGasCost = 0n;
  for (const {
    line,
    cells: [address, amount, sourceNonce],
  } of rows) {
    try {
      const account = parseAddress(address);
      if (account === destination) throw new Error("Source and destination must differ.");
      if (seen.has(account)) {
        throw new Error(
          "Duplicate " +
            (destination ? "source" : "recipient") +
            " from line " +
            seen.get(account) +
            ".",
        );
      }
      seen.set(account, line);
      const recipient = destination ?? account;
      const tx = buildTransfer({ recipient, amount, token });
      const rowFees = { ...fees, nonce: destination ? sourceNonce : nextNonce };
      const file = prepareSigningFile(tx, chainId, rowFees);
      // Conversion is exact after buildTransfer has rejected excess fractional digits.
      const units = token ? parseUnits(amount, token.decimals) : tx.value;
      rowFees.nonce = BigInt(rowFees.nonce).toString();
      if (!destination) nextNonce = String(BigInt(rowFees.nonce) + 1n);
      items.push({
        line,
        source: destination ? account : undefined,
        recipient,
        amount: units,
        tx,
        fees: rowFees,
        ...file,
      });
      totalAmount += units;
      maxGasCost += file.maxGasCost;
    } catch (cause) {
      throw new Error(
        "Line " + line + " — " + (cause instanceof Error ? cause.message : "Invalid transfer."),
      );
    }
  }
  // Keep the exact order of the reviewed rows. Collection source labels never leave the review.
  return {
    chainId,
    mode,
    decimals: token?.decimals ?? 18,
    items,
    totalAmount,
    maxGasCost,
    json: JSON.stringify(
      items.map(({ json }) => JSON.parse(json)),
      null,
      2,
    ),
    hexLines: items.map(({ hex }) => hex).join("\n"),
  };
}
