# Claim a native ETH withdrawal from Arbitrum

Use **Bridge → Track & claim** on Ethereum Mainnet for Arbitrum One or on Ethereum Sepolia for Arbitrum Sepolia. Mainnet starts offline. This flow handles a direct [ArbSys](https://github.com/OffchainLabs/nitro-precompile-interfaces/blob/main/ArbSys.sol) `withdrawEth(address)` transaction. It excludes contract-routed withdrawals, token gateways, custom messages and Arbitrum Classic.

1. Choose the withdrawal network and enter the original **L2 transaction hash**. Review both RPC endpoints and allow the read-only checks.
2. Select **Check status**. Compare the sender, recipient, ETH amount, message hash and L1 Outbox with your records. A missing receipt can also indicate the wrong network or hash.
3. If the withdrawal is waiting, check again after the rollup confirms the assertion containing it. The [challenge period](https://docs.arbitrum.io/chain-info) varies by network. An L2 receipt or elapsed time alone cannot establish readiness.
4. When **Ready to claim** appears, inspect the L1 calldata and open the claim in Builder or download the draft. Arbitrum includes the proof in this one L1 call. There is no separate proof submission.
5. Refresh status before signing. Verify the target and simulate the call. The L1 transaction sends **zero ETH** to the Outbox and costs gas. It releases the original ETH amount to the fixed L1 recipient. An address with code can execute a receive or fallback function, which may revert.

Anyone can execute a valid [child-to-parent message](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l2-to-l1-messaging). Another caller might execute it after your check. A duplicate attempt can revert and still cost gas. **Claimed** means the Outbox records the message index as spent at the displayed L1 block. Check the destination and transaction outcome independently.

## Contract addresses

The [Arbitrum chain registry](https://docs.arbitrum.io/chain-info) and [official SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) identify these Ethereum deployments.

| L2 → L1 chain IDs | BoLD rollup | Nitro Outbox |
| --- | --- | --- |
| 42161 → 1 | `0x4DCeB440657f21083db8aDd07665f8ddBe1DCfc0` | `0x0B9857ae2D4A3DBe74ffE1d7DF045bb7F96E4840` |
| 421614 → 11155111 | `0x042B2E6C5E99d4c521bd49beeD5E99651D9B0Cf4` | `0x65f07C7D521164a4d5DaC6eB8Fac8DA067A3B78F` |

On both L2s the [system addresses](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/constants.ts) are ArbSys at `0x0000000000000000000000000000000000000064` and NodeInterface at `0x00000000000000000000000000000000000000c8`.

## What the tracker verifies

- The shared reader checks both RPC chain IDs. The tracker matches the successful receipt, transaction, source block and single [ArbSys withdrawal event](https://github.com/OffchainLabs/nitro/blob/master/precompiles/ArbSys.go). It rebuilds the exact withdrawal input, requires a positive amount and empty message, and recomputes the message hash.
- Following the [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/message/ChildToParentMessageNitro.ts), the tracker reads [the rollup](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/rollup/IRollupCore.sol) at one L1 block. It locates the latest confirmed assertion's creation event in the exact L1 block where it was created. Its L2 block hash and send root must agree with the [Nitro block header](https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/rpc-methods) and the L1 Outbox's registered root.
- Once the confirmed send count includes the message index, the tracker requests [`constructOutboxProof`](https://github.com/OffchainLabs/nitro/blob/master/execution/nodeinterface/node_interface.go) from the selected L2 node. It checks the returned message hash, root and proof depth and recomputes the root locally using the [Outbox leaf hash](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/AbsOutbox.sol) and [ordered Merkle path](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/libraries/MerkleLib.sol).
- A claim draft requires a valid proof and an unspent Outbox index. Its only target is the paired Outbox. No proof, contract address, amount or message bytes are accepted from the user.

The L2 provider receives the withdrawal hash, block lookups, message index and send count. The L1 provider sees the rollup, assertion and Outbox queries, including the root and message index. Neither a wallet nor a hosted proof service is required for tracking. Providers can return stale or dishonest state. Missing historical logs, Nitro header fields or proof support prevent verification. Review the selected providers and contracts before relying on a result.

The [shared synthetic fixture](../packages/sdk/src/fixtures/arb-withdrawal.ts) models both routes for offline tests. It does not establish live RPC availability or validate a real withdrawal.
