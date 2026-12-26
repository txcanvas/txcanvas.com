import { rpcDefaults, type DraftChainId } from "@txcanvas/core";

export const networks = {
  11155111: { short: "Sepolia", name: "Ethereum Sepolia", compact: "Sepolia" },
  1: { short: "Mainnet", name: "Ethereum Mainnet", compact: "Mainnet" },
  10: { short: "OP Mainnet", name: "OP Mainnet", compact: "OP" },
  8453: { short: "Base", name: "Base", compact: "Base" },
  42161: { short: "Arbitrum One", name: "Arbitrum One", compact: "Arb" },
  11155420: { short: "OP Sepolia", name: "OP Sepolia", compact: "OP Sep." },
  84532: { short: "Base Sepolia", name: "Base Sepolia", compact: "Base Sep." },
  421614: { short: "Arbitrum Sepolia", name: "Arbitrum Sepolia", compact: "Arb Sep." },
  130: { short: "Unichain", name: "Unichain", compact: "Unichain" },
  7777777: { short: "Zora", name: "Zora", compact: "Zora" },
  1301: { short: "Unichain Sepolia", name: "Unichain Sepolia", compact: "Uni Sep." },
  999999999: { short: "Zora Sepolia", name: "Zora Sepolia", compact: "Zora Sep." },
  480: { short: "World Chain", name: "World Chain", compact: "World" },
  34443: { short: "Mode Mainnet", name: "Mode Mainnet", compact: "Mode" },
  4801: { short: "World Chain Sepolia", name: "World Chain Sepolia", compact: "World Sep." },
  919: { short: "Mode Sepolia", name: "Mode Sepolia", compact: "Mode Sep." },
  57073: { short: "Ink", name: "Ink", compact: "Ink" },
  59144: { short: "Linea", name: "Linea", compact: "Linea" },
  763373: { short: "Ink Sepolia", name: "Ink Sepolia", compact: "Ink Sep." },
  59141: { short: "Linea Sepolia", name: "Linea Sepolia", compact: "Linea Sep." },
  1868: { short: "Soneium", name: "Soneium", compact: "Soneium" },
  4326: { short: "MegaETH", name: "MegaETH", compact: "MegaETH" },
  1946: { short: "Soneium Minato", name: "Soneium Minato", compact: "Minato" },
  6343: { short: "MegaETH Testnet", name: "MegaETH Testnet", compact: "Mega Test" },
  2818: { short: "Morph", name: "Morph", compact: "Morph" },
  1750: { short: "Metal L2", name: "Metal L2", compact: "Metal" },
  747474: { short: "Katana", name: "Katana", compact: "Katana" },
  1740: { short: "Metal L2 Testnet", name: "Metal L2 Testnet", compact: "Metal Test" },
  737373: { short: "Katana Bokuto", name: "Katana Bokuto", compact: "Bokuto" },
  167000: { short: "Taiko Mainnet", name: "Taiko Mainnet", compact: "Taiko" },
  324: { short: "ZKsync Era", name: "ZKsync Era", compact: "ZKsync" },
  5371: { short: "Settlus", name: "Settlus", compact: "Settlus" },
  167013: { short: "Taiko Hoodi", name: "Taiko Hoodi", compact: "Taiko T" },
  312: { short: "ZKsync Era Testnet", name: "ZKsync Era Testnet", compact: "ZKsync T" },
  5373: { short: "Settlus Sepolia", name: "Settlus Sepolia", compact: "Settlus T" },
  1890: { short: "LightLink Phoenix", name: "LightLink Phoenix", compact: "LightLink" },
  1891: { short: "LightLink Pegasus", name: "LightLink Pegasus", compact: "Pegasus" },
  81224: { short: "Codex", name: "Codex", compact: "Codex" },
  812242: { short: "Codex Testnet", name: "Codex Testnet", compact: "Codex T" },
  288: { short: "Boba Network", name: "Boba Network", compact: "Boba" },
  28882: { short: "Boba Sepolia", name: "Boba Sepolia", compact: "Boba S" },
  3343: { short: "Edge", name: "Edge", compact: "Edge" },
  33431: { short: "Edge Testnet", name: "Edge Testnet", compact: "Edge T" },
  43111: { short: "Hemi", name: "Hemi", compact: "Hemi" },
  743111: { short: "Hemi Sepolia", name: "Hemi Sepolia", compact: "Hemi T" },
  360: { short: "Shape", name: "Shape", compact: "Shape" },
  4663: { short: "Robinhood Chain", name: "Robinhood Chain", compact: "Robinhood" },
  2910: { short: "Morph Hoodi", name: "Morph Hoodi", compact: "Morph Test" },
  11011: { short: "Shape Sepolia", name: "Shape Sepolia", compact: "Shape Sep." },
  46630: { short: "Robinhood Chain Testnet", name: "Robinhood Chain Testnet", compact: "RH Test" },
} satisfies Record<DraftChainId, { short: string; name: string; compact: string }>;

export function networkSlug(chainId: DraftChainId) {
  return networks[chainId].short.toLowerCase().replaceAll(" ", "-");
}

export const rpcUrls = {
  11155111: process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || rpcDefaults[11155111],
  1: process.env.NEXT_PUBLIC_MAINNET_RPC_URL || rpcDefaults[1],
  10: process.env.NEXT_PUBLIC_OP_RPC_URL || rpcDefaults[10],
  8453: process.env.NEXT_PUBLIC_BASE_RPC_URL || rpcDefaults[8453],
  42161: process.env.NEXT_PUBLIC_ARBITRUM_RPC_URL || rpcDefaults[42161],
  11155420: process.env.NEXT_PUBLIC_OP_SEPOLIA_RPC_URL || rpcDefaults[11155420],
  84532: process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || rpcDefaults[84532],
  421614: process.env.NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL || rpcDefaults[421614],
  130: process.env.NEXT_PUBLIC_UNICHAIN_RPC_URL || rpcDefaults[130],
  7777777: process.env.NEXT_PUBLIC_ZORA_RPC_URL || rpcDefaults[7777777],
  1301: process.env.NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC_URL || rpcDefaults[1301],
  999999999: process.env.NEXT_PUBLIC_ZORA_SEPOLIA_RPC_URL || rpcDefaults[999999999],
  480: process.env.NEXT_PUBLIC_WORLDCHAIN_RPC_URL || rpcDefaults[480],
  34443: process.env.NEXT_PUBLIC_MODE_RPC_URL || rpcDefaults[34443],
  4801: process.env.NEXT_PUBLIC_WORLDCHAIN_SEPOLIA_RPC_URL || rpcDefaults[4801],
  919: process.env.NEXT_PUBLIC_MODE_SEPOLIA_RPC_URL || rpcDefaults[919],
  57073: process.env.NEXT_PUBLIC_INK_RPC_URL || rpcDefaults[57073],
  59144: process.env.NEXT_PUBLIC_LINEA_RPC_URL || rpcDefaults[59144],
  763373: process.env.NEXT_PUBLIC_INK_SEPOLIA_RPC_URL || rpcDefaults[763373],
  59141: process.env.NEXT_PUBLIC_LINEA_SEPOLIA_RPC_URL || rpcDefaults[59141],
  1868: process.env.NEXT_PUBLIC_SONEIUM_RPC_URL || rpcDefaults[1868],
  4326: process.env.NEXT_PUBLIC_MEGAETH_RPC_URL || rpcDefaults[4326],
  1946: process.env.NEXT_PUBLIC_SONEIUM_MINATO_RPC_URL || rpcDefaults[1946],
  6343: process.env.NEXT_PUBLIC_MEGAETH_TESTNET_RPC_URL || rpcDefaults[6343],
  2818: process.env.NEXT_PUBLIC_MORPH_RPC_URL || rpcDefaults[2818],
  1750: process.env.NEXT_PUBLIC_METAL_RPC_URL || rpcDefaults[1750],
  747474: process.env.NEXT_PUBLIC_KATANA_RPC_URL || rpcDefaults[747474],
  1740: process.env.NEXT_PUBLIC_METAL_TESTNET_RPC_URL || rpcDefaults[1740],
  737373: process.env.NEXT_PUBLIC_KATANA_BOKUTO_RPC_URL || rpcDefaults[737373],
  167000: process.env.NEXT_PUBLIC_TAIKO_RPC_URL || rpcDefaults[167000],
  324: process.env.NEXT_PUBLIC_ZKSYNC_RPC_URL || rpcDefaults[324],
  5371: process.env.NEXT_PUBLIC_SETTLUS_RPC_URL || rpcDefaults[5371],
  167013: process.env.NEXT_PUBLIC_TAIKO_HOODI_RPC_URL || rpcDefaults[167013],
  312: process.env.NEXT_PUBLIC_ZKSYNC_TESTNET_RPC_URL || rpcDefaults[312],
  5373: process.env.NEXT_PUBLIC_SETTLUS_SEPOLIA_RPC_URL || rpcDefaults[5373],
  1890: process.env.NEXT_PUBLIC_LIGHTLINK_RPC_URL || rpcDefaults[1890],
  1891: process.env.NEXT_PUBLIC_LIGHTLINK_PEGASUS_RPC_URL || rpcDefaults[1891],
  81224: process.env.NEXT_PUBLIC_CODEX_RPC_URL || rpcDefaults[81224],
  812242: process.env.NEXT_PUBLIC_CODEX_TESTNET_RPC_URL || rpcDefaults[812242],
  288: process.env.NEXT_PUBLIC_BOBA_RPC_URL || rpcDefaults[288],
  28882: process.env.NEXT_PUBLIC_BOBA_SEPOLIA_RPC_URL || rpcDefaults[28882],
  3343: process.env.NEXT_PUBLIC_EDGE_RPC_URL || rpcDefaults[3343],
  33431: process.env.NEXT_PUBLIC_EDGE_TESTNET_RPC_URL || rpcDefaults[33431],
  43111: process.env.NEXT_PUBLIC_HEMI_RPC_URL || rpcDefaults[43111],
  743111: process.env.NEXT_PUBLIC_HEMI_SEPOLIA_RPC_URL || rpcDefaults[743111],
  360: process.env.NEXT_PUBLIC_SHAPE_RPC_URL || rpcDefaults[360],
  4663: process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || rpcDefaults[4663],
  2910: process.env.NEXT_PUBLIC_MORPH_HOODI_RPC_URL || rpcDefaults[2910],
  11011: process.env.NEXT_PUBLIC_SHAPE_SEPOLIA_RPC_URL || rpcDefaults[11011],
  46630: process.env.NEXT_PUBLIC_ROBINHOOD_TESTNET_RPC_URL || rpcDefaults[46630],
} satisfies Record<DraftChainId, string>;

export function shorten(value: string) {
  return value.length > 18 ? value.slice(0, 8) + "…" + value.slice(-6) : value;
}

export function pretty(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

export function message(error: unknown) {
  if (error instanceof Error) return error.message.split("\n")[0].slice(0, 200);
  return "Something went wrong. Check your inputs and retry.";
}

export type RecordResult = (title: string, output: string) => void;
