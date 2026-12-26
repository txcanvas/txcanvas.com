# Direct native USDC transfers with CCTP V2

TxCanvas supports direct burns and mints between any two different networks in the same table, including transfers from one L2 to another. Circle assigns a domain number to each network separately from its EVM chain ID. The contracts expect the **domain** in a CCTP message. Select the **chain ID** for the transaction you sign.

| Network | Chain ID | [Circle domain](https://developers.circle.com/crosschain-transfers/supported-blockchains) | [Native USDC contract](https://developers.circle.com/stablecoins/usdc-contract-addresses) |
| --- | ---: | ---: | --- |
| Ethereum Mainnet | 1 | 0 | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| OP Mainnet | 10 | 2 | `0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85` |
| Base | 8453 | 6 | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Arbitrum One | 42161 | 3 | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` |
| World Chain | 480 | 14 | `0x79A02482A880bCe3F13E09da970dC34dB4cD24D1` |
| Unichain | 130 | 10 | `0x078D782b760474a361dDA0AF3839290b0EF57AD6` |
| Ink | 57073 | 21 | `0x2D270e6886d130D724215A266106e6832161EAEd` |
| Linea | 59144 | 11 | `0x176211869cA2b568f2A7D4EE941E073a821EE1ff` |
| Morph | 2818 | 30 | `0xCfb1186F4e93D60E60a8bDd997427D1F33bc372B` |
| Codex | 81224 | 12 | `0xd996633a415985DBd7D6D12f4A4343E31f5037cf` |
| Edge | 3343 | 28 | `0x98d2919b9A214E6Fa5384AC81E6864bA686Ad74c` |

Check [Circle's V2 deployments](https://developers.circle.com/cctp/references/contract-addresses) separately on each side. Use TokenMessengerV2 on the source as both approval spender and burn target. Use MessageTransmitterV2 on the destination to check the nonce and submit the claim. Bridged representations such as USDC.e, USDbC and USDzC have different contracts and cannot fund these burns.

| Mainnet | TokenMessengerV2 | MessageTransmitterV2 |
| --- | --- | --- |
| Edge | `0x98706A006bc632Df31CAdFCBD43F38887ce2ca5c` | `0x5b61381Fc9e58E70EfC13a4A97516997019198ee` |
| Other listed mainnets | `0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d` | `0x81D40F21F12A8F0E3252Bccb954D722d4c464B64` |

## Test networks

| Network | Chain ID | [Circle domain](https://developers.circle.com/crosschain-transfers/supported-blockchains) | [Native USDC contract](https://developers.circle.com/stablecoins/usdc-contract-addresses) |
| --- | ---: | ---: | --- |
| Ethereum Sepolia | 11155111 | 0 | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |
| OP Sepolia | 11155420 | 2 | `0x5fd84259d66Cd46123540766Be93DFE6D43130D7` |
| Base Sepolia | 84532 | 6 | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Arbitrum Sepolia | 421614 | 3 | `0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d` |
| World Chain Sepolia | 4801 | 14 | `0x66145f38cBAC35Ca6F1Dfb4914dF98F1614aeA88` |
| Unichain Sepolia | 1301 | 10 | `0x31d0220469e10c4E71834a79b1f276d740d3768F` |
| Ink Testnet | 763373 | 21 | `0xFabab97dCE620294D2B0b0e46C68964e326300Ac` |
| Morph Hoodi Testnet | 2910 | 30 | `0x7433b41C6c5e1d58D4Da99483609520255ab661B` |
| Linea Sepolia | 59141 | 11 | `0xFEce4462D57bD51A6A552365A011b95f0E16d9B7` |
| Codex Testnet | 812242 | 12 | `0x6d7f141b6819C2c9CC2f818e6ad549E7Ca090F8f` |
| Edge Testnet | 33431 | 28 | `0x2d9F7CAD728051AA35Ecdc472a14cf8cDF5CFD6B` |

Test USDC has no monetary value. These chains use the [testnet V2 contracts](https://developers.circle.com/cctp/references/contract-addresses), TokenMessengerV2 at `0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA` and MessageTransmitterV2 at `0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275`. Testnet fee checks, tracking and re-attestation use `https://iris-api-sandbox.circle.com`. Mainnet uses `https://iris-api.circle.com`. Each table offers 110 directions. The two environments reuse domain numbers, so TxCanvas checks the messenger and source token before interpreting a message and rejects routes across tables.

## Review a transfer

1. Select the source and destination. Verify that the recipient controls the address on the destination network. Check contract accounts especially carefully. A contract at the same address on another chain can have different owners or no deployment. Once burned, funds cannot be redirected in the claim.
2. Enter the gross USDC amount and maximum USDC fee with at most six decimal places. Circle's [EVM contract guide](https://developers.circle.com/cctp/references/contract-interfaces) specifies a 10,000,000 USDC limit per burn. The cap must be smaller than the burn amount. The recipient receives the burned amount less the actual fee. Budget gas separately on each network.
3. Check the source account's existing allowance. If necessary, review the exact-amount `approve` on the source USDC contract and wait for confirmation. Review the separate `depositForBurn` on TokenMessengerV2 from the same account. Both drafts carry zero native value. Save the **burn transaction hash**, distinct from any approval hash.
4. After the burn, select the destination for the claim. Use the completed Circle message and attestation. A raw source event lacks the assigned nonce and execution details. Compare the sender, destination network, fixed recipient, gross amount, fee and net amount with the expected transfer. Review the separate `receiveMessage` transaction with zero native value. Anyone can submit it and pay gas. Its recipient is fixed in the message.
5. Confirm delivery on the destination. Pending status is a reason to check the original burn again. Repeating a burn creates a second transfer.

## Finality and fees

- **Standard** requests finality level 2000. [Circle currently lists standard USDC transfers as free](https://developers.circle.com/cctp/concepts/fees). A zero cap permits only fee-free settlement. A higher cap explicitly authorizes a deduction. Some CCTP deployments support a minimum fee, and a cap below an enforced minimum can cause a revert.
- **Fast** requests level 1000 and requires a positive cap in TxCanvas. Earlier settlement depends on Circle's [Fast Transfer allowance](https://developers.circle.com/cctp/concepts/fast-transfer-allowance) and fee conditions. Check available capacity before a large transfer. A Fast request can settle at 2000.
- The optional [fee lookup](https://developers.circle.com/api-reference/cctp/all/get-burn-usdc-fees) sends the two domains to Circle. TxCanvas applies the quoted basis points locally to the selected amount and rounds up to a whole micro-USDC. The lookup does not reserve capacity or guarantee execution. Review the cap again before signing.

## Claim validation and privacy

Mainnet starts offline. The [local parser](../packages/core/src/cctp.ts) checks the [packed Circle message](https://developers.circle.com/cctp/references/technical-guide) before encoding the destination call. It accepts a 148-byte header plus a 228-byte burn body. Both version fields equal 1 in V2. The route must match the selected networks, both message endpoints must match TokenMessengerV2, the burn token must be native source USDC, and the destination caller must be unrestricted. The parser rejects hooks, invalid EVM padding, an unassigned nonce, inconsistent finality, unsupported addresses, a fee above the cap and Fast settlement without an expiry.

For local input, TxCanvas accepts one to 32 distinct 65-byte signature envelopes with nonzero components and recovery byte 27 or 28. **Local parsing does not authenticate an attestation, prove the source transaction or establish whether the nonce has already been used.** The [destination transmitter](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/v2/MessageTransmitterV2.sol) verifies the attestation and enforces replay protection. The [token messenger](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/v2/TokenMessengerV2.sol) checks the expiry and fee.

With explicit online consent, tracking sends the source domain and burn hash to Circle's Iris API. Iris supplies the association between the source hash and the nonce. The app also checks the source receipt against the immutable message fields. The source RPC receives the burn hash and a block query. The selected destination RPC sees the nonce and, for simulation, the full message and attestation, including the addresses and amount. Tracking checks the destination chain ID, nonce status and expiry, then simulates the exact claim at a fixed block. RPC responses can be incomplete or stale. A successful simulation does not reserve the nonce.

A zero expiration block means no block deadline. A nonzero expiry requires the destination EVM block number to be **strictly below** the stated block. On Arbitrum One and Arbitrum Sepolia the EVM reports an Ethereum L1 height. If a message expires, follow [Circle's re-attestation guidance](https://developers.circle.com/cctp/references/technical-guide) and obtain a fresh message and attestation for the original burn. No signature request, broadcast or re-attestation request runs automatically.

## Verify and retry a mint

On the destination, choose **Direct USDC → Track & receive**. Enter the original burn hash and the mint hash. Enable both RPC checks. The app verifies the direct source call and reconstructs [MessageSent](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/v2/MessageTransmitterV2.sol) with the nonce, executed finality, fee and expiry initially zero. It checks each receipt against its block. A spent nonce alone blocks another draft without proving payment.

A successful destination receipt must show the exact native USDC mint from the zero address, [MintAndWithdraw](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/v2/BaseTokenMessenger.sol) with the fee, then MessageReceived with the matching nonce, executed finality, domain, messenger and burn body. The displayed amount is the net mint at execution. Contract events do not establish finality or a current balance.

A reverted mint can be retried only if its input matches the current claim, the nonce remains unused and the exact mint passes simulation. Check the recipient and amount before opening the zero-value draft. Never burn again to retry a mint.

For an expired attestation, confirm **Request new attestation** separately. The [Circle request](https://developers.circle.com/api-reference/cctp/all/reattest-message) sends the nonce once. Acknowledgement means the request was accepted. Clear any old mint hash, recheck the same burn and verify the refreshed message before using it.
