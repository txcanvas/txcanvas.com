# Bridge history and delivery checks

Open **Bridge → Bridge history**. An accepted direct bridge send from Broadcast adds its source hash to the list. The route classifier checks the source chain, pinned target, full call encoding and destination. It skips approvals, swaps, claims and retries. An accepted submission can still revert. No entry is proof of payment.

To follow a transfer from another wallet or an unconfirmed submission, select its protocol and both networks, paste the original source hash and choose **Add transfer**. Use the original send even if someone else later completes it. Each source chain and source hash identifies one transfer. Remove a mistaken route before adding that hash again.

## Local data

- Up to 50 recent transfers stay in this tab. When full, adding another drops the oldest inactive entry. Remove individual entries or use **Clear history** to stop all checks and erase the list.
- **Remember on this device** saves route identifiers, source hashes and linked destination hashes (including automatically verified receipts) and dates in plain browser storage. Anyone with access can use those hashes to look up the transactions. Turning it off stops this device's background watches before removing the saved copy. A change in another tab pauses saving here.
- The saved list excludes amounts, recipients, calldata, signed transactions, approvals, consents and check results. Reloading starts on Ethereum Sepolia. Every restored entry starts unchecked.
- The optional destination hash is a lookup hint. Check the full transaction hash and destination, even for a previously saved record. For a replacement or retry use **Change linked receipt**. Removing a record has no effect on the blockchains.

## Tracking

1. Select the entry and switch to its destination. On mainnet, open the network menu and explicitly enable the online session. Review both RPC endpoints and authorize receipt checks for that transfer. Circle receives the burn domain and hash on direct USDC routes. Sharing the source hash with LayerZero Scan is a separate choice.
2. Choose **Check now** or **Start auto-tracking**. Automatic checks start immediately. They run 60 seconds after the previous check finishes. Hidden tabs pause new checks unless you explicitly allow background checks for that transfer. Checks continue across tools. Use **Manage tracking** to return to the list.
3. Up to three lookups run at once. Each tracker stops on verified delivery, a completed L1 claim, failure or expiry, three consecutive lookup errors, or 120 attempts. Stop it manually at any time. Network and mode changes cancel all tab checks. Reloading resets tab permissions.
4. Review the last check time and transaction details. **Payment unverified** can mean a consumed nonce with missing delivery evidence. A provider error, an unsupported transaction, or a missing receipt does not establish loss. Check independent explorer data and finality before relying on a result. Never send another source transfer solely because a payment is unverified.

## Arrival alerts

A matching destination receipt triggers an in-app alert once per tracked transfer in this tab. Select **View transfer** to return to the payment details or dismiss the alert. A cached payment, successful simulation, used nonce, spent exit or claim by itself cannot trigger it. Rechecking the same entry does not send another alert. Removing and adding it again or reloading starts a new session.

Choose **Enable browser notifications** to request an optional OS notification in this tab. Tap this tab's alert to see the matching transfer details. The notification is generic and excludes the network, asset, recipient, value and hashes. It may appear on a lock screen. If the browser blocks notifications or lacks a compatible [Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API), the in-app alert still works. **Turn off browser notifications** stops this tab's alerts to the OS. The browser manages its own site permission.

Allowing checks in a hidden tab is separate from notification permission. It only applies to the auto-tracker you start with that option. Timers can be throttled or suspended, especially on mobile. For these checks, keep the page open.

## Background push

1. Use **Remember on this device** and select a transfer. Go online on its destination and review both RPC endpoints. Enable the receipt checks. For direct ETH or USDT/USDT0, choose separately whether to use LayerZero Scan.
2. Under the transfer, agree to let TxCanvas store its public details and run checks on the server. Choose **Start background push**, grant notification permission and wait until the watch appears under **Background watches**. A watch continues when the site closes, even if you go offline in the workbench or switch networks. Other transfers stay local. You can track up to three at once.
3. The server uses the same receipt checks as the browser. It checks after about five seconds, then every minute for the first hour, every five minutes until six hours and every half hour thereafter. Provider failures delay checks. Eight consecutive errors end a watch. Claims, proofs, retries and mints remain manual. A delivery alert requires matching destination evidence.
4. Tap a delivery notice to open **Transfer details**. The browser checks the device and saved record before showing both hashes. **View in history** selects the original entry. A missing, expired or deleted record cannot select another payment. Older generic notices open the list. Open **Background watches** to refresh the status. **Use receipt hint** links the discovered hash for a fresh, separately authorized local **Check now**. A recorded push acceptance means only that a provider accepted the message. Confirm finality independently.
5. **Stop push**, **Stop all push** or removing the transfer stops the corresponding watch. Clear history to stop all watches and erase the local list. Wait for confirmation before clearing site data. A message already in transit may still arrive. If a stop fails, retry while the device credential is available.

### Test this device

Choose **Send test push** after reviewing the subscription consent. This registers an independent, 15-minute test without a transfer or blockchain call. Close the site and open the notification. Check **Device notification test** for the tap confirmation. **Manage push test** returns to the device panel. Follow the [iOS and Android verification steps](mobile-push.md). Provider acceptance, browser confirmation of [notification display](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification) and a notification click are separate stages. Display confirmation alone cannot prove you saw the message. A missing receipt after 90 seconds leaves the test unconfirmed. **Clear push test** removes just this test.

### Notification retries

Temporary failures, including HTTP 408, 429 and 5xx, trigger up to three more attempts after one, two and four minutes. A longer [Retry-After](https://firebase.google.com/docs/cloud-messaging/error-codes) takes priority. Revoked or rejected subscriptions stop sending. A real payment alert that lacks a device receipt after ten minutes can receive one reminder within the four-send limit. The provider topic and notification tag stay the same for automatic retries. Test notifications get no automatic reminder after acceptance.

Use **Retry notification** for a failed or unconfirmed payment alert. Check the browser permission first. This can refresh an expired subscription. A previous notice may still arrive. Each verified record allows up to three manual retries before its original expiry. No notification operation resubmits a transaction, requests a signature or performs another payment check. Existing subscriptions created before device receipts can still receive a generic notice. Re-enroll to enable device confirmation.

### Storage and availability

Each watch expires within 14 days. Completed results remain available for up to 24 hours within that period. The service stores the route, hashes, dates, provider choices, scheduling state, acknowledgement data and browser subscription (endpoint, public key and authentication secret). A new [encrypted push](https://www.rfc-editor.org/rfc/rfc8291.html) carries a random navigation reference, an opaque routing identifier and a token that can only acknowledge this notice. It deletes the endpoint from the record when no more pushes are needed and removes records on cancellation or expiry. Cloudflare storage recovery windows can outlast deletion. No signed payloads, wallet permissions, addresses or amounts are saved by this service. Public hashes can reveal the transactions.

An opaque device credential in local storage controls these watches. Anyone with it can view and manage them. Losing it can leave a watch running until expiry. On this browser, opening history refreshes existing push status without starting new RPC work. Disabling notifications in browser settings can prevent delivery without stopping server checks.

Push needs HTTPS, service workers, Web Locks and [Web Push](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe). The server supports Google FCM, Mozilla and Apple endpoints. On [iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), open the site from the Home Screen. Browser suspension, Focus modes, permissions, offline devices, rate limits or unsupported providers can delay or prevent a notice. New pushes expire at the provider within ten minutes for payments or 90 seconds for tests. Check history if you miss a notification.

## What counts as delivery

| Route | Checks and limits |
| --- | --- |
| [Standard Bridge](standard-delivery.md) | A deposit derives the destination hash from the L1 event. A withdrawal follows the proof and claim process. The tracker searches L1 finalization and messenger replay events, then checks the actual payment. |
| [Arbitrum deposits](arb-deposit.md) | Direct ETH deposits and standard Ethereum token deposits derive the expected child transaction. Token payments also require matching redemption and mint evidence. A later retry can be found from the ticket and its scheduling events. |
| [Arbitrum withdrawals](arbitrum-claims.md) | Uses spent state to locate an L1 execution, then checks the direct Outbox call and ETH or token delivery evidence. |
| [Direct ETH and USDT0](delivery-discovery.md) | Checks the source transfer and destination state, uses historical state to find older payout or cached-payment events and rechecks candidate receipts. Supply an older destination or retry hash if necessary. |
| [Direct USDC](delivery-discovery.md) | Checks the burn, Circle response, nonce and net mint receipt. The first successful lookup may need historical state. Later polls limit the search to recent logs. Provide an older mint hash if the provider lacks archival data. |

Open the corresponding claim, receive or retry tool for the next step. It receives the transaction identifiers only and requires a fresh check. History never requests a signature, broadcasts a transaction, renews an attestation or automatically retries a transfer.
