import type { Metadata } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  metadataBase: new URL("https://txcanvas.com"),
  manifest: "/manifest.webmanifest",
  title: "TxCanvas — EVM Transaction Workbench",
  description:
    "Build transfers, swaps, bridges and contract calls on Ethereum and nineteen L2 networks. Review and export unsigned EVM transactions.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "TxCanvas",
    title: "TxCanvas — EVM Transaction Workbench",
    description:
      "Prepare, simulate and review EVM transactions in your browser. Export unsigned files for offline signing.",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
