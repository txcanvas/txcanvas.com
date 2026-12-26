import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const output = fileURLToPath(new URL("../apps/web/out/", import.meta.url));
const files = await readdir(output, { recursive: true, withFileTypes: true });
if (!files.some((file) => file.name === "index.html")) throw new Error("Build the static site first.");

const sources = new Set();
for (const file of files) {
  if (file.isSymbolicLink() || /(?:^\.|\.map$|\.pem$|\.key$)/i.test(file.name)) {
    throw new Error("Unexpected file in the production export. Rebuild in a clean workspace.");
  }
  if (!file.name.endsWith(".html")) continue;
  // Avoid whitelisting a second Next.js bootstrap for the static error page.
  // Keep unknown paths usable without hydration or any network requests.
  if (file.name === "404.html" || file.name === "_not-found.html") {
    await writeFile(join(file.parentPath, file.name), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Page not found · TxCanvas</title>
<style>body{color-scheme:dark;background:#090c12;color:#f3f5fc;margin:0;display:grid;min-height:100vh;place-items:center;font:16px system-ui,sans-serif}main{padding:2rem}p{color:#a0a9bc}a{color:#8aa6ff}</style>
</head><body><main><p>TxCanvas · 404</p><h1>Page not found</h1><a href="/">Return to TxCanvas</a></main></body></html>\n`);
    continue;
  }
  const html = await readFile(join(file.parentPath, file.name), "utf8");
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!script[1]) continue;
    const hash = createHash("sha256").update(script[1].replace(/\r\n?/g, "\n")).digest("base64");
    sources.add("'sha256-" + hash + "'");
  }
}
if (!sources.size) throw new Error("No Next.js bootstrap scripts found.");

const rpc = [
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  process.env.NEXT_PUBLIC_MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com",
  process.env.NEXT_PUBLIC_OP_RPC_URL || "https://mainnet.optimism.io",
  process.env.NEXT_PUBLIC_BASE_RPC_URL || "https://mainnet.base.org",
  process.env.NEXT_PUBLIC_ARBITRUM_RPC_URL || "https://arb1.arbitrum.io/rpc",
  process.env.NEXT_PUBLIC_OP_SEPOLIA_RPC_URL || "https://sepolia.optimism.io",
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  process.env.NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc",
  process.env.NEXT_PUBLIC_UNICHAIN_RPC_URL || "https://mainnet.unichain.org",
  process.env.NEXT_PUBLIC_ZORA_RPC_URL || "https://rpc.zora.energy",
  process.env.NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC_URL || "https://sepolia.unichain.org",
  process.env.NEXT_PUBLIC_ZORA_SEPOLIA_RPC_URL || "https://sepolia.rpc.zora.energy",
  process.env.NEXT_PUBLIC_WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_MODE_RPC_URL || "https://mainnet.mode.network",
  process.env.NEXT_PUBLIC_WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_MODE_SEPOLIA_RPC_URL || "https://sepolia.mode.network",
  process.env.NEXT_PUBLIC_INK_RPC_URL || "https://rpc-gel.inkonchain.com",
  process.env.NEXT_PUBLIC_LINEA_RPC_URL || "https://rpc.linea.build",
  process.env.NEXT_PUBLIC_INK_SEPOLIA_RPC_URL || "https://rpc-gel-sepolia.inkonchain.com",
  process.env.NEXT_PUBLIC_LINEA_SEPOLIA_RPC_URL || "https://rpc.sepolia.linea.build",
  process.env.NEXT_PUBLIC_SONEIUM_RPC_URL || "https://rpc.soneium.org",
  process.env.NEXT_PUBLIC_MEGAETH_RPC_URL || "https://mainnet.megaeth.com/rpc",
  process.env.NEXT_PUBLIC_SONEIUM_MINATO_RPC_URL || "https://rpc.minato.soneium.org",
  process.env.NEXT_PUBLIC_MEGAETH_TESTNET_RPC_URL || "https://carrot.megaeth.com/rpc",
  process.env.NEXT_PUBLIC_MORPH_RPC_URL || "https://rpc-bgw.morph.network",
  process.env.NEXT_PUBLIC_METAL_RPC_URL || "https://rpc.metall2.com",
  process.env.NEXT_PUBLIC_KATANA_RPC_URL || "https://rpc.katana.network",
  process.env.NEXT_PUBLIC_METAL_TESTNET_RPC_URL || "https://testnet.rpc.metall2.com",
  process.env.NEXT_PUBLIC_KATANA_BOKUTO_RPC_URL || "https://rpc-bokuto.katanarpc.com",
  process.env.NEXT_PUBLIC_TAIKO_RPC_URL || "https://rpc.mainnet.taiko.xyz",
  process.env.NEXT_PUBLIC_ZKSYNC_RPC_URL || "https://mainnet.era.zksync.io",
  process.env.NEXT_PUBLIC_SETTLUS_RPC_URL || "https://settlus-mainnet.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_TAIKO_HOODI_RPC_URL || "https://rpc.hoodi.taiko.xyz",
  process.env.NEXT_PUBLIC_ZKSYNC_TESTNET_RPC_URL || "https://rpc.zksync-era-testnet.zksync.dev",
  process.env.NEXT_PUBLIC_SETTLUS_SEPOLIA_RPC_URL || "https://settlus-septestnet.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_LIGHTLINK_RPC_URL || "https://replicator.phoenix.lightlink.io/rpc/v1",
  process.env.NEXT_PUBLIC_LIGHTLINK_PEGASUS_RPC_URL || "https://replicator.pegasus.lightlink.io/rpc/v1",
  process.env.NEXT_PUBLIC_BOBA_RPC_URL || "https://mainnet.boba.network",
  process.env.NEXT_PUBLIC_BOBA_SEPOLIA_RPC_URL || "https://sepolia.boba.network",
  process.env.NEXT_PUBLIC_EDGE_RPC_URL || "https://edge-mainnet.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_EDGE_TESTNET_RPC_URL || "https://edge-testnet.g.alchemy.com/public",
  process.env.NEXT_PUBLIC_CODEX_RPC_URL || "https://rpc.codex.xyz",
  process.env.NEXT_PUBLIC_CODEX_TESTNET_RPC_URL || "https://rpc.codex-stg.xyz",
  process.env.NEXT_PUBLIC_HEMI_RPC_URL || "https://rpc.hemi.network/rpc",
  process.env.NEXT_PUBLIC_HEMI_SEPOLIA_RPC_URL || "https://testnet.rpc.hemi.network/rpc",
  process.env.NEXT_PUBLIC_SHAPE_RPC_URL || "https://mainnet.shape.network",
  process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com",
  process.env.NEXT_PUBLIC_MORPH_HOODI_RPC_URL || "https://rpc-hoodi-bgw.morph.network",
  process.env.NEXT_PUBLIC_SHAPE_SEPOLIA_RPC_URL || "https://sepolia.shape.network",
  process.env.NEXT_PUBLIC_ROBINHOOD_TESTNET_RPC_URL || "https://rpc.testnet.chain.robinhood.com",
].map((value) => {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.hostname.includes("*"))
    throw new Error(
      "Production RPC endpoints must be public HTTPS URLs without credentials or query strings.",
    );
  // Host sources inherit HTTPS on the production origin. Preserve explicit ports
  // and leave room for all script hashes within Cloudflare’s per-line limit.
  return url.host;
});
const policy = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
  "script-src 'self' " + [...sources].sort().join(" "),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  // Font requests inherit default-src. Each header line must fit under 2,000 characters.
  "connect-src 'self' iris-api.circle.com iris-api-sandbox.circle.com scan.layerzero-api.com " + [...new Set(rpc)].join(" "),
].join(";");
if (policy.length > 1950) throw new Error("Content security policy exceeds the static header line budget.");

await writeFile(
  join(output, "_headers"),
  [
    "/*",
    "  Content-Security-Policy: " + policy,
    "  X-Frame-Options: DENY",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: no-referrer",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
    "  Strict-Transport-Security: max-age=31536000",
    "  Cache-Control: public, no-cache, no-transform",
    "/_next/static/*",
    "  ! Cache-Control",
    "  Cache-Control: public, max-age=31536000, immutable, no-transform",
    "",
  ].join("\n"),
);
process.stdout.write("Prepared Cloudflare static headers for " + sources.size + " inline script hashes.\n");
