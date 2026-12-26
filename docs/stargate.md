# Native ETH transfers with Stargate V2

TxCanvas prepares a direct [Stargate Taxi](https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/integrate-with-stargate/how-to-swap) between two different mainnets in the table below. Each endpoint uses a native ETH pool. The transaction is signed on the source network. The destination receives native ETH. No token approval, wrapping or separate mint transaction is required.

## Supported deployments

The [Stargate V2 registry](https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/mainnet-contracts) lists each pool, TokenMessaging contract and LayerZero endpoint ID (EID). The links below show the pool deployment records. The selected EVM chain ID identifies the source for signing. The encoded EID identifies the destination for delivery.

| Network | Chain ID | EID | StargatePoolNative |
| --- | ---: | ---: | --- |
| [Ethereum](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/ethereum-mainnet/StargatePoolNative.json) | 1 | 30101 | `0x77b2043768d28E9C9aB44E1aBfC95944bcE57931` |
| [OP Mainnet](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/optimism-mainnet/StargatePoolNative.json) | 10 | 30111 | `0xe8CDF27AcD73a434D661C84887215F7598e7d0d3` |
| [Arbitrum One](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/arbitrum-mainnet/StargatePoolNative.json) | 42161 | 30110 | `0xA45B5130f36CDcA45667738e2a258AB09f4A5f7F` |
| [Base](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/base-mainnet/StargatePoolNative.json) | 8453 | 30184 | `0xdc181Bd607330aeeBEF6ea62e03e5e1Fb4B6F7C7` |
| [Linea](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/zkconsensys-mainnet/StargatePoolNative.json) | 59144 | 30183 | `0x81F6138153d473E8c5EcebD3DC8Cd4903506B075` |
| [Unichain](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/unichain-mainnet/StargatePoolNative.json) | 130 | 30320 | `0xe9aBA835f813ca05E50A6C0ce65D0D74390F7dE7` |
| [Soneium](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/soneium-mainnet/StargatePoolNative.json) | 1868 | 30340 | `0x2F6F07CDcf3588944Bf4C42aC74ff24bF56e7590` |

The list covers [native ETH pool assets](https://stargateprotocol.gitbook.io/stargate/v2-developer-docs/technical-reference/v2-supported-networks-and-assets). It excludes Hydra routes, wrapped ETH, non-ETH assets and networks affected by [LayerZero's support withdrawal](https://layerzero.network/blog/support-update-july-24-2026), including Mode. Network support can change. A deployment record cannot establish that a particular path currently has sufficient liquidity or that a pool is unpaused.

Ethereum adds twelve directions to the thirty L2-to-L2 routes. Choose **Direct ETH** for the pool transfer. **Deposit** and **Withdraw** remain separate canonical bridges with different settlement and fee rules. Check the [Ethereum TokenMessaging deployment](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/deployments/ethereum-mainnet/TokenMessaging.json) and [LayerZero endpoint](https://docs.layerzero.network/v2/deployments/chains/ethereum) before sending.

## Review the transfer

1. Choose a destination recipient that can accept native ETH. Verify control of the address on that chain. Use a source-chain address you control for refunds of excess LayerZero fees. TxCanvas rejects known pools, messaging contracts, LayerZero endpoints, WETH and system addresses. These checks cannot detect every contract that will reject or trap ETH.
2. Enter an amount in multiples of 0.000001 ETH. [Stargate's ETH configuration](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-definitions-v2/src/constant.ts) uses 18 decimals locally and six in shared units. Both the amount and minimum must fit a uint64 in shared units. TxCanvas rejects fractional shared units to avoid silently rounding away ETH.
3. Review the expected receipt and minimum separately. [Stargate's pricing logic](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/StargateBase.sol#L377-L410) can deduct a protocol fee or add a liquidity reward. A quoted receipt can therefore exceed the amount sent. TxCanvas requires a minimum of at least 99% of the amount, rounded up in shared units. A minimum above the available receipt can cause the transfer to revert.
4. Verify the LayerZero fee in whole wei. TxCanvas accepts 1 wei through 1 ETH. The [native pool](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/StargatePoolNative.sol#L47-L59) receives **the transfer amount plus the messaging fee**. Only the messaging fee goes into the native fee field. The LayerZero token fee is zero. Budget separate ETH for source transaction gas.
5. Review the unsigned `sendToken` call to the source pool. Its recipient is left-padded to 32 bytes. The command, compose message and extra options are empty. This selects immediate Taxi dispatch without batching, hooks or custom execution instructions.

## Quotes and delivery

Mainnets start offline. A manual draft cannot check route status, available credit or current fees. With explicit online consent the quote process sends transfer parameters, including the amount and destination recipient, to RPC providers. The source pool's `quoteOFT` reports route limits and expected delivery. Check that it covers the full amount. Its `quoteSend` estimates the messaging fee in ETH. Recheck before signing because fees and liquidity can change.

On the source network, enable online mode and select the same destination. Open **Track delivery**, enter the source transaction hash and approve sharing it with [LayerZero Scan](https://docs.layerzero.network/v2/tools/layerzeroscan/api). **Check message status** makes one read-only lookup. Verify the destination transaction and the recipient's balance separately. A delivered message alone cannot prove payment.

On the destination, open [**Verify & retry**](layerzero-delivery.md) for the selected asset. Enter both hashes to verify payment. An eligible retry uses the original message and recipient and requires a fresh simulation. Only destination gas is needed. Never repeat the source send to fix a destination failure.

A successful source transaction confirms initiation. Check delivery on the destination separately. The [destination handler](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/StargateBase.sol#L312-L341) can record a failed native payout for retry. If delivery is delayed, inspect the original message in [LayerZero Scan](https://layerzeroscan.com/) before taking further action. Sending again creates a second transfer.
