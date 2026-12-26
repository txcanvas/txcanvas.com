"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, createConfig, createStorage, http, injected, noopStorage } from "wagmi";
import { mainnet, sepolia } from "viem/chains";
import { rpcUrls } from "@/lib/ethereum";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  const [config] = useState(() =>
    createConfig({
      chains: [sepolia, mainnet],
      connectors: [injected()],
      transports: { [sepolia.id]: http(rpcUrls[sepolia.id]), [mainnet.id]: http(rpcUrls[mainnet.id]) },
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
