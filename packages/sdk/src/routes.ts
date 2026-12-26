import {
  buildApprovalQuery,
  buildSwapQuery,
  buildSwapQuote,
  checkSwapTime,
  isSwapAmount,
  isSwapChain,
  swapCandidates,
  swapMarket,
  type DraftChainId,
  type SwapInput,
  type SwapQuote,
} from "@txcanvas/core";
import { maxUint256 } from "viem";
import type { createReadClient } from "./index";

type Session = {
  chainId: DraftChainId;
  offline: boolean;
  signal: AbortSignal;
  rpc: Pick<ReturnType<typeof createReadClient>, "readContract">;
};

function ensureOnline(session: Session, chainId: DraftChainId) {
  if (!isSwapChain(chainId) || session.chainId !== chainId || session.offline || session.signal.aborted) {
    throw new Error("Reading swap routes requires an active online session on the selected mainnet.");
  }
}

const now = () => Math.floor(Date.now() / 1000);

export async function compareSwapQuotes(session: Session, input: SwapInput) {
  const snapshot = { ...input };
  const { chainId } = snapshot;
  ensureOnline(session, chainId);
  const { name, routers } = swapMarket(chainId, snapshot.protocol);
  // Validate every candidate before sending even the first call.
  const paths = swapCandidates(snapshot);
  const queries = paths.map((trade) => ({ trade, query: buildSwapQuery(trade) }));
  const startedAt = now();
  const results = await Promise.allSettled(
    queries.flatMap(({ trade, query }) =>
      routers.map(async (router) => {
        const amounts = await session.rpc.readContract(
          query.quoter ?? router.address,
          query.data,
          query.signature,
        );
        if (query.quoter) {
          if (!Array.isArray(amounts) || amounts.length !== 4) throw new Error("Invalid V3 quote.");
          const [output, sqrtPrice, ticks, gas] = amounts;
          if (
            !isSwapAmount(query.receive, output) ||
            typeof sqrtPrice !== "bigint" ||
            sqrtPrice <= 0n ||
            sqrtPrice >= 1n << 160n ||
            !Number.isInteger(ticks) ||
            ticks < 0 ||
            ticks > 0xffffffff ||
            typeof gas !== "bigint" ||
            gas <= 0n ||
            gas > maxUint256
          ) {
            throw new Error("Invalid V3 quote.");
          }
          return buildSwapQuote(trade, router.name, output, startedAt);
        }
        if (
          !Array.isArray(amounts) ||
          amounts.length !== query.path.length ||
          amounts[0] !== query.amountIn ||
          (query.via && !isSwapAmount(query.via, amounts[1])) ||
          !isSwapAmount(query.receive, amounts[amounts.length - 1])
        ) {
          throw new Error("Unexpected quote response.");
        }
        return buildSwapQuote(trade, router.name, amounts[amounts.length - 1], startedAt);
      }),
    ),
  );
  ensureOnline(session, chainId);
  const quotes = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (!quotes.length) {
    throw new Error("No valid quotes. Check the " + name + " RPC, network and pool liquidity.");
  }
  checkSwapTime(quotes[0], now());
  return quotes.sort((a, b) => (a.amountOut > b.amountOut ? -1 : a.amountOut < b.amountOut ? 1 : 0));
}

export async function readSwapAllowance(session: Session, quote: SwapQuote, owner: string) {
  ensureOnline(session, quote.chainId);
  checkSwapTime(quote, now());
  if (!quote.approval) throw new Error("Native ETH needs no approval.");
  const query = buildApprovalQuery({
    kind: "allowance",
    contract: quote.pay.pathToken,
    owner,
    spender: quote.router.address,
  });
  const value = await session.rpc.readContract(query.to, query.data, query.signature);
  ensureOnline(session, quote.chainId);
  checkSwapTime(quote, now());
  if (typeof value !== "bigint" || value < 0n || value > maxUint256) {
    throw new Error("Unexpected allowance response.");
  }
  return value;
}
