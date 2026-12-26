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
      transports: {
        11155111: http(rpcUrls[11155111]),
        1: http(rpcUrls[1]),
        10: http(rpcUrls[10]),
        8453: http(rpcUrls[8453]),
        42161: http(rpcUrls[42161]),
        11155420: http(rpcUrls[11155420]),
        84532: http(rpcUrls[84532]),
        421614: http(rpcUrls[421614]),
        130: http(rpcUrls[130]),
        7777777: http(rpcUrls[7777777]),
        1301: http(rpcUrls[1301]),
        999999999: http(rpcUrls[999999999]),
        480: http(rpcUrls[480]),
        34443: http(rpcUrls[34443]),
        4801: http(rpcUrls[4801]),
        919: http(rpcUrls[919]),
        57073: http(rpcUrls[57073]),
        59144: http(rpcUrls[59144]),
        763373: http(rpcUrls[763373]),
        59141: http(rpcUrls[59141]),
        1868: http(rpcUrls[1868]),
        4326: http(rpcUrls[4326]),
        1946: http(rpcUrls[1946]),
        6343: http(rpcUrls[6343]),
        2818: http(rpcUrls[2818]),
        1750: http(rpcUrls[1750]),
        747474: http(rpcUrls[747474]),
        1740: http(rpcUrls[1740]),
        737373: http(rpcUrls[737373]),
        167000: http(rpcUrls[167000]),
        324: http(rpcUrls[324]),
        5371: http(rpcUrls[5371]),
        167013: http(rpcUrls[167013]),
        312: http(rpcUrls[312]),
        5373: http(rpcUrls[5373]),
        1890: http(rpcUrls[1890]),
        1891: http(rpcUrls[1891]),
        81224: http(rpcUrls[81224]),
        812242: http(rpcUrls[812242]),
        288: http(rpcUrls[288]),
        28882: http(rpcUrls[28882]),
        3343: http(rpcUrls[3343]),
        33431: http(rpcUrls[33431]),
        43111: http(rpcUrls[43111]),
        743111: http(rpcUrls[743111]),
        360: http(rpcUrls[360]),
        4663: http(rpcUrls[4663]),
        2910: http(rpcUrls[2910]),
        11011: http(rpcUrls[11011]),
        46630: http(rpcUrls[46630]),
      },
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
