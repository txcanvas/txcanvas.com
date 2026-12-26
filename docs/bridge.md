# Native ETH bridges

**Bridge** prepares one transaction on the selected source chain. Start on Ethereum for a deposit, or on an L2 for a withdrawal to its Ethereum parent. The destination options always pair mainnet with mainnet and testnet with testnet. Switching source networks clears the form.

1. Verify the source network, bridge contract and destination. Choose the intended recipient on the destination network when the route supports one. Contracts and smart accounts can have different owners or behavior at the same address on different chains.
2. Enter a positive ETH amount with up to 18 decimal places. Preview the route, full source contract, value, calldata and required follow-up. The entire amount is sent as transaction value. ETH needs no token approval.
3. Open the draft in Builder to review the source transaction, fees and any signing steps. An L1 deposit receipt or L2 withdrawal receipt alone cannot confirm delivery. Preserve the transaction hash, verify the message status and check the destination independently before considering another attempt.

## Paired networks and L1 contracts

| Ethereum parent | L2 | L1 deposit target | Deployment reference |
| --- | --- | --- | --- |
| Mainnet · 1 | OP Mainnet · 10 | `0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1` | [OP registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/op.toml) |
| Sepolia · 11155111 | OP Sepolia · 11155420 | `0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1` | [OP Sepolia registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/sepolia/op.toml) |
| Mainnet · 1 | Base · 8453 | `0x3154Cf16ccdb4C6d922629664174b904d80F2C35` | [Base contracts](https://docs.base.org/specifications/reference/base-contracts) |
| Sepolia · 11155111 | Base Sepolia · 84532 | `0xfd0Bf71F60660E2f608ed56e1659C450eB113120` | [Base contracts](https://docs.base.org/specifications/reference/base-contracts) |
| Mainnet · 1 | Arbitrum One · 42161 | `0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f` | [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) |
| Sepolia · 11155111 | Arbitrum Sepolia · 421614 | `0xaAe29B0366299461418F5324a79Afc425BE5ae21` | [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) |

## OP and Base

Both directions use the payable [Standard Bridge](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/StandardBridge.sol) method `bridgeETHTo(address,uint32,bytes)`. A deposit calls the L1 proxy above. A withdrawal calls the [L2 Standard Bridge](https://specs.optimism.io/protocol/predeploys.html#l2standardbridge) at `0x4200000000000000000000000000000000000010` on the selected OP or Base network. The review shows the destination recipient, minimum relay gas and empty extra data.

The interface defaults to 200,000 gas and accepts 100,000–1,000,000 for message execution on the **destination**. Set source transaction gas separately. Check the recipient's ability to accept ETH. Finalization can fail if the recipient reverts, requires more gas, or is the receiving bridge or messenger. TxCanvas blocks known system recipients including the [OP messengers](https://github.com/ethereum-optimism/optimism/blob/v1.7.0/packages/sdk/src/utils/chain-constants.ts#L27-L31) and [Base messengers](https://docs.base.org/specifications/reference/base-contracts). This check cannot determine account ownership or contract behavior.

For a withdrawal, retain the L2 receipt, prove the withdrawal on Ethereum, wait for the applicable finalization and proof maturity requirements and finalize on Ethereum. Budget gas for those later L1 transactions. Check the [OP withdrawal process](https://docs.optimism.io/op-stack/bridging/withdrawal-flow) or [Base withdrawal rules](https://docs.base.org/base-chain/network-information/ecosystem-bridges). Timings vary by network and proof status.

## Arbitrum

A deposit calls the parent chain's **Delayed Inbox** with `depositEth()`. The [Inbox implementation](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Inbox.sol#L192-L205) determines the L2 recipient from the caller. The call has no recipient or minimum gas argument. TxCanvas requires confirmation that the deposit will be a direct call from an externally owned account without code or delegation, controlled on both chains. Verify the actual signer again in Builder. The draft cannot pin or verify the eventual sender.

**Do not route this deposit through a Safe, forwarder, account with delegated code or another contract.** The Inbox can credit the caller's [aliased L2 address](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l1-to-l2-messaging), which you may be unable to control. Changing the sender can change the recipient.

A withdrawal calls [ArbSys](https://docs.arbitrum.io/arbitrum-essentials/precompiles) at `0x0000000000000000000000000000000000000064` using `withdrawEth(address)` with the L1 recipient. Wait for the assertion containing the withdrawal to be confirmed after the challenge period. Then [execute the message with its proof](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l2-to-l1-messaging) through the matching L1 Outbox. Verify the [network-specific contracts](https://docs.arbitrum.io/arbitrum-essentials/reference/contract-addresses) and budget for L1 execution.

## Scope and verification

Previewing any route stays local. Bridge makes no RPC requests and requires no wallet. Builder simulation, signing and submission are separate actions covered in the [security design](security.md). TxCanvas does not monitor delivery, generate withdrawal proofs, finalize claims or retry transfers. ERC-20 bridges, custom cross-chain messages, fast bridges and direct L2-to-L2 routes are outside this tool.

The tests use synthetic recipients and local drafts. They cover contract selection, calldata and value, invalid inputs, alias warnings and Builder handoff. Recheck active deployments, fees, delays and availability before using real funds.
