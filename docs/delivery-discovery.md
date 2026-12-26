# Finding destination receipts

A history check needs the source transaction hash and explicit permission to contact both RPCs. For USDC it also sends the source domain and hash to Circle Iris. The optional [LayerZero Scan](https://docs.layerzero.network/v2/tools/layerzeroscan/api) lookup for ETH and USDT0 has its own consent. Checks cannot sign, submit, renew an attestation or spend gas.

## USDC

A consumed [CCTP V2 nonce](https://developers.circle.com/cctp/references/technical-guide) stops another mint. It does not identify a payment receipt. An Iris forwarding hash is only a candidate. With discovery enabled and no successful receipt supplied, TxCanvas can look up `MessageReceived` by transmitter, indexed nonce and finality threshold in the last 1,000 destination blocks.

For older transfers, a historical check makes up to 22 read-only probes of `usedNonces` at past blocks to narrow the first transition to used, then queries at most one more 1,000-block window. An archive-capable RPC may be necessary. Recurring checks can skip these historical probes. The source burn and the destination USDC mint, payout and matching message must all pass [receipt verification](cctp.md) before the history shows payment.

## ETH and USDT0

The destination endpoint can clear a message without paying the recipient. Once the nonce has cleared, one lookup can find a recent `OFTReceived` event by contract, message GUID and recipient. This also finds a [Stargate retry](layerzero-delivery.md) after the original cached payout has been consumed. The first window is at most 1,000 blocks. When no matching event appears, an initial history lookup can use up to 22 bisection steps to locate a second window of at most 1,000 blocks. Each step reads at most three values. The [LayerZero channel](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/MessagingChannel.sol) must have advanced to the relevant nonce and cleared this packet's payload. For native ETH a later payment can also require the corresponding cache to be empty. When a payment is still cached, the lookup can locate the exact UnreceivedTokenCached event and verify that a retry is possible. This never counts as delivery. TxCanvas checks the event against the receipt, then verifies both networks again, including the amount, endpoint state and any standalone retry calldata.

Each discovery attempt has a 45-second deadline. Use **Check now** for a fresh historical search. If a provider limits history or log queries, supply the destination or retry hash directly. Absence of evidence leaves payment unconfirmed. Check finality separately. Never repeat a source transfer to retry delivery.
