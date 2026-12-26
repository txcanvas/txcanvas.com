# Standard Bridge withdrawal review

Use the L2 transaction hash for a withdrawal initiated through the [Standard Bridge](bridge.md). Choose the matching Ethereum parent and check both RPC endpoints. On mainnet, enable online access explicitly before the lookup. Keep some ETH on Ethereum for L1 fees. A successful L2 transaction starts the process. Delivery requires separate proof and finalization steps.

The supported sources are OP Mainnet, Base, Unichain, Zora, World Chain, Mode, Ink, Soneium, Shape, Metal L2, Settlus, Boba and Hemi with Ethereum Mainnet, and their corresponding testnets (including Soneium Minato) with Ethereum Sepolia. TxCanvas accepts native ETH and the ERC-20 pairs listed for that network in the [deployment table](../packages/core/src/bridge-deployments.ts). For example, Base USDbC and Zora USDzC pay out Ethereum USDC. Check the source and destination token addresses independently.

## What to do with a result

| Status | Next step |
| --- | --- |
| Pending | Verify the source and hash. Check again after the L2 transaction has a receipt. |
| Waiting | Wait for an eligible L1 proposal covering the L2 block or for the portal to reopen. |
| Ready to prove | Review the unsigned call to the L1 portal. A successful proof records the withdrawal. Keep the proving transaction hash. |
| Proven | Check again after the proof has matured and the game has resolved and cleared its finality requirements. An invalidated game may require a fresh proof. |
| Ready to claim | Verify the proof submitter, original recipient, amount, portal address and fees. Review the separate L1 finalization call. |
| Claimed | The portal recorded finalization and the L1 messenger recorded a successful relay. Check the actual recipient balance and transfer events. |
| Failed | Inspect the L2 revert or the unsuccessful L1 relay independently. A finalized portal message cannot simply be finalized a second time. |

Boba uses the [Standard Bridge](https://docs.boba.network/basics/bridging/index). Check the [mainnet portal proxy](https://github.com/l2beat/l2beat/blob/main/packages/config/src/projects/bobanetwork/discovered.json) or [Sepolia portal proxy](https://github.com/bobanetwork/boba/blob/dcd47741032267f043d699f29f64e9ee390e68f6/overlays/contracts-bedrock/deployments/boba-sepolia/11155111.json) for your route. A historical output oracle entry in a deployment file cannot establish current proof eligibility. The tracker checks the portal's configured dispute game and proof status for each withdrawal. It assumes no fixed waiting period.

Hemi uses [a single proof and an output oracle](#hemi-output-oracle). On the other supported networks, keep the **proof submitter** blank for automatic discovery. The check searches the latest four portal entries for this withdrawal, preferring one that can already finalize. If the search fails, look up the successful L1 proving receipt and find the portal's `WithdrawalProvenExtension1` event with the same withdrawal hash. Enter its `proofSubmitter` address. The submitter may be a relayer or contract. The [external proof method](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/L1/OptimismPortal2.sol) allows a different account to pay the finalization fee. It keeps the original recipient.

## Proposal and proof checks

TxCanvas requires a single version 1 withdrawal with empty bridge extra data. It verifies the receipt against the L2 block and binds the bridge initiation, message passer and messenger events to the same transaction. The [messenger relay](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/CrossDomainMessenger.sol) must call the paired L1 Standard Bridge with the matching ETH value or listed token pair. Multiple withdrawals, arbitrary messages, custom targets and unsupported bridges are rejected.

On networks with dispute games, the [OP withdrawal process](https://docs.optimism.io/op-stack/bridging/withdrawal-flow) uses output proposals on Ethereum. The check reads the portal's current game factory and respected game type at one L1 block, then considers up to five recent games of that type. It checks the game identity, status and anchor registry. For recognized super games it verifies the exact L2 timestamp and uses the output root for the source chain. Other supported games identify the output by L2 block number.

TxCanvas requests an [Ethereum storage proof](https://eips.ethereum.org/EIPS/eip-1186) for the message passer at that output block. It verifies the withdrawal storage path and value, reconstructs the output root and compares it with the L1 game claim. It then checks the exact `proveWithdrawalTransaction` call with a read-only L1 simulation. The claim draft uses `finalizeWithdrawalTransactionExternalProof` only after the portal's `checkWithdrawal` succeeds. Both unsigned drafts target the paired portal with zero native value. The recipient and bridged amount are already in the withdrawal.

[Base withdrawals](https://docs.base.org/specifications/base-protocol/bridging/withdrawals) have their own game resolution and proof maturity rules. The [AggregateVerifier](https://docs.base.org/specifications/base-protocol/proofs/proof-contracts) can resolve earlier when both proof types are present. The proof maturity delay can overlap that window and differs between Base Mainnet and Base Sepolia. TxCanvas uses the current portal checks instead of a fixed countdown.

## Hemi output oracle

Hemi uses a [portal with a single proof per withdrawal](https://github.com/hemilabs/ui-monorepo/blob/eed2463c7e2d88403503b0246f880d326ac03cb2/subgraphs/hemi-tunnel-withdrawals-proof-claim-subgraph/abis/portal.json). The portal's `l2Oracle()` must match the [published address](https://docs.hemi.xyz/tooling/contract-addresses) on the selected Ethereum network. The proof submitter field does not apply. The latest proposal must cover the withdrawal's L2 block. Proof preparation checks the block, storage proof and output root, then simulates the exact zero-value portal call against the same L1 block.

If the portal already recorded a proof, TxCanvas checks the oracle root at that index. A deleted output must be replaced before another proof. A changed root requires a fresh proof. The [portal's finalization rules](https://github.com/ethereum-optimism/optimism/blob/v1.7.0/packages/contracts-bedrock/src/L1/OptimismPortal.sol) require both the proof and output timestamps to be older than the current finalization period. TxCanvas then simulates `finalizeWithdrawalTransaction` with the original withdrawal tuple. Finalization and payment verification remain separate. Check the L1 relay and the recipient's payment after claiming.

## Privacy and limitations

The lookup sends the L2 transaction hash, block queries and a storage key to the L2 RPC. The L1 RPC receives block and contract queries, withdrawal and relay hashes, proof submitter lookups and, when proving, the encoded withdrawal and proof. Hemi checks also share oracle queries and may include a finalization simulation with the withdrawal tuple. An RPC provider can associate these requests with your network connection. The lookup requests no wallet access, signature or submission.

The selected providers must support historical block reads, `eth_getProof` and portal calls. A missing proof, mismatched root or unsupported contract version can prevent verification. The search is bounded and may miss older eligible proposals or proofs. The RPCs provide the chain data used for verification. An unreliable provider, reorganization or contract upgrade can change the result. Recheck before spending fees and verify delivery independently. Tests use synthetic receipts and mock clients only.
