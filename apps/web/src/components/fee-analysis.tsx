import { useState } from "react";
import { formatEther, formatGwei, parseGwei } from "viem";
import type { FeeInput } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { useNetwork } from "@/lib/network";
import { ErrorNote, Field, Row, useRequest } from "./common";

function gwei(value: string) {
  return /^\d{1,69}(\.\d{1,9})?$/.test(value) ? parseGwei(value) : undefined;
}

export function FeeAnalysis({ fees }: { fees: FeeInput }) {
  const { rpc, offline, name } = useNetwork();
  const history = useRequest<Awaited<ReturnType<typeof rpc.feeHistory>>>();
  const [manual, setManual] = useState("");
  const stats = history.result;
  const base = manual ? gwei(manual) : stats?.nextBaseFee;
  const gas = /^\d{1,8}$/.test(fees.gasLimit) ? BigInt(fees.gasLimit) : 0n;
  const cap = gwei(fees.maxFeeGwei);
  const tip = gwei(fees.priorityFeeGwei);
  const valid = gas > 0n && gas <= 16_777_216n;
  return (
    <details className="rounded-lg border border-line bg-inset p-3 text-[13px]">
      <summary className="font-medium text-accent">Analyze gas fees</summary>
      <div className="mt-4 grid gap-3">
        {!offline && (
          <>
            <p className="text-muted-foreground">
              Compare priority fees across the last five blocks on {name}. This request includes no draft or
              account.
            </p>
            <Button
              variant="outline"
              type="button"
              disabled={history.pending}
              onClick={() => history.run(() => rpc.feeHistory())}
            >
              Load recent fees
            </Button>
            <ErrorNote>{history.error}</ErrorNote>
            {stats && (
              <dl className="grid gap-2">
                <Row label="Blocks">
                  {String(stats.oldest)} – {String(stats.latest)}
                </Row>
                <Row label="Next base fee">{formatGwei(stats.nextBaseFee)} Gwei</Row>
                {stats.tips.map((t, i) => (
                  <Row key={i} label={"P" + [10, 50, 90][i] + " tip"}>
                    {formatGwei(t)} Gwei
                    {valid && (
                      <span className="block text-xs text-muted-foreground">
                        {formatEther(gas * (stats.nextBaseFee + t))} ETH at limit
                      </span>
                    )}
                  </Row>
                ))}
              </dl>
            )}
          </>
        )}
        <Field
          label="Scenario base fee (Gwei)"
          value={manual}
          placeholder={stats ? formatGwei(stats.nextBaseFee) : "Enter a base fee"}
          onChange={setManual}
        />
        {manual && base === undefined && (
          <ErrorNote>Enter a non-negative base fee with up to nine decimal places.</ErrorNote>
        )}
        {base !== undefined && cap !== undefined && tip !== undefined && tip <= cap && valid ? (
          cap < base ? (
            <p className="text-amber-200">
              The max fee is below this base fee. The transaction cannot be included at this price.
            </p>
          ) : (
            <dl className="grid gap-2">
              <Row label="Effective tip">{formatGwei(cap - base < tip ? cap - base : tip)} Gwei</Row>
              <Row label="Base fee at limit">{formatEther(gas * base)} ETH</Row>
              <Row label="Total fee at limit">
                {formatEther(gas * (base + tip > cap ? cap : base + tip))} ETH
              </Row>
            </dl>
          )
        ) : (
          <p className="text-muted-foreground">
            Enter a gas limit, both fee caps and a base fee to compare costs.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {stats && "Each tip is the median of that gas-weighted percentile across the sampled blocks. "}
          Costs assume the full gas limit. Actual gas used and block prices vary. The scenario does not edit
          the transaction.
        </p>
      </div>
    </details>
  );
}
