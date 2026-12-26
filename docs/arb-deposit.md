# Arbitrum deposit verification

History can check a direct ETH Inbox deposit from Ethereum to Arbitrum One or from Sepolia to Arbitrum Sepolia. For Arbitrum One it also checks WBTC, AAVE, LINK, UNI and CRV deposits made with the [standard router and gateway](arbitrum-bridge.md). Use the source deposit hash. An approval has no corresponding deposit.

After online access and explicit read confirmation, `verifyArbDeposit` sends the deposit hash to the selected parent RPC. The child RPC receives the derived deposit or ticket ID and, where available, the redemption hash. Both RPCs receive chain ID and block requests. The basic check uses at most ten HTTPS reads. All checks have a 45-second overall limit with no automatic request retries. No explorer, wallet or signing service is involved.

## Later redemption in History

When automatic redemption is missing or failed, History can query the selected L2 RPC for [RedeemScheduled](https://docs.arbitrum.io/arbitrum-essentials/precompiles) by indexed ticket ID over at most 1,000 recent blocks. A historical check can make up to 22 archive reads of [getTimeout](https://github.com/OffchainLabs/nitro/blob/master/precompiles/ArbRetryableTx.go) to narrow the search to one more range of at most 1,000 blocks. A missing ticket can also mean cancellation or expiry. Only the exact `NoTicketWithID()` response counts as evidence of disappearance.

Recurring checks can skip historical probes. Each range accepts at most 256 logs. The verifier checks the latest matching schedule against its own successful canonical receipt, then checks that the retry followed it in the same block. A manual retry hash bypasses this search. Providers without historical state or structured revert data may require that hash.

## Evidence

- Both chains must match the selected [network pair](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts). Receipts must match the current block hash and transaction position. The [Inbox](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Inbox.sol) event must match the Bridge message number and payload commitment.
- For ETH, the source value, sender and payload determine the recipient and [typed Nitro transaction ID](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/message/ParentToChildMessage.ts). Delivery requires the successful type `0x64` transaction with the expected sender alias, recipient and value.
- For tokens, the router call, transfer into escrow, gateway deposit and ticket payload must agree. The verifier derives the type `0x69` ticket ID and follows [automatic redemption](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l1-to-l2-messaging) through `RedeemScheduled`. For a later attempt, supply the type `0x68` retry transaction hash. Its RPC record must expose a matching [ticketId](https://github.com/OffchainLabs/go-ethereum/blob/master/internal/ethapi/api.go). The transaction that called `redeem` only scheduled the retry.
- Token delivery requires a successful, linked retry with matching gateway calldata, a mint of the exact token and amount to the recipient, and the corresponding [DepositFinalized event](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/arbitrum/gateway/L2ArbitrumGateway.sol).

A missing receipt can leave the deposit pending. An executed ticket or gateway call alone leaves the payment unverified. A failed retry describes one attempt. Check for a later retry before taking further action. The verifier cannot redeem tickets, infer balances or establish consensus finality. Results depend on the selected RPCs and may change after a reorganization.
