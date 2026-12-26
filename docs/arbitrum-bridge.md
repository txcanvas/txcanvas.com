# Arbitrum One standard token bridge

This route connects Ethereum Mainnet (1) and Arbitrum One (42161). It prepares unsigned calls for five ERC-20 pairs. Both mainnets start offline. Native ETH follows the [separate Inbox and ArbSys routes](bridge.md). Custom gateways, WETH gateways, arbitrary tokens and post-transfer hooks are outside this route.

## Check the pair and spender

Compare **both token addresses** with the [local allowlist](../packages/core/src/arb-bridge.ts). The first three entries use the [Aave Ethereum](https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Ethereum.sol) and [Arbitrum](https://github.com/aave-dao/aave-address-book/blob/main/src/AaveV3Arbitrum.sol) address books. The other two follow the [Uniswap UNI deployments](https://github.com/Uniswap/docs/blob/main/content/ecosystem/governance/uni.mdx) and [Curve registry](https://docs.curve.finance/developer/deployments/amm/).

| Token | Decimals | Ethereum token | Arbitrum One token |
| --- | ---: | --- | --- |
| WBTC | 8 | `0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599` | [`0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f`](https://arbiscan.io/token/0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f) |
| AAVE | 18 | `0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9` | [`0xba5DdD1f9d7F570dc94a51479a000E3BCE967196`](https://arbiscan.io/token/0xba5DdD1f9d7F570dc94a51479a000E3BCE967196) |
| LINK | 18 | `0x514910771AF9Ca656af840dff83E8264EcF986CA` | [`0xf97f4df75117a78c1A5a0DBb814Af92458539FB4`](https://arbiscan.io/token/0xf97f4df75117a78c1A5a0DBb814Af92458539FB4) |
| UNI | 18 | `0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984` | [`0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0`](https://arbiscan.io/token/0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0) |
| CRV | 18 | `0xD533a949740bb3306d119CC777fa900bA034cd52` | [`0x11cDb42B0EB46D95f990BeDD4695A6e3fA034978`](https://arbiscan.io/token/0x11cDb42B0EB46D95f990BeDD4695A6e3fA034978) |

The [Arbitrum SDK network registry](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts#L151-L169) identifies the four proxy addresses.

| Network | Router receiving the transfer call | Standard ERC-20 gateway |
| --- | --- | --- |
| Ethereum | `0x72Ce9c846789fdB6fC1f34aC4AD25Dd9ef7031ef` | `0xa3A7B6F88361F48403514059F1F16C8E78d60EeC` |
| Arbitrum One | `0x5288c571Fd7aD117beA99bF60FE0846C4E84F933` | `0x09e9222E96E7B4AE2a407B98d48e330053351EEe` |

The routers can change a token's gateway. Before granting an allowance or transferring funds, verify both routers' `getGateway(l1Token)`, both gateways' `calculateL2TokenAddress(l1Token)`, the L2 token's `l1Address()` and decimals on each chain. An offline draft cannot detect a migration. The optional pair check depends on the selected RPCs and can become stale.

## Deposit into Arbitrum One

1. Check the recipient on Arbitrum One and the Ethereum allowance from the account making the deposit. If needed, review a separate, exact-amount approval for the **Ethereum standard gateway**. The router receives the deposit call. The token contract receives the approval call. Wait for any required approval to confirm and recheck the allowance.
2. Review the [six-argument gateway route](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/ethereum/gateway/L1ArbitrumGateway.sol#L191-L268). The Ethereum router receives `outboundTransfer(l1Token, recipient, amount, gasLimit, maxFeePerGas, data)`. The last argument encodes the maximum submission cost in wei and an empty hook. The ETH value is `maxSubmissionCostWei + gasLimit × maxFeePerGasWei`. Budget separately for Ethereum transaction gas.
3. Confirm the refund addresses. In this route the recipient receives excess fee refunds on L2. The original sender controls cancellation and receives any call-value refund. The token transfer itself carries zero L2 ETH. [Inbox aliasing](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/AbsInbox.sol#L207-L280) can change the refund addresses when an account has code on L1. The token recipient remains the specified address. Verify you control the relevant accounts on both chains.
4. Check that the retryable ticket redeems on Arbitrum One. An Ethereum receipt alone does not confirm token delivery. If redemption fails, inspect the ticket promptly in the [Arbitrum bridge](https://bridge.arbitrum.io/) and review recovery options before expiration. Do not repeat the deposit while the original ticket remains unresolved.

### Retryable fees

The editor accepts a whole L2 gas limit from 21,000 through `2^64 − 1`, a gas price cap in gwei with up to nine decimals and a positive whole submission cap in wei. The lower gas bound is a form check only. Actual execution can cost much more. The [Inbox](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/AbsInbox.sol#L207-L280) reserves a gas price of 1 wei for estimation. The editor requires more than 1 wei and checks the total against uint256.

After explicit online consent, the optional estimate checks both RPC chain IDs, router and token mappings, L2 decimals and the L1 code at the sender and recipient. If either address has L1 code, the estimator stops for independent review of refund aliasing. It requests the [gateway's exact outbound payload](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/ethereum/gateway/L1ERC20Gateway.sol#L115-L137), validates its transfer fields and empty hook, and checks the [Inbox submission fee](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Inbox.sol#L294-L300) against the L1 base fee and payload length.

The Arbitrum endpoint estimates the gateway call through [NodeInterface.estimateRetryableTicket](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/node-interface/NodeInterface.sol#L16-L32) at `0x00000000000000000000000000000000000000c8`. The simulated 1 ETH deposit is only a parameter in an `eth_estimateGas` request. Suggestions above that simulated amount are rejected. Following the [SDK estimator defaults](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/message/ParentToChildMessageGasEstimator.ts), the suggestion uses the estimated gas limit, four times the submission fee and six times the L2 gas price. Review these caps again before signing. They can become stale and do not guarantee redemption.

Both RPC operators can see the token, sender, recipient and amount during estimation. No wallet, approval, signature or broadcast is required for the estimate. A successful estimate does not check your balance or allowance.

## Withdraw to Ethereum

The [standard withdrawal](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/assetBridger/erc20Bridger.ts#L778-L800) calls the Arbitrum One router with `outboundTransfer(l1Token, recipient, amount, 0x)`. The first argument is the **Ethereum token address**. The call carries zero ETH and the standard L2 gateway burns the bridged token without a separate approval. Budget for L2 gas. After the withdrawal is confirmed through the rollup's challenge process, the Ethereum Outbox requires a separate proof and execution transaction. Review the final recipient and budget Ethereum gas for that step.
