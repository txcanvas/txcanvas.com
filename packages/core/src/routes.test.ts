import { describe, expect, it } from "vitest";
import { decodeCall } from "./calldata";
import {
  buildBridgeDeposit,
  buildSwapQuery,
  buildSwapQuote,
  buildWethCall,
  swapMarket,
  hasV2,
  checkSwapTime,
  SWAP_ROUTERS,
  SWAP_TOKENS,
  type SwapInput,
} from "./routes";

const recipient = "0x1111111111111111111111111111111111111111";
const input: SwapInput = {
  chainId: 1,
  pay: "ETH",
  amount: "0.125",
  recipient,
  slippageBps: "50",
  deadlineMinutes: "10",
};
const startedAt = 1_900_000_000;
const weth = SWAP_TOKENS.ETH.pathToken;
const usdc = SWAP_TOKENS.USDC.pathToken;

describe("Mainnet V2 swaps", () => {
  it("quotes the exact native input and routes through WETH, rounding the minimum up", () => {
    const query = buildSwapQuery(input);
    expect(query.data.slice(0, 10)).toBe("0xd06ca61f");
    expect(decodeCall(query.data, query.signature).args).toEqual(["125000000000000000", [weth, usdc]]);
    const quote = buildSwapQuote(input, "Uniswap V2", "200.000001", startedAt);
    expect(quote.minimumOut).toBe(199_000_001n);
    expect(quote.tx.value).toBe(125_000_000_000_000_000n);
    expect(quote.tx.to.toLowerCase()).toBe("0x7a250d5630b4cf539739df2c5dacb4c659f2488d");
    expect(quote.tx.data.slice(0, 10)).toBe("0x7ff36ab5");
    expect(quote.approval).toBeUndefined();
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "199000001",
      [weth, usdc],
      recipient,
      String(startedAt + 600),
    ]);
    expect(() => checkSwapTime(quote, startedAt + 59)).not.toThrow();
    expect(() => checkSwapTime(quote, startedAt + 60)).toThrow(/expired/);
    expect(() => checkSwapTime(quote, startedAt - 1)).toThrow(/expired/);
  });

  it("builds separate USDC approval and exact token input calls for the chosen router", () => {
    const quote = buildSwapQuote({ ...input, pay: "USDC" }, "SushiSwap V2", 999n, startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f");
    expect(quote.tx.value).toBe(0n);
    expect(quote.tx.data.slice(0, 10)).toBe("0x18cbafe5");
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "125000",
      "995",
      [usdc, weth],
      recipient,
      String(startedAt + 600),
    ]);
    expect(quote.approval).toMatchObject({ to: usdc, value: 0n });
    expect(decodeCall(quote.approval!.data).args).toEqual([SWAP_ROUTERS[1].address, "125000"]);
  });

  it("rejects invalid requests, unknown routes and impossible reserve sizes", () => {
    const invalid: Partial<SwapInput>[] = [
      { chainId: 11155111 },
      { recipient: weth },
      { recipient: "0x" + "0".repeat(40) },
      { amount: "0" },
      { amount: "1e-2" },
      { amount: "0.0000000000000000001" },
      { pay: "USDC", amount: "1.0000001" },
      { slippageBps: "501" },
      { slippageBps: "-1" },
      { deadlineMinutes: "1.5" },
      { deadlineMinutes: "31" },
      { deadlineMinutes: "0" },
    ];
    for (const patch of invalid) expect(() => buildSwapQuery({ ...input, ...patch })).toThrow();
    for (const output of [1n << 112n, 0n, -1n, "0.0000001"]) {
      expect(() => buildSwapQuote(input, "Uniswap V2", output, startedAt)).toThrow();
    }
    expect(() => buildSwapQuote(input, "untrusted" as never, 1n, startedAt)).toThrow(/router/);
  });
});

describe("chain-specific swap routes", () => {
  const deployments = [
    [
      1,
      "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D",
      "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
      "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    ],
    [
      10,
      "0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2",
      "0x4200000000000000000000000000000000000006",
      "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
    ],
    [
      8453,
      "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24",
      "0x4200000000000000000000000000000000000006",
      "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    ],
    [
      42161,
      "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24",
      "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
      "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    ],
    [
      57073,
      "0xb3fb126acdd5adca2f50ac644a7a2303745f18b4",
      "0x4200000000000000000000000000000000000006",
      "0x2D270e6886d130D724215A266106e6832161EAEd",
    ],
    [
      59144,
      "0x8702463e73f74d0b6765abceb314ef07acb92650",
      "0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f",
      "0x176211869cA2b568f2A7D4EE941E073a821EE1ff",
    ],
  ] as const;

  it("uses the correct router, WETH and native USDC for ETH swaps on each mainnet", () => {
    for (const [chainId, router, wrapped, stable] of deployments) {
      const quote = buildSwapQuote({ ...input, chainId }, "Uniswap V2", "2.1", startedAt);
      expect(quote.chainId).toBe(chainId);
      expect(quote.tx.to.toLowerCase()).toBe(router.toLowerCase());
      expect(quote.path.map((a) => a.toLowerCase())).toEqual([wrapped.toLowerCase(), stable.toLowerCase()]);
      expect(quote.tx.value).toBe(125000000000000000n);
      expect(quote.minimumOut).toBe(2089500n);
    }
  });

  it.each([
    [10, "0x2abf469074dc0b54d793850807e6eb5faf2625b1"],
    [8453, "0x6bded42c6da8fbf0d2ba55b2fa120c5e0c8d7891"],
    [42161, "0x1b02da8cb0d097eb8d57a175b88c7d8b47997506"],
    [59144, "0x2abf469074dc0b54d793850807e6eb5faf2625b1"],
  ] as const)("only approves the selected SushiSwap spender on %i", (chainId, address) => {
    const trade = { ...input, chainId, pay: "USDC" } as const;
    const sushi = buildSwapQuote(trade, "SushiSwap V2", "1", startedAt);
    const uni = buildSwapQuote(trade, "Uniswap V2", "1", startedAt);
    expect(sushi.path).toEqual(uni.path);
    expect(sushi.tx.to.toLowerCase()).toBe(address);
    expect(sushi.tx.to).not.toBe(uni.tx.to);
    expect(decodeCall(sushi.approval!.data).args).toEqual([sushi.tx.to, "125000"]);
    expect(() => buildSwapQuery({ ...trade, recipient: sushi.tx.to })).toThrow(/recipient/);
    expect(() =>
      buildSwapQuery({ ...trade, protocol: "v3", receive: "WETH", recipient: sushi.tx.to }),
    ).toThrow(/recipient/);
  });

  it("uses the exact path, 8-decimal input, 6-decimal minimum and matching allowance on Base", () => {
    const trade = {
      ...input,
      chainId: 8453,
      pay: "cbBTC",
      amount: "0.00000002",
      via: "ETH",
      receive: "USDC",
    } as const;
    const quote = buildSwapQuote(trade, "Uniswap V2", "0.200001", startedAt);
    expect(quote.tx.value).toBe(0n);
    expect(quote.tx.data.slice(0, 10)).toBe("0x38ed1739");
    expect(quote.path.map((a) => a.toLowerCase())).toEqual([
      "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
      deployments[2][2],
      deployments[2][3].toLowerCase(),
    ]);
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "2",
      "199001",
      quote.path,
      recipient,
      String(startedAt + 600),
    ]);
    expect(quote.approval?.to).toBe(quote.path[0]);
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "2"]);
    expect(() => buildSwapQuery({ ...trade, amount: "0.000000001" })).toThrow(/8 decimal/);
  });

  it("retains token-to-ETH and ETH-to-token selectors with an intermediate token", () => {
    const trade = { ...input, chainId: 42161, pay: "ARB", via: "USDC", receive: "ETH" } as const;
    const sell = buildSwapQuote(trade, "Uniswap V2", "1", startedAt);
    expect(sell.tx.data.slice(0, 10)).toBe("0x18cbafe5");
    expect(sell.tx.value).toBe(0n);
    expect(sell.path).toHaveLength(3);
    const buy = buildSwapQuote({ ...trade, pay: "ETH", receive: "ARB" }, "Uniswap V2", "1", startedAt);
    expect(buy.tx.data.slice(0, 10)).toBe("0x7ff36ab5");
    expect(buy.approval).toBeUndefined();
    expect(buy.path).toEqual([...sell.path].reverse());
  });

  it("rejects testnets, unlisted tokens, unsupported routers and looping paths", () => {
    const testnets = [
      11155111, 11155420, 84532, 421614, 1301, 999999999, 4801, 919, 763373, 59141, 1946, 6343, 1740, 737373,
      167013, 312,
    ] as const;
    for (const chainId of testnets) {
      expect(() => buildSwapQuery({ ...input, chainId })).toThrow(/mainnet/);
    }
    expect(() => buildSwapQuote({ ...input, chainId: 130 }, "SushiSwap V2", "1", startedAt)).toThrow(
      /router/,
    );
    expect(() => buildSwapQuery({ ...input, chainId: 10, receive: "ARB" })).toThrow(/OP Mainnet/);
    expect(() => buildSwapQuery({ ...input, chainId: 8453, via: "ARB" })).toThrow(/Base/);
    expect(() => buildSwapQuery({ ...input, via: "ETH" })).toThrow(/different/);
    expect(() => buildSwapQuery({ ...input, via: "USDC" })).toThrow(/different/);
    expect(() => buildSwapQuery({ ...input, receive: "ETH" })).toThrow(/different/);
  });
});

describe("Standard Bridge ETH deposits", () => {
  const fields = { amount: "0.000000000000000001", minGasLimit: "200000", recipient };
  const deployments = [
    [1, "optimism", 10, "0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1"],
    [1, "base", 8453, "0x3154Cf16ccdb4C6d922629664174b904d80F2C35"],
    [11155111, "optimism", 11155420, "0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1"],
    [11155111, "base", 84532, "0xfd0Bf71F60660E2f608ed56e1659C450eB113120"],
  ] as const;

  it("targets each network's L1 proxy and encodes the L2 recipient, minimum gas and empty data", () => {
    for (const [chainId, destination, expectedId, address] of deployments) {
      const { tx, route } = buildBridgeDeposit({ ...fields, chainId, destination });
      expect(route.chainId).toBe(expectedId);
      expect(tx.to.toLowerCase()).toBe(address.toLowerCase());
      expect(tx.value).toBe(1n);
      expect(decodeCall(tx.data, "bridgeETHTo(address,uint32,bytes)").args).toEqual([
        recipient,
        200000,
        "0x",
      ]);
    }
  });

  it("rejects invalid gas, ETH, chain and system recipients", () => {
    const valid = { ...fields, chainId: 1, destination: "base" } as const;
    for (const patch of [
      { minGasLimit: "99999" },
      { minGasLimit: "1000001" },
      { amount: "0" },
      { recipient: "0x4200000000000000000000000000000000000010" },
      { recipient: "0x4200000000000000000000000000000000000007" },
      { recipient: deployments[1][3].toLowerCase() },
    ]) {
      expect(() => buildBridgeDeposit({ ...valid, ...patch })).toThrow();
    }
    expect(() => buildBridgeDeposit({ ...valid, chainId: 10 as never })).toThrow(/source/);
    expect(() => buildBridgeDeposit({ ...valid, destination: "bad" as never })).toThrow(/destination/);
  });
});

describe("extended mainnet routes", () => {
  const wrapped = "0x4200000000000000000000000000000000000006";
  const chains = [
    1, 10, 8453, 42161, 130, 7777777, 34443, 57073, 59144, 1868, 4326, 2818, 4663, 747474, 1750, 480, 167000,
    324, 43111, 1890, 288,
  ] as const;

  it("uses native USDC on Unichain and bridged USDzC on Zora", () => {
    for (const [chainId, router, stable, symbol] of [
      [
        130,
        "0x284f11109359a7e1306c3e447ef14d38400063ff",
        "0x078D782b760474a361dDA0AF3839290b0EF57AD6",
        "USDC",
      ],
      [
        7777777,
        "0xa00F34A632630EFd15223B1968358bA4845bEEC7",
        "0xCccCCccc7021b32EBb4e8C08314bD62F7c653EC4",
        "USDzC",
      ],
    ] as const) {
      const trade = { ...input, chainId };
      const quote = buildSwapQuote(trade, "Uniswap V2", "2.000001", startedAt);
      expect(quote.receive.symbol).toBe(symbol);
      expect(quote.amountOut).toBe(2_000_001n);
      expect(quote.tx.to.toLowerCase()).toBe(router.toLowerCase());
      expect(quote.path.map((item) => item.toLowerCase())).toEqual([wrapped, stable.toLowerCase()]);
      expect(() => buildSwapQuote(trade, "Uniswap V2", "0.0000001", startedAt)).toThrow(/6 decimal/);
    }
    expect(() => buildSwapQuery({ ...input, chainId: 7777777, receive: "USDC" })).toThrow(/Zora/);
    expect(() => buildSwapQuery({ ...input, chainId: 130, receive: "USDzC" })).toThrow(/Unichain/);
  });

  it("keeps each market unique and encodes exact input and allowance for every listed token", () => {
    for (const chainId of chains) {
      const { tokens, defaultReceive, protocol } = swapMarket(chainId);
      expect(tokens.slice(0, 2).map((t) => t.symbol)).toEqual([protocol === "v3" ? "WETH" : "ETH", defaultReceive]);
      expect(new Set(tokens.map((t) => t.pathToken)).size).toBe(tokens.length);
      expect(new Set(tokens.map((t) => t.symbol)).size).toBe(tokens.length);
      for (const item of tokens) {
        if (item.symbol === "ETH") continue;
        const amount = "0." + "0".repeat(item.decimals - 1) + "1";
        const trade = { ...input, chainId, amount, pay: item.symbol };
        const quote = buildSwapQuote(trade, swapMarket(chainId).routers[0].name, "0.1", startedAt);
        expect(quote.amountIn).toBe(1n);
        expect(quote.approval?.to).toBe(item.pathToken);
        expect(decodeCall(quote.approval!.data).args).toEqual([quote.router.address, "1"]);
        expect(() => buildSwapQuery({ ...trade, amount: amount + "1" })).toThrow(/decimal/);
      }
    }
  });

  it.each([
    [8453, "FET", 18, "0x74f804b4140ee70830b3eef4e690325841575f89"],
    [10, "MUGLOO", 4, "0x1164b451624e0d53bd8be84d3ff7f9591ba8922e"],
    [288, "BOBA", 18, "0xa18bf3994c0cc6e3b63ac420308e5383f53120d7"],
    [288, "WBTC", 8, "0xdc0486f8bf31df57a952bcd3c1d3e166e3d9ec8b"],
    [288, "USDT", 6, "0x5de1677344d3cb0d7d465c10b72a8f60699c062d"],
    [1, "TEL", 2, "0x467bccd9d29f223bce8043b84e8c8b282827790f"],
    [8453, "TEL", 2, "0x09be1692ca16e06f536f0038ff11d1da8524adb1"],
    [8453, "ATTN", 6, "0x032a7252b4932c44bde89aee6275744376a96bff"],
    [8453, "DRIP", 9, "0xafb7d098e38a526091a1d555160913f454cda8cc"],
    [10, "CANA", 18, "0xca0eac34408e4b5906d3e161c73bb4611ff22ca1"],
    [130, "CANA", 18, "0x614b641b6b59d290b1e8412426fe37e342aade3e"],
    [1890, "LL", 18, "0x519d3443cacc61bd844546edaea48e5502021802"],
    [1, "XAUt", 6, "0x68749665ff8d2d112fa859aa293f07a622782f38"],
    [1, "BTC.b", 8, "0xb0f70c0bd6fd87dbeb7c10dc692a2a6106817072"],
    [43111, "hemiBTC", 8, "0xaa40c0c7644e0b2b224509571e10ad20d9c4ef28"],
    [43111, "cbBTC", 8, "0x1596be338b999e2376675c908168a7548c8b0525"],
    [43111, "HEMI", 18, "0x99e3de3817f6081b2568208337ef83295b7f591d"],
    [4326, "WSOL", 9, "0x9a96e366f6b2ed5850a38b58d355a80afd998411"],
    [4326, "MegaSIR", 12, "0x9367a0c482703d8d9bda995b03f8e71056a72500"],
    [8453, "SPOT", 9, "0x8f2e6758c4d6570344bd5007dec6301cd57590a0"],
    [10, "0xBTC", 8, "0xe0bb0d3de8c10976511e5030ca403dbf4c25165b"],
  ] as const)("pins the %i %s deployment and base units", (chainId, pay, decimals, address) => {
    const trade = { ...input, chainId, pay, receive: "WETH", protocol: "v3", amount: "1" } as const;
    const quote = buildSwapQuote(trade, "Uniswap V3", "0.1", startedAt);
    expect(quote.amountIn).toBe(10n ** BigInt(decimals));
    expect(quote.approval?.to.toLowerCase()).toBe(address);
    expect(quote.tx.value).toBe(0n);
  });

  it.each(["UNI", "COMP", "GTC", "FORTH", "BTRST"] as const)(
    "rejects Ethereum %s's unlimited uint96 allowance and values beyond that bound",
    (pay) => {
      for (const amount of ["79228162514.264337593543950335", "79228162514.264337593543950336"]) {
        expect(() => buildSwapQuery({ ...input, amount, pay })).toThrow(/range/);
      }
    },
  );

  it("wraps and unwraps without routing or granting allowances on every supported mainnet", () => {
    const otherWeth = new Map<number, string>([
      [1, weth],
      [288, "0xdeaddeaddeaddeaddeaddeaddeaddeaddead0000"],
      [1890, "0x7ebef2a4b1b09381ec5b9df8c5c6f2dbeca59c73"],
      [42161, "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"],
      [59144, "0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f"],
      [2818, "0x5300000000000000000000000000000000000011"],
      [4663, "0x0bd7d308f8e1639fab988df18a8011f41eacad73"],
      [747474, "0xee7d8bcfb72bc1880d0cf19822eb0a2e6577ab62"],
      [167000, "0xa51894664a773981c6c112c43ce576f315d5b1b6"],
      [324, "0x5aea5775959fbc2557cc8789bc1bf90a239d9a91"],
    ]);
    for (const chainId of chains) {
      const address = otherWeth.get(chainId) ?? wrapped;
      const fields = { chainId, amount: "0.000000000000000001" };
      const wrap = buildWethCall({ ...fields, action: "wrap" });
      expect(wrap.tx.to.toLowerCase()).toBe(address.toLowerCase());
      expect(wrap.tx.value).toBe(1n);
      expect(wrap.tx.data).toBe("0xd0e30db0");
      const unwrap = buildWethCall({ ...fields, action: "unwrap" });
      expect(unwrap.tx.to).toBe(wrap.tx.to);
      expect(unwrap.tx.value).toBe(0n);
      expect(unwrap.tx.data).toBe("0x2e1a7d4d" + "1".padStart(64, "0"));
    }
    const fields = { chainId: 130, action: "wrap", amount: "1" } as const;
    for (const amount of ["0", "-1", "0.0000000000000000001"]) {
      expect(() => buildWethCall({ ...fields, amount })).toThrow();
    }
    expect(() => buildWethCall({ ...fields, action: "send" as never })).toThrow(/unwrap/);
    expect(() => buildWethCall({ ...fields, chainId: 1301 })).toThrow(/mainnet/);
    expect(() => buildWethCall({ ...fields, chainId: 999999999 })).toThrow(/mainnet/);
  });
});

it("rejects every configured router and quoter even across protocol versions", () => {
  const v3 = swapMarket(1, "v3");
  for (const recipient of [v3.routers[0]!.address, v3.quoter!, ...SWAP_ROUTERS.map((x) => x.address)]) {
    expect(() => buildSwapQuery({ ...input, recipient })).toThrow(/recipient/);
    expect(() => buildSwapQuery({ ...input, recipient, pay: "WETH", protocol: "v3" })).toThrow(/recipient/);
  }
});

describe("Uniswap V3 direct ERC-20 trades", () => {
  const trade = { ...input, chainId: 480, pay: "WLD", receive: "USDC", fee: 500 } as const;
  const innerSignature = "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))";

  it("binds the World Chain pool fee, minimum, recipient and deadline to a single zero-value call", () => {
    const query = buildSwapQuery(trade);
    expect(query.quoter?.toLowerCase()).toBe("0x10158d43e6cc414dee1bd1eb0efc6a5cbcff244c");
    expect(query.path.map((token) => token.toLowerCase())).toEqual([
      "0x2cfc85d8e48f8eab294be644d9e25c3030863003",
      "0x79a02482a880bce3f13e09da970dc34db4cd24d1",
    ]);
    expect(query.data.slice(0, 10)).toBe("0xc6a5026a");
    expect(decodeCall(query.data, query.signature).args).toEqual([
      [...query.path, "125000000000000000", 500, "0"],
    ]);
    const quote = buildSwapQuote(trade, "Uniswap V3", "2", startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0x091ad9e2e6e5ed44c1c66db50e49a601f9f36cf6");
    expect(quote.tx.value).toBe(0n);
    expect(quote.tx.data.slice(0, 10)).toBe("0x5ae401dc");
    const [deadline, calls] = decodeCall(quote.tx.data, "multicall(uint256,bytes[])").args as [
      string,
      string[],
    ];
    expect(deadline).toBe(String(startedAt + 600));
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(0, 10)).toBe("0x04e45aaf");
    expect(decodeCall(calls[0], innerSignature).args).toEqual([
      [...query.path, 500, recipient, "125000000000000000", "1990000", "0"],
    ]);
    expect(quote.approval?.to).toBe(query.path[0]);
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "125000000000000000"]);
  });

  it.each([
    [
      288,
      "USDC.e",
      "0x66a2a913e447d6b4bf33efbec43aaef87890fbbc",
      "0x759e8b0cb9d65291e258ae3e043258ae1dd0df16",
      "0x483fc90ddc7ac847d4a752055dcf73483b6d97fd",
    ],
    [
      1890,
      "USDC.e",
      "0x18fb38404dadee1727be4b805c5b242b5413fa40",
      "0xaa52bb8110fe38d0d2d2af0b85c3a3ee622ca455",
      "0x5911cb3633e764939edc2d92b7e1ad375bb57649",
    ],
    [
      43111,
      "USDC.e",
      "0xad11a8beb98bbf61dbb1aa0f6d6f2ecd87b35afa",
      "0x864ddc9b50b9a0df676d826c9b9ede9f8913a160",
      "0xcba55304013187d49d4012f4d7e4b63a04405cd5",
    ],
    [
      167000,
      "USDC.e",
      "0x07d83526730c7438048d55a4fc0b850e2aab6f0b",
      "0xdd489c75be1039ec7d843a6ac2fd658350b067cf",
      "0x807f4e281b7a3b324825c64ca53c69f0b418de40",
    ],
    [
      324,
      "USDC",
      "0x1d17cbcf0d6d143135ae902365d2e5e2a16538d4",
      "0x99c56385dabce3e81d8499d0b8d0257abc07e8a3",
      "0x8cb537fc92e26d8ebbb760e632c95484b6ea3e28",
    ],
  ] as const)(
    "pins V3-only markets and rejects V2 paths on chain %i",
    (chainId, receive, stable, router, quoter) => {
      const trade = { ...input, chainId, pay: "WETH" } as const;
      expect(hasV2(chainId)).toBe(false);
      expect(swapMarket(chainId).protocol).toBe("v3");
      const quote = buildSwapQuote(trade, "Uniswap V3", "1.000001", startedAt);
      expect(quote.tx.to.toLowerCase()).toBe(router);
      expect(buildSwapQuery(trade).quoter?.toLowerCase()).toBe(quoter);
      expect(quote.receive.symbol).toBe(receive);
      expect(quote.path[1].toLowerCase()).toBe(stable);
      expect(quote.minimumOut).toBe(995001n);
      expect(quote.tx.value).toBe(0n);
      expect(quote.approval?.to).toBe(swapMarket(chainId).weth);
      expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "125000000000000000"]);
      for (const recipient of [router, quoter, stable]) {
        expect(() => buildSwapQuery({ ...trade, recipient })).toThrow(/recipient/);
      }
      expect(() => buildSwapQuery({ ...trade, pay: "ETH" })).toThrow(/asset/);
      expect(() => buildSwapQuery({ ...trade, via: "USDT" })).toThrow(/direct/);
      expect(() => buildSwapQuery({ ...trade, protocol: "v2" })).toThrow(/protocol/);
      expect(() => buildSwapQuery({ ...trade, protocol: "velodrome" })).toThrow(/protocol/);
      expect(() => buildSwapQuote(trade, "Uniswap V2", "1", startedAt)).toThrow(/router/);
    },
  );

  it("offers a WETH route on every verified V3 deployment without sending native ETH", () => {
    const chains = [
      1, 10, 8453, 42161, 130, 7777777, 480, 57073, 59144, 1868, 4326, 4663, 167000, 324, 43111, 1890, 288,
    ] as const;
    for (const chainId of chains) {
      const route = { ...input, chainId, protocol: "v3", pay: "WETH" } as const;
      const quote = buildSwapQuote(route, "Uniswap V3", "1", startedAt);
      expect(quote.receive.symbol).toBe(swapMarket(chainId).defaultReceive);
      expect(quote.approval?.to).toBe(swapMarket(chainId).weth);
      expect(quote.tx.value).toBe(0n);
      expect(quote.tx.to).not.toBe(buildSwapQuery(route).quoter);
    }
    expect(buildWethCall({ chainId: 480, action: "wrap", amount: "1" }).tx.to).toBe(
      "0x4200000000000000000000000000000000000006",
    );
  });

  it("rejects native input, reserved router recipients, unverified venues and unsupported routes", () => {
    for (const recipient of ["1", "2"].map((n) => "0x" + n.padStart(40, "0"))) {
      expect(() => buildSwapQuery({ ...trade, recipient })).toThrow(/recipient/);
    }
    expect(() => buildSwapQuery({ ...trade, fee: 123 as never })).toThrow(/fee/);
    expect(() => buildSwapQuery({ ...trade, pay: "ETH" })).toThrow(/supported asset/);
    expect(() => buildSwapQuery({ ...trade, via: "WETH" })).toThrow(/direct/);
    expect(() => buildSwapQuery({ ...trade, protocol: "v2" })).toThrow(/fee/);
    expect(() => buildSwapQuery({ ...trade, chainId: 34443, protocol: "v3" })).toThrow(/protocol/);
    expect(() => buildSwapQuery({ ...input, fee: 500 })).toThrow(/fee/);
    expect(() => buildSwapQuery({ ...input, stable: true })).toThrow(/pool type/);
  });
});

describe("Mode Velodrome trades", () => {
  const mode = { ...input, chainId: 34443, via: "MODE" } as const;

  it("encodes the three-field Mode routes identically for quoting and sending ETH", () => {
    const query = buildSwapQuery(mode);
    const [start, middle, end] = query.path;
    expect(middle.toLowerCase()).toBe("0xdfc7c877a950e49d2610114102175a06c2e3167a");
    expect(end.toLowerCase()).toBe("0xd988097fb8612cc24eec14542bc03424c656005f");
    const legs = [
      [start, middle, false],
      [middle, end, false],
    ];
    expect(decodeCall(query.data, "getAmountsOut(uint256,(address,address,bool)[])").args).toEqual([
      "125000000000000000",
      legs,
    ]);
    const quote = buildSwapQuote(mode, "Velodrome", "3", startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45");
    expect(quote.tx.value).toBe(125000000000000000n);
    expect(quote.approval).toBeUndefined();
    const signature = "swapExactETHForTokens(uint256,(address,address,bool)[],address,uint256)";
    expect(decodeCall(quote.tx.data, signature).args).toEqual([
      "2985000",
      legs,
      recipient,
      String(startedAt + 600),
    ]);
  });

  it("encodes stable token swaps, six-decimal approvals and native output on the Mode router", () => {
    const trade = { ...input, chainId: 34443, pay: "USDT", receive: "USDC", stable: true } as const;
    const quote = buildSwapQuote(trade, "Velodrome", "0.125", startedAt);
    expect(quote.tx.value).toBe(0n);
    expect(quote.signature).toBe(
      "swapExactTokensForTokens(uint256,uint256,(address,address,bool)[],address,uint256)",
    );
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "125000",
      "124375",
      [[...quote.path, true]],
      recipient,
      String(startedAt + 600),
    ]);
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "125000"]);
    const native = buildSwapQuote({ ...trade, receive: "ETH", stable: false }, "Velodrome", "1", startedAt);
    expect(native.signature).toBe(
      "swapExactTokensForETH(uint256,uint256,(address,address,bool)[],address,uint256)",
    );
  });
});

describe("additional token deployments", () => {
  it.each([
    [42161, "RLC", "0.000000001", "0xe575586566b02a16338c199c23ca6d295d794e66"],
    [8453, "cbXRP", "0.000001", "0xcb585250f852c6c6bf90434ab21a00f02833a4af"],
    [4663, "cbBTC", "0.00000001", "0xcec185eb182c47d1ba1efc84e6959e18cd620be4"],
    [130, "USDT0", "0.000001", "0x9151434b16b9763660705744891fa906f660ecc5"],
  ] as const)("uses the local contract and exact base units for %i %s", (chainId, pay, amount, address) => {
    const quote = buildSwapQuote({ ...input, chainId, pay, amount }, "Uniswap V2", "1", startedAt);
    expect(quote.amountIn).toBe(1n);
    expect(quote.approval?.to.toLowerCase()).toBe(address);
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "1"]);
  });

  it("keeps the Ethereum QNT token separate from similarly named assets on Robinhood Chain", () => {
    expect(buildSwapQuery({ ...input, pay: "QNT" }).pay.symbol).toBe("QNT");
    expect(() => buildSwapQuery({ ...input, chainId: 4663, pay: "QNT" })).toThrow(/asset/);
  });

  it("keeps native and bridged USDC balances distinct on every market that supports both", () => {
    for (const [chainId, pay, address] of [
      [10, "USDC.e", "0x7f5c764cbc14f9669b88837ca1490cca17c31607"],
      [42161, "USDC.e", "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8"],
      [8453, "USDbC", "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca"],
      [57073, "USDC.e", "0xf1815bd50389c46847f0bda824ec8da914045d14"],
    ] as const) {
      const trade = { ...input, chainId, pay, receive: "USDC", amount: "0.000001" } as const;
      const quote = buildSwapQuote(trade, "Uniswap V2", "0.000001", startedAt);
      expect(quote.approval?.to.toLowerCase()).toBe(address);
      expect(quote.path[0]).not.toBe(quote.path[1]);
      expect(quote.amountIn).toBe(1n);
      expect(quote.minimumOut).toBe(1n);
    }
  });

  it("separates Base ZORA from community tokens on Zora and preserves BTC token units", () => {
    const base = buildSwapQuery({ ...input, chainId: 8453, pay: "ZORA" });
    expect(base.path[0].toLowerCase()).toBe("0x1111111111166b7fe7bd91427724b487980afc69");
    expect(() => buildSwapQuery({ ...input, chainId: 7777777, pay: "ZORA" })).toThrow(/Zora/);
    const zora = buildSwapQuery({ ...input, chainId: 7777777, pay: "ENJOY", receive: "IMAGINE" });
    expect(zora.path.map((address) => address.toLowerCase())).toEqual([
      "0xa6b280b42cb0b7c4a4f789ec6ccc3a7609a1bc39",
      "0x078540eecc8b6d89949c9c7d5e8e91eab64f6696",
    ]);
    const uni = buildSwapQuery({ ...input, chainId: 130, pay: "tBTC", receive: "WBTC" });
    expect(uni.pay.decimals).toBe(18);
    expect(uni.receive.decimals).toBe(8);
  });

  it("keeps Ink Velodrome tuples and approvals separate from its Uniswap deployments", () => {
    const trade = {
      ...input,
      chainId: 57073,
      protocol: "velodrome",
      pay: "USDC.e",
      receive: "USDC",
      stable: true,
    } as const;
    const quote = buildSwapQuote(trade, "Velodrome", "0.125", startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45");
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "125000"]);
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "125000",
      "124375",
      [[...quote.path, true]],
      recipient,
      String(startedAt + 600),
    ]);
    expect(() => buildSwapQuote(trade, "Uniswap V2", "1", startedAt)).toThrow(/router/);
    expect(() => buildSwapQuery({ ...trade, chainId: 59144 })).toThrow(/protocol/);
    for (const protocol of ["v2", "v3"] as const) {
      expect(() => buildSwapQuery({ ...trade, protocol })).toThrow(/pool type/);
      const other = { ...trade, protocol, stable: undefined, recipient: quote.tx.to };
      expect(() => buildSwapQuery(other)).toThrow(/recipient/);
      const router = swapMarket(57073, protocol).routers[0].address;
      expect(() => buildSwapQuery({ ...trade, recipient: router })).toThrow(/recipient/);
    }
  });
});

describe("additional exact-input markets", () => {
  it.each([
    [
      747474,
      "SushiSwap V2",
      "0x69cc349932ae18ed406eeb917d79b9b3033fb68e",
      "0x203a662b0bd271a6ed5a60edfbd04bfce608fd36",
    ],
    [
      2818,
      "BulbaSwap V2",
      "0x81606e6f8aad6c75c2f383ea595c2b9f8ce8ae3a",
      "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b",
    ],
    [
      4663,
      "Uniswap V2",
      "0x89e5db8b5aa49aa85ac63f691524311aeb649eba",
      "0x5fc5360d0400a0fd4f2af552add042d716f1d168",
    ],
    [
      480,
      "Uniswap V2",
      "0x541ab7c31a119441ef3575f6973277de0ef460bd",
      "0x79a02482a880bce3f13e09da970dc34db4cd24d1",
    ],
  ] as const)("pins the V2 router and default stablecoin on chain %i", (chainId, router, address, stable) => {
    const trade = { ...input, chainId, protocol: "v2" } as const;
    const quote = buildSwapQuote(trade, router, "3.000001", startedAt);
    expect(hasV2(chainId)).toBe(true);
    expect(quote.tx.to.toLowerCase()).toBe(address);
    expect(quote.path[1].toLowerCase()).toBe(stable);
    expect(quote.minimumOut).toBe(2985001n);
    expect(quote.tx.value).toBe(125000000000000000n);
    expect(() => buildSwapQuery({ ...trade, recipient: address })).toThrow(/recipient/);
    if (chainId === 2818 || chainId === 747474) {
      expect(() => swapMarket(chainId, "v3")).toThrow(/protocol/);
    } else {
      const v3 = { ...trade, protocol: "v3", pay: "WETH" } as const;
      expect(() => buildSwapQuery({ ...v3, recipient: address })).toThrow(/recipient/);
      expect(buildSwapQuery(v3).path).toEqual(quote.path);
    }
  });

  it("uses the Vault Bridge WETH on Katana and keeps vb tokens local to Katana", () => {
    const trade = { ...input, chainId: 747474 } as const;
    const quote = buildSwapQuote(trade, "SushiSwap V2", "1", startedAt);
    expect(quote.path[0].toLowerCase()).toBe("0xee7d8bcfb72bc1880d0cf19822eb0a2e6577ab62");
    expect(quote.receive.symbol).toBe("vbUSDC");
    expect(() => buildSwapQuery({ ...trade, receive: "USDC" })).toThrow(/asset/);
    expect(() => buildSwapQuery({ ...input, receive: "vbUSDC" })).toThrow(/asset/);
    const sell = buildSwapQuery({
      ...trade,
      pay: "vbWBTC",
      amount: "0.00000001",
      via: "vbUSDT",
      receive: "vbUSDC",
    });
    expect(sell.amountIn).toBe(1n);
    expect(sell.path.map((token) => token.toLowerCase())).toEqual([
      "0x0913da6da4b42f538b445599b46bb4622342cf52",
      "0x2dca96907fde857dd3d816880a0df407eeb2d2f2",
      "0x203a662b0bd271a6ed5a60edfbd04bfce608fd36",
    ]);
  });

  it("uses a classic volatile pool and eight-decimal MTL on Metal L2", () => {
    const trade = { ...input, chainId: 1750, pay: "MTL", receive: "USDC.e", amount: "0.00000001" } as const;
    const quote = buildSwapQuote(trade, "Velodrome", "1", startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45");
    expect(quote.path.map((token) => token.toLowerCase())).toEqual([
      "0xbcfc435d8f276585f6431fc1b9ee9a850b5c00a9",
      "0x51e85d70944256710cb141847f1a04f568c1db0e",
    ]);
    expect(quote.receive.symbol).toBe("USDC.e");
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "1"]);
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "1",
      "995000",
      [[...quote.path, false]],
      recipient,
      String(startedAt + 600),
    ]);
    expect(() => buildSwapQuery({ ...trade, receive: "USDC" })).toThrow(/asset/);
    expect(() => buildSwapQuote(trade, "Uniswap V2", "1", startedAt)).toThrow(/router/);
    expect(() => buildSwapQuery({ ...trade, protocol: "v3" })).toThrow(/protocol/);
  });

  it("uses separate contracts for bridged and native stablecoins on Morph", () => {
    const q = buildSwapQuote(
      { ...input, chainId: 2818, pay: "USDT.e", receive: "USDT0", via: "USDC" },
      "BulbaSwap V2",
      "0.125",
      startedAt,
    );
    expect(q.amountIn).toBe(125000n);
    expect(q.path.map((t) => t.toLowerCase())).toEqual([
      "0xc7d67a9cbb121b3b0b9c053dd9f469523243379a",
      "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b",
      "0xe7cd86e13ac4309349f30b3435a9d337750fc82d",
    ]);
    expect(q.approval?.to).toBe(q.path[0]);
    expect(decodeCall(q.approval!.data).args).toEqual([q.tx.to, "125000"]);
    expect(() => buildSwapQuery({ ...input, chainId: 4663, pay: "USDC" })).toThrow(/asset/);
  });
});

describe("Soneium and MegaETH", () => {
  it("defaults to bridged USDC.e or MegaUSD with the correct address, precision and V2 router", () => {
    const wrapped = "0x4200000000000000000000000000000000000006";
    for (const [chainId, symbol, token, router, units] of [
      [
        1868,
        "USDC.e",
        "0xba9986d2381edf1da03b0b9c1f8b00dc4aacc369",
        "0x273f68c234fa55b550b40e563c4a488e0d334320",
        10n ** 6n,
      ],
      [
        4326,
        "USDm",
        "0xfafddbb3fc7688494971a79cc65dca3ef82079e7",
        "0xb73055db2b3a3eae87a331dd88e4a80b43602690",
        10n ** 18n,
      ],
    ] as const) {
      const trade = { ...input, chainId };
      const quote = buildSwapQuote(trade, "Uniswap V2", "1", startedAt);
      expect(quote.path.map((t) => t.toLowerCase())).toEqual([wrapped, token]);
      expect(quote.receive.symbol).toBe(symbol);
      expect(quote.amountOut).toBe(units);
      expect(quote.minimumOut).toBe((units * 995n) / 1000n);
      expect(quote.tx.to.toLowerCase()).toBe(router);
      expect(quote.tx.value).toBe(125000000000000000n);
      expect(quote.approval).toBeUndefined();
      const v3 = buildSwapQuery({ ...trade, protocol: "v3", pay: "WETH" });
      expect(v3.path).toEqual(quote.path);
      expect(() => buildSwapQuery({ ...trade, receive: "USDC" })).toThrow(/asset/);
      expect(() => buildSwapQuery({ ...trade, protocol: "velodrome" })).toThrow(/protocol/);
    }
  });

  it("distinguishes token units and restricts approvals to the input asset and selected venue", () => {
    const trade = {
      ...input,
      chainId: 4326,
      pay: "USDT0",
      amount: "0.000001",
      receive: "USDm",
      protocol: "v3",
      fee: 500,
    } as const;
    const quote = buildSwapQuote(trade, "Uniswap V3", "0.000000000000000001", startedAt);
    expect(quote.approval?.to.toLowerCase()).toBe("0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb");
    expect(decodeCall(quote.approval!.data).args).toEqual([quote.tx.to, "1"]);
    expect(quote.minimumOut).toBe(1n);
    expect(quote.tx.value).toBe(0n);
    expect(() => buildSwapQuery({ ...trade, amount: "0.0000001" })).toThrow(/6 decimal/);
    expect(() => buildSwapQuery({ ...trade, receive: "mUSD" })).toThrow(/MegaETH/);
    expect(() => buildSwapQuery({ ...trade, chainId: 1868 })).toThrow(/Soneium/);
    const linea = buildSwapQuery({ ...input, chainId: 59144, pay: "mUSD", amount: "0.000001" });
    expect(linea.amountIn).toBe(1n);
    const soneium = buildSwapQuery({ ...input, chainId: 1868, pay: "rETH" });
    expect(soneium.pay.pathToken.toLowerCase()).toBe("0x94cac393f3444cef63a651ffc18497e7e8bd036a");
    expect(soneium.amountIn).toBe(125000000000000000n);
  });
});
