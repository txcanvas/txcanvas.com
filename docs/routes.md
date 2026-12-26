# Swap

Swap prepares exact-input swaps on one chain at a time. See [Bridge](bridge.md) for moving assets across chains. Mainnets start offline. Changing the chain or its online setting clears the form. Swaps and WETH conversions are disabled on testnets and on mainnets without a listed market.

## Networks and assets

OP Mainnet USDT and [USDT0](oft.md) have different contracts. For a direct USDT0 transfer, verify the OFT-compatible token before choosing a swap.

| Network | Routers | Pay and receive assets |
| --- | --- | --- |
| Ethereum Mainnet · 1 | Uniswap V2, SushiSwap V2, Uniswap V3 | ETH, USDC, 0xBTC, 1INCH, AAVE, ABT, ACX, ADX, AGLD, AIOZ, AJNA, ALCX, ALI, ALT, AMKT, ANKR, APE, API3, APU, ARB, ARPA, ATH, AUSD, AXL, AXS, AZUR, BADGER, BAL, BAND, BANK, BAT, BICO, BLUR, BNT, BOBA, BOBO, BOSON, BRIGHT, BRZ, BTRST, CAKE, CELR, CIOTX, COMP, COW, CRV, CTRAVL, CTSI, CTX, CVC, CVX, DAI, DF, DIA, DIMO, DNT, DOLA, DPI, DRV, DYDX, EIGEN, EL, ENA, ENS, EPOCH, ETHFI, ETHx, EUL, EURC, FARM, FBTC, FIS, FLAY, FOAM, FORT, FORTH, FOX, FXN, GFI, GHO, GHST, GIV, GLM, GNO, GRG, GRT, GTC, GYFI, HAUS, ICNT, ILV, IMX, INJ, IOTX, IPOR, IPT, JASMY, KBTC, KNC, KRL, LBTC, LCX, LDO, LINK, LITKEY, LPF, LPT, LQTY, LRC, LUSD, MANA, MASK, MASQ, MET, MLN, MORPHO, MTL, MUGLOO, MVP, NCT, NMR, OGN, OLAS, PENDLE, PEPE, PERP, POL, POLS, POOL, PREMIA, PRO, PSTAKE, PYUSD, QNT, QUICK, RAI, RARI, REQ, RLC, RLUSD, RNBW, RPL, RSR, RSS3, SAFE, SAND, SEAM, SHIB, SIPHER, SKL, SKY, SMT, SNT, SNX, SOSO, SPELL, SPOT, SSV, STORJ, SUDO, SUKU, SUPER, SUSHI, SYND, SYRUP, Silo, T, THALES, TOWNS, TRAC, TRALA, TRB, UBI, UDT, UMA, UNI, USAT, USD3, USDG, USDS, USDT, USDe, USDtb, VIRTUAL, VITA, VSP, WAMPL, WBTC, WCT, WLD, WOO, XYO, YFI, YGG, ZKC, ZRO, ZRX, ZUN, aCRV, bwAJNA, cbBTC, cbETH, cirBTC, crvUSD, eBTC, ePendle, eUSD, ezETH, fxUSD, iFARM, mUSD, osETH, pufETH, rETH, rsETH, sDAI, sUSDe, syrupUSDT, tBTC, wPOKT, weETH, wstETH |
| OP Mainnet · 10 | Uniswap V2, SushiSwap V2, Uniswap V3 | ETH, USDC, LINK, WBTC, OP, UNI, AAVE, wstETH, DAI, USDT, USDT0, rETH, USDC.e, sUSD, LUSD, SNX, cbETH, BAL, CRV, LDO, ENS, SUSHI, YFI, PENDLE, RPL, crvUSD, sDAI, PEPE, 1INCH, ACX, AJNA, AMKT, ARPA, ATH, BANK, BICO, BOBA, BOSON, BTRST, CTSI, DF, DIMO, DOLA, FIS, FOAM, FOX, GIV, GRG, GTC, HAUS, KNC, KRL, LRC, MASK, MET, OLAS, PERP, POOL, PREMIA, RAI, SIPHER, SMT, SNT, SUKU, Silo, T, THALES, TRB, UDT, UMA, VITA, WCT, WOO, XYO, ZRX, ZUN, CYBER, DRV, KBTC, WLD, ZRO, 0xBTC, aCRV, BRIGHT, BRZ, bwAJNA, ePendle, EPOCH, IPT, LITKEY, LPF, UBI, VSP |
| Base · 8453 | Uniswap V2, SushiSwap V2, Uniswap V3 | ETH, USDC, LINK, cbBTC, EURC, UNI, AAVE, wstETH, DAI, USDT, cbETH, USDbC, GHO, weETH, ezETH, AERO, ZORA, wrsETH, LBTC, tBTC, rETH, LUSD, BAL, CRV, GRT, SUSHI, YFI, PENDLE, RPL, crvUSD, sDAI, SNX, PEPE, syrupUSDC, 1INCH, ABT, ADX, AJNA, ALI, ALT, AMKT, ARPA, ATH, BICO, BOBA, BOSON, BTRST, CTSI, CTX, DF, DIMO, DOLA, FARM, FLAY, FOAM, FORT, FORTH, FOX, FXN, GFI, GHST, GRG, IOTX, IPOR, KNC, KRL, LCX, LQTY, LRC, MASK, MASQ, MET, MLN, MORPHO, NCT, OGN, OLAS, PERP, POLS, POOL, PRO, PSTAKE, QUICK, RSR, RSS3, SIPHER, SMT, SNT, SUDO, Silo, THALES, TRAC, TRB, UDT, VITA, WAMPL, XYO, YGG, ZRX, ZUN, AUSD, AVNT, cbADA, CBDOGE, cbHYPE, cbLTC, cbXRP, cbZEC, DEGEN, DRV, KAITO, ODOS, RSC, SEAM, SUPER, TAO, VIRTUAL, WCT, WELL, ZRO, 0xBTC, APU, AZUR, BOBO, BRZ, bwAJNA, CIOTX, EPOCH, eUSD, fxUSD, GYFI, ICNT, iFARM, LITKEY, RNBW, SOSO, SPOT, SYND, TOWNS, USD3, wPOKT, ZKC, VSP, COMP |
| Arbitrum One · 42161 | Uniswap V2, SushiSwap V2, Uniswap V3 | ETH, USDC, LINK, WBTC, cbBTC, ARB, UNI, AAVE, wstETH, DAI, USDT0, rETH, USDC.e, weETH, GHO, ezETH, LUSD, tBTC, rsETH, USDG, 1INCH, ACX, AGLD, AIOZ, ALI, ANKR, APE, API3, ATH, AUSD, AXL, AXS, BADGER, BAL, BAT, BICO, BLUR, BNT, CAKE, cbETH, CELR, COW, CRV, CTSI, CTX, CVC, CVX, DIA, DNT, DPI, DRV, DYDX, EIGEN, ENA, ENS, ETHFI, EURC, FARM, FIS, FORT, FOX, GMX, GNO, GRT, GTC, ILV, IMX, INJ, JASMY, KRL, LDO, LPT, LQTY, LRC, MAGIC, MANA, MASK, MLN, MORPHO, NCT, NMR, OGN, PENDLE, PEPE, PERP, POL, POLS, PRO, PYUSD, QNT, RAI, RARI, REQ, RLC, RPL, RSR, SAND, SHIB, SKL, SKY, SNT, SNX, SPELL, SSV, STORJ, SUPER, SUSHI, T, TRB, UMA, USDS, VIRTUAL, WAMPL, WOO, YFI, ZRO, ZRX |
| Unichain · 130 | Uniswap V2, Uniswap V3 | ETH, USDC, LINK, UNI, AAVE, wstETH, DAI, USDT, WBTC, tBTC, SNX, LUSD, rETH, cbETH, ezETH, BAL, CRV, LDO, ENS, GRT, SUSHI, YFI, PEPE, 1INCH, ABT, ACX, ALI, ALT, ARPA, BOBA, BTRST, CTSI, CTX, FARM, FIS, FORTH, FOX, GHST, GRG, GTC, IOTX, LCX, LQTY, LRC, MASK, MLN, NCT, OGN, PERP, PRO, PSTAKE, RAI, RSR, SNT, SUKU, T, TRAC, TRB, UMA, WAMPL, WOO, XYO, YGG, ZRX, ADX, AGLD, AIOZ, ALCX, ANKR, APE, API3, ARB, ATH, AXL, AXS, BADGER, BAND, BAT, BICO, BLUR, BNT, cbBTC, CELR, COW, CVC, CVX, DIA, DNT, DPI, DYDX, EIGEN, ENA, ETHFI, EUL, EURC, FORT, GFI, GLM, GNO, ILV, IMX, INJ, JASMY, KBTC, KNC, KRL, LPT, MANA, NMR, POL, POLS, PYUSD, QNT, QUICK, RARI, REQ, RLC, SAFE, SAND, SHIB, SKL, SKY, SPELL, STORJ, SUPER, SYRUP, TAO, USDG, USDS, USDT0, ZRO, APU, COMP |
| Zora · 7777777 | Uniswap V2, Uniswap V3 | ETH, USDzC, LINK, ENJOY, IMAGINE |
| World Chain · 480 | Uniswap V2, Uniswap V3 | ETH, USDC, WLD, WBTC, LINK, TAO, MVP |
| Mode Mainnet · 34443 | Velodrome | ETH, USDC, MODE, USDT, WBTC, UNI, DAI, ezETH, AAVE, BAL, LINK, sDAI, SNX, SMT, bwAJNA |
| Ink · 57073 | Uniswap V2, Uniswap V3, Velodrome | ETH, USDC, LINK, USDC.e, USDT0, rETH, USDG, KBTC, KHYPE, PYUSD, XAUT0 |
| Linea · 59144 | Uniswap V2, SushiSwap V2, Uniswap V3 | ETH, USDC, LINK, LINEA, WBTC, USDT, wstETH, ezETH, weETH, wrsETH, mUSD |
| Soneium · 1868 | Uniswap V2, Uniswap V3 | ETH, USDC.e, USDT, ASTR, LINK, wstETH, rETH, EL, SUPER, TRALA, QUICK |
| MegaETH · 4326 | Uniswap V2, Uniswap V3 | ETH, USDm, USDT0, MEGA, LINK, WBTC, LBTC, wstETH, ezETH, rsETH, wrsETH, pufETH, USDe, sUSDe, BTC.b, CUSD, STCUSD, USDmY, WSOL, wiTRY, MegaSIR |
| Morph · 2818 | BulbaSwap V2 | ETH, USDC, USDT0, WBTC, DAI, weETH, USDC.e, USDT.e |
| Robinhood Chain · 4663 | Uniswap V2, Uniswap V3 | ETH, USDG, cbBTC |
| Katana · 747474 | SushiSwap V2 | ETH, vbUSDC, vbUSDT, vbWBTC, vbUSDS, KAT, AUSD, LBTC, weETH, wstETH, MORPHO, POL, SUSHI, YFI |
| Metal L2 · 1750 | Velodrome | ETH, USDC.e, MTL, CTRAVL, MUGLOO |
| Taiko Mainnet · 167000 | Uniswap V3 | WETH, USDC.e, USDT, TAIKO |
| ZKsync Era · 324 | Uniswap V3 | WETH, USDC, USDT, wstETH, ZK, weETH, sUSDe, wrsETH |
| Hemi · 43111 | Uniswap V3 | WETH, USDC.e, HEMI, hemiBTC, USDT, rsETH, ZRO, BGBTC, brBTC, satUSD, uniBTC, XAUt, WBTC, tBTC, cbBTC, SUSHI, VSP, MET, LINK, bwAJNA, DAI, UNI, AAVE, rETH, COMP |

A listed asset means TxCanvas knows its address and decimals. Any given pool can be missing, empty or unsuitable for a particular trade. **V2 trade** and **Velodrome** handle native ETH using the chain's WETH address in the pool path. **V3 trade** replaces ETH in the table with WETH, a token that requires an allowance.

Ten networks use [Circle's native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses). On Ink, OP, Arbitrum and Morph the bridged version is listed separately as USDC.e. Base uses USDbC for its bridged version. Mode uses a bridged USDC contract. Zora uses [USDzC bridged from Ethereum](https://github.com/Uniswap/smart-order-router/blob/main/src/providers/token-provider.ts#L676-L682) instead. Always check the exact contract and chain before trading. Similarly named bridged tokens can have different addresses and risks.

On Soneium, the initial ETH pair uses **USDC.e**, the network's [bridged USDC](https://docs.soneium.org/docs/builders/contracts). On MegaETH, the initial pair uses **USDm**, [MegaUSD](https://mega.etherscan.io/token/0xFAfDdbb3FC7688494971a79cc65DCa3EF82079E7) with 18 decimals. The [MegaETH token registry](https://github.com/megaeth-labs/mega-tokenlist/blob/main/megaeth.tokenlist.json) spells its symbol USDM. The similarly named [MetaMask USD](https://governance.aave.com/t/arfc-add-metamask-usd-musd-to-aave-v3-core-instance-on-ethereum-and-linea/23097) on Ethereum and Linea uses the symbol **mUSD** and 6 decimals. Both networks use ETH for gas.

**World Chain** opens on V3. Choose **V2 trade** to pay with native ETH or to route through one intermediate token. On **Morph**, use native USDC or USDT0 for [direct transfers](bridge.md). USDC.e and USDT.e have separate balances. On **Robinhood Chain**, the initial output is Global Dollar (USDG). Coinbase Wrapped BTC (cbBTC) is also available. Each network still needs ETH for gas.

**Taiko Mainnet**, **ZKsync Era** and **Hemi** use V3 only. Use **Wrap ETH** to obtain WETH before swapping or select a different input token. The Taiko and Hemi defaults use bridged USDC, displayed as USDC.e. On Hemi this is the Stargate deployment. Hemi cbBTC uses the Ethereum bridge contract. The OFT deployment has a separate balance. Era uses Circle's native USDC. [ZKsync's transaction guidance](https://docs.zksync.io/zksync-protocol/era-vm/transactions/transaction-lifecycle) recommends a priority fee of zero for EIP-1559 drafts.

On **Katana**, the default route uses the [Vault Bridge assets](https://docs.katana.network/katana/technical-reference/contract-addresses/) WETH (vbETH) and vbUSDC. TxCanvas shows the vb prefix on vbUSDC, vbUSDT, vbWBTC and vbUSDS to identify the token contract. Review the underlying lending and bridge risks. Katana’s [wrap and unwrap guide](https://docs.katana.network/katana/how-to/read-balances-and-wrap-eth/) identifies the WETH wrapper used for native ETH.

## Wrap ETH or unwrap WETH

Choose **Wrap ETH** or **Unwrap WETH** on any supported mainnet. Enter the amount with up to 18 decimals and preview the call locally. Both actions use the chain's WETH contract directly and convert equal base-unit amounts. These calls have no liquidity, price, approval or deadline dependency. Reserve ETH for network fees.

- Wrapping calls payable `deposit()` and attaches the input ETH as transaction value.
- Unwrapping calls `withdraw(uint256)` with the input WETH in base units and zero native value.

The [WETH9 interface](https://github.com/gnosis/canonical-weth/blob/master/contracts/WETH9.sol) pays the calling account. If a Safe or forwarder executes the call, it receives the output. Check the actual caller and its ability to accept ETH with limited gas. The unsigned transaction cannot pin that account. These actions use WETH only. [Lido wstETH](https://docs.lido.fi/contracts/wsteth/) is a wrapped staking asset whose value relative to ETH changes.

## Preparing a swap

1. Select the chain, trading protocol, pay token and receive token. Enter the exact amount to spend and a recipient on that same network. Use the arrow button to reverse the pair.
2. Choose a direct pool or, for V2 and Velodrome, a path with one intermediate token. For example, on Base you can select USDC as the input, cbBTC as the output and WETH as the intermediate. This produces the path USDC → WETH → cbBTC. The recipient receives only the final asset.
3. **Offline**, select the router and enter an independent quote for that exact chain, amount and path. Check the original quote time separately. **Preview swap** prepares the call locally.
4. **Online**, enable access in the network menu before entering the trade. **Compare quotes** checks V2 paths on each supported router or checks V3 pool fees on the selected chain. It never combines protocols. On V2 and Velodrome the direct path is always included and a two-hop path is optional. On V3, choose a single pool fee or compare four. A failed or invalid result is unavailable. If every read fails there is no draft.
5. Review the route, full addresses, output, minimum, deadline and calldata. Selecting another result changes the draft. Open a single call in **Builder** for review and fee settings. This handoff never signs, submits a transaction or requests a wallet.

Quotes appear in descending order of final token output. Each read can see a different block. Ranking excludes gas and other network fees. A route with higher output can cost more to execute. Check the price independently. Low liquidity, manipulation, transaction ordering and stale prices can cause substantial losses. Even a reverted swap can cost gas.

## Direct V3 swaps

V3 supports ERC-20 pairs, including WETH. Wrap ETH separately before a WETH-input swap. WETH outputs stay wrapped until the recipient unwraps them. TxCanvas sends zero native ETH with every V3 swap.

- Select 0.01%, 0.05%, 0.3% or 1% for a direct pool. Online comparison checks these fee tiers independently. A tier can be unavailable for a particular pair. A manual quote must correspond to the selected tier.
- [QuoterV2](https://github.com/Uniswap/v3-periphery/blob/main/contracts/interfaces/IQuoterV2.sol) simulates a swap inside `quoteExactInputSingle`. It is a non-view method on-chain. TxCanvas uses a local read-only ABI declaration for the same selector, exclusively through `eth_call`. The read includes token addresses, input, fee and a zero price limit. The returned gas estimate describes the quote simulation and is excluded from Builder fee settings.
- The [SwapRouter02 call](https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/interfaces/IV3SwapRouter.sol) is `exactInputSingle((tokenIn, tokenOut, fee, recipient, amountIn, amountOutMinimum, 0))`. A [deadline-checked multicall](https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/interfaces/IMulticallExtended.sol) contains just that one call. The minimum limits output loss. The zero price limit selects the router's default bound. Verify the [special recipient behavior](https://github.com/Uniswap/swap-router-contracts/blob/main/contracts/V3SwapRouter.sol) when reviewing external files. TxCanvas rejects addresses 1 and 2 because the router gives them special meanings.
- Approvals target SwapRouter02. QuoterV2 receives no approval. This flow uses neither Permit2 nor Universal Router.

## Velodrome on Mode, Ink and Metal L2

The [Mode](https://github.com/velodrome-finance/superchain-contracts/blob/main/deployment-addresses/mode.json) and [Ink](https://github.com/velodrome-finance/superchain-contracts/blob/main/deployment-addresses/ink.json) deployments use leaf router `0x3a63171DD9BebF4D07BC782FECC7eb0b890C2A45`. Each hop is a [three-field route](https://github.com/velodrome-finance/superchain-contracts/blob/main/src/interfaces/IRouter.sol) with input token, output token and a stable-pool flag. The same route tuples go into `getAmountsOut` and the [swap](https://github.com/velodrome-finance/superchain-contracts/blob/main/src/Router.sol). Choose volatile or stable for the entire path. Mixed pool types and concentrated liquidity are outside this flow. The [Mode deployment script](https://github.com/velodrome-finance/superchain-contracts/blob/main/script/createRootPools/createRootPoolsMode.s.sol) lists volatile WETH/MODE, USDC/MODE and WETH/USDC pools. Confirm current liquidity before trading.

On Ink, select **Velodrome** to use the leaf router separately from Uniswap. The [Ink deployment script](https://github.com/velodrome-finance/superchain-contracts/blob/main/script/createRootPools/createRootPoolsInk.s.sol) creates concentrated liquidity pools only. Its WETH/USDC.e pool cannot be accessed with these tuples. Use this option only after verifying a separate classic pool for every hop. An empty pool list or a failed read gives no online quote.

On **Metal L2**, the [leaf router](https://github.com/velodrome-finance/superchain-contracts/blob/main/deployment-addresses/metal.json) has the same address as on Mode and Ink. The [pool deployment script](https://github.com/velodrome-finance/superchain-contracts/blob/main/script/createRootPools/createRootPoolsMetal.s.sol) identifies WETH and [MTL](https://explorer.metall2.com/token/0xBCFc435d8F276585f6431Fc1b9EE9A850B5C00A9). TxCanvas uses the [bridged USDC.e token](https://explorer.metall2.com/token/0x51E85d70944256710cb141847F1a04f568C1Db0e) as the default output. The script's USDC address is a different deployment. The [Metal explorer](https://explorer.metall2.com/tokens) lists classic WETH/USDC.e and USDC.e/MTL pairs. Verify the exact pool and available reserves before trading.

Mode [token addresses](https://docs.mode.network/user-guides/mainnet-contract-addresses/token-addresses) include WETH at `0x4200000000000000000000000000000000000006`, bridged USDC at `0xd988097fb8612cc24eeC14542bC03424c656005f` and MODE at `0xDfc7C877a950e49D2610114102175A06C2e3167a`. The [Mode token list](https://tokens.coingecko.com/mode/all.json) also identifies MODE as an 18-decimal token.

## V2 calls and allowance review

The [Uniswap V2 router interface](https://github.com/Uniswap/v2-periphery/blob/master/contracts/interfaces/IUniswapV2Router01.sol), [Router02 implementation](https://github.com/Uniswap/v2-periphery/blob/master/contracts/UniswapV2Router02.sol) and [SushiSwap router source](https://etherscan.io/address/0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f#code) define these exact-input calls.

| Direction | Call arguments in order | Native value |
| --- | --- | --- |
| ETH → token | `swapExactETHForTokens(minimumOut, path, recipient, deadline)` | Exact ETH input |
| Token → ETH | `swapExactTokensForETH(amountIn, minimumOut, path, recipient, deadline)` | Zero |
| Token → token | `swapExactTokensForTokens(amountIn, minimumOut, path, recipient, deadline)` | Zero |

Velodrome uses the same parameter order and its tuple routes in place of the V2 address array. These routers wrap native ETH on entry or unwrap WETH on exit.

## Token approvals

For each protocol, token inputs require an allowance from the eventual signer for the selected router. No approval is needed for native ETH or an intermediate token.

**Check allowance** reads the specified owner's allowance online. The signing account can differ from that owner. **Open exact approval in builder** prepares a separate [ERC-20 approval](https://eips.ethereum.org/EIPS/eip-20#approve) for the input token, selected router and exact input in base units. Check the token, spender and signer independently. Revoke an existing allowance and verify it reached zero before replacement. Approval can persist after quote expiry or a failed swap. Recheck it and get a new quote before swapping.

[Ethereum UNI](https://github.com/Uniswap/governance/blob/master/contracts/Uni.sol) and [COMP](https://github.com/compound-finance/compound-governance/blob/main/contracts/Comp.sol) use 96-bit balances and allowances. TxCanvas rejects the unlimited 96-bit allowance and larger values for both tokens. It applies this same conservative limit to Ethereum GTC, FORTH and BTRST. [Ethereum USDT](https://github.com/tethercoin/USDT/blob/master/TetherToken.sol) requires setting a nonzero allowance to zero before replacing it with another nonzero amount. Check the resulting allowance after confirmation.

## Quote protection

- TxCanvas applies a common 112-bit swap amount limit based on [V2 reserve size](https://github.com/Uniswap/v2-core/blob/master/contracts/UniswapV2Pair.sol), including for V3. Amounts must be positive and exact in token units. A `getAmountsOut(uint256,address[])` reply must contain one positive amount per path address, with the original input first. The app cannot verify the fairness of a returned price.
- Choose 0–500 basis points. The allowed loss is `floor(quotedOutput × bps / 10000)` in base units. The minimum is the quote minus that loss. With 200 USDC quoted and 50 bps, the minimum is 199 USDC. Rounding can make protection slightly stricter.
- The 60-second handoff window starts at local preview or online request time. Edits discard results. The router deadline is that timestamp plus 1–30 minutes. Builder and exported bytes retain the fixed deadline. Check your clock and review the deadline before signing or submitting.

## Deployment references

The [market configuration](../packages/core/src/routes.ts) records all contract addresses and decimals. Compare it with the following sources before release.

| Network | V2 router | [WETH](https://github.com/Uniswap/sdks/blob/main/sdks/sdk-core/src/entities/weth9.ts) | Default output for ETH input |
| --- | --- | --- | --- |
| Ethereum | `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| OP | `0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2` | `0x4200000000000000000000000000000000000006` | `0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85` |
| Base | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | `0x4200000000000000000000000000000000000006` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Arbitrum One | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` |
| Unichain | `0x284f11109359a7e1306c3e447ef14d38400063ff` | `0x4200000000000000000000000000000000000006` | `0x078D782b760474a361dDA0AF3839290b0EF57AD6` |
| Zora | `0xa00F34A632630EFd15223B1968358bA4845bEEC7` | `0x4200000000000000000000000000000000000006` | USDzC · `0xCccCCccc7021b32EBb4e8C08314bD62F7c653EC4` |
| [Ink](https://github.com/Uniswap/contracts/blob/main/deployments/json/57073.json) | `0xb3fb126acdd5adca2f50ac644a7a2303745f18b4` | `0x4200000000000000000000000000000000000006` | `0x2D270e6886d130D724215A266106e6832161EAEd` |
| [Linea](https://github.com/Uniswap/contracts/blob/main/deployments/json/59144.json) | `0x8702463e73f74d0b6765abceb314ef07acb92650` | `0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f` | `0x176211869cA2b568f2A7D4EE941E073a821EE1ff` |
| [Soneium](https://github.com/Uniswap/contracts/blob/main/deployments/json/1868.json) | `0x273f68c234fa55b550b40e563c4a488e0d334320` | `0x4200000000000000000000000000000000000006` | USDC.e · `0xbA9986D2381edf1DA03B0B9c1f8b00dc4AacC369` |
| [MegaETH](https://github.com/Uniswap/contracts/blob/main/deployments/json/4326.json) | `0xb73055db2b3a3eae87a331dd88e4a80b43602690` | `0x4200000000000000000000000000000000000006` | USDm · `0xFAfDdbb3FC7688494971a79cc65DCa3EF82079E7` |
| [World Chain](https://github.com/Uniswap/contracts/blob/main/deployments/json/480.json) | `0x541ab7c31a119441ef3575f6973277de0ef460bd` | `0x4200000000000000000000000000000000000006` | `0x79a02482a880bce3f13e09da970dc34db4cd24d1` |
| [Morph](https://docs.bulbaswap.io/appendix/smart-contracts/morph-mainnet) | `0x81606e6f8aad6c75c2f383ea595c2b9f8ce8ae3a` | `0x5300000000000000000000000000000000000011` | `0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b` |
| [Robinhood Chain](https://github.com/Uniswap/contracts/blob/main/deployments/json/4663.json) | `0x89e5db8b5aa49aa85ac63f691524311aeb649eba` | `0x0bd7d308f8e1639fab988df18a8011f41eacad73` | USDG · `0x5fc5360d0400a0fd4f2af552add042d716f1d168` |
| [Katana](https://docs.katana.network/katana/technical-reference/contract-addresses/) | `0x69cC349932ae18ED406eeB917d79b9b3033fB68E` | `0xEE7D8BCFb72bC1880D0Cf19822eB0A2e6577aB62` | vbUSDC · `0x203A662b0BD271A6ed5a60EdFbd04bFce608FD36` |

Morph uses [BulbaSwap Router02](https://explorer.morph.network/address/0x81606E6f8aAD6C75c2f383Ea595c2b9f8ce8aE3a). On [Katana](https://docs.katana.network/katana/core-concepts/core-apps/sushi/), TxCanvas calls the SushiSwap V2 router directly. This path excludes aggregated Everlong quotes. The other rows above show [Uniswap V2 routers](https://developers.uniswap.org/docs/protocols/v2/deployments).

These markets support both Uniswap V2 and SushiSwap V2. Online comparison checks the direct path and any selected intermediate on both routers. A manual quote is valid only for its chosen router. An allowance for one router cannot fund a trade on the other.

| SushiSwap V2 deployment | Additional router |
| --- | --- |
| [Ethereum](https://etherscan.io/address/0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f#code) | `0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F` |
| [OP Mainnet](https://github.com/sushiswap/v2-core/blob/master/deployments/optimism/UniswapV2Router02.json) | `0x2ABf469074dc0b54d793850807E6eb5Faf2625b1` |
| [Base](https://github.com/sushiswap/v2-core/blob/master/deployments/base/UniswapV2Router02.json) | `0x6BDED42c6DA8FBf0d2bA55B2fa120C5e0c8D7891` |
| [Arbitrum One](https://github.com/sushiswap/v2-core/blob/master/deployments/arbitrum/UniswapV2Router02.json) | `0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506` |
| [Linea](https://github.com/sushiswap/v2-core/blob/master/deployments/linea/UniswapV2Router02.json) | `0x2ABf469074dc0b54d793850807E6eb5Faf2625b1` |

Base and Arbitrum share a Uniswap router address. OP and Linea share a SushiSwap router address. Their token contracts, WETH addresses and RPC sessions are chain-specific.

### V3 addresses

The [V3 configuration](../packages/core/src/v3.ts) uses the following mainnet deployments. World Chain uses WETH at `0x4200000000000000000000000000000000000006`. The [Uniswap token provider](https://github.com/Uniswap/smart-order-router/blob/main/src/providers/token-provider.ts#L707-L750) identifies the WLD and WBTC deployments. [Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses) lists World Chain USDC at `0x79A02482A880bCe3F13E09da970dC34dB4cD24D1`.

| Uniswap deployment record | QuoterV2 | SwapRouter02 |
| --- | --- | --- |
| [Ethereum](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments), [OP](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-optimism-deployments), [Arbitrum](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments) | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| [Base](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments) | `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` | `0x2626664c2603336E57B271c5C0b26F421741e481` |
| [Unichain](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-unichain-deployments) | `0x385a5cf5f83e99f7bb2852b6a19c3538b9fa7658` | `0x73855d06de49d0fe4a9c42636ba96c62da12ff9c` |
| [Zora](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-zora-deployments) | `0x11867e1b3348F3ce4FcC170BC5af3d23E07E64Df` | `0x7De04c96BE5159c3b5CeffC82aa176dc81281557` |
| [World Chain](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-world-chain-deployments) | `0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c` | `0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6` |
| [Ink](https://github.com/Uniswap/contracts/blob/main/deployments/json/57073.json) | `0x96b572D2d880cf2Fa2563651BD23ADE6f5516652` | `0x177778F19E89dD1012BdBe603F144088A95C4B53` |
| [Linea](https://github.com/Uniswap/contracts/blob/main/deployments/json/59144.json) | `0x42bE4D6527829FeFA1493e1fb9F3676d2425C3C1` | `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` |
| [Soneium](https://github.com/Uniswap/contracts/blob/main/deployments/json/1868.json) | `0x3e6c707d0125226ff60f291b6bd1404634f00aba` | `0x7e40db01736f88464e5f4e42394f3d5bbb6705b9` |
| [MegaETH](https://github.com/Uniswap/contracts/blob/main/deployments/json/4326.json) | `0x31db60c6a4c71909674094b404597762df424ae7` | `0x48020de9208bafc183f5cad5118ffbe8f0f913f5` |
| [Robinhood Chain](https://github.com/Uniswap/contracts/blob/main/deployments/json/4663.json) | `0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7` | `0xcaf681a66d020601342297493863e78c959e5cb2` |
| [Taiko Mainnet](https://docs.oku.trade/home/extra-information/deployed-contracts) | `0x807F4E281B7A3B324825C64ca53c69F0b418dE40` | `0xdD489C75be1039ec7d843A6aC2Fd658350B067Cf` |
| [ZKsync Era](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-zksync-deployments) | `0x8Cb537fc92E26d8EBBb760E632c95484b6Ea3e28` | `0x99c56385daBCE3E81d8499d0b8d0257aBC07E8A3` |
| [Hemi](https://docs.oku.trade/home/extra-information/deployed-contracts) | `0xcBa55304013187D49d4012F4d7e4B63a04405cd5` | `0x864DDc9B50B9A0dF676d826c9B9EDe9F8913a160` |

The Linea deployment list includes two Quoter versions. This integration uses QuoterV2's four-field response. Linea's SwapRouter02 address is also the Base QuoterV2 address. Always check the network before granting an allowance.

### Token references

CTRAVL and MUGLOO use 4 decimals. WBTC, 0xBTC, BTC.b, BGBTC, brBTC, hemiBTC, uniBTC, vbWBTC, cbBTC, LBTC, eBTC, FBTC, cirBTC, KBTC, CBDOGE, cbLTC, cbZEC, CVC, STORJ, MTL and PRO use 8 decimals. RLC, SPOT and WSOL use 9 decimals. MegaSIR uses 12. USDC, wPOKT, XAUt, USDC.e, USDbC, USDzC, vbUSDC, vbUSDT, AUSD, AXL, cbADA, cbXRP, EURC, PYUSD, USDT, USDT0, USDT.e, mUSD, syrupUSDC, syrupUSDT, USAT, USDG and XAUT0 use 6. Other supported assets, including tBTC, RLUSD, USDtb and USDm, use 18. Review the individual token references before using a deployment.

- The [Uniswap default token list](https://tokens.uniswap.org/) identifies additional deployments and precision on Ethereum, Arbitrum One, Base, OP, Unichain, World Chain, Ink and Robinhood Chain. TxCanvas pins selected entries in the application. It does not fetch a token list during a swap. The same ticker can identify unrelated assets. For example, QNT on Ethereum represents Quant. The Robinhood Chain stock with the same ticker is excluded.
- [Hemi’s token registry](https://github.com/hemilabs/token-list/blob/master/src/hemi.tokenlist.json) identifies the chain 43111 assets, including WETH at `0x4200000000000000000000000000000000000006`, USDC.e at `0xad11a8BEb98bbf61dbb1aa0F6d6F2ECD87b35afA` and cbBTC at `0x1596bE338B999E2376675C908168A7548C8B0525`. The BTC derivatives use different contracts and redemption mechanisms. Check the exact deployment and peg risk before approving a swap.
- [Taiko’s token configuration](https://github.com/taikoxyz/uniswap-interface/blob/main/src/constants/tokens.ts) lists WETH at `0xA51894664A773981C6C112C43ce576f315d5b1B6`, USDT, TAIKO and USDC. The [Taiko deployment log](https://github.com/taikoxyz/taiko-mono/blob/main/packages/protocol/deployments/mainnet-contract-logs-L2.md) links bridged USDC at `0x07d83526730c7438048D55A4fc0b850e2aaB6f0b`. [Uniswap](https://developers.uniswap.org/deployments) and [Oku](https://docs.oku.trade/home/extra-information/deployed-contracts) list the V3 contracts.
- [ZKsync Era's V3 deployment](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-zksync-deployments) uses WETH at `0x5AEa5775959fBC2557Cc8789bC1bf90A239D9a91`. The [Era address book](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3ZkSync.sol) lists the asset addresses and precision, including native USDC at `0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4`. The [wrapped base token interface](https://github.com/matter-labs/era-contracts/blob/main/l1-contracts/contracts/bridge/L2WrappedBaseToken.sol) exposes deposit and withdrawal.
- [Katana's official token list](https://github.com/katana-network/tokenlist/) and [contract directory](https://docs.katana.network/katana/technical-reference/contract-addresses/) identify the Vault Bridge, native and imported assets. Use the Katana address for each token. The corresponding Ethereum addresses in the directory belong to separate contracts.
- The [Morph mainnet registry](https://docs.morph.network/docs/build-on-morph/developer-resources/contracts/) lists WETH, USDT0, USDC, WBTC, DAI, weETH, USDT.e and USDC.e. Circle and [TENET](https://docs.tenet.network/technical-documentation/deployments) independently list native USDC and USDT0.
- [Robinhood Chain token contracts](https://docs.robinhood.com/chain/contracts/) identify WETH and USDG. The [Paxos deployment table](https://docs.paxos.com/guides/path/supported-networks) records USDG addresses and precision for Ethereum, Arbitrum, Ink and Robinhood Chain.
- The Aave address book lists the underlying contracts and precision for [Ethereum](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Ethereum.sol) assets including ETHx, eBTC, FBTC, cirBTC, RLUSD, USDtb, syrupUSDT and USAT, and [Base](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Base.sol) syrupUSDC. Verify exchange rates for vault shares separately.
- Selected Ethereum, OP, Base, Unichain, World Chain, Mode, Soneium, Hemi and Metal L2 assets share pinned token addresses and precision with the [Standard Bridge pairs](bridge.md#standard-erc-20-routes). The [Superchain list](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/optimism.tokenlist.json) records both sides of the Superchain deployments. Hemi uses the Ethereum bridge references in its own list. Assets available through the bridge may lack a swap pool.

- [Chainlink LINK](https://docs.chain.link/resources/link-token-contracts), [Circle EURC](https://developers.circle.com/stablecoins/eurc-contract-addresses) and [Coinbase cbBTC](https://www.coinbase.com/blog/coinbase-wrapped-btc-cbbtc-is-now-live) document their supported deployments.
- Optimism's token lists cover [UNI](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/UNI/data.json), [AAVE](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/AAVE/data.json), [DAI](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/DAI/data.json) and [USDT](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/USDT/data.json) on OP, Base and Unichain. Check the bridge origin and contract. The token symbol alone cannot identify the issuer.
- [Lido deployments](https://docs.lido.fi/deployed-contracts/) list wstETH token addresses. For proxied tokens, use the user-facing proxy.
- The Aave address books for [Ethereum](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Ethereum.sol), [OP](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Optimism.sol), [Base](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Base.sol), [Arbitrum](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol) and [Linea](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Linea.sol) identify underlying assets and their precision. Arbitrum's explorer also identifies [UNI](https://arbiscan.io/token/0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0) and [USD₮0](https://arbiscan.io/token/0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9), displayed as USDT0 here.
- [Ink's registry](https://docs.inkonchain.com/useful-information/ink-token-contracts) identifies bridged USDC.e and USDT0. Check the [Ink token list](https://tokens.coingecko.com/ink/all.json) for decimals. [Linea's token documentation](https://docs.linea.build/network/overview/tokenomics) identifies the LINEA contract and confirms that gas is paid in ETH. The [Linea token list](https://tokens.coingecko.com/linea/all.json) records LINEA's precision.
- Optimism lists the deployments and units for [SNX](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/SNX/data.json), [LUSD](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/LUSD/data.json), [WBTC](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/WBTC/data.json) and [tBTC](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/tBTC/data.json) on Unichain. The two BTC tokens use different units.
- Base has [AERO](https://github.com/aerodrome-finance/contracts/blob/main/README.md) and [ZORA](https://support.zora.co/en/articles/5654721). Confirm their precision on BaseScan for [AERO](https://basescan.org/token/0x940181a94a35a4569e4529a3cdfb74e38fd98631) and [ZORA](https://basescan.org/token/0x1111111111166b7fe7bd91427724b487980afc69).
- On Zora, [Glide's chain-specific registry](https://docs.buildwithglide.com/resources/supported-chains-and-tokens/) lists ENJOY and IMAGINE. Review verified sources for [ENJOY](https://sourcify.dev/server/v2/contract/7777777/0xa6b280b42cb0b7c4a4f789ec6ccc3a7609a1bc39?fields=compilation,sources) and [IMAGINE](https://sourcify.dev/server/v2/contract/7777777/0x078540eecc8b6d89949c9c7d5e8e91eab64f6696?fields=compilation,sources). These community tokens can be illiquid. ENJOY's owner can pause transfers and mint tokens.
- The [Soneium registry](https://docs.soneium.org/docs/builders/contracts) identifies WETH, bridged USDC, USDT, ASTR and wstETH. The [Uniswap token provider](https://github.com/Uniswap/smart-order-router/blob/main/src/providers/token-provider.ts#L785-L791), [Soneium USDT explorer](https://soneium.blockscout.com/token/0x3A337a6adA9d885b6Ad95ec48F9b75f197b5AE35) and [Astar token documentation](https://github.com/AstarNetwork/astar-docs/blob/main/docs/learn/astar-tokens.md) give token units. This integration uses wrapped staking shares and excludes rebasing stETH.
- [MegaETH's mainnet token list](https://github.com/megaeth-labs/mega-tokenlist/blob/main/megaeth.tokenlist.json) records the MEGA, USDT0, USDm, WBTC, LBTC, wstETH, ezETH, rsETH, wrsETH, pufETH, USDe, sUSDe, BTC.b, CUSD, STCUSD, USDmY, WSOL, wiTRY and MegaSIR deployments under chain ID 4326. The Ethereum entries cover ezETH, pufETH and sUSDe. The [Uniswap MegaETH registry](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-megaeth-deployments) confirms the V3 contracts and WETH.
- The Optimism lists identify [rETH](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/rETH/data.json) on Base, Unichain, Ink and Soneium, and [cbETH](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/data/cbETH/data.json) on OP and Unichain. Renzo documents the ezETH addresses on [Mode](https://docs.renzoprotocol.com/docs/contracts/layer-2s/mode) and [Unichain](https://docs.renzoprotocol.com/docs/contracts/layer-2s/unichain). Verify each staking or restaking asset independently. Its exchange rate against ETH can change.

## Privacy and verification

Manual previews and WETH conversions stay local. Online quotes send chain checks, router or quoter addresses, exact input amount, token paths and any selected fee tier or pool type to the selected network's RPC. The recipient stays local during comparison. An explicit allowance check also includes the input token, owner and spender. No separate pricing service receives the trade. Builder simulation, signing and submission are described in [Security design](security.md).

The route tests use synthetic data and mock RPC replies. They cover encoding, precision, path selection, invalid and stale results, allowance scope, chain isolation, offline preparation and Builder handoff. Live liquidity, current contract availability, fee adequacy and successful execution remain unverified.
