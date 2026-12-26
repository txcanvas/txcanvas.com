import { getAddress, type Address } from "viem";
import { arbTokenPairs } from "./arb-bridge";
import type { DraftChainId } from "./chains";

// L1 proxies keyed by their paired L2. Registry and token list sources are in docs/bridge.md.
type Deployment = { bridge: Address; messenger: Address; portal: Address };
const deployments = {
  10: {
    bridge: getAddress("0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1"),
    messenger: getAddress("0x25ace71c97B33Cc4729CF772ae268934F7ab5fA1"),
    portal: getAddress("0xbEb5Fc579115071764c7423A4f12eDde41f106Ed"),
  },
  11155420: {
    bridge: getAddress("0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1"),
    messenger: getAddress("0x58Cc85b8D04EA49cC6DBd3CbFFd00B4B8D6cb3ef"),
    portal: getAddress("0x16Fc5058F25648194471939df75CF27A2fdC48BC"),
  },
  8453: {
    bridge: getAddress("0x3154Cf16ccdb4C6d922629664174b904d80F2C35"),
    messenger: getAddress("0x866E82a600A1414e583f7F13623F1aC5d58b0Afa"),
    portal: getAddress("0x49048044D57e1C92A77f79988d21Fa8fAF74E97e"),
  },
  84532: {
    bridge: getAddress("0xfd0Bf71F60660E2f608ed56e1659C450eB113120"),
    messenger: getAddress("0xC34855F4De64F1840e5686e64278da901e261f20"),
    portal: getAddress("0x49f53e41452C74589E85cA1677426Ba426459e85"),
  },
  130: {
    bridge: getAddress("0x81014F44b0a345033bB2b3B21C7a1A308B35fEeA"),
    messenger: getAddress("0x9A3D64E386C18Cb1d6d5179a9596A4B5736e98A6"),
    portal: getAddress("0x0bd48f6B86a26D3a217d0Fa6FfE2B491B956A7a2"),
  },
  1301: {
    bridge: getAddress("0xea58fcA6849d79EAd1f26608855c2D6407d54Ce2"),
    messenger: getAddress("0x448A37330A60494E666F6DD60aD48d930AEbA381"),
    portal: getAddress("0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD"),
  },
  7777777: {
    bridge: getAddress("0x3e2Ea9B92B7E48A52296fD261dc26fd995284631"),
    messenger: getAddress("0xdC40a14d9abd6F410226f1E6de71aE03441ca506"),
    portal: getAddress("0x1a0ad011913A150f69f6A19DF447A0CfD9551054"),
  },
  999999999: {
    bridge: getAddress("0x5376f1D543dcbB5BD416c56C189e4cB7399fCcCB"),
    messenger: getAddress("0x1bDBC0ae22bEc0c2f08B4dd836944b3E28fe9b7A"),
    portal: getAddress("0xeffE2C6cA9Ab797D418f0D91eA60807713f3536f"),
  },
  480: {
    bridge: getAddress("0x470458C91978D2d929704489Ad730DC3E3001113"),
    messenger: getAddress("0xf931a81D18B1766d15695ffc7c1920a62b7e710a"),
    portal: getAddress("0xd5ec14a83B7d95BE1E2Ac12523e2dEE12Cbeea6C"),
  },
  34443: {
    bridge: getAddress("0x735aDBbE72226BD52e818E7181953f42E3b0FF21"),
    messenger: getAddress("0x95bDCA6c8EdEB69C98Bd5bd17660BaCef1298A6f"),
    portal: getAddress("0x8B34b14c7c7123459Cf3076b8Cb929BE097d0C07"),
  },
  4801: {
    bridge: getAddress("0xd7DF54b3989855eb66497301a4aAEc33Dbb3F8DE"),
    messenger: getAddress("0x7768c821200554d8F359A8902905Ba9eDe5659a9"),
    portal: getAddress("0xFf6EBa109271fe6d4237EeeD4bAb1dD9A77dD1A4"),
  },
  919: {
    bridge: getAddress("0xbC5C679879B2965296756CD959C3C739769995E2"),
    messenger: getAddress("0xc19a60d9E8C27B9A43527c3283B4dd8eDC8bE15C"),
    portal: getAddress("0x320e1580effF37E008F1C92700d1eBa47c1B23fD"),
  },
  57073: {
    bridge: getAddress("0x88FF1e5b602916615391F55854588EFcBB7663f0"),
    messenger: getAddress("0x69d3Cf86B2Bf1a9e99875B7e2D9B6a84426c171f"),
    portal: getAddress("0x5d66C1782664115999C47c9fA5cd031f495D3e4F"),
  },
  763373: {
    bridge: getAddress("0x33f60714BbD74d62b66D79213C348614DE51901C"),
    messenger: getAddress("0x9fE1d3523F5342535E6E7770ED09ed85Dbc1Acc2"),
    portal: getAddress("0x5c1d29C6c9C8b0800692acC95D700bcb4966A1d7"),
  },
} as const;
export const opDeployments: Readonly<Partial<Record<DraftChainId, Deployment>>> = deployments;

export function standardDeposit(chainId: keyof typeof deployments, name: string) {
  return { name, chainId, protocol: "standard", bridge: deployments[chainId].bridge } as const;
}

export type BridgeTokenPair = {
  l1: Address;
  l2: Address;
  symbol: string;
  l1Symbol: string;
  decimals: number;
};

const ethereumTokens = {
  "1INCH": { l1: getAddress("0x111111111117dC0aa78b770fA6A738034120C302"), decimals: 18 },
  ACX: { l1: getAddress("0x44108f0223A3C3028F5Fe7AEC7f9bb2E66beF82F"), decimals: 18 },
  cbETH: { l1: getAddress("0xbe9895146f7af43049ca1c1ae358b0541ea49704"), decimals: 18 },
  crvUSD: { l1: getAddress("0xf939E0A03FB07F59A73314E73794Be0E57ac1b4E"), decimals: 18 },
  GTC: { l1: getAddress("0xde30da39c46104798bb5aa3fe8b9e0e1f348163f"), decimals: 18 },
  KNC: { l1: getAddress("0xdeFA4e8a7bcBA345F687a2f1456F5Edd9CE97202"), decimals: 18 },
  LRC: { l1: getAddress("0xBBbbCA6A901c926F240b89EacB641d8Aec7AEafD"), decimals: 18 },
  MASK: { l1: getAddress("0x69af81e73a73b40adf4f3d4223cd9b1ece623074"), decimals: 18 },
  PENDLE: { l1: getAddress("0x808507121B80c02388fAd14726482e061B8da827"), decimals: 18 },
  PEPE: { l1: getAddress("0x6982508145454Ce325dDbE47a25d4ec3d2311933"), decimals: 18 },
  rETH: { l1: getAddress("0xae78736cd615f374d3085123a210448e74fc6393"), decimals: 18 },
  RPL: { l1: getAddress("0xD33526068D116cE69F19A9ee46F0bd304F21A51f"), decimals: 18 },
  sDAI: { l1: getAddress("0x83F20F44975D03b1b09e64809B757c47f942BEeA"), decimals: 18 },
  UMA: { l1: getAddress("0x04Fa0d235C4abf4BcF4787aF4CF447DE572eF828"), decimals: 18 },
  LQTY: { l1: getAddress("0x6dea81c8171d0ba574754ef6f8b412f2ed88c54d"), decimals: 18 },
  SNX: { l1: getAddress("0xc011a73ee8576fb46f5e1c5751ca3b9fe0af2a6f"), decimals: 18 },
  BAL: { l1: getAddress("0xba100000625a3754423978a60c9317c58a424e3D"), decimals: 18 },
  ENS: { l1: getAddress("0xc18360217d8f7ab5e7c516566761ea12ce7f9d72"), decimals: 18 },
  LUSD: { l1: getAddress("0x5f98805a4e8be255a32880fdec7f6728c6568ba0"), decimals: 18 },
  SUSHI: { l1: getAddress("0x6B3595068778DD592e39A122f4f5a5cF09C90fE2"), decimals: 18 },
  YFI: { l1: getAddress("0x0bc529c00C6401aEF6D220BE8C6Ea1667F6Ad93e"), decimals: 18 },
  ZRX: { l1: getAddress("0xE41d2489571d322189246DaFA5ebDe1F4699F498"), decimals: 18 },
  COMP: { l1: getAddress("0xc00e94Cb662C3520282E6f5717214004A7f26888"), decimals: 18 },
  GRT: { l1: getAddress("0xc944e90c64b2c07662a292be6244bdf05cda44a7"), decimals: 18 },
  USDT: { l1: getAddress("0xdac17f958d2ee523a2206206994597c13d831ec7"), decimals: 6 },
  WLD: { l1: getAddress("0x163f8c2467924be0ae7b5347228cabf260318753"), decimals: 18 },
  AAVE: { l1: getAddress("0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9"), decimals: 18 },
  USDC: { l1: getAddress("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"), decimals: 6 },
  CRV: { l1: getAddress("0xD533a949740bb3306d119CC777fa900bA034cd52"), decimals: 18 },
  LDO: { l1: getAddress("0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32"), decimals: 18 },
  LINK: { l1: getAddress("0x514910771af9ca656af840dff83e8264ecf986ca"), decimals: 18 },
  UNI: { l1: getAddress("0x1f9840a85d5af5bf1d1762f925bdaddc4201f984"), decimals: 18 },
  WBTC: { l1: getAddress("0x2260fac5e5542a773aa44fbcfedf7c193bc2c599"), decimals: 8 },
  DAI: { l1: getAddress("0x6B175474E89094C44Da98b954EedeAC495271d0F"), decimals: 18 },
} as const;

function pair(
  l1Symbol: keyof typeof ethereumTokens,
  l2: Address,
  symbol: string = l1Symbol,
): BridgeTokenPair {
  return { ...ethereumTokens[l1Symbol], l2: getAddress(l2), symbol, l1Symbol };
}

// Include only same-decimal pairs with the standard bridge on both sides.
// Circle's native USDC deployments are not the bridged representations.
const tokens: Partial<Record<DraftChainId, readonly BridgeTokenPair[]>> = {
  10: [
    pair("AAVE", "0x76FB31fb4af56892A25e32cFC43De717950c9278"),
    pair("USDC", "0x7F5c764cBc14f9669B88837ca1490cCa17c31607", "USDC.e"),
    pair("CRV", "0x0994206dfe8de6ec6920ff4d779b0d950605fb53"),
    pair("LDO", "0xFdb794692724153d1488CcdBE0C56c252596735F"),
    pair("LINK", "0x350a791bfc2c21f9ed5d10980dad2e2638ffa7f6"),
    pair("UNI", "0x6fd9d7ad17242c41f7131d257212c54a0e816691"),
    pair("WBTC", "0x68f180fcCe6836688e9084f035309E29Bf0A2095"),
    pair("BAL", "0xFE8B128bA8C78aabC59d4c64cEE7fF28e9379921"),
    pair("ENS", "0x65559aA14915a70190438eF90104769e5E890A00"),
    pair("LUSD", "0xc40f949f8a4e094d1b49a23ea9241d289b7b2819"),
    pair("SUSHI", "0x3eaEb77b03dBc0F6321AE1b72b2E9aDb0F60112B"),
    pair("YFI", "0x9046D36440290FfDE54FE0DD84Db8b1CfEE9107B"),
    pair("ZRX", "0xD1917629B3E6A72E6772Aab5dBe58Eb7FA3C2F33"),
    pair("1INCH", "0xAd42D013ac31486B73b6b059e748172994736426"),
    pair("ACX", "0xff733b2a3557a7ed6697007ab5d11b79fdd1b76b"),
    pair("cbETH", "0xaddb6a0412de1ba0f936dcaeb8aaa24578dcf3b2"),
    pair("crvUSD", "0xC52D7F23a2e460248Db6eE192Cb23dD12bDDCbf6"),
    pair("GTC", "0x1eba7a6a72c894026cd654ac5cdcf83a46445b08"),
    pair("KNC", "0xa00E3A3511aAC35cA78530c85007AFCd31753819"),
    pair("LRC", "0xFEaA9194F9F8c1B65429E31341a103071464907E"),
    pair("MASK", "0x3390108E913824B8eaD638444cc52B9aBdF63798"),
    pair("PENDLE", "0xBC7B1Ff1c6989f006a1185318eD4E7b5796e66E1"),
    pair("PEPE", "0xc1c167cc44f7923cd0062c4370df962f9ddb16f5"),
    pair("rETH", "0x9bcef72be871e61ed4fbbc7630889bee758eb81d"),
    pair("RPL", "0xC81D1F0EB955B0c020E5d5b264E1FF72c14d1401"),
    pair("sDAI", "0x2218a117083f5B482B0bB821d27056Ba9c04b1D3"),
    pair("UMA", "0xE7798f023fC62146e8Aa1b36Da45fb70855a77Ea"),
  ],
  8453: [
    pair("AAVE", "0x63706e401c06ac8513145b7687A14804d17f814b"),
    pair("USDC", "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA", "USDbC"),
    pair("CRV", "0x8Ee73c484A26e0A5df2Ee2a4960B789967dd0415"),
    pair("DAI", "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb"),
    pair("UNI", "0xc3De830EA07524a0761646a6a4e4be0e114a3C83"),
    pair("BAL", "0x4158734D47Fc9692176B5085E0F52ee0Da5d47F1"),
    pair("COMP", "0x9e1028F5F1D5eDE59748FFceE5532509976840E0"),
    pair("GRT", "0x0F4d237B09Cb37d207BA60353Dc254d4530D4dF1"),
    pair("LUSD", "0x368181499736d0c0CC614DBB145E2EC1AC86b8c6"),
    pair("SUSHI", "0x7D49a065D17d6d4a55dc13649901fdBB98B2AFBA"),
    pair("YFI", "0x9EaF8C1E34F05a589EDa6BAfdF391Cf6Ad3CB239"),
    pair("ZRX", "0x3bB4445D30AC020a84c1b5A8A2C6248ebC9779D0"),
    pair("1INCH", "0xc5fecC3a29Fb57B5024eEc8a2239d4621e111CBE"),
    pair("cbETH", "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22"),
    pair("crvUSD", "0x417Ac0e078398C154EdFadD9Ef675d30Be60Af93"),
    pair("KNC", "0x28fe69Ff6864C1C218878BDCA01482D36B9D57b1"),
    pair("LQTY", "0x5259384690acf240e9b0a8811bd0ffbfbddc125c"),
    pair("LRC", "0x0D760ee479401Bb4C40BDB7604b329FfF411b3f2"),
    pair("MASK", "0xD0a4D1889BbE483273f29b4aCdfAA567A67F99E1"),
    pair("PENDLE", "0xa99f6e6785da0f5d6fb42495fe424bce029eeb3e"),
    pair("PEPE", "0xb4fde59a779991bfb6a52253b51947828b982be3"),
    pair("rETH", "0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c"),
    pair("RPL", "0x1f73EAf55d696BFFA9b0EA16fa987B93b0f4d302"),
    pair("sDAI", "0x99aC4484e8a1dbd6A185380B3A811913Ac884D87"),
    pair("SNX", "0x22e6966B799c4D5B13BE962E1D117b56327FDa66"),
  ],
  130: [
    pair("AAVE", "0x02a24C380dA560E4032Dc6671d8164cfbEEAAE1e"),
    pair("CRV", "0xAC73671a1762FE835208Fb93b7aE7490d1c2cCb3"),
    pair("DAI", "0x20CAb320A855b39F724131C69424240519573f81"),
    pair("LDO", "0x68A6dbc7214a0F2b0d875963663F1613814E8829"),
    pair("LINK", "0x5a53B6D19D8EDCb7923F0D840EeBB3f09BBeEfB7"),
    pair("UNI", "0x8f187aA05619a017077f5308904739877ce9eA21"),
    pair("WBTC", "0x927B51f251480a681271180DA4de28D44EC4AfB8"),
    pair("BAL", "0x01625E26274Ed828Ac1d47694c97221b34a8ADdF"),
    pair("COMP", "0xdf78e4F0A8279942ca68046476919A90f2288656"),
    pair("ENS", "0x80756FAf1e7Fec5678bf505670eF176AB5F0383a"),
    pair("GRT", "0xBb2272Ffc0Ef8F439373aDffD45c3591B3204D71"),
    pair("LUSD", "0xf81B7485B4cB59645F74528D702c7f8CD72577FB"),
    pair("SUSHI", "0x2982Be2D0c6ae4A7D5BC1c8fe7B630E3BDfb3ce5"),
    pair("YFI", "0x52Bf54Eb4210F588320f3e4c151Bca81f84a3201"),
    pair("ZRX", "0x7e7e8e5f0eDd7ca2ed3D9609cea1FF37a6E7Edf5"),
    pair("1INCH", "0xbe41cde1C5e75a7b6c2c70466629878aa9ACd06E"),
    pair("ACX", "0x34424B3352af905e41078a4029b61EDe62BbB32C"),
    pair("cbETH", "0xEb64b50FeF2A363940369285F86Ae9a68211db59"),
    pair("GTC", "0x592620d454a10c47274dBfe3BD922b9a8fE5cf48"),
    pair("LQTY", "0x0176B38b7767451b1B682236eCe2fae853C71a60"),
    pair("LRC", "0xA2af802b95D7e20167e5aeaC7Fe8fDf4a8aB158A"),
    pair("MASK", "0xC42B642F5010a2A3bD3CA2396Fe6f2e21B9512C4"),
    pair("PEPE", "0xD9b5DA95B3D97c3E9872102fDb47d4c09074952B"),
    pair("rETH", "0x94Cac393f3444cEf63a651FfC18497E7e8bd036a"),
    pair("SNX", "0x022D952aBCc6C8271F26e59e37A65dC359E6bc88"),
    pair("UMA", "0x478923278640a10A60951E379aFFb60772435f8C"),
  ],
  42161: arbTokenPairs,
  7777777: [pair("USDC", "0xcccccccc7021b32ebb4e8c08314bd62f7c653ec4", "USDzC")],
  480: [
    pair("WLD", "0x2cFc85d8E48F8EAB294be644d9E25C3030863003"),
    pair("WBTC", "0x03c7054bcb39f7b2e5b2c7acb37583e32d70cfa3"),
  ],
  34443: [
    pair("AAVE", "0x7c6b91D9Be155A6Db01f749217d76fF02A7227F2"),
    pair("BAL", "0xD08a2917653d4E460893203471f0000826fb4034"),
    pair("DAI", "0xE7798f023fC62146e8Aa1b36Da45fb70855a77Ea"),
    pair("LINK", "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb"),
    pair("UNI", "0x3e7eF8f50246f725885102E8238CBba33F276747"),
    pair("USDT", "0xf0F161fDA2712DB8b566946122a5af183995e2eD"),
    pair("WBTC", "0xcDd475325D6F564d27247D1DddBb0DAc6fA0a5CF"),
    pair("sDAI", "0x3390108E913824B8eaD638444cc52B9aBdF63798"),
    pair("SNX", "0x9e5AAC1Ba1a2e6aEd6b32689DFcF62A509Ca96f3"),
  ],
  57073: [pair("rETH", "0x94Cac393f3444cEf63a651FfC18497E7e8bd036a")],
};

export function bridgeTokenPairs(chainId: DraftChainId): readonly BridgeTokenPair[] {
  return tokens[chainId] ?? [];
}
