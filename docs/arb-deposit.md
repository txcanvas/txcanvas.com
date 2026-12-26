# Arbitrum deposit verification

History can check a direct ETH Inbox deposit from Ethereum to Arbitrum One or from Sepolia to Arbitrum Sepolia. For Arbitrum One it also checks WBTC, AAVE, LINK, UNI and CRV deposits made with the [standard router and gateway](arbitrum-bridge.md). Use the source deposit hash. An approval has no corresponding deposit.

After online access and explicit read confirmation, `verifyArbDeposit` sends the deposit hash to the selected parent RPC. The child RPC receives the derived deposit or ticket ID and, where available, the redemption hash. Both RPCs receive chain ID and block requests. Each check uses at most ten HTTPS reads with a 45-second overall limit and no automatic retries. No explorer, wallet or signing service is involved.

## Evidence

- Both chains must match the selected [network pair](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts). Receipts must match the current block hash and transaction position. The [Inbox](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Inbox.sol) event must match the Bridge message number and payload commitment.
- For ETH, the source value, sender and payload determine the recipient and [typed Nitro transaction ID](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/message/ParentToChildMessage.ts). Delivery requires the successful type `0x64` transaction with the expected sender alias, recipient and value.
- For tokens, the router call, transfer into escrow, gateway deposit and ticket payload must agree. The verifier derives the type `0x69` ticket ID and follows [automatic redemption](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l1-to-l2-messaging) through `RedeemScheduled`. For a later attempt, supply the type `0x68` retry transaction hash. Its RPC record must expose a matching [ticketId](https://github.com/OffchainLabs/go-ethereum/blob/master/internal/ethapi/api.go). The transaction that called `redeem` only scheduled the retry.
- Token delivery requires a successful, linked retry with matching gateway calldata, a mint of the exact token and amount to the recipient, and the corresponding [DepositFinalized event](https://github.com/OffchainLabs/token-bridge-contracts/blob/main/contracts/tokenbridge/arbitrum/gateway/L2ArbitrumGateway.sol).

A missing receipt can leave the deposit pending. An executed ticket or gateway call alone leaves the payment unverified. A failed retry describes one attempt. Check for a later retry before taking further action. The verifier does not redeem tickets, search for later attempts, infer balances or establish consensus finality. Results depend on the selected RPCs and may change after a reorganization.
