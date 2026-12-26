# Claim an Arbitrum withdrawal

Open **Bridge → Track & claim** on the Ethereum network where the assets will arrive. Mainnet starts offline.

| Source → destination | Supported withdrawal |
| --- | --- |
| Arbitrum One → Ethereum Mainnet | Direct ETH or a listed [Bridge](bridge.md) token pair through the standard ERC-20 gateway router |
| Arbitrum Sepolia → Ethereum Sepolia | Direct ETH |

ETH withdrawals must call [ArbSys](https://github.com/OffchainLabs/nitro-precompile-interfaces/blob/main/ArbSys.sol) directly using `withdrawEth(address)`. Token withdrawals must call the L2 router directly using `outboundTransfer(address,address,uint256,bytes)` with empty extra data. Custom gateways, WETH gateway calls, third-party routers, arbitrary messages and Arbitrum Classic are outside this flow.

1. Choose the withdrawal network and enter the original **L2 transaction hash**. Review both RPC endpoints and allow the read-only checks.
2. Select **Check status**. Compare the sender, recipient, amount, message hash and L1 Outbox with your records. For tokens, also check both token addresses, the gateways and the exit number. A missing receipt can also indicate the wrong network or hash.
3. If the withdrawal is waiting, check again after the rollup confirms the assertion containing it. The [challenge period](https://docs.arbitrum.io/chain-info) varies by network. An L2 receipt or elapsed time alone cannot establish readiness.
4. When **Ready to claim** appears, inspect the L1 calldata and open the claim in Builder or download the draft. Arbitrum includes the proof in this one L1 call. There is no separate proof submission.
5. Refresh status before signing. Verify the target and simulate the call. The L1 transaction sends **zero ETH** to the Outbox and costs gas. An ETH payout to an address with code can trigger a receive or fallback function, which may revert.

**Token exits can be transferred on Ethereum.** The [extended gateway](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/ethereum/gateway/L1ArbitrumExtendedGateway.sol) can redirect the payout even when the original withdrawal message is valid. TxCanvas checks the effective destination with `getExternalCall` at the displayed L1 block. A different destination or nonempty call data blocks the draft. The payout can still change before execution.

Anyone can execute a valid [child-to-parent message](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l2-to-l1-messaging). Another caller might execute it after your check. A duplicate attempt can revert and still cost gas. **Claimed** means the Outbox records the message index as spent at the displayed L1 block. Check the destination and transaction outcome independently.

## Finding an Ethereum payment in History

History uses the same source transaction, confirmed assertion, proof and payout checks as the claim tool. It does not expose a claim draft. Once the Outbox marks the index spent, History checks up to 1,000 recent parent-chain blocks for the [OutBoxTransactionExecuted event](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/IOutbox.sol). The message position is in the event data. Other withdrawals between the same gateways can occur in that range.

A historical check can make up to 22 archive reads of `isSpent` to narrow down the block where it changed, then read one more range of at most 1,000 blocks. Recurring checks can skip the historical search. Each range accepts at most 256 logs. Supplying a successful L1 execution hash bypasses the search. The selected Ethereum RPC receives these filters, block numbers, hashes and execution proof root. Each history check has a 45-second deadline.

The transaction and receipt must match the canonical block and Outbox event. A direct [executeTransaction](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/AbsOutbox.sol) must carry the proven message with zero attached ETH. The proof used at execution can differ from the latest one. History recomputes its root and checks the Outbox registry.

- An ETH withdrawal must have the expected value and recipient. The Outbox reverts if the [Bridge value call](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Bridge.sol) fails. A contract recipient can subsequently forward the funds.
- A token payment requires the matching transfer from the L1 gateway followed by [WithdrawalFinalized](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/ethereum/gateway/L1ArbitrumGateway.sol) with the correct exit number, token, sender, recipient and amount.

A spent flag alone or an execution relayed through another contract leaves payment unverified. Checks describe RPC evidence at the selected snapshot. They cannot establish consensus finality.

## Contract addresses

The [Arbitrum chain registry](https://docs.arbitrum.io/chain-info) and [official SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) identify these Ethereum deployments.

| L2 → L1 chain IDs | BoLD rollup | Nitro Outbox |
| --- | --- | --- |
| 42161 → 1 | `0x4DCeB440657f21083db8aDd07665f8ddBe1DCfc0` | `0x0B9857ae2D4A3DBe74ffE1d7DF045bb7F96E4840` |
| 421614 → 11155111 | `0x042B2E6C5E99d4c521bd49beeD5E99651D9B0Cf4` | `0x65f07C7D521164a4d5DaC6eB8Fac8DA067A3B78F` |

On both L2s the [system addresses](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/constants.ts) are ArbSys at `0x0000000000000000000000000000000000000064` and NodeInterface at `0x00000000000000000000000000000000000000c8`.

The [SDK gateway registry](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) lists these standard Arbitrum One contracts.

| Network | Router | Standard ERC-20 gateway |
| --- | --- | --- |
| Ethereum Mainnet | `0x72Ce9c846789fdB6fC1f34aC4AD25Dd9ef7031ef` | `0xa3A7B6F88361F48403514059F1F16C8E78d60EeC` |
| Arbitrum One | `0x5288c571Fd7aD117beA99bF60FE0846C4E84F933` | `0x09e9222E96E7B4AE2a407B98d48e330053351EEe` |

## What the tracker verifies

- The shared reader checks both RPC chain IDs. The tracker matches the successful receipt, transaction, source block and single [ArbSys withdrawal event](https://github.com/OffchainLabs/nitro/blob/master/precompiles/ArbSys.go). It rebuilds the exact withdrawal input and recomputes the message hash. A direct ETH payout requires a positive value and empty message.
- For tokens, the tracker checks both routers' gateway mappings, both gateways' L2 token calculations and the L2 token's original L1 address. It matches the [routing event](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/libraries/gateway/GatewayRouter.sol), [token burn](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/libraries/L2GatewayToken.sol), ArbSys message, [forwarded bytes](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/arbitrum/L2ArbitrumMessenger.sol) and [withdrawal event](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/arbitrum/gateway/L2ArbitrumGateway.sol) in order.
- The token message carries zero ETH from the L2 gateway to the L1 gateway. The exact [finalization call](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/ethereum/gateway/L1ArbitrumGateway.sol) must encode the registered L1 token, original sender, recipient, token amount, gateway exit number and empty hook. The gateway exit number identifies a potentially transferable payout. The global Outbox message index identifies the proof and tracks whether that message was spent.
- Following the [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/message/ChildToParentMessageNitro.ts), the tracker reads [the rollup](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/rollup/IRollupCore.sol) at one L1 block. It locates the latest confirmed assertion's creation event in the exact L1 block where it was created. Its L2 block hash and send root must agree with the [Nitro block header](https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/rpc-methods) and the L1 Outbox's registered root.
- Once the confirmed send count includes the message index, the tracker requests [`constructOutboxProof`](https://github.com/OffchainLabs/nitro/blob/master/execution/nodeinterface/node_interface.go) from the selected L2 node. It checks the returned message hash, root and proof depth and recomputes the root locally using the [Outbox leaf hash](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/AbsOutbox.sol) and [ordered Merkle path](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/libraries/MerkleLib.sol).
- A claim draft requires a valid proof and an unspent Outbox index. Its only target is the paired Outbox. No proof, contract address, amount or message bytes are accepted from the user.

The L2 provider receives the withdrawal hash, block lookups, message index and send count. The L1 provider sees the rollup, assertion and Outbox queries, including the root and message index. For token checks both providers also see token and gateway lookups. The L1 provider receives the exit number and original recipient. Tracking requires no wallet or hosted proof service. Providers can return stale or dishonest state. Missing historical logs, Nitro header fields or proof support prevent verification. Review the selected providers and contracts before relying on a result.

The [shared synthetic fixture](../packages/sdk/src/fixtures/arb-withdrawal.ts) models both routes for offline tests. It does not establish live RPC availability or validate a real withdrawal.
