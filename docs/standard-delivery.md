# Check Standard Bridge payments

Use **Bridge → Bridge history** for a direct [Standard Bridge](bridge.md) transfer between Ethereum and its paired OP Stack network. Keep the original transaction hash. Choose the same network tier on both sides. Ethereum Sepolia deposits use the corresponding testnet. For ERC-20 transfers, only the [listed token pairs](../packages/core/src/bridge-deployments.ts) are supported.

| Direction | What to provide | How TxCanvas locates the payment |
| --- | --- | --- |
| Ethereum → L2 | Ethereum deposit transaction hash | Derives the original L2 transaction hash locally from the portal log. If the original relay failed, history can locate a later successful replay. |
| L2 → Ethereum | L2 withdrawal transaction hash | Tracks proof and claim readiness, then looks for the Ethereum finalization or a later successful replay. Use [Track & claim](op-claims.md) to submit either step. A proof transaction does not pay the recipient. |

An online check needs consent for both RPC providers. The source RPC sees the transaction hash and block queries. The receiving RPC sees a derived or supplied transaction hash, block and receipt queries, message or withdrawal hashes and read-only state calls. A direct replay also requires the transaction input. Each check verifies both chain IDs before sending the hashes. No explorer or relayer service is needed for these routes.

## Locating finalizations and replays

A successful [messenger relay](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/CrossDomainMessenger.sol) sets `successfulMessages` and emits `RelayedMessage` for the original relay hash. Only one successful execution is allowed. History searches for that event when the original receipt is absent or shows a failed relay. If the [Ethereum portal](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/L1/OptimismPortal2.sol) has finalized a withdrawal without a successful relay, history instead looks for `WithdrawalFinalized` by withdrawal hash. A failed messenger event can occur more than once.

The destination RPC receives the contract address, event topics and a range of up to 1,000 recent blocks. An initial check may probe up to 22 earlier blocks for the transition in `successfulMessages` or `finalizedWithdrawals`, then search one more range of at most 1,000 blocks. Recurring checks can skip these older blocks. A discovery check has a 45-second deadline. If the RPC lacks history or limits log queries, link the finalization or replay transaction hash directly.

Each candidate requires fresh checks on both networks. The source block and message must still match. The destination receipt must include the exact event at the returned block, transaction and log positions, followed by independent payment verification. An unavailable receipt or a state flag alone leaves payment unverified.

## How a deposit is identified

The [source verifier](../packages/core/src/standard-delivery.ts) checks the paired [Standard Bridge](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/StandardBridge.sol), [messenger](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/CrossDomainMessenger.sol) and [portal](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/L1/OptimismPortal2.sol). The bridge initiation must agree with the versioned relay payload, the sender, recipient, value and destination token order. For a token deposit, TxCanvas requires the corresponding transfer into escrow. For withdrawals, it requires the paired token burn on L2 and verifies the message passer's withdrawal hash.

For a deposit, the portal must have recorded the aliased L1 messenger as sender, the L2 messenger as target and a version-zero deposit with the correct ETH amount, gas envelope and relay data. TxCanvas uses [viem's OP Stack utilities](https://viem.sh/op-stack/utilities/getL2TransactionHashes) to derive the type `0x7e` transaction hash. The [OP Stack specification](https://specs.optimism.io/protocol/deposits.html) binds the deposit to its L1 block hash and the portal event's index across the entire block. A reorganization can change this result.

## How a payment is verified

The [receipt checker](../packages/sdk/src/standard-delivery.ts) confirms that each RPC currently lists the transaction at the receipt's block and index. It rejects removed, malformed, ambiguous and mismatched logs. It checks destination contract state at a single block.

- **ETH** requires the exact finalized bridge event and successful relay. A failed ETH call reverts the bridge's event. The messenger can still catch the failure and return a successful outer receipt.
- **ERC-20** requires the same evidence plus the actual token's transfer to the recipient. On L2, the token must mint the exact amount. On Ethereum, the bridge must release the exact amount from escrow.
- **Withdrawals** additionally require a matching `WithdrawalFinalized` event and the portal's finalized state for the original withdrawal. A later direct replay is checked against the original relay calldata, zero call value and recorded prior failure.
- **Missing or failed evidence** never counts as a verified payment. A successful messenger state without the matching payment receipt still needs the successful destination transaction hash. Never repeat the source transfer as a delivery retry.

Checks cover single direct calls and the registered empty-extra-data payloads. Custom routers, bundled transfers and alternative bridge contracts fall outside this verifier. The result describes the reported payment at execution time. It cannot guarantee chain finality, continued control of the recipient, current balance or RPC honesty.
