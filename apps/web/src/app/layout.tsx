import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { Providers } from "@/components/providers";

export const viewport: Viewport = { themeColor: "#090c12", colorScheme: "dark" };

export const metadata: Metadata = {
  metadataBase: new URL("https://txcanvas.com"),
  manifest: "/manifest.webmanifest",
  applicationName: "TxCanvas",
  appleWebApp: { capable: true, title: "TxCanvas", statusBarStyle: "black" },
  icons: { apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" } },
  formatDetection: { telephone: false },
  title: "TxCanvas — EVM Transaction Workbench",
  description:
    "Build transfers, swaps, bridges and contract calls across EVM networks. Review and export unsigned transactions.",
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
