# Direct USDT and USDT0 transfers

TxCanvas supports 30 direct transfers across six [TENET deployments](https://docs.tenet.network/technical-documentation/deployments). Choose **Direct USDT0** for any of these routes. Ethereum uses native USDT in a lockbox. The five L2s use USDT0. The links below open TENET's route descriptions.

| Source | Chain ID | LayerZero EID | Direct destinations |
| --- | ---: | ---: | --- |
| Arbitrum One | 42161 | 30110 | [Ink](https://tenet.network/bridges/usdt-arbitrum-to-ink), [OP Mainnet](https://tenet.network/bridges/usdt-arbitrum-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-arbitrum-to-megaeth), [Morph](https://tenet.network/bridges/usdt-arbitrum-to-morph), [Ethereum](https://tenet.network/bridges/usdt-arbitrum-to-ethereum) |
| Ink | 57073 | 30339 | [Arbitrum One](https://tenet.network/bridges/usdt-ink-to-arbitrum), [OP Mainnet](https://tenet.network/bridges/usdt-ink-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-ink-to-megaeth), [Morph](https://tenet.network/bridges/usdt-ink-to-morph), [Ethereum](https://tenet.network/bridges/usdt-ink-to-ethereum) |
| OP Mainnet | 10 | 30111 | [Arbitrum One](https://tenet.network/bridges/usdt-optimism-to-arbitrum), [Ink](https://tenet.network/bridges/usdt-optimism-to-ink), [MegaETH](https://tenet.network/bridges/usdt-optimism-to-megaeth), [Morph](https://tenet.network/bridges/usdt-optimism-to-morph), [Ethereum](https://tenet.network/bridges/usdt-optimism-to-ethereum) |
| MegaETH | 4326 | 30398 | [Arbitrum One](https://tenet.network/bridges/usdt-megaeth-to-arbitrum), [OP Mainnet](https://tenet.network/bridges/usdt-megaeth-to-optimism), [Ink](https://tenet.network/bridges/usdt-megaeth-to-ink), [Morph](https://tenet.network/bridges/usdt-megaeth-to-morph), [Ethereum](https://tenet.network/bridges/usdt-megaeth-to-ethereum) |
| Morph | 2818 | 30322 | [Arbitrum One](https://tenet.network/bridges/usdt-morph-to-arbitrum), [Ink](https://tenet.network/bridges/usdt-morph-to-ink), [OP Mainnet](https://tenet.network/bridges/usdt-morph-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-morph-to-megaeth), [Ethereum](https://tenet.network/bridges/usdt-morph-to-ethereum) |
| Ethereum | 1 | 30101 | [Arbitrum One](https://tenet.network/bridges/usdt-ethereum-to-arbitrum), [Ink](https://tenet.network/bridges/usdt-ethereum-to-ink), [OP Mainnet](https://tenet.network/bridges/usdt-ethereum-to-optimism), [MegaETH](https://tenet.network/bridges/usdt-ethereum-to-megaeth), [Morph](https://tenet.network/bridges/usdt-ethereum-to-morph) |

| Network | USDT or USDT0 token | OFT or adapter receiving the send call |
| --- | --- | --- |
| Ethereum | `0xdAC17F958D2ee523a2206206994597C13D831ec7` | `0x6C96dE32CEa08842dcc4058c14d3aaAD7Fa41dee` |
| Arbitrum One | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | `0x14E4A1B13bf7F943c8ff7C51fb60FA964A298D92` |
| Ink | `0x0200C29006150606B650577BBE7B6248F58470c1` | `0x1cB6De532588fCA4a21B7209DE7C456AF8434A65` |
| OP Mainnet | `0x01bFF41798a0BcF287b996046Ca68b395DbC1071` | `0xF03b4d9AC1D5d1E7c4cEf54C2A313b9fe051A0aD` |
| MegaETH | `0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb` | `0x9151434b16b9763660705744891fa906f660ecc5` |
| Morph | `0xe7cd86e13AC4309349F30B3435a9d337750fC82D` | `0xcb768e263FB1C62214E7cab4AA8d036D76dc59CC` |

## Review the send

1. Verify the USDT or USDT0 balance on the source chain. Check the recipient on the destination chain and choose an address you control on the **source chain** for excess messaging fee refunds. Contract accounts can differ across networks.
2. Enter a positive amount with at most six decimals. The [LayerZero OFT format](https://docs.layerzero.network/v2/concepts/technical-reference/oft-reference) carries a uint64 amount in shared units. The contracts can impose lower route limits.
3. Keep the default minimum equal to the amount. TENET currently describes these routes as 1:1 with no token transfer fee. Automatic quotes require a 1:1 receipt. A manual minimum explicitly permits a smaller receipt down to 99% of the amount, rounded up to the next whole micro-USDT0. A lower quote warrants independent review.
4. Review the LayerZero messaging fee in whole wei of ETH. TxCanvas limits this field to 1 wei through 1 ETH. The fee is both the transaction value and the native fee in the call. The LayerZero token fee is zero. Budget source transaction gas separately.
5. For an Ethereum send, check the USDT allowance to the [TENET adapter](https://docs.tenet.network/technical-documentation/developer) in Assets. Revoke any old allowance before replacing it. If needed, use **Open exact approval in builder** to authorize only the transfer amount. Wait for confirmation and refresh the fee quote. The approval and the send are separate transactions. On an L2 there is no token approval.
6. Review the unsigned send on the source chain. The call uses the destination EID, a zero-padded recipient and empty options, compose data and command. The Ethereum adapter locks USDT on send and releases USDT on receipt. L2 deployments burn on send and mint on receipt. The IOTA lockbox, Legacy Mesh, Unichain and forwarding are outside this route.

Mainnets start offline. An offline draft cannot verify current peer mappings, limits or fees. With online consent, quoting sends transfer parameters including the recipient and amount to the source RPC for `quoteOFT` and `quoteSend`. A quote can become stale before signing. Recheck route availability and the required messaging fee before sending.

On the source network, enable online mode and select the same destination. Open **Track delivery**, enter the source transaction hash and approve sharing it with [LayerZero Scan](https://docs.layerzero.network/v2/tools/layerzeroscan/api). **Check message status** makes one read-only lookup. Verify the destination transaction and the recipient's balance separately. A delivered message alone cannot prove payment.

On the destination, open [**Verify & retry**](layerzero-delivery.md) for the selected asset. Enter both hashes to verify payment. An eligible retry uses the original message and recipient and requires a fresh simulation. Only destination gas is needed. Never repeat the source send to fix a destination failure.

A successful source receipt confirms initiation. Check destination delivery separately, using the source transaction hash in [LayerZero Scan](https://layerzeroscan.com/) if needed. Repeating the send creates a separate transfer.
