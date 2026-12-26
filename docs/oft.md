# Direct USDT0 transfers

TxCanvas prepares a single source-chain LayerZero OFT send between five [native TENET deployments](https://docs.tenet.network/technical-documentation/deployments). Each source has four direct destinations. The links below open TENET's route descriptions.

| Source | Chain ID | LayerZero EID | Direct destinations |
| --- | ---: | ---: | --- |
| Arbitrum One | 42161 | 30110 | [Ink](https://tenet.network/bridges/usdt-arbitrum-to-ink), [OP Mainnet](https://tenet.network/bridges/usdt-arbitrum-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-arbitrum-to-megaeth), [Morph](https://tenet.network/bridges/usdt-arbitrum-to-morph) |
| Ink | 57073 | 30339 | [Arbitrum One](https://tenet.network/bridges/usdt-ink-to-arbitrum), [OP Mainnet](https://tenet.network/bridges/usdt-ink-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-ink-to-megaeth), [Morph](https://tenet.network/bridges/usdt-ink-to-morph) |
| OP Mainnet | 10 | 30111 | [Arbitrum One](https://tenet.network/bridges/usdt-optimism-to-arbitrum), [Ink](https://tenet.network/bridges/usdt-optimism-to-ink), [MegaETH](https://tenet.network/bridges/usdt-optimism-to-megaeth), [Morph](https://tenet.network/bridges/usdt-optimism-to-morph) |
| MegaETH | 4326 | 30398 | [Arbitrum One](https://tenet.network/bridges/usdt-megaeth-to-arbitrum), [OP Mainnet](https://tenet.network/bridges/usdt-megaeth-to-optimism), [Ink](https://tenet.network/bridges/usdt-megaeth-to-ink), [Morph](https://tenet.network/bridges/usdt-megaeth-to-morph) |
| Morph | 2818 | 30322 | [Arbitrum One](https://tenet.network/bridges/usdt-morph-to-arbitrum), [Ink](https://tenet.network/bridges/usdt-morph-to-ink), [OP Mainnet](https://tenet.network/bridges/usdt-morph-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-morph-to-megaeth) |

| Network | USDT0 token | OFT receiving the send call |
| --- | --- | --- |
| Arbitrum One | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | `0x14E4A1B13bf7F943c8ff7C51fb60FA964A298D92` |
| Ink | `0x0200C29006150606B650577BBE7B6248F58470c1` | `0x1cB6De532588fCA4a21B7209DE7C456AF8434A65` |
| OP Mainnet | `0x01bFF41798a0BcF287b996046Ca68b395DbC1071` | `0xF03b4d9AC1D5d1E7c4cEf54C2A313b9fe051A0aD` |
| MegaETH | `0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb` | `0x9151434b16b9763660705744891fa906f660ecc5` |
| Morph | `0xe7cd86e13AC4309349F30B3435a9d337750fC82D` | `0xcb768e263FB1C62214E7cab4AA8d036D76dc59CC` |

## Review the send

1. Verify the USDT0 balance on the source chain. Check the recipient on the destination chain and choose an address you control on the **source chain** for excess messaging fee refunds. Contract accounts can differ across networks.
2. Enter a positive amount with at most six decimals. The [LayerZero OFT format](https://docs.layerzero.network/v2/concepts/technical-reference/oft-reference) carries a uint64 amount in shared units. The contracts can impose lower route limits.
3. Keep the default minimum equal to the amount. TENET currently describes all twenty routes as 1:1 with no token transfer fee. Automatic quotes require a 1:1 receipt. A manual minimum explicitly permits a smaller receipt down to 99% of the amount, rounded up to the next whole micro-USDT0. A lower quote warrants independent review.
4. Review the LayerZero messaging fee in whole wei of ETH. TxCanvas limits this field to 1 wei through 1 ETH. The fee is both the transaction value and the native fee in the call. The LayerZero token fee is zero. Budget source transaction gas separately.
5. Review the unsigned transaction on the source chain. The [TENET developer guide](https://docs.tenet.network/technical-documentation/developer) confirms these native deployments require no separate ERC-20 approval. The source OFT burns USDT0 and sends a message to mint on the destination. The call uses the destination EID, a zero-padded recipient and empty options, compose data and command. Ethereum's adapter, Legacy Mesh, Unichain and forwarding are outside this route.

Mainnets start offline. An offline draft cannot verify current peer mappings, limits or fees. With online consent, quoting sends transfer parameters including the recipient and amount to the source RPC for `quoteOFT` and `quoteSend`. A quote can become stale before signing. Recheck route availability and the required messaging fee before sending.

On the source network, enable online mode and select the same destination. Open **Track delivery**, enter the source transaction hash and approve sharing it with [LayerZero Scan](https://docs.layerzero.network/v2/tools/layerzeroscan/api). **Check message status** makes one read-only lookup. Verify the destination transaction and the recipient's balance separately. A delivered message alone cannot prove payment.

On the destination, open [**Verify & retry**](layerzero-delivery.md) for the selected asset. Enter both hashes to verify payment. An eligible retry uses the original message and recipient and requires a fresh simulation. Only destination gas is needed. Never repeat the source send to fix a destination failure.

A successful source receipt confirms initiation. Check destination delivery separately, using the source transaction hash in [LayerZero Scan](https://layerzeroscan.com/) if needed. Repeating the send creates a separate transfer.
