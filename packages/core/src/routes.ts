import { getAddress, parseUnits, type Address } from "viem";
import { buildAssetCall } from "./assets";
import { bridgeTokenPairs, ethereumTokens, uint96Tokens } from "./bridge-deployments";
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
  TAIKO: 18,
  ZK: 18,
  HEMI: 18,
  LL: 18,
  eUSDe: 18,
  tETH: 18,
  hemiBTC: 8,
  BGBTC: 8,
  brBTC: 8,
  satUSD: 18,
  uniBTC: 8,
  XAUt: 6,
  "BTC.b": 8,
  CUSD: 18,
  STCUSD: 18,
  USDmY: 18,
  WSOL: 9,
  wiTRY: 18,
  MegaSIR: 12,
  AGLD: 18,
  AIOZ: 18,
  ALCX: 18,
  ANKR: 18,
  APE: 18,
  API3: 18,
  AVNT: 18,
  AXL: 6,
  AXS: 18,
  BADGER: 18,
  BAND: 18,
  BAT: 18,
  BLUR: 18,
  BNT: 18,
  CAKE: 18,
  CBDOGE: 8,
  CELR: 18,
  COW: 18,
  CVC: 8,
  CVX: 18,
  CYBER: 18,
  DEGEN: 18,
  DIA: 18,
  DNT: 18,
  DPI: 18,
  DRV: 18,
  DYDX: 18,
  EIGEN: 18,
  ENA: 18,
  ETHFI: 18,
  EUL: 18,
  GLM: 18,
  GMX: 18,
  GNO: 18,
  ILV: 18,
  IMX: 18,
  INJ: 18,
  JASMY: 18,
  KAITO: 18,
  KBTC: 8,
  KHYPE: 18,
  LPT: 18,
  MAGIC: 18,
  MANA: 18,
  NMR: 18,
  ODOS: 18,
  QNT: 18,
  RARI: 18,
  REQ: 18,
  RLC: 9,
  RSC: 18,
  SAFE: 18,
  SAND: 18,
  SHIB: 18,
  SKL: 18,
  SKY: 18,
  SPELL: 18,
  SSV: 18,
  STORJ: 8,
  SYRUP: 18,
  TAO: 18,
  VIRTUAL: 18,
  WELL: 18,
  XAUT0: 6,
  ZRO: 18,
  cbADA: 6,
  cbHYPE: 18,
  cbLTC: 8,
  cbXRP: 6,
  cbZEC: 8,
} as const;

// Keep the swap list explicit even when a new Standard Bridge asset is registered.
const sharedSymbols = [
  "ATTN",
  "BKN",
  "CANA",
  "COR",
  "CRYO",
  "DRIP",
  "GENOME",
  "GGTK",
  "HEU",
  "IBEX",
  "LIF3",
  "LOCG",
  "LSK",
  "MBS",
  "NFD",
  "OCEAN",
  "RAC",
  "REKT",
  "SOFI",
  "SPC",
  "TEL",
  "TKN",
  "UOMI",
  "VEE",
  "VIDYA",
  "WAD",
  "xKTON",
  "xRING",
  "zunETH",
  "zunUSD",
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
  "0xBTC",
  "APU",
  "AZUR",
  "BOBO",
  "BRIGHT",
  "BRZ",
  "CIOTX",
  "EPOCH",
  "GYFI",
  "ICNT",
  "IPT",
  "LITKEY",
  "LPF",
  "MUGLOO",
  "DOG",
  "EVERY",
  "F",
  "FACTR",
  "FET",
  "GROW",
  "HAIR",
  "HAN",
  "JAM",
  "KIBSHI",
  "MCADE",
  "MNRY",
  "MVL",
  "NOGS",
  "NSTR",
  "OL",
  "SKAI",
  "TOWER",
  "VUSD",
  "rgUSD",
  "MVP",
  "RNBW",
  "SEAM",
  "SOSO",
  "SPOT",
  "SYND",
  "TOWNS",
  "UBI",
  "USD3",
  "ZKC",
  "aCRV",
  "bwAJNA",
  "ePendle",
  "eUSD",
  "fxUSD",
  "iFARM",
  "wPOKT",
  "COMP",
  "VSP",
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
  LL: token("LL", "0x0921799cb1d702148131024d18fcde022129dc73"),
  XAUt: token("XAUt", "0x68749665ff8d2d112fa859aa293f07a622782f38"),
  eUSDe: token("eUSDe", "0x90d2af7d622ca3141efa4d8f1f24d86e5974cc8f"),
  tETH: token("tETH", "0xd11c452fc99cf405034ee446803b6f6c1f6d5ed8"),
  "BTC.b": token("BTC.b", "0xb0f70c0bd6fd87dbeb7c10dc692a2a6106817072"),
  ...sharedAssets,
  AGLD: token("AGLD", "0x32353a6c91143bfd6c7d363b546e62a9a2489a20"),
  AIOZ: token("AIOZ", "0x626e8036deb333b408be468f951bdb42433cbf18"),
  ALCX: token("ALCX", "0xdbdb4d16eda451d0503b854cf79d55697f90c8df"),
  ANKR: token("ANKR", "0x8290333cef9e6d528dd5618fb97a76f268f3edd4"),
  APE: token("APE", "0x4d224452801aced8b2f0aebe155379bb5d594381"),
  API3: token("API3", "0x0b38210ea11411557c13457d4da7dc6ea731b88a"),
  ARB: token("ARB", "0xb50721bcf8d664c30412cfbc6cf7a15145234ad1"),
  AUSD: token("AUSD", "0x00000000efe302beaa2b3e6e1b18d08d69a9012a"),
  AXL: token("AXL", "0x467719ad09025fcc6cf6f8311755809d45a5e5f3"),
  AXS: token("AXS", "0xbb0e17ef65f82ab018d8edd776e8dd940327b28b"),
  BADGER: token("BADGER", "0x3472a5a71965499acd81997a54bba8d852c6e53d"),
  BAND: token("BAND", "0xba11d00c5f74255f56a5e366f4f77f5a186d7f55"),
  BAT: token("BAT", "0x0d8775f648430679a709e98d2b0cb6250d2887ef"),
  BLUR: token("BLUR", "0x5283d291dbcf85356a21ba090e6db59121208b44"),
  BNT: token("BNT", "0x1f573d6fb3f13d689ff844b4ce37794d79a7ff1c"),
  CAKE: token("CAKE", "0x152649ea73beab28c5b49b26eb48f7ead6d4c898"),
  CELR: token("CELR", "0x4f9254c83eb525f9fcf346490bbb3ed28a81c667"),
  COW: token("COW", "0xdef1ca1fb7fbcdc777520aa7f396b4e015f497ab"),
  CVC: token("CVC", "0x41e5560054824ea6b0732e656e3ad64e20e94e45"),
  CVX: token("CVX", "0x4e3fbd56cd56c3e72c1403e103b45db9da5b9d2b"),
  DIA: token("DIA", "0x84ca8bc7997272c7cfb4d0cd3d55cd942b3c9419"),
  DNT: token("DNT", "0x0abdace70d3790235af448c88547603b945604ea"),
  DPI: token("DPI", "0x1494ca1f11d487c2bbe4543e90080aeba4ba3c2b"),
  DRV: token("DRV", "0xb1d1eae60eea9525032a6dcb4c1ce336a1de71be"),
  DYDX: token("DYDX", "0x92d6c1e31e14520e676a687f0a93788b716beff5"),
  EIGEN: token("EIGEN", "0xec53bf9167f50cdeb3ae105f56099aaab9061f83"),
  ENA: token("ENA", "0x57e114b691db790c35207b2e685d4a43181e6061"),
  ETHFI: token("ETHFI", "0xfe0c30065b384f05761f15d0cc899d4f9f9cc0eb"),
  EUL: token("EUL", "0xd9fcd98c322942075a5c3860693e9f4f03aae07b"),
  GLM: token("GLM", "0x7dd9c5cba05e151c895fde1cf355c9a1d5da6429"),
  GNO: token("GNO", "0x6810e776880c02933d47db1b9fc05908e5386b96"),
  ILV: token("ILV", "0x767fe9edc9e0df98e07454847909b5e959d7ca0e"),
  IMX: token("IMX", "0xf57e7e7c23978c3caec3c3548e3d615c346e79ff"),
  INJ: token("INJ", "0xe28b3b32b6c345a34ff64674606124dd5aceca30"),
  JASMY: token("JASMY", "0x7420b4b9a0110cdc71fb720908340c03f9bc03ec"),
  KBTC: token("KBTC", "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98"),
  LPT: token("LPT", "0x58b6a8a3302369daec383334672404ee733ab239"),
  MANA: token("MANA", "0x0f5d2fb29fb7d3cfee444a200298f468908cc942"),
  NMR: token("NMR", "0x1776e1f26f98b1a5df9cd347953a26dd3cb46671"),
  POL: token("POL", "0x455e53cbb86018ac2b8092fdcd39d8444affc3f6"),
  QNT: token("QNT", "0x4a220e6096b25eadb88358cb44068a3248254675"),
  RARI: token("RARI", "0xfca59cd816ab1ead66534d82bc21e7515ce441cf"),
  REQ: token("REQ", "0x8f8221afbb33998d8584a2b05749ba73c37a938a"),
  RLC: token("RLC", "0x607f4c5bb672230e8672085532f7e901544a7375"),
  SAFE: token("SAFE", "0x5afe3855358e112b5647b952709e6165e1c1eeee"),
  SAND: token("SAND", "0x3845badade8e6dff049820680d1f14bd3903a5d0"),
  SHIB: token("SHIB", "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce"),
  SKL: token("SKL", "0x00c83aecc790e8a4453e5dd3b0b4b3680501a7a7"),
  SKY: token("SKY", "0x56072c95faa701256059aa122697b133aded9279"),
  SPELL: token("SPELL", "0x090185f2135308bad17527004364ebcc2d37e5f6"),
  SSV: token("SSV", "0x9d65ff81a3c488d585bbfb0bfe3c7707c7917f54"),
  STORJ: token("STORJ", "0xb64ef51c888972c908cfacf59b47c1afbc0ab8ac"),
  SYRUP: token("SYRUP", "0x643c4e15d7d62ad0abec4a9bd4b001aa3ef52d66"),
  VIRTUAL: token("VIRTUAL", "0x44ff8620b8ca30902395a7bd3f2407e1a091bf73"),
  ZRO: token("ZRO", "0x6985884c4392d348587b19cb9eaaf157f13271cd"),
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
        "CANA",
        "COR",
        "CRYO",
        "IBEX",
        "OCEAN",
        "SPC",
        "TKN",
        "WAD",
        "xKTON",
        "xRING",
        "zunETH",
        "zunUSD",
        "GROW",
        "HAIR",
        "HAN",
        "MUGLOO",
        "VUSD",
        "VSP",
        "0xBTC",
        "aCRV",
        "BRIGHT",
        "BRZ",
        "bwAJNA",
        "ePendle",
        "EPOCH",
        "IPT",
        "LITKEY",
        "LPF",
        "UBI",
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
      token("CYBER", "0x14778860e937f509e651192a90589de711fb88a9"),
      token("DRV", "0x33800de7e817a70a694f31476313a7c572bba100"),
      token("KBTC", "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98"),
      token("WLD", "0xdc6ff44d5d932cbd77b52e5612ba0529dc6226f1"),
      token("ZRO", "0x6985884c4392d348587b19cb9eaaf157f13271cd"),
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
      token("LL", "0x519d3443cacc61bd844546edaea48e5502021802"),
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
        "ATTN",
        "BKN",
        "CANA",
        "COR",
        "CRYO",
        "DRIP",
        "GENOME",
        "GGTK",
        "HEU",
        "LIF3",
        "LOCG",
        "LSK",
        "MBS",
        "NFD",
        "RAC",
        "REKT",
        "SOFI",
        "SPC",
        "TEL",
        "TKN",
        "UOMI",
        "VEE",
        "VIDYA",
        "WAD",
        "xKTON",
        "xRING",
        "zunETH",
        "zunUSD",
        "FET",
        "DOG",
        "EVERY",
        "F",
        "FACTR",
        "GROW",
        "HAIR",
        "HAN",
        "JAM",
        "KIBSHI",
        "MCADE",
        "MNRY",
        "MUGLOO",
        "MVL",
        "NOGS",
        "NSTR",
        "OL",
        "rgUSD",
        "SKAI",
        "TOWER",
        "VUSD",
        "COMP",
        "VSP",
        "0xBTC",
        "APU",
        "AZUR",
        "BOBO",
        "BRZ",
        "bwAJNA",
        "CIOTX",
        "EPOCH",
        "eUSD",
        "fxUSD",
        "GYFI",
        "ICNT",
        "iFARM",
        "LITKEY",
        "RNBW",
        "SEAM",
        "SOSO",
        "SPOT",
        "SYND",
        "TOWNS",
        "USD3",
        "wPOKT",
        "ZKC",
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
      token("AUSD", "0x00000000efe302beaa2b3e6e1b18d08d69a9012a"),
      token("AVNT", "0x696f9436b67233384889472cd7cd58a6fb5df4f1"),
      token("cbADA", "0xcbada732173e39521cdbe8bf59a6dc85a9fc7b8c"),
      token("CBDOGE", "0xcbd06e5a2b0c65597161de254aa074e489deb510"),
      token("cbHYPE", "0xb200000000000000000000451d033a5000cb479e"),
      token("cbLTC", "0xcb17c9db87b595717c857a08468793f5bab6445f"),
      token("cbXRP", "0xcb585250f852c6c6bf90434ab21a00f02833a4af"),
      token("cbZEC", "0xb2000000000000000000008501b13360000cb2ec"),
      token("DEGEN", "0x4ed4e862860bed51a9570b96d89af5e1b0efefed"),
      token("DRV", "0x9d0e8f5b25384c7310cb8c6ae32c8fbeb645d083"),
      token("KAITO", "0x98d0baa52b2d063e780de12f615f963fe8537553"),
      token("ODOS", "0xca73ed1815e5915489570014e024b7ebe65de679"),
      token("RSC", "0xfbb75a59193a3525a8825bebe7d4b56899e2f7e1"),
      token("SUPER", "0x391359ab0ccef572dcac78f74e47d7c06db0b982"),
      token("TAO", "0xfdca15bd55f350a36e63c47661914d80411d2c22"),
      token("VIRTUAL", "0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b"),
      token("WCT", "0xef4461891dfb3ac8572ccf7c794664a8dd927945"),
      token("WELL", "0xa88594d404727625a9437c3f886c7643872296ae"),
      token("ZRO", "0x6985884c4392d348587b19cb9eaaf157f13271cd"),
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
      token("1INCH", "0x6314c31a7a1652ce482cffe247e9cb7c3f4bb9af"),
      token("ACX", "0x53691596d1bce8cea565b84d4915e69e03d9c99d"),
      token("AGLD", "0xb7910e8b16e63efd51d5d1a093d56280012a3b9c"),
      token("AIOZ", "0xec76e8fe6e2242e6c2117caa244b9e2de1569923"),
      token("ALI", "0xef6124368c0b56556667e0de77ea008dfc0a71d1"),
      token("ANKR", "0x1bfc5d35bf0f7b9e15dc24c78b8c02dbc1e95447"),
      token("APE", "0x74885b4d524d497261259b38900f54e6dbad2210"),
      token("API3", "0xf01db12f50d0cdf5fe360ae005b9c52f92ca7811"),
      token("ATH", "0xc7def82ba77baf30bbbc9b6162dc075b49092fb4"),
      token("AUSD", "0x00000000efe302beaa2b3e6e1b18d08d69a9012a"),
      token("AXL", "0x23ee2343b892b1bb63503a4fabc840e0e2c6810f"),
      token("AXS", "0xe88998fb579266628af6a03e3821d5983e5d0089"),
      token("BADGER", "0xbfa641051ba0a0ad1b0acf549a89536a0d76472e"),
      token("BAL", "0x040d1edc9569d4bab2d15287dc5a4f10f56a56b8"),
      token("BAT", "0x3450687ef141dcd6110b77c2dc44b008616aee75"),
      token("BICO", "0xa68ec98d7ca870cf1dd0b00ebbb7c4bf60a8e74d"),
      token("BLUR", "0xef171a5ba71348eff16616fd692855c2fe606eb2"),
      token("BNT", "0x7a24159672b83ed1b89467c9d6a99556ba06d073"),
      token("CAKE", "0xcdc343ebf71e38f003ed6c80171f5b8d7cf58860"),
      token("cbETH", "0x1debd73e752beaf79865fd6446b0c970eae7732f"),
      token("CELR", "0x3a8b787f78d775aecfeea15706d4221b40f345ab"),
      token("COW", "0xcb8b5cd20bdcaea9a010ac1f8d835824f5c87a04"),
      token("CRV", "0x11cdb42b0eb46d95f990bedd4695a6e3fa034978"),
      token("CTSI", "0x319f865b287fcc10b30d8ce6144e8b6d1b476999"),
      token("CTX", "0x84f5c2cfba754e76dd5ae4fb369cfc920425e12b"),
      token("CVC", "0x9dffb23cad3322440bccff7ab1c58e781ddbf144"),
      token("CVX", "0xaafcfd42c9954c6689ef1901e03db742520829c5"),
      token("DIA", "0xca642467c6ebe58c13cb4a7091317f34e17ac05e"),
      token("DNT", "0xe3696a02b2c9557639e29d829e9c45efa49ad47a"),
      token("DPI", "0x4667cf53c4edf659e402b733bea42b18b68dd74c"),
      token("DRV", "0x77b7787a09818502305c95d68a2571f090abb135"),
      token("DYDX", "0x51863cb90ce5d6da9663106f292fa27c8cc90c5a"),
      token("EIGEN", "0x606c3e5075e5555e79aa15f1e9facb776f96c248"),
      token("ENA", "0xdf8f0c63d9335a0abd89f9f752d293a98ea977d8"),
      token("ENS", "0xfea31d704deb0975da8e77bf13e04239e70d7c28"),
      token("ETHFI", "0x07d65c18cecba423298c0aeb5d2beded4dfd5736"),
      token("EURC", "0x863708032b5c328e11abcbc0df9d79c71fc52a48"),
      token("FARM", "0x8553d254cb6934b16f87d2e486b64bbd24c83c70"),
      token("FIS", "0x849b40ab2469309117ed1038c5a99894767c7282"),
      token("FORT", "0x3a1429d50e0cbbc45c997af600541fe1cc3d2923"),
      token("FOX", "0xf929de51d91c77e42f5090069e0ad7a09e513c73"),
      token("GMX", "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a"),
      token("GNO", "0xa0b862f60edef4452f25b4160f177db44deb6cf1"),
      token("GRT", "0x9623063377ad1b27544c965ccd7342f7ea7e88c7"),
      token("GTC", "0x7f9a7db853ca816b9a138aee3380ef34c437dee0"),
      token("ILV", "0x61ca9d186f6b9a793bc08f6c79fd35f205488673"),
      token("IMX", "0x3cfd99593a7f035f717142095a3898e3fca7783e"),
      token("INJ", "0x2a2053cb633cad465b4a8975ed3d7f09df608f80"),
      token("JASMY", "0x25f05699548d3a0820b99f93c10c8bb573e27083"),
      token("KRL", "0xf75ee6d319741057a82a88eeff1dbafab7307b69"),
      token("LDO", "0x13ad51ed4f1b7e9dc168d8a00cb3f4ddd85efa60"),
      token("LPT", "0x289ba1701c2f088cf0faf8b3705246331cb8a839"),
      token("LQTY", "0xfb9e5d956d889d91a82737b9bfcdac1dce3e1449"),
      token("LRC", "0x46d0ce7de6247b0a95f67b43b589b4041bae7fbe"),
      token("MAGIC", "0x539bde0d7dbd336b79148aa742883198bbf60342"),
      token("MANA", "0x442d24578a564ef628a65e6a7e3e7be2a165e231"),
      token("MASK", "0x533a7b414cd1236815a5e09f1e97fc7d5c313739"),
      token("MLN", "0x8f5c1a99b1df736ad685006cb6adca7b7ae4b514"),
      token("MORPHO", "0xe390c0b46bd723995be02640e6f1e1c802f620ac"),
      token("NCT", "0x53236015a675fcb937485f1ae58040e4fb920d5b"),
      token("NMR", "0x597701b32553b9fa473e21362d480b3a6b569711"),
      token("OGN", "0x6feb262feb0f775b5312d2e009923f7f58ae423e"),
      token("PENDLE", "0x0c880f6761f1af8d9aa9c466984b80dab9a8c9e8"),
      token("PEPE", "0x35e6a59f786d9266c7961ea28c7b768b33959cbb"),
      token("PERP", "0x753d224bcf9aafacd81558c32341416df61d3dac"),
      token("POL", "0x044d8e7f3a17751d521efea8ccf9282268fe08cc"),
      token("POLS", "0xeeeb5eac2db7a7fc28134aa3248580d48b016b64"),
      token("PRO", "0x631a64e240180d4b604f736cb6e19c1a7ec77254"),
      token("PYUSD", "0x327006c8712fe0abdbbd55b7999db39b0967342e"),
      token("QNT", "0xc7557c73e0eca2e1bf7348bb6874aee63c7eff85"),
      token("RAI", "0xaef5bbcbfa438519a5ea80b4c7181b4e78d419f2"),
      token("RARI", "0xcf78572a8fe97b2b9a4b9709f6a7d9a863c1b8e0"),
      token("REQ", "0x1cb5bbc64e148c5b889e3c667b49edf78bb92171"),
      token("RLC", "0xe575586566b02a16338c199c23ca6d295d794e66"),
      token("RPL", "0xb766039cc6db368759c1e56b79affe831d0cc507"),
      token("RSR", "0xca5ca9083702c56b481d1eec86f1776fdbd2e594"),
      token("SAND", "0xd1318eb19dbf2647743c720ed35174efd64e3dac"),
      token("SHIB", "0x5033833c9fe8b9d3e09eed2f73d2aaf7e3872fd1"),
      token("SKL", "0x4f9b7dedd8865871df65c5d26b1c2dd537267878"),
      token("SKY", "0xd43f10ce4bc089782ff8635c17f015edbc16d71b"),
      token("SNT", "0x707f635951193ddafbb40971a0fcaab8a6415160"),
      token("SNX", "0xcba56cd8216fcbbf3fa6df6137f3147cbca37d60"),
      token("SPELL", "0x3e6648c5a70a150a88bce65f4ad4d506fe15d2af"),
      token("SSV", "0xd3c823f6af00acdffc9f2be759324328353d9127"),
      token("STORJ", "0xe6320ebf209971b4f4696f7f0954b8457aa2fcc2"),
      token("SUPER", "0x7f9cf5a2630a0d58567122217df7609c26498956"),
      token("SUSHI", "0xd4d42f0b6def4ce0383636770ef773390d85c61a"),
      token("T", "0x0945cae3ae47cb384b2d47bc448dc6a9dec21f55"),
      token("TRB", "0xd58d345fd9c82262e087d2d0607624b410d88242"),
      token("UMA", "0xd693ec944a85eeca4247ec1c3b130dca9b0c3b22"),
      token("USDS", "0x6491c05a82219b8d1479057361ff1654749b876b"),
      token("VIRTUAL", "0x022cd1aed3f5cbfd7cf4481ac32847d62da746e6"),
      token("WAMPL", "0x1c8ec4de3c2bfd3050695d89853ec6d78ae650bb"),
      token("WOO", "0xcafcd85d8ca7ad1e1c6f82f651fa15e33aefd07b"),
      token("YFI", "0x82e3a8f066a6989666b031d916c43672085b1582"),
      token("ZRO", "0x6985884c4392d348587b19cb9eaaf157f13271cd"),
      token("ZRX", "0xbd591bd4ddb64b77b5f76eab8f03d02519235ae2"),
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
        "CANA",
        "OCEAN",
        "COMP",
        "APU",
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
      token("ADX", "0x3e1c572d8b069fc2f14ac4f8bdce6e8ea299a500"),
      token("AGLD", "0x14421614587a2a3e9c3aa3131fc396af412721cf"),
      token("AIOZ", "0x5f891e74947b0fc400128e5e85333d7a6cf99b1a"),
      token("ALCX", "0xbf194c82a5bb9180f9280c1832f886a65aebdcd6"),
      token("ANKR", "0xf081fc8e0878d7ebe6ec381e5d7279d6eff97622"),
      token("APE", "0xd1b8423fde5f37464fade603f80903cb314046cf"),
      token("API3", "0xa63122b27308eed0c1d83dd355addaa7f678961b"),
      token("ARB", "0x5cc70a9df8e293affb14dfca1e7f851418a4b40d"),
      token("ATH", "0xa249732271cba6e06be4ac8b20f0d465fee183ab"),
      token("AXL", "0xbf678793522638f7439afe3b94d2d2a3a4cbf2c9"),
      token("AXS", "0xda63ada216d2079b54f2047b2fdc2576d188f927"),
      token("BADGER", "0xc2a564b44b441d03f09f5b6b2b358b4a17388406"),
      token("BAND", "0xa264f2b88c630f260abdcab577eab7266a8857d5"),
      token("BAT", "0x4e373c99199773f9d92d32b8c8bc0c81508ea589"),
      token("BICO", "0x604ff88adc02325efb7f93db3e442dc81d0588e7"),
      token("BLUR", "0x942fc6b61686e06fb411cb1bcf5d16dc2b9255ea"),
      token("BNT", "0xf2cc2d274da528ab64da86be3f8416e5472c5a62"),
      token("cbBTC", "0xb6a3e8e5715fd4c99ecedaaae121bde4ab6a1ef1"),
      token("CELR", "0x5ad5d6b1ae6761aab12066b51d21729248035703"),
      token("COW", "0xc3a97c76aa194711e05ff1d181534090b26d3996"),
      token("CVC", "0x35c458ad1e3e68d2717c8349b985384be85a01ed"),
      token("CVX", "0x1c6789f30e7e335c2eca2c75ec193adbf0087ea5"),
      token("DIA", "0x4bdc8553cf14eebcd489cd1d75b7ff463f9543c2"),
      token("DNT", "0x0eb07ce7a28ff84df132fb5ee5f56aabc1b9e545"),
      token("DPI", "0xe274f564c37ae15fd2570d544102ed4acd2f84f1"),
      token("DYDX", "0x601b11907eaa8d3785c0b10b41c3a7315faeb82c"),
      token("EIGEN", "0xc89ab9b82610bb9b748f6757b8f3ac59d016c47d"),
      token("ENA", "0x9116e70d613860d349495d9ef8e2ae1ca6cbd2dd"),
      token("ETHFI", "0xf8740269f121327d03ff77bed03a9a3258880821"),
      token("EUL", "0x6319f47719b6713b1624c1b3a8e2dbf15b5d03fe"),
      token("EURC", "0x72f34bc403a005a9be390762eaa46ed42813b0a8"),
      token("FORT", "0xb20fd6fd28e1430f98a8c1e9a83c88e5d87d94e5"),
      token("GFI", "0x0328a0255866706547b79072dee54976b157d3d0"),
      token("GLM", "0x04b747f478ae09ac797d026c8402f409e2c9f2b9"),
      token("GNO", "0xc4c6c3a3043ad5ece5c91290630a7735e125a938"),
      token("ILV", "0xa76195fa77304bba4cd8946198f5a90e42f3e51f"),
      token("IMX", "0xc4fc8cf76883094404ddb875d2af15d1f5aa8053"),
      token("INJ", "0x9361ca28625e12c7f088523b274a25059a89f9f8"),
      token("JASMY", "0x8ef0686f380dd07f3e2121831839371922720708"),
      token("KBTC", "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98"),
      token("KNC", "0xb0e4ad2dfe3754e4a2443a7a828eda5bb7cd2284"),
      token("KRL", "0x14cffad448aeb0876c56b7aa28999c9a4f002943"),
      token("LPT", "0x11c6b34cadc550b65a9666497d7fcb39f35b73e3"),
      token("MANA", "0x276361c863903751771e9daba6ddfaaf00fe358b"),
      token("NMR", "0x931e587542b8603ea3c6420dd8d3b22edbda20fc"),
      token("POL", "0xf6a49aedbd7861ded0da2be1f21c6954e5682e95"),
      token("POLS", "0x82a98121eaf30b0e135b08d4208c837cdc306503"),
      token("PYUSD", "0x0d2f98904d88909072ea6e61105cbbf78e6207c5"),
      token("QNT", "0x3a8723f2929f370c61eac583d6652e5c98c360d4"),
      token("QUICK", "0xd815958f92e6abe63437bce166e97027f8e6cac2"),
      token("RARI", "0x16f01392ed7fc6f3c345cf544cf1172103c8561c"),
      token("REQ", "0x9fcc3133779f2039c29908c915b6efae9d8663cd"),
      token("RLC", "0x538fb2719135740b8877607217dc391fb3347acb"),
      token("SAFE", "0x47b72717e48da346c3f1ed1311c8dcde10efd888"),
      token("SAND", "0x6a654a2ec95fb988ea37746dbcca10772caf25ca"),
      token("SHIB", "0xaa571d01057cdf477d73433d36d86fcb5664158e"),
      token("SKL", "0x486bbb6f250343adb4782f50dd09766f8ad20c01"),
      token("SKY", "0x5a6058002d0d336e5e8860652e7054a6d07074e4"),
      token("SPELL", "0x739316c7bc4a39eb39dcfa1b181b64abc17fef7f"),
      token("STORJ", "0xf13b5b21555092882e69b22282daf891c9951835"),
      token("SUPER", "0x0c288302629fc22504d59ddf8fbf8aa92bd86d3d"),
      token("SYRUP", "0x8f7f997ba304f426e3138999919c23f68cd6fa96"),
      token("TAO", "0xfdca15bd55f350a36e63c47661914d80411d2c22"),
      token("USDG", "0x2a22868610610199d43fe93a16661473a9f86f1e"),
      token("USDS", "0x116ee4d63847fb295dd919ae57b768ea3b2f7bb4"),
      token("USDT0", "0x9151434b16b9763660705744891fa906f660ecc5"),
      token("ZRO", "0x00ad3704d1e101df76f87738befe67737ed29cfb"),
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
      ...bridgedTokens(480, "MVP"),
      token("TAO", "0xfdca15bd55f350a36e63c47661914d80411d2c22"),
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
      ...bridgedTokens(34443, "AAVE", "BAL", "LINK", "sDAI", "SNX", "SMT", "bwAJNA"),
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
      token("KBTC", "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98"),
      token("KHYPE", "0xad09cd20e513e4d8cb78036f77ab9afde8555929"),
      token("PYUSD", "0x142cdc44890978b506e745bb3bd11607b7f7faef"),
      token("XAUT0", "0xf50258d3c1dd88946c567920b986a12e65b50dac"),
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
      token("BTC.b", "0xb0f70c0bd6fd87dbeb7c10dc692a2a6106817072"),
      token("CUSD", "0xcccc62962d17b8914c62d74ffb843d73b2a3cccc"),
      token("STCUSD", "0x88887be419578051ff9f4eb6c858a951921d8888"),
      token("USDmY", "0x2ea493384f42d7ea78564f3ef4c86986eab4a890"),
      token("WSOL", "0x9a96e366f6b2ed5850a38b58d355a80afd998411"),
      token("wiTRY", "0x15b271d9012b5820fc42b1c495b4c1e206547de5"),
      token("MegaSIR", "0x9367a0c482703d8d9bda995b03f8e71056a72500"),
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
      token("cbBTC", "0xcec185eb182c47d1ba1efc84e6959e18cd620be4"),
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
      ...bridgedTokens(1750, "MTL", "CTRAVL", "MUGLOO"),
    ],
  },
  288: {
    name: "Boba Network",
    defaultReceive: "USDC.e",
    routers: [],
    tokens: [
      // Boba uses its own WETH9. The usual OP WETH address represents native ETH here.
      token("ETH", "0xdeaddeaddeaddeaddeaddeaddeaddeaddead0000"),
      token("USDC.e", "0x66a2a913e447d6b4bf33efbec43aaef87890fbbc"),
      token("BOBA", "0xa18bf3994c0cc6e3b63ac420308e5383f53120d7"),
      token("WBTC", "0xdc0486f8bf31df57a952bcd3c1d3e166e3d9ec8b"),
      token("USDT", "0x5de1677344d3cb0d7d465c10b72a8f60699c062d"),
      token("DAI", "0xf74195bb8a5cf652411867c5c2c5b8c2a402be35"),
    ],
  },
  1890: {
    name: "LightLink Phoenix",
    defaultReceive: "USDC.e",
    routers: [],
    tokens: [
      token("ETH", "0x7ebef2a4b1b09381ec5b9df8c5c6f2dbeca59c73"),
      token("USDC.e", "0x18fb38404dadee1727be4b805c5b242b5413fa40"),
      token("LL", "0x519d3443cacc61bd844546edaea48e5502021802"),
    ],
  },
  43111: {
    name: "Hemi",
    defaultReceive: "USDC.e",
    routers: [],
    tokens: [
      opWeth,
      token("USDC.e", "0xad11a8beb98bbf61dbb1aa0f6d6f2ecd87b35afa"),
      token("HEMI", "0x99e3de3817f6081b2568208337ef83295b7f591d"),
      token("hemiBTC", "0xaa40c0c7644e0b2b224509571e10ad20d9c4ef28"),
      token("USDT", "0xbb0d083fb1be0a9f6157ec484b6c79e0a4e31c2e"),
      token("rsETH", "0xc3eacf0612346366db554c991d7858716db09f58"),
      token("ZRO", "0xdf0e8f7b7fda30605ca5665161f9f3ddb489c870"),
      token("BGBTC", "0x5b6d6d09f425da2a816d1cdbabd049449ae8d8e6"),
      token("brBTC", "0x93919784c523f39cacaa98ee0a9d96c3f32b593e"),
      token("satUSD", "0xb4818bb69478730ef4e33cc068dd94278e2766cb"),
      token("uniBTC", "0xf9775085d726e782e83585033b58606f7731ab18"),
      token("XAUt", "0x028de74e2fe336511a8e5fab0426d1cfd5110dbb"),
      ...bridgedTokens(
        43111,
        "WBTC",
        "tBTC",
        "cbBTC",
        "SUSHI",
        "VSP",
        "MET",
        "LINK",
        "bwAJNA",
        "DAI",
        "UNI",
        "AAVE",
        "rETH",
        "COMP",
      ),
    ],
  },
  167000: {
    name: "Taiko Mainnet",
    defaultReceive: "USDC.e",
    routers: [],
    tokens: [
      token("ETH", "0xa51894664a773981c6c112c43ce576f315d5b1b6"),
      token("USDC.e", "0x07d83526730c7438048d55a4fc0b850e2aab6f0b"),
      token("USDT", "0x2def195713cf4a606b49d07e520e22c17899a736"),
      token("TAIKO", "0xa9d23408b9ba935c230493c40c73824df71a0975"),
    ],
  },
  324: {
    name: "ZKsync Era",
    routers: [],
    tokens: [
      token("ETH", "0x5aea5775959fbc2557cc8789bc1bf90a239d9a91"),
      token("USDC", "0x1d17cbcf0d6d143135ae902365d2e5e2a16538d4"),
      token("USDT", "0x493257fd37edb34451f62edf8d2a0c418852ba4c"),
      token("wstETH", "0x703b52f2b28febcb60e1372858af5b18849fe867"),
      token("ZK", "0x5a7d6b2f92c77fad6ccabd7ee0624e64907eaf3e"),
      token("weETH", "0xc1fa6e2e8667d9be0ca938a54c7e0285e9df924a"),
      token("sUSDe", "0xad17da2f6ac76746ef261e835c50b2651ce36da8"),
      token("wrsETH", "0xd4169e045bcf9a86cc00101225d9ed61d2f51af2"),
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
  protocol: SwapProtocol = chainId === 480 || (!hasV2(chainId) && v3Deployment(chainId)) ? "v3" : "v2",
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

// A V2 reserve is uint112. Some Ethereum governance tokens reserve their maximum uint96 allowance.
export function isSwapAmount(token: Token, value: unknown): value is bigint {
  const narrow = uint96Tokens.some((symbol) => token.pathToken === ethereumTokens[symbol].l1);
  const limit = narrow ? (1n << 96n) - 1n : 1n << 112n;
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
    (hasV2(input.chainId) &&
      swapMarket(input.chainId, "v2").routers.some((router) => router.address === recipient))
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
