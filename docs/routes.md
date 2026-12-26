# Swap

Swap prepares exact-input swaps on one chain at a time. See [Bridge](bridge.md) for moving assets across chains. Mainnets start offline. Changing the chain or its online setting clears the form. The Ethereum, OP, Base and Arbitrum Sepolia networks do not offer swaps.

## Networks and assets

| Network | Routers | Pay and receive assets |
| --- | --- | --- |
| Ethereum Mainnet · 1 | Uniswap V2, SushiSwap V2 | ETH, USDC, LINK, WBTC, cbBTC, EURC, USDT, DAI |
| OP Mainnet · 10 | Uniswap V2 | ETH, USDC, LINK, WBTC, OP |
| Base · 8453 | Uniswap V2 | ETH, USDC, LINK, cbBTC, EURC |
| Arbitrum One · 42161 | Uniswap V2 | ETH, USDC, LINK, WBTC, cbBTC, ARB |

A listed asset means TxCanvas knows its address and decimals. Any given pool can be missing, empty or unsuitable for a particular trade. ETH uses the chain's WETH address in the pool path. USDC uses the native Circle deployment. Always check the exact contract and chain before trading. Similarly named bridged tokens can have different addresses and risks.

## Preparing a swap

1. Select the chain, pay token and receive token. Enter the exact amount to spend and a recipient on that same network. Use the arrow button to reverse the pair.
2. Choose a direct pool or a path with one intermediate token. For example, on Base you can select USDC as the input, cbBTC as the output and WETH as the intermediate. This produces the path USDC → WETH → cbBTC. The recipient receives only the final asset.
3. **Offline**, select the router and enter an independent quote for that exact chain, amount and path. Check the original quote time separately. **Preview swap** prepares the call locally.
4. **Online**, enable access in the network menu before entering the trade. **Compare quotes** requests the direct path and, when selected, the additional two-hop path on each supported router. It compares up to four candidates on Ethereum and two on an L2. Each candidate uses one router throughout. A failed or invalid result is unavailable. If every read fails there is no draft.
5. Review the route, full addresses, output, minimum, deadline and calldata. Selecting another result changes the draft. Open a single call in **Builder** for review and fee settings. This handoff never signs, submits a transaction or requests a wallet.

Quotes appear in descending order of final token output. Each read can see a different block. Ranking excludes gas and other network fees. A route with higher output can cost more to execute. Check the price independently. Low liquidity, manipulation, transaction ordering and stale prices can cause substantial losses. Even a reverted swap can cost gas.

## Call and allowance review

The [Uniswap V2 Router02 implementation](https://github.com/Uniswap/v2-periphery/blob/master/contracts/UniswapV2Router02.sol) and [SushiSwap router source](https://etherscan.io/address/0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f#code) define these exact-input calls.

| Direction | Call arguments in order | Native value |
| --- | --- | --- |
| ETH → token | `swapExactETHForTokens(minimumOut, path, recipient, deadline)` | Exact ETH input |
| Token → ETH | `swapExactTokensForETH(amountIn, minimumOut, path, recipient, deadline)` | Zero |
| Token → token | `swapExactTokensForTokens(amountIn, minimumOut, path, recipient, deadline)` | Zero |

The router wraps native ETH on entry or unwraps WETH on exit. Token inputs require an allowance from the eventual signer for the selected router. No approval is needed for native ETH or an intermediate token.

**Check allowance** reads the specified owner's allowance online. The signing account can differ from that owner. **Open exact approval in builder** prepares a separate [ERC-20 approval](https://eips.ethereum.org/EIPS/eip-20#approve) for the input token, selected router and exact input in base units. Check the token, spender and signer independently. Revoke an existing allowance and verify it reached zero before replacement. Approval can persist after quote expiry or a failed swap. Recheck it and get a new quote before swapping.

## Quote protection

- Amounts must be positive, within [V2 reserve size](https://github.com/Uniswap/v2-core/blob/master/contracts/UniswapV2Pair.sol) and exact in token units. A `getAmountsOut(uint256,address[])` reply must contain one positive amount per path address, with the original input first. The app cannot verify the fairness of a returned price.
- Choose 0–500 basis points. The allowed loss is `floor(quotedOutput × bps / 10000)` in base units. The minimum is the quote minus that loss. With 200 USDC quoted and 50 bps, the minimum is 199 USDC. Rounding can make protection slightly stricter.
- The 60-second handoff window starts at local preview or online request time. Edits discard results. The router deadline is that timestamp plus 1–30 minutes. Builder and exported bytes retain the fixed deadline. Check your clock and review the deadline before signing or submitting.

## Deployment references

The [market configuration](../packages/core/src/routes.ts) records all contract addresses and decimals. Compare it with the following sources before release.

| Network | [Uniswap V2 router](https://developers.uniswap.org/docs/protocols/v2/deployments) | [WETH](https://github.com/Uniswap/sdk-core/blob/main/src/entities/weth9.ts) | [Native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) |
| --- | --- | --- | --- |
| Ethereum | `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| OP | `0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2` | `0x4200000000000000000000000000000000000006` | `0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85` |
| Base | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | `0x4200000000000000000000000000000000000006` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Arbitrum One | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` |

The additional [SushiSwap V2 router](https://etherscan.io/address/0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f#code) is limited to Ethereum at `0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F`. Base and Arbitrum share a Uniswap router address. Their token deployments and RPC sessions are distinct.

Additional token references include [Chainlink LINK](https://docs.chain.link/resources/link-token-contracts), [Circle EURC](https://developers.circle.com/stablecoins/eurc-contract-addresses) and [Coinbase cbBTC](https://www.coinbase.com/blog/coinbase-wrapped-btc-cbbtc-is-now-live). The Aave address books for [Ethereum](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Ethereum.sol), [OP](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Optimism.sol) and [Arbitrum](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol) list underlying token addresses and decimals for WBTC, DAI, USDT, OP or ARB on the relevant chains. WBTC and cbBTC use 8 decimals. USDC, EURC and USDT use 6. Other supported assets use 18.

## Privacy and verification

Manual previews stay local. Online quotes send chain checks, router addresses, exact input amount and token paths to the selected network's RPC. The recipient stays local during comparison. An explicit allowance check also includes the input token, owner and spender. No separate pricing service receives the trade. Builder simulation, signing and submission are described in [Security design](security.md).

The route tests use synthetic data and mock RPC replies. They cover encoding, precision, path selection, invalid and stale results, allowance scope, chain isolation, offline preparation and Builder handoff. Live liquidity, current contract availability, fee adequacy and successful execution remain unverified.
