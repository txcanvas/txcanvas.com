import { createContext, useContext } from "react";
import { mainnet } from "viem/chains";
import type { DraftChainId } from "@txcanvas/core";
import { createReadClient, createSubmissionClient } from "@txcanvas/sdk";
import { networks, rpcUrls } from "./ethereum";

export function createSession(chainId: DraftChainId, mainnetOnline = false) {
  const offline = chainId === mainnet.id && !mainnetOnline;
  const controller = new AbortController();
  if (offline) controller.abort();
  const endpoint = rpcUrls[chainId];
  return {
    chainId,
    offline,
    name: networks[chainId].short,
    endpoint,
    signal: controller.signal,
    close: () => controller.abort(),
    rpc: createReadClient(chainId, endpoint, controller.signal),
    submission: offline ? undefined : createSubmissionClient(chainId, endpoint, controller.signal),
  };
}

export const NetworkContext = createContext<ReturnType<typeof createSession> | null>(null);

export function useNetwork() {
  const session = useContext(NetworkContext);
  if (!session) throw new Error("Missing network context.");
  return session;
}
