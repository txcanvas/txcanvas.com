# Bridge history and delivery checks

Open **Bridge → Bridge history**. An accepted direct bridge send from Broadcast adds its source hash to the list. The route classifier checks the source chain, pinned target, full call encoding and destination. It skips approvals, swaps, claims and retries. An accepted submission can still revert. No entry is proof of payment.

To follow a transfer from another wallet or an unconfirmed submission, select its protocol and both networks, paste the original source hash and choose **Add transfer**. Use the original send even if someone else later completes it. Each source chain and source hash identifies one transfer. Remove a mistaken route before adding that hash again.

## Local data

- Up to 50 recent transfers stay in this tab. When full, adding another drops the oldest inactive entry. Remove individual entries or use **Clear history** to stop all checks and erase the list.
- **Remember on this device** saves route identifiers, source hashes and linked destination hashes (including automatically verified receipts) and dates in plain browser storage. Anyone with access can use those hashes to look up the transactions. Turning it off removes the saved copy and leaves the current tab open. A change in another tab pauses saving here.
- The saved list excludes amounts, recipients, calldata, signed transactions, approvals, consents and check results. Reloading starts on Ethereum Sepolia. Every restored entry starts unchecked.
- The optional destination hash is a lookup hint. Check the full transaction hash and destination, even for a previously saved record. For a replacement or retry use **Change linked receipt**. Removing a record has no effect on the blockchains.

## Tracking

1. Select the entry and switch to its destination. On mainnet, open the network menu and explicitly enable the online session. Review both RPC endpoints and authorize receipt checks for that transfer. Circle receives the burn domain and hash on direct USDC routes. Sharing the source hash with LayerZero Scan is a separate choice.
2. Choose **Check now** or **Start auto-tracking**. Automatic checks start immediately. They run 60 seconds after the previous check finishes. Hidden tabs pause new checks unless you explicitly allow background checks for that transfer. Checks continue across tools. Use **Manage tracking** to return to the list.
3. Up to three lookups run at once. Each tracker stops on verified delivery, a completed L1 claim, failure or expiry, three consecutive lookup errors, or 120 attempts. Stop it manually at any time. Network and mode changes cancel all checks. No permission survives a reload.
4. Review the last check time and transaction details. **Payment unverified** can mean a consumed nonce with missing delivery evidence. A provider error, an unsupported transaction, or a missing receipt does not establish loss. Check independent explorer data and finality before relying on a result. Never send another source transfer solely because a payment is unverified.

## Arrival alerts

A matching destination receipt triggers an in-app alert once per tracked transfer in this tab. Select **View transfer** to return to the payment details or dismiss the alert. A cached payment, successful simulation, used nonce, spent exit or claim by itself cannot trigger it. Rechecking the same entry does not send another alert. Removing and adding it again or reloading starts a new session.

Choose **Enable browser notifications** to request an optional OS notification in this tab. The notification is generic and excludes the network, asset, recipient, value and hashes. It may appear on a lock screen. If the browser blocks notifications or lacks a compatible [Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API), the in-app alert still works. **Turn off browser notifications** stops this tab's alerts to the OS. The browser manages its own site permission.

Allowing checks in a hidden tab is separate from notification permission. It only applies to the auto-tracker you start with that option. Timers can be throttled or suspended, especially on mobile. There is no server watcher or push subscription. Keep the page open and check again after a long absence.

## What counts as delivery

| Route | Checks and limits |
| --- | --- |
| [Standard Bridge](standard-delivery.md) | A deposit derives the destination hash from the L1 event. A withdrawal follows the proof and claim process. The tracker searches L1 finalization and messenger replay events, then checks the actual payment. |
| [Arbitrum deposits](arb-deposit.md) | Direct ETH deposits and standard Ethereum token deposits derive the expected child transaction. Token payments also require matching redemption and mint evidence. A later retry can be found from the ticket and its scheduling events. |
| [Arbitrum withdrawals](arbitrum-claims.md) | Uses spent state to locate an L1 execution, then checks the direct Outbox call and ETH or token delivery evidence. |
| [Direct ETH and USDT0](delivery-discovery.md) | Checks the source transfer and destination state, uses historical state to find older payout or cached-payment events and rechecks candidate receipts. Supply an older destination or retry hash if necessary. |
| [Direct USDC](delivery-discovery.md) | Checks the burn, Circle response, nonce and net mint receipt. The first successful lookup may need historical state. Later polls limit the search to recent logs. Provide an older mint hash if the provider lacks archival data. |

Open the corresponding claim, receive or retry tool for the next step. It receives the transaction identifiers only and requires a fresh check. History never requests a signature, broadcasts a transaction, renews an attestation or automatically retries a transfer.
