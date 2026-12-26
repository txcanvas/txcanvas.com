# Swap and Bridge

Both tools prepare one transaction at a time. Open the selected draft in **Builder** to review the actual destination, native value and calldata. Preparing or opening a draft never asks for a wallet, signs, grants an allowance or submits a transaction. Mainnet starts offline. Changing networks or switching online access clears the current form.

## Direct ETH and USDC swaps

Select Ethereum Mainnet (chain ID 1). Enter an exact input, a nonzero recipient on Ethereum, slippage and a deadline. Use **Pay USDC** to reverse the pair. Sepolia swaps are unsupported.

- **Offline** — Choose the router and enter the expected output from a recent independent quote for the same input, router and path. **Preview swap** calculates the minimum and encodes the call locally. Check the original quote time separately.
- **Online** — Enable online access in the network menu before entering the trade. **Compare quotes** requests `getAmountsOut(uint256,address[])` from each router using the Mainnet RPC. Select either available result. The larger quoted output appears first. The two reads can see different blocks. A missing quote is marked unavailable. If neither response is usable, no draft is produced.

| Mainnet deployment | Address | Reference |
| --- | --- | --- |
| Uniswap V2 Router02 | `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` | [Uniswap deployments](https://developers.uniswap.org/docs/protocols/v2/deployments) and [router implementation](https://github.com/Uniswap/v2-periphery/blob/master/contracts/UniswapV2Router02.sol) |
| SushiSwap V2 router | `0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F` | [Deployed router source and ABI on Etherscan](https://etherscan.io/address/0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f#code) |
| WETH, 18 decimals | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | [Uniswap WETH9 mapping](https://github.com/Uniswap/sdk-core/blob/main/src/entities/weth9.ts) |
| USDC, 6 decimals | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | [Circle contract list](https://developers.circle.com/stablecoins/usdc-contract-addresses) |

**ETH input.** The router receives the exact ETH value and executes `swapExactETHForTokens(minimumOut, [WETH, USDC], recipient, deadline)`. Wrapping happens inside the router. No approval is needed.

**USDC input.** The router receives zero ETH and executes `swapExactTokensForETH(amountIn, minimumOut, [USDC, WETH], recipient, deadline)`. The signer needs enough USDC and an allowance for that specific router. **Check allowance** reads the specified owner's allowance online. The wallet ultimately signing the transaction can be a different account.

**Open exact approval in builder** prepares a separate [ERC-20 approval](https://eips.ethereum.org/EIPS/eip-20#approve) for the chosen router and input amount in base units. Check the token, spender and signer independently. Consider revoking a nonzero allowance in Assets and confirming the zero balance of that allowance before replacement. Approval can persist after quote expiry or an unsuccessful trade. Check it and request a new quote before swapping.

### Quote protection and limitations

- Input and output must be positive, within [V2 reserve size](https://github.com/Uniswap/v2-core/blob/master/contracts/UniswapV2Pair.sol) and exact in token units. An RPC reply must contain two amounts with the original input first. These checks cannot prove the price is fair.
- Choose 0–500 basis points. The allowed loss is `floor(quotedOutput × bps / 10000)` in base units. The minimum is the quote minus that loss. With 200 USDC quoted and 50 bps, the minimum is 199 USDC. Rounding can make the protection slightly stricter.
- The 60-second handoff window starts at the local preview or online request. Input edits discard results. The router deadline is the starting Unix timestamp plus 1–30 minutes. Builder and exported bytes retain this fixed deadline. Check your clock, request a fresh quote if needed and verify the deadline before signing or submitting.
- This comparison covers just two direct pools. It excludes network fees and other routes. Thin liquidity, stale or manipulated reserves and transaction ordering can materially affect execution. Check the expected rate against an independent source. A reverted transaction can cost gas.

## Standard Bridge ETH deposits

Select the Ethereum source network, then the matching destination. Check control of the recipient on that L2, especially for smart wallets and contract addresses. Enter a positive ETH amount and review the minimum L2 gas. **Preview deposit** works locally on both source networks.

| Ethereum source | Destination | L1 Standard Bridge proxy | Reference |
| --- | --- | --- | --- |
| Mainnet · 1 | OP Mainnet · 10 | `0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1` | [Optimism registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/op.toml) |
| Sepolia · 11155111 | OP Sepolia · 11155420 | `0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1` | [Optimism registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/sepolia/op.toml) |
| Mainnet · 1 | Base · 8453 | `0x3154Cf16ccdb4C6d922629664174b904d80F2C35` | [Base addresses](https://docs.base.org/specifications/reference/base-contracts) and [chain IDs](https://docs.base.org/get-started/connect-to-base) |
| Sepolia · 11155111 | Base Sepolia · 84532 | `0xfd0Bf71F60660E2f608ed56e1659C450eB113120` | [Base addresses](https://docs.base.org/specifications/reference/base-contracts) and [chain IDs](https://docs.base.org/get-started/connect-to-base) |

The selected L1 proxy determines the L2. The payable [Standard Bridge](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/StandardBridge.sol) call is `bridgeETHTo(address,uint32,bytes)` with the recipient, minimum L2 execution gas and empty extra data. The ETH amount is the transaction value. TxCanvas accepts 100,000–1,000,000 L2 gas and starts at 200,000. These are interface choices. Verify gas needs for the actual recipient. The L1 transaction has its own gas limit and fees.

Confirm the proxy, current bridge availability, destination account and ability to receive ETH before proceeding. A successful L1 receipt alone cannot prove L2 delivery. Check the destination independently and consult the [deposit guide](https://docs.optimism.io/use-cases/implement-a-custom-deposit-flow) before considering a retry. The tool does not track transfers, retry messages, prepare withdrawals or bridge ERC-20 tokens.

## Privacy and verification

Bridge and manual swap previews stay local. The online quote request sends chain checks, router addresses, the input amount and token path to the configured Ethereum RPC. The recipient stays local during comparison. An explicit allowance check includes the token, owner and spender. Neither flow contacts a quote service or L2 RPC. Builder simulation, signing and submission are separate actions described in [Security design](security.md).

The route tests use synthetic data and mock RPC replies. They cover encoding, slippage, stale and malformed results, allowance scope, chain checks, offline preparation and Builder handoff. They cannot establish live liquidity, contract availability, fee adequacy or successful settlement. Recheck deployments and active implementations before a release.
