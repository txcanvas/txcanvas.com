import { getAddress, type Address } from "viem";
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
  ],
  8453: [
    pair("AAVE", "0x63706e401c06ac8513145b7687A14804d17f814b"),
    pair("USDC", "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA", "USDbC"),
    pair("CRV", "0x8Ee73c484A26e0A5df2Ee2a4960B789967dd0415"),
    pair("DAI", "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb"),
    pair("UNI", "0xc3De830EA07524a0761646a6a4e4be0e114a3C83"),
  ],
  130: [
    pair("AAVE", "0x02a24C380dA560E4032Dc6671d8164cfbEEAAE1e"),
    pair("CRV", "0xAC73671a1762FE835208Fb93b7aE7490d1c2cCb3"),
    pair("DAI", "0x20CAb320A855b39F724131C69424240519573f81"),
    pair("LDO", "0x68A6dbc7214a0F2b0d875963663F1613814E8829"),
    pair("LINK", "0x5a53B6D19D8EDCb7923F0D840EeBB3f09BBeEfB7"),
    pair("UNI", "0x8f187aA05619a017077f5308904739877ce9eA21"),
    pair("WBTC", "0x927B51f251480a681271180DA4de28D44EC4AfB8"),
  ],
};

export function bridgeTokenPairs(chainId: DraftChainId): readonly BridgeTokenPair[] {
  return tokens[chainId] ?? [];
}
