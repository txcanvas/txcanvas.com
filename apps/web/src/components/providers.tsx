"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, createConfig, createStorage, http, injected, noopStorage } from "wagmi";
import { supportedChains } from "@txcanvas/core";
import { rpcUrls } from "@/lib/ethereum";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  const [config] = useState(() =>
    createConfig({
      chains: supportedChains,
      connectors: [injected()],
      transports: Object.fromEntries(supportedChains.map(({ id }) => [id, http(rpcUrls[id])])),
      ssr: true,
      // SSR hydration expects a store. Keep it ephemeral, including account state.
      storage: typeof window === "undefined" ? null : createStorage({ storage: noopStorage }),
    }),
  );

  return (
    <WagmiProvider config={config} reconnectOnMount={false}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
