# Finding destination receipts

A history check needs the source transaction hash and explicit permission to contact both RPCs. For USDC it also sends the source domain and hash to Circle Iris. The optional [LayerZero Scan](https://docs.layerzero.network/v2/tools/layerzeroscan/api) lookup for ETH and USDT0 has its own consent. Checks cannot sign, submit, renew an attestation or spend gas.

## USDC

A consumed [CCTP V2 nonce](https://developers.circle.com/cctp/references/technical-guide) stops another mint. It does not identify a payment receipt. An Iris forwarding hash is only a candidate. With discovery enabled and no successful receipt supplied, TxCanvas can look up `MessageReceived` by transmitter, indexed nonce and finality threshold in the last 1,000 destination blocks.

For older transfers, a historical check makes up to 22 read-only probes of `usedNonces` at past blocks to narrow the first transition to used, then queries at most one more 1,000-block window. An archive-capable RPC may be necessary. Recurring checks can skip these historical probes. The source burn and the destination USDC mint, payout and matching message must all pass [receipt verification](cctp.md) before the history shows payment.

## ETH and USDT0

The destination endpoint can clear a message without paying the recipient. Once the nonce has cleared, one lookup can find a recent `OFTReceived` event by contract, message GUID and recipient. This also finds a [Stargate retry](layerzero-delivery.md) after the original cached payout has been consumed. The search covers at most the last 1,000 blocks. TxCanvas checks the event against the receipt, then verifies both networks again, including the amount, endpoint state and any standalone retry calldata.

Each discovery attempt has a 45-second deadline. If a provider limits history or log queries, supply the destination or retry hash directly. Absence of evidence leaves payment unconfirmed. Check finality separately. Never repeat a source transfer to retry delivery.
