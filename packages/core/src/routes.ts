import { getAddress, parseUnits, type Address } from "viem";
import { buildAssetCall } from "./assets";
import { bridgeTokenPairs, ethereumTokens } from "./bridge-deployments";
import { encodeCall } from "./calldata";
import { buildTransfer, parseAddress, type DraftChainId, type Transaction } from "./transaction";
import { V3_FEES, v3Deployment, v3Query, v3Swap, type V3Fee } from "./v3";
export { V3_FEES, v3Deployment, type V3Fee } from "./v3";
export * from "./bridge";

// Only verified deployments are accepted. See docs/routes.md for the per-chain sources.
export const SWAP_ROUTERS = [
  { name: "Uniswap V2", address: getAddress("0x7a250d5630b4cf539739df2c5dacb4c659f2488d") },
  { name: "SushiSwap V2", address: getAddress("0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f") },
] as const;

const decimals = {
  ETH: 18,
  USDC: 6,
  LINK: 18,
  WBTC: 8,
  cbBTC: 8,
  EURC: 6,
  USDT: 6,
  DAI: 18,
  OP: 18,
  ARB: 18,
  UNI: 18,
  AAVE: 18,
  wstETH: 18,
  USDT0: 6,
  USDzC: 6,
  WETH: 18,
  WLD: 18,
  MODE: 18,
  cbETH: 18,
  rETH: 18,
  AERO: 18,
  ENJOY: 18,
  GHO: 18,
  IMAGINE: 18,
  LINEA: 18,
  LUSD: 18,
  PYUSD: 6,
  SNX: 18,
  "USDC.e": 6,
  USDS: 18,
  USDbC: 6,
  ZORA: 18,
  ezETH: 18,
  sUSD: 18,
  tBTC: 18,
  weETH: 18,
  wrsETH: 18,
  ASTR: 18,
  CRV: 18,
  LBTC: 8,
  MEGA: 18,
  RPL: 18,
  USDe: 18,
  USDm: 18,
  mUSD: 6,
  osETH: 18,
  pufETH: 18,
  rsETH: 18,
  sUSDe: 18,
  BAL: 18,
  LDO: 18,
  ENS: 18,
  SUSHI: 18,
  YFI: 18,
  PENDLE: 18,
  crvUSD: 18,
  sDAI: 18,
  PEPE: 18,
  GRT: 18,
  EL: 18,
  SUPER: 18,
  TRALA: 18,
  ETHx: 18,
  eBTC: 8,
  RLUSD: 18,
  USDtb: 18,
  FBTC: 8,
  syrupUSDT: 6,
  USDG: 6,
  cirBTC: 8,
  USAT: 6,
  syrupUSDC: 6,
  "USDT.e": 6,
  vbUSDC: 6,
  vbUSDT: 6,
  vbWBTC: 8,
  vbUSDS: 18,
  AUSD: 6,
  KAT: 18,
  POL: 18,
} as const;

// Keep the swap list explicit even when a new Standard Bridge asset is registered.
const sharedSymbols = [
  "1INCH",
  "ABT",
  "ACX",
  "ADX",
  "AJNA",
  "ALI",
  "ALT",
  "AMKT",
  "ARPA",
  "ATH",
  "BANK",
  "BICO",
  "BOBA",
  "BOSON",
  "BTRST",
  "CTRAVL",
  "CTSI",
  "CTX",
  "DF",
  "DIMO",
  "DOLA",
  "FARM",
  "FIS",
  "FLAY",
  "FOAM",
  "FORT",
  "FORTH",
  "FOX",
  "FXN",
  "GFI",
  "GHST",
  "GIV",
  "GRG",
  "GTC",
  "HAUS",
  "IOTX",
  "IPOR",
  "KNC",
  "KRL",
  "LCX",
  "LQTY",
  "LRC",
  "MASK",
  "MASQ",
  "MET",
  "MLN",
  "MORPHO",
  "MTL",
  "NCT",
  "OGN",
  "OLAS",
  "PERP",
  "POLS",
  "POOL",
  "PREMIA",
  "PRO",
  "PSTAKE",
  "QUICK",
  "RAI",
  "RSR",
  "RSS3",
  "SIPHER",
  "SMT",
  "SNT",
  "SUDO",
  "SUKU",
  "Silo",
  "T",
  "THALES",
  "TRAC",
  "TRB",
  "UDT",
  "UMA",
  "VITA",
  "WAMPL",
  "WCT",
  "WOO",
  "XYO",
  "YGG",
  "ZRX",
  "ZUN",
] as const satisfies readonly (keyof typeof ethereumTokens)[];
type SharedSymbol = (typeof sharedSymbols)[number];
export type SwapSymbol = keyof typeof decimals | SharedSymbol;
export type SwapRouter = (typeof SWAP_ROUTERS)[number]["name"] | "BulbaSwap V2" | "Velodrome" | "Uniswap V3";
export type SwapProtocol = "v2" | "v3" | "velodrome";
type Token = { symbol: SwapSymbol; decimals: number; pathToken: Address };
type Market = {
  name: string;
  defaultReceive?: SwapSymbol;
  routers: readonly { name: SwapRouter; address: Address }[];
  tokens: readonly Token[];
};

const sharedAssets = Object.fromEntries(
  sharedSymbols.map((symbol) => {
    const { l1, decimals } = ethereumTokens[symbol];
    return [symbol, { symbol, decimals, pathToken: l1 }];
  }),
) as Record<SharedSymbol, Token>;

function isShared(symbol: SwapSymbol): symbol is SharedSymbol {
  return Object.hasOwn(sharedAssets, symbol);
}

// ETH is native at the endpoints. In a V2 path its address always refers to WETH.
function token(symbol: SwapSymbol, address: Address): Token {
  const precision = isShared(symbol) ? sharedAssets[symbol].decimals : decimals[symbol];
  return { symbol, decimals: precision, pathToken: getAddress(address) };
}

// Share pinned Standard Bridge deployments for the explicitly listed L2 tokens.
function bridgedTokens(chainId: DraftChainId, ...symbols: (keyof typeof SWAP_TOKENS)[]): Token[] {
  const pairs = bridgeTokenPairs(chainId);
  return symbols.map((symbol) => {
    const pair = pairs.find((p) => p.symbol === symbol);
    if (
      !pair ||
      pair.decimals !== SWAP_TOKENS[symbol].decimals ||
      pair.l1 !== SWAP_TOKENS[symbol].pathToken
    ) {
      throw new Error("Invalid bridged asset " + symbol);
    }
    return token(symbol, pair.l2);
  });
}

const cbBTC = token("cbBTC", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf");
const opWeth = token("ETH", "0x4200000000000000000000000000000000000006");
const leafRouter = {
  name: "Velodrome",
  address: getAddress("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45"),
} as const;
const baseAndArbitrumRouter = getAddress("0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24");

// Retain the Ethereum-only constants for existing callers.
export const SWAP_TOKENS = {
  ETH: token("ETH", "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"),
  USDC: token("USDC", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"),
  LINK: token("LINK", "0x514910771af9ca656af840dff83e8264ecf986ca"),
  WBTC: token("WBTC", "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599"),
  cbBTC,
  EURC: token("EURC", "0x1abaea1f7c830bd89acc67ec4af516284b1bc33c"),
  USDT: token("USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7"),
  DAI: token("DAI", "0x6b175474e89094c44da98b954eedeac495271d0f"),
  UNI: token("UNI", "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984"),
  AAVE: token("AAVE", "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9"),
  wstETH: token("wstETH", "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0"),
  cbETH: token("cbETH", "0xbe9895146f7af43049ca1c1ae358b0541ea49704"),
  rETH: token("rETH", "0xae78736cd615f374d3085123a210448e74fc6393"),
  GHO: token("GHO", "0x40d16fc0246ad3160ccc09b8d0d3a2cd28ae6c2f"),
  PYUSD: token("PYUSD", "0x6c3ea9036406852006290770bedfcaba0e23a0e8"),
  weETH: token("weETH", "0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee"),
  LUSD: token("LUSD", "0x5f98805a4e8be255a32880fdec7f6728c6568ba0"),
  USDS: token("USDS", "0xdc035d45d973e3ec169d2276ddab16f1e407384f"),
  RPL: token("RPL", "0xd33526068d116ce69f19a9ee46f0bd304f21a51f"),
  osETH: token("osETH", "0xf1c9acdc66974dfb6decb12aa385b9cd01190e38"),
  USDe: token("USDe", "0x4c9edd5852cd905f086c759e8383e09bff1e68b3"),
  CRV: token("CRV", "0xd533a949740bb3306d119cc777fa900ba034cd52"),
  rsETH: token("rsETH", "0xa1290d69c65a6fe4df752f95823fae25cb99e5a7"),
  LBTC: token("LBTC", "0x8236a87084f8b84306f72007f36f2618a5634494"),
  ezETH: token("ezETH", "0xbf5495efe5db9ce00f80364c8b423567e58d2110"),
  pufETH: token("pufETH", "0xd9a442856c234a39a81a089c06451ebaa4306a72"),
  sUSDe: token("sUSDe", "0x9d39a5de30e57443bff2a8307a4256c8797a3497"),
  tBTC: token("tBTC", "0x18084fba666a33d37592fa2633fd49a74dd93a88"),
  mUSD: token("mUSD", "0xaca92e438df0b2401ff60da7e4337b687a2435da"),
  BAL: token("BAL", "0xba100000625a3754423978a60c9317c58a424e3d"),
  LDO: token("LDO", "0x5a98fcbea516cf06857215779fd812ca3bef1b32"),
  ENS: token("ENS", "0xc18360217d8f7ab5e7c516566761ea12ce7f9d72"),
  SUSHI: token("SUSHI", "0x6b3595068778dd592e39a122f4f5a5cf09c90fe2"),
  YFI: token("YFI", "0x0bc529c00c6401aef6d220be8c6ea1667f6ad93e"),
  PENDLE: token("PENDLE", "0x808507121b80c02388fad14726482e061b8da827"),
  crvUSD: token("crvUSD", "0xf939e0a03fb07f59a73314e73794be0e57ac1b4e"),
  sDAI: token("sDAI", "0x83f20f44975d03b1b09e64809b757c47f942beea"),
  PEPE: token("PEPE", "0x6982508145454ce325ddbe47a25d4ec3d2311933"),
  GRT: token("GRT", "0xc944e90c64b2c07662a292be6244bdf05cda44a7"),
  EL: token("EL", "0x2781246fe707bb15cee3e5ea354e2154a2877b16"),
  SUPER: token("SUPER", "0xe53ec727dbdeb9e2d5456c3be40cff031ab40a55"),
  TRALA: token("TRALA", "0xd5e0eda0214f1d05af466e483d9376a77a67448b"),
  SNX: token("SNX", "0xc011a73ee8576fb46f5e1c5751ca3b9fe0af2a6f"),
  WLD: token("WLD", "0x163f8c2467924be0ae7b5347228cabf260318753"),
  ETHx: token("ETHx", "0xa35b1b31ce002fbf2058d22f30f95d405200a15b"),
  eBTC: token("eBTC", "0x657e8c867d8b37dcc18fa4caead9c45eb088c642"),
  RLUSD: token("RLUSD", "0x8292bb45bf1ee4d140127049757c2e0ff06317ed"),
  USDtb: token("USDtb", "0xc139190f447e929f090edeb554d95abb8b18ac1c"),
  FBTC: token("FBTC", "0xc96de26018a54d51c097160568752c4e3bd6c364"),
  syrupUSDT: token("syrupUSDT", "0x356b8d89c1e1239cbbb9de4815c39a1474d5ba7d"),
  USDG: token("USDG", "0xe343167631d89b6ffc58b88d6b7fb0228795491d"),
  cirBTC: token("cirBTC", "0x72dfb2e44f59c5ad2bafe84314e5b99a7cd5075e"),
  USAT: token("USAT", "0x07041776f5007aca2a54844f50503a18a72a8b68"),
  ...sharedAssets,
} as const;

const markets = {
  1: { name: "Ethereum Mainnet", routers: SWAP_ROUTERS, tokens: Object.values(SWAP_TOKENS) },
  10: {
    name: "OP Mainnet",
    routers: [
      { name: "Uniswap V2", address: getAddress("0x4a7b5da61326a6379179b40d00f57e5bbdc962c2") },
      { name: "SushiSwap V2", address: getAddress("0x2abf469074dc0b54d793850807e6eb5faf2625b1") },
    ],
    tokens: [
      opWeth,
      token("USDC", "0x0b2c639c533813f4aa9d7837caf62653d097ff85"),
      token("LINK", "0x350a791bfc2c21f9ed5d10980dad2e2638ffa7f6"),
      token("WBTC", "0x68f180fcce6836688e9084f035309e29bf0a2095"),
      token("OP", "0x4200000000000000000000000000000000000042"),
      token("UNI", "0x6fd9d7ad17242c41f7131d257212c54a0e816691"),
      token("AAVE", "0x76fb31fb4af56892a25e32cfc43de717950c9278"),
      token("wstETH", "0x1f32b1c2345538c0c6f582fcb022739c4a194ebb"),
      token("DAI", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1"),
      token("USDT", "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58"),
      token("USDT0", "0x01bff41798a0bcf287b996046ca68b395dbc1071"),
      token("rETH", "0x9bcef72be871e61ed4fbbc7630889bee758eb81d"),
      token("USDC.e", "0x7f5c764cbc14f9669b88837ca1490cca17c31607"),
      token("sUSD", "0x8c6f28f2f1a3c87f0f938b96d27520d9751ec8d9"),
      token("LUSD", "0xc40f949f8a4e094d1b49a23ea9241d289b7b2819"),
      token("SNX", "0x8700daec35af8ff88c16bdf0418774cb3d7599b4"),
      token("cbETH", "0xaddb6a0412de1ba0f936dcaeb8aaa24578dcf3b2"),
      ...bridgedTokens(
        10,
        "BAL",
        "CRV",
        "LDO",
        "ENS",
        "SUSHI",
        "YFI",
        "PENDLE",
        "RPL",
        "crvUSD",
        "sDAI",
        "PEPE",
        "1INCH",
        "ACX",
        "AJNA",
        "AMKT",
        "ARPA",
        "ATH",
        "BANK",
        "BICO",
        "BOBA",
        "BOSON",
        "BTRST",
        "CTSI",
        "DF",
        "DIMO",
        "DOLA",
        "FIS",
        "FOAM",
        "FOX",
        "GIV",
        "GRG",
        "GTC",
        "HAUS",
        "KNC",
        "KRL",
        "LRC",
        "MASK",
        "MET",
        "OLAS",
        "PERP",
        "POOL",
        "PREMIA",
        "RAI",
        "SIPHER",
        "SMT",
        "SNT",
        "SUKU",
        "Silo",
        "T",
        "THALES",
        "TRB",
        "UDT",
        "UMA",
        "VITA",
        "WCT",
        "WOO",
        "XYO",
        "ZRX",
        "ZUN",
      ),
    ],
  },
  8453: {
    name: "Base",
    routers: [
      { name: "Uniswap V2", address: baseAndArbitrumRouter },
      { name: "SushiSwap V2", address: getAddress("0x6bded42c6da8fbf0d2ba55b2fa120c5e0c8d7891") },
    ],
    tokens: [
      opWeth,
      token("USDC", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"),
      token("LINK", "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196"),
      cbBTC,
      token("EURC", "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42"),
      token("UNI", "0xc3de830ea07524a0761646a6a4e4be0e114a3c83"),
      token("AAVE", "0x63706e401c06ac8513145b7687a14804d17f814b"),
      token("wstETH", "0xc1cba3fcea344f92d9239c08c0568f6f2f0ee452"),
      token("DAI", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb"),
      token("USDT", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2"),
      token("cbETH", "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22"),
      token("USDbC", "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca"),
      token("GHO", "0x6bb7a212910682dcfdbd5bcbb3e28fb4e8da10ee"),
      token("weETH", "0x04c0599ae5a44757c0af6f9ec3b93da8976c150a"),
      token("ezETH", "0x2416092f143378750bb29b79ed961ab195cceea5"),
      token("AERO", "0x940181a94a35a4569e4529a3cdfb74e38fd98631"),
      token("ZORA", "0x1111111111166b7fe7bd91427724b487980afc69"),
      token("wrsETH", "0xedfa23602d0ec14714057867a78d01e94176bea0"),
      token("LBTC", "0xecac9c5f704e954931349da37f60e39f515c11c1"),
      token("tBTC", "0x236aa50979d5f3de3bd1eeb40e81137f22ab794b"),
      token("rETH", "0xb6fe221fe9eef5aba221c348ba20a1bf5e73624c"),
      token("LUSD", "0x368181499736d0c0cc614dbb145e2ec1ac86b8c6"),
      ...bridgedTokens(
        8453,
        "BAL",
        "CRV",
        "GRT",
        "SUSHI",
        "YFI",
        "PENDLE",
        "RPL",
        "crvUSD",
        "sDAI",
        "SNX",
        "PEPE",
        "1INCH",
        "ABT",
        "ADX",
        "AJNA",
        "ALI",
        "ALT",
        "AMKT",
        "ARPA",
        "ATH",
        "BICO",
        "BOBA",
        "BOSON",
        "BTRST",
        "CTSI",
        "CTX",
        "DF",
        "DIMO",
        "DOLA",
        "FARM",
        "FLAY",
        "FOAM",
        "FORT",
        "FORTH",
        "FOX",
        "FXN",
        "GFI",
        "GHST",
        "GRG",
        "IOTX",
        "IPOR",
        "KNC",
        "KRL",
        "LCX",
        "LQTY",
        "LRC",
        "MASK",
        "MASQ",
        "MET",
        "MLN",
        "MORPHO",
        "NCT",
        "OGN",
        "OLAS",
        "PERP",
        "POLS",
        "POOL",
        "PRO",
        "PSTAKE",
        "QUICK",
        "RSR",
        "RSS3",
        "SIPHER",
        "SMT",
        "SNT",
        "SUDO",
        "Silo",
        "THALES",
        "TRAC",
        "TRB",
        "UDT",
        "VITA",
        "WAMPL",
        "XYO",
        "YGG",
        "ZRX",
        "ZUN",
      ),
      token("syrupUSDC", "0x660975730059246a68521a3e2fbd4740173100f5"),
    ],
  },
  42161: {
    name: "Arbitrum One",
    routers: [
      { name: "Uniswap V2", address: baseAndArbitrumRouter },
      { name: "SushiSwap V2", address: getAddress("0x1b02da8cb0d097eb8d57a175b88c7d8b47997506") },
    ],
    tokens: [
      token("ETH", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"),
      token("USDC", "0xaf88d065e77c8cc2239327c5edb3a432268e5831"),
      token("LINK", "0xf97f4df75117a78c1a5a0dbb814af92458539fb4"),
      token("WBTC", "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f"),
      cbBTC,
      token("ARB", "0x912ce59144191c1204e64559fe8253a0e49e6548"),
      token("UNI", "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0"),
      token("AAVE", "0xba5ddd1f9d7f570dc94a51479a000e3bce967196"),
      token("wstETH", "0x5979d7b546e38e414f7e9822514be443a4800529"),
      token("DAI", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1"),
      token("USDT0", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9"),
      token("rETH", "0xec70dcb4a1efa46b8f2d97c310c9c4790ba5ffa8"),
      token("USDC.e", "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8"),
      token("weETH", "0x35751007a407ca6feffe80b3cb397736d2cf4dbe"),
      token("GHO", "0x7dff72693f6a4149b17e7c6314655f6a9f7c8b33"),
      token("ezETH", "0x2416092f143378750bb29b79ed961ab195cceea5"),
      token("LUSD", "0x93b346b6bc2548da6a1e7d98e9a421b42541425b"),
      token("tBTC", "0x6c84a8f1c29108f47a79964b5fe888d4f4d0de40"),
      token("rsETH", "0x4186bfc76e2e237523cbc30fd220fe055156b41f"),
      token("USDG", "0x004b506865409877c9fa29bfb1eba929984b9bbc"),
    ],
  },
  130: {
    name: "Unichain",
    routers: [{ name: "Uniswap V2", address: getAddress("0x284f11109359a7e1306c3e447ef14d38400063ff") }],
    tokens: [
      opWeth,
      token("USDC", "0x078d782b760474a361dda0af3839290b0ef57ad6"),
      token("LINK", "0xef66491eab4bbb582c57b14778afd8dfb70d8a1a"),
      token("UNI", "0x8f187aa05619a017077f5308904739877ce9ea21"),
      token("AAVE", "0x02a24c380da560e4032dc6671d8164cfbeeaae1e"),
      token("wstETH", "0xc02fe7317d4eb8753a02c35fe019786854a92001"),
      token("DAI", "0x20cab320a855b39f724131c69424240519573f81"),
      token("USDT", "0x588ce4f028d8e7b53b687865d6a67b3a54c75518"),
      token("WBTC", "0x927b51f251480a681271180da4de28d44ec4afb8"),
      token("tBTC", "0xad497996dc33dc8e8e552824ccee199420bc7814"),
      token("SNX", "0x022d952abcc6c8271f26e59e37a65dc359e6bc88"),
      token("LUSD", "0xf81b7485b4cb59645f74528d702c7f8cd72577fb"),
      token("rETH", "0x94cac393f3444cef63a651ffc18497e7e8bd036a"),
      token("cbETH", "0xeb64b50fef2a363940369285f86ae9a68211db59"),
      token("ezETH", "0x2416092f143378750bb29b79ed961ab195cceea5"),
      ...bridgedTokens(
        130,
        "BAL",
        "CRV",
        "LDO",
        "ENS",
        "GRT",
        "SUSHI",
        "YFI",
        "PEPE",
        "1INCH",
        "ABT",
        "ACX",
        "ALI",
        "ALT",
        "ARPA",
        "BOBA",
        "BTRST",
        "CTSI",
        "CTX",
        "FARM",
        "FIS",
        "FORTH",
        "FOX",
        "GHST",
        "GRG",
        "GTC",
        "IOTX",
        "LCX",
        "LQTY",
        "LRC",
        "MASK",
        "MLN",
        "NCT",
        "OGN",
        "PERP",
        "PRO",
        "PSTAKE",
        "RAI",
        "RSR",
        "SNT",
        "SUKU",
        "T",
        "TRAC",
        "TRB",
        "UMA",
        "WAMPL",
        "WOO",
        "XYO",
        "YGG",
        "ZRX",
      ),
    ],
  },
  7777777: {
    name: "Zora",
    defaultReceive: "USDzC",
    routers: [{ name: "Uniswap V2", address: getAddress("0xa00f34a632630efd15223b1968358ba4845beec7") }],
    tokens: [
      opWeth,
      token("USDzC", "0xcccccccc7021b32ebb4e8c08314bd62f7c653ec4"),
      token("LINK", "0x3662b6f73c5560229d1a98af6e59e6649d568374"),
      token("ENJOY", "0xa6b280b42cb0b7c4a4f789ec6ccc3a7609a1bc39"),
      token("IMAGINE", "0x078540eecc8b6d89949c9c7d5e8e91eab64f6696"),
    ],
  },
  480: {
    name: "World Chain",
    routers: [{ name: "Uniswap V2", address: getAddress("0x541ab7c31a119441ef3575f6973277de0ef460bd") }],
    tokens: [
      opWeth,
      token("USDC", "0x79a02482a880bce3f13e09da970dc34db4cd24d1"),
      token("WLD", "0x2cfc85d8e48f8eab294be644d9e25c3030863003"),
      token("WBTC", "0x03c7054bcb39f7b2e5b2c7acb37583e32d70cfa3"),
      token("LINK", "0x915b648e994d5f31059b38223b9fbe98ae185473"),
    ],
  },
  34443: {
    name: "Mode Mainnet",
    routers: [],
    tokens: [
      opWeth,
      token("USDC", "0xd988097fb8612cc24eec14542bc03424c656005f"),
      token("MODE", "0xdfc7c877a950e49d2610114102175a06c2e3167a"),
      token("USDT", "0xf0f161fda2712db8b566946122a5af183995e2ed"),
      token("WBTC", "0xcdd475325d6f564d27247d1dddbb0dac6fa0a5cf"),
      token("UNI", "0x3e7ef8f50246f725885102e8238cbba33f276747"),
      token("DAI", "0xe7798f023fc62146e8aa1b36da45fb70855a77ea"),
      token("ezETH", "0x2416092f143378750bb29b79ed961ab195cceea5"),
      ...bridgedTokens(34443, "AAVE", "BAL", "LINK", "sDAI", "SNX", "SMT"),
    ],
  },
  57073: {
    name: "Ink",
    routers: [{ name: "Uniswap V2", address: getAddress("0xb3fb126acdd5adca2f50ac644a7a2303745f18b4") }],
    tokens: [
      opWeth,
      token("USDC", "0x2d270e6886d130d724215a266106e6832161eaed"),
      token("LINK", "0x71052bae71c25c78e37fd12e5ff1101a71d9018f"),
      token("USDC.e", "0xf1815bd50389c46847f0bda824ec8da914045d14"),
      token("USDT0", "0x0200c29006150606b650577bbe7b6248f58470c1"),
      token("rETH", "0x94cac393f3444cef63a651ffc18497e7e8bd036a"),
      token("USDG", "0xe343167631d89b6ffc58b88d6b7fb0228795491d"),
    ],
  },
  59144: {
    name: "Linea",
    routers: [
      { name: "Uniswap V2", address: getAddress("0x8702463e73f74d0b6765abceb314ef07acb92650") },
      { name: "SushiSwap V2", address: getAddress("0x2abf469074dc0b54d793850807e6eb5faf2625b1") },
    ],
    tokens: [
      token("ETH", "0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f"),
      token("USDC", "0x176211869ca2b568f2a7d4ee941e073a821ee1ff"),
      token("LINK", "0xa18152629128738a5c081eb226335fed4b9c95e9"),
      token("LINEA", "0x1789e0043623282d5dcc7f213d703c6d8bafbb04"),
      token("WBTC", "0x3aab2285ddcddad8edf438c1bab47e1a9d05a9b4"),
      token("USDT", "0xa219439258ca9da29e9cc4ce5596924745e12b93"),
      token("wstETH", "0xb5bedd42000b71fdde22d3ee8a79bd49a568fc8f"),
      token("ezETH", "0x2416092f143378750bb29b79ed961ab195cceea5"),
      token("weETH", "0x1bf74c010e6320bab11e2e5a532b5ac15e0b8aa6"),
      token("wrsETH", "0xd2671165570f41bbb3b0097893300b6eb6101e6c"),
      token("mUSD", "0xaca92e438df0b2401ff60da7e4337b687a2435da"),
    ],
  },
  1868: {
    name: "Soneium",
    defaultReceive: "USDC.e",
    routers: [{ name: "Uniswap V2", address: getAddress("0x273f68c234fa55b550b40e563c4a488e0d334320") }],
    tokens: [
      opWeth,
      token("USDC.e", "0xba9986d2381edf1da03b0b9c1f8b00dc4aacc369"),
      token("USDT", "0x3a337a6ada9d885b6ad95ec48f9b75f197b5ae35"),
      token("ASTR", "0x2cae934a1e84f693fbb78ca5ed3b0a6893259441"),
      token("LINK", "0x32d8f819c8080ae44375f8d383ffd39fc642f3ec"),
      token("wstETH", "0xaa9bd8c957d803466fa92504bdd728cc140f8941"),
      token("rETH", "0x94cac393f3444cef63a651ffc18497e7e8bd036a"),
      ...bridgedTokens(1868, "EL", "SUPER", "TRALA", "QUICK"),
    ],
  },
  4326: {
    name: "MegaETH",
    defaultReceive: "USDm",
    routers: [{ name: "Uniswap V2", address: getAddress("0xb73055db2b3a3eae87a331dd88e4a80b43602690") }],
    tokens: [
      opWeth,
      token("USDm", "0xfafddbb3fc7688494971a79cc65dca3ef82079e7"),
      token("USDT0", "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"),
      token("MEGA", "0x28b7e77f82b25b95953825f1e3ea0e36c1c29861"),
      token("LINK", "0xee85aefb15b9489563a6a29891ebe0750aa1a7ae"),
      token("WBTC", "0x32090fb1399a31cc095e6341a6353b7c09ba84fb"),
      token("LBTC", "0xecac9c5f704e954931349da37f60e39f515c11c1"),
      token("wstETH", "0x601ac63637933d88285a025c685ac4e9a92a98da"),
      token("ezETH", "0x09601a65e7de7bc8a19813d263dd9e98bfdc3c57"),
      token("rsETH", "0xc3eacf0612346366db554c991d7858716db09f58"),
      token("wrsETH", "0x4fc44be15e9b6e30c1e774e2c87a21d3e8b5403f"),
      token("pufETH", "0x37d6382b6889ccef8d6871a8b60e667115eddbcf"),
      token("USDe", "0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34"),
      token("sUSDe", "0x211cc4dd073734da055fbf44a2b4667d5e5fe5d2"),
    ],
  },
  2818: {
    name: "Morph",
    routers: [{ name: "BulbaSwap V2", address: getAddress("0x81606e6f8aad6c75c2f383ea595c2b9f8ce8ae3a") }],
    tokens: [
      token("ETH", "0x5300000000000000000000000000000000000011"),
      token("USDC", "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b"),
      token("USDT0", "0xe7cd86e13ac4309349f30b3435a9d337750fc82d"),
      token("WBTC", "0x803dce4d3f4ae2e17af6c51343040dee320c149d"),
      token("DAI", "0xef8a24599229d002b28ba2f5c0ebdd3c0effbed4"),
      token("weETH", "0x7dcc39b4d1c53cb31e1abc0e358b43987fef80f7"),
      token("USDC.e", "0xe34c91815d7fc18a9e2148bcd4241d0a5848b693"),
      token("USDT.e", "0xc7d67a9cbb121b3b0b9c053dd9f469523243379a"),
    ],
  },
  4663: {
    name: "Robinhood Chain",
    defaultReceive: "USDG",
    routers: [{ name: "Uniswap V2", address: getAddress("0x89e5db8b5aa49aa85ac63f691524311aeb649eba") }],
    tokens: [
      token("ETH", "0x0bd7d308f8e1639fab988df18a8011f41eacad73"),
      token("USDG", "0x5fc5360d0400a0fd4f2af552add042d716f1d168"),
    ],
  },
  747474: {
    name: "Katana",
    defaultReceive: "vbUSDC",
    routers: [{ name: "SushiSwap V2", address: getAddress("0x69cc349932ae18ed406eeb917d79b9b3033fb68e") }],
    tokens: [
      // Katana wraps ETH using the Vault Bridge token.
      token("ETH", "0xee7d8bcfb72bc1880d0cf19822eb0a2e6577ab62"),
      token("vbUSDC", "0x203a662b0bd271a6ed5a60edfbd04bfce608fd36"),
      token("vbUSDT", "0x2dca96907fde857dd3d816880a0df407eeb2d2f2"),
      token("vbWBTC", "0x0913da6da4b42f538b445599b46bb4622342cf52"),
      token("vbUSDS", "0x62d6a123e8d19d06d68cf0d2294f9a3a0362c6b3"),
      token("KAT", "0x7f1f4b4b29f5058fa32cc7a97141b8d7e5abdc2d"),
      token("AUSD", "0x00000000efe302beaa2b3e6e1b18d08d69a9012a"),
      token("LBTC", "0xecac9c5f704e954931349da37f60e39f515c11c1"),
      token("weETH", "0x9893989433e7a383cb313953e4c2365107dc19a7"),
      token("wstETH", "0x7fb4d0f51544f24f385a421db6e7d4fc71ad8e5c"),
      token("MORPHO", "0x1e5efca3d0db2c6d5c67a4491845c43253eb9e4e"),
      token("POL", "0xb24e3035d1fcbc0e43cf3143c3fd92e53df2009b"),
      token("SUSHI", "0x17bff452dae47e07cea877ff0e1aba17eb62b0ab"),
      token("YFI", "0x476eacd417cd65421bd34fca054377658bb5e02b"),
    ],
  },
  1750: {
    name: "Metal L2",
    defaultReceive: "USDC.e",
    routers: [],
    tokens: [
      opWeth,
      token("USDC.e", "0x51e85d70944256710cb141847f1a04f568c1db0e"),
      ...bridgedTokens(1750, "MTL", "CTRAVL"),
    ],
  },
} as const satisfies Record<number, Market>;

export function isSwapChain(chainId: number): chainId is keyof typeof markets {
  return typeof chainId === "number" && Object.hasOwn(markets, chainId);
}

export function hasV2(chainId: number) {
  return isSwapChain(chainId) && markets[chainId].routers.length > 0;
}

export function hasVelodrome(chainId: number) {
  return chainId === 34443 || chainId === 57073 || chainId === 1750;
}

type ActiveMarket = Market & {
  defaultReceive: SwapSymbol;
  protocol: SwapProtocol;
  weth: Address;
  quoter?: Address;
};

export function swapMarket(
  chainId: DraftChainId,
  protocol: SwapProtocol = chainId === 480 ? "v3" : "v2",
): ActiveMarket {
  if (!isSwapChain(chainId)) throw new Error("Choose a supported mainnet for swaps.");
  const market: Market = markets[chainId];
  const weth = market.tokens.find((asset) => asset.symbol === "ETH")!.pathToken;
  const defaultReceive = market.defaultReceive ?? "USDC";
  // Keep the default V2 key for markets with only a Velodrome leaf router.
  if (hasVelodrome(chainId) && (protocol === "velodrome" || (!hasV2(chainId) && protocol === "v2"))) {
    return { ...market, protocol: "velodrome", weth, defaultReceive, routers: [leafRouter] };
  }
  if (protocol === "v2" && market.routers.length) return { ...market, protocol, weth, defaultReceive };
  const deployment = v3Deployment(chainId);
  if (protocol !== "v3" || !deployment)
    throw new Error("Choose a supported protocol on " + market.name + ".");
  return {
    name: market.name,
    protocol,
    weth,
    defaultReceive,
    quoter: deployment.quoter,
    routers: [{ name: "Uniswap V3", address: deployment.router }],
    tokens: market.tokens.map((asset) => (asset.symbol === "ETH" ? token("WETH", weth) : asset)),
  };
}

// WETH9 credits the caller. Neither operation has a recipient, path, allowance or pool quote.
export function buildWethCall(input: { chainId: DraftChainId; action: "wrap" | "unwrap"; amount: string }) {
  const market = swapMarket(input.chainId);
  if (input.action !== "wrap" && input.action !== "unwrap") throw new Error("Choose wrap or unwrap.");
  const weth = market.weth;
  const { value: amount } = buildTransfer({ recipient: weth, amount: input.amount });
  const wrap = input.action === "wrap";
  const signature = wrap ? "deposit()" : "withdraw(uint256)";
  const data = encodeCall(signature, wrap ? "[]" : JSON.stringify([String(amount)]));
  return { amount, signature, tx: { to: weth, value: wrap ? amount : 0n, data } };
}

export type SwapInput = {
  chainId: DraftChainId;
  protocol?: SwapProtocol;
  fee?: V3Fee;
  stable?: boolean;
  pay: SwapSymbol;
  receive?: SwapSymbol;
  via?: SwapSymbol;
  amount: string;
  recipient: string;
  slippageBps: string;
  deadlineMinutes: string;
};

// Online reads can compare V3 fees or compare a direct V2 path with one intermediate token.
export function swapCandidates(input: SwapInput): SwapInput[] {
  const { protocol } = swapMarket(input.chainId, input.protocol);
  if (protocol === "v3") {
    return input.fee === undefined ? V3_FEES.map((fee) => ({ ...input, fee })) : [input];
  }
  return input.via === undefined ? [input] : [{ ...input, via: undefined }, input];
}

function integer(text: string, label: string, min: number, max: number) {
  const value = text.trim();
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(label + " must be a whole number from " + min + " to " + max + ".");
  }
  return Number(value);
}

// A V2 reserve is uint112. Ethereum UNI uses uint96 and treats its maximum as an unlimited allowance.
export function isSwapAmount(token: Token, value: unknown): value is bigint {
  const limit = token.pathToken === SWAP_TOKENS.UNI.pathToken ? (1n << 96n) - 1n : 1n << 112n;
  return typeof value === "bigint" && value > 0n && value < limit;
}

function swapUnits(raw: string, token: Token) {
  const { decimals } = token;
  const value = raw.trim();
  if (!/^\d{1,34}(\.\d+)?$/.test(value) || (value.split(".")[1]?.length ?? 0) > decimals) {
    throw new Error("Enter a positive amount with at most " + decimals + " decimal places.");
  }
  const units = parseUnits(value, decimals);
  if (!isSwapAmount(token, units)) throw new Error("Amount is outside the supported token or pool range.");
  return units;
}

export function buildSwapQuery(input: SwapInput) {
  const market = swapMarket(input.chainId, input.protocol);
  const v3 = market.protocol === "v3";
  const velo = market.protocol === "velodrome";
  if (v3 && input.via !== undefined) throw new Error("Choose a direct V3 path.");
  if (input.fee !== undefined && !v3) throw new Error("Only V3 routes accept a pool fee.");
  if (input.stable !== undefined && (!velo || typeof input.stable !== "boolean")) {
    throw new Error("Choose the pool type only on Velodrome.");
  }
  function asset(symbol: SwapSymbol) {
    const selected = market.tokens.find((item) => item.symbol === symbol);
    if (!selected) throw new Error("Choose a supported asset on " + market.name + ".");
    return selected;
  }
  const pay = asset(input.pay);
  const base = v3 ? "WETH" : "ETH";
  const fallback = input.pay === base ? market.defaultReceive : base;
  const receive = asset(input.receive === undefined ? fallback : input.receive);
  const via = input.via === undefined ? undefined : asset(input.via);
  const path = [pay.pathToken, ...(via ? [via.pathToken] : []), receive.pathToken];
  if (new Set(path).size !== path.length) throw new Error("Each token in a swap path must be different.");
  const amountIn = swapUnits(input.amount, pay);
  const recipient = parseAddress(input.recipient);
  const deployment = v3Deployment(input.chainId);
  if (
    (v3 && BigInt(recipient) <= 2n) ||
    recipient === deployment?.router ||
    recipient === deployment?.quoter ||
    (hasVelodrome(input.chainId) && recipient === leafRouter.address) ||
    market.tokens.some((item) => item.pathToken === recipient) ||
    swapMarket(input.chainId, "v2").routers.some((router) => router.address === recipient)
  ) {
    throw new Error("Enter a recipient you control. Check the token and router addresses.");
  }
  const slippageBps = integer(input.slippageBps, "Slippage", 0, 500);
  const minutes = integer(input.deadlineMinutes, "Deadline", 1, 30);
  const fee = v3 ? (input.fee === undefined ? 3000 : input.fee) : undefined;
  const stable = velo ? (input.stable ?? false) : undefined;
  // Velodrome's leaf router accepts three-field routes, unlike the OP router.
  const route = velo ? path.slice(1).map((to, index) => [path[index], to, stable]) : path;
  const pathType = velo ? "(address,address,bool)[]" : "address[]";
  const signature = "getAmountsOut(uint256," + pathType + ") view returns (uint256[])";
  const quoteCall =
    fee === undefined
      ? { signature, data: encodeCall(signature, JSON.stringify([String(amountIn), route])) }
      : v3Query(path, amountIn, fee);
  return {
    ...quoteCall,
    quoter: market.quoter,
    fee,
    stable,
    route,
    pathType,
    pay,
    receive,
    via,
    path,
    recipient,
    amountIn,
    slippageBps,
    minutes,
  };
}

export type SwapQuote = ReturnType<typeof buildSwapQuote>;

/** Times are Unix seconds. Age starts at request time, including time spent waiting for the RPC. */
export function buildSwapQuote(
  input: SwapInput,
  routerName: SwapRouter,
  output: bigint | string,
  startedAt: number,
) {
  const router = swapMarket(input.chainId, input.protocol).routers.find((item) => item.name === routerName);
  if (!router) throw new Error("Choose a supported swap router.");
  if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > Number.MAX_SAFE_INTEGER - 1800) {
    throw new Error("Invalid quote timestamp.");
  }
  const query = buildSwapQuery(input);
  const { pay, receive, via, amountIn, path, recipient, slippageBps, minutes, fee, stable } = query;
  // Local quotes use decimal amounts. A provider must supply raw bigint units.
  const amountOut = typeof output === "string" ? swapUnits(output, receive) : output;
  if (!isSwapAmount(receive, amountOut)) {
    throw new Error("Invalid output amount.");
  }
  // Round the allowed loss down to avoid weakening the requested protection by one base unit.
  const minimumOut = amountOut - (amountOut * BigInt(slippageBps)) / 10_000n;
  const deadline = startedAt + minutes * 60;
  const native = pay.symbol === "ETH";
  const method = native
    ? "swapExactETHForTokens"
    : receive.symbol === "ETH"
      ? "swapExactTokensForETH"
      : "swapExactTokensForTokens";
  const classic = method + "(uint256," + (native ? "" : "uint256,") + query.pathType + ",address,uint256)";
  const args = [String(minimumOut), query.route, recipient, deadline];
  if (!native) args.unshift(String(amountIn));
  const { signature, data } =
    fee === undefined
      ? { signature: classic, data: encodeCall(classic, JSON.stringify(args)) }
      : v3Swap(path, fee, recipient, amountIn, minimumOut, deadline);
  const tx: Transaction = { to: router.address, value: native ? amountIn : 0n, data };
  const approval = native
    ? undefined
    : buildAssetCall({
        action: "approve",
        contract: pay.pathToken,
        spender: router.address,
        amount: String(amountIn),
      }).tx;
  return {
    chainId: input.chainId,
    fee,
    stable,
    router,
    pay,
    receive,
    via,
    path,
    amountIn,
    amountOut,
    minimumOut,
    recipient,
    slippageBps,
    signature,
    tx,
    approval,
    startedAt,
    expiresAt: startedAt + 60,
    deadline,
  };
}

export function checkSwapTime(quote: SwapQuote, now: number) {
  if (
    !Number.isSafeInteger(now) ||
    now < quote.startedAt ||
    now >= quote.expiresAt ||
    now >= quote.deadline
  ) {
    throw new Error("Quote expired. Get a fresh quote before opening Builder.");
  }
}
