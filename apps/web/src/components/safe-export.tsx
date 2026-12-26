import { Download } from "lucide-react";
import { prepareSafeBatch, type Transaction, type DraftChainId } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { downloadText } from "@/lib/download";
import { networks } from "@/lib/ethereum";

export function SafeExport({
  chainId,
  transactions,
}: {
  chainId: DraftChainId;
  transactions: readonly Transaction[];
}) {
  return (
    <details className="mt-4 rounded-lg border border-line p-3 text-[13px]">
      <summary className="font-medium">Safe multisig</summary>
      <p className="my-3 leading-relaxed text-muted-foreground">
        Import {transactions.length === 1 ? "this call" : "these " + transactions.length + " calls"} into Safe
        Transaction Builder on {networks[chainId].short}. Verify the Safe address and permissions there. The
        Safe supplies its own nonce and gas settings.
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          downloadText(
            "txcanvas-safe-" + chainId + ".json",
            prepareSafeBatch(transactions, chainId, Date.now()),
          )
        }
      >
        <Download /> Download Safe JSON
      </Button>
    </details>
  );
}
