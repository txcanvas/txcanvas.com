import type { Metadata } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  metadataBase: new URL("https://txcanvas.com"),
  title: "TxCanvas — Ethereum Transaction Workbench",
  description:
    "Build Ethereum transfers, encode contract calls, simulate asset changes and compare unsigned files. Review signing and broadcast separately.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "TxCanvas",
    title: "TxCanvas — Ethereum Transaction Workbench",
    description:
      "Prepare, simulate and review Ethereum transactions in your browser. Export unsigned files for offline signing.",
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
