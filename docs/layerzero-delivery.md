# Check a direct ETH or USDT0 payment

On the destination mainnet, open **Bridge**, choose **Direct ETH** or **Direct USDT0**, then select **Verify & retry**. Pick the original source network. Use the original source transaction hash for [Stargate ETH](stargate.md) or [USDT0](oft.md). Select the receiving network for a destination retry. Enable online tools and confirm both RPCs for each check. To verify payment, include the destination transaction hash. After a retry, use the **successful retry transaction hash** as the destination hash.

The source RPC receives the source hash. The destination RPC receives the destination hash if supplied, contract state queries and, for an eligible retry, a simulation of the proposed call. If you separately approve sharing the source hash with LayerZero Scan, TxCanvas can look up a destination hash. Manual entry keeps this check between the two RPCs. The [receipt verifier](../packages/sdk/src/layerzero-delivery.ts) uses the two RPCs directly. A LayerZero Scan status alone cannot establish payment.

## Reading the evidence

- **Source**. The transaction must call the registered pool or OFT directly. TxCanvas matches the sender and [OFTSent](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/oapp/contracts/oft/interfaces/IOFT.sol) against the endpoint's [PacketSent](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/interfaces/ILayerZeroEndpointV2.sol). It rebuilds the [packet](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/messagelib/libs/PacketV1Codec.sol) and [GUID](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/libs/GUID.sol) from the nonce, both endpoint IDs and the two application addresses. The recipient, amount and complete payload must agree. For L2 USDT0, the source token must also emit the sender's burn. On Ethereum, the USDT transfer must credit the pinned adapter from the sender before the packet event.
- **Native ETH**. A successful [Taxi](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/libs/TaxiCodec.sol) payment requires the destination pool's `OFTReceived` with the same GUID, source endpoint, recipient and exact amount. The [pool](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/StargateBase.sol#L312-L342) emits this after successful ETH outflow. A failed payment can produce `UnreceivedTokenCached` **and** a delivered LayerZero message in the same transaction. A standalone [payment retry](https://github.com/stargate-protocol/stargate-v2/blob/main/packages/stg-evm-v2/src/StargateBase.sol#L259-L284) must have the exact expected call, target and zero transaction value.
- **USDT0 or USDT**. The destination OFT or adapter must emit the matching `OFTReceived`. For the same recipient and six-decimal amount, the L2 USDT0 contract must record a mint or the Ethereum USDT contract must record a transfer from the pinned adapter.
- **Destination state**. Initial delivery requires a matching `PacketDelivered`, a cleared nonce and no outstanding payment cache. A cleared nonce alone may also represent a skipped or discarded message. A missing receipt or ambiguous evidence leaves payment unverified.

Checks cover one direct packet without a hook or compose call. They exclude batched sends, routers and forwarded transfers. A receipt is checked against the block currently reported by the RPC. This establishes evidence of payment at execution time, subject to provider accuracy, contract behavior and chain reorganizations. The recipient can spend or forward the funds immediately. Current balance and final settlement require independent checks.

## Retry only the destination step

**Never repeat the source send to repair a delivery.** It creates another transfer. Recheck the destination immediately before signing. Another executor may have completed the operation in the meantime.

| Evidence | Eligible call |
| --- | --- |
| The destination [EndpointV2](https://github.com/LayerZero-Labs/LayerZero-v2/blob/main/packages/layerzero-v2/evm/protocol/contracts/EndpointV2.sol#L145-L165) holds the exact verified payload hash, earlier required nonces are available and the application configuration still matches | `lzReceive` with the original origin, receiver, GUID and message. An alert alone carries no authority. This call can still leave an ETH payout cached. |
| The original destination receipt shows the failed native payment and the pool still holds its exact cache entry at index zero | `retryReceiveToken` on the destination pool with the original recipient, amount and empty compose message. A contract that continues to reject ETH can block payment. |
| A matching payment was already observed, the packet is unverified, the cache is empty or the simulation fails | No retry draft. Check the original transfer again before deciding what to do. |

An eligible draft pays zero additional bridge principal and still costs destination gas. Both paths require a successful read-only simulation. Opening Builder, signing and broadcasting are separate user actions. No check submits a transaction or changes the recipient.

## Endpoint deployments

The [pinned registry](../packages/core/src/layerzero-delivery.ts) follows `deployments/<network>-mainnet/EndpointV2.json` in [LayerZero's EVM SDK 3.1.21](https://www.npmjs.com/package/@layerzerolabs/lz-evm-sdk-v2/v/3.1.21). The Stargate pool deployment records and [TENET deployments](https://docs.tenet.network/technical-documentation/deployments) supply the application addresses.

| Network | LayerZero EndpointV2 |
| --- | --- |
| OP Mainnet, Arbitrum One, Base, Linea | `0x1a44076050125825900e736c501f859c50fE728c` |
| Unichain, MegaETH, Morph | `0x6F475642a6e85809B1c36Fa62763669b1b48DD5B` |
| Soneium | `0x4bcb6a963a9563c33569d7a512d35754221f3a19` |
| Ink | `0xca29f3A6f966Cb2fc0dE625F8f325c0C46dbE958` |
