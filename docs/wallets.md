# Wallet compatibility

TxCanvas works without a wallet for drafting, encoding, inspecting and exporting unsigned transactions. A connection supplies a public sender address. A signature requires a compatible wallet and separate approval. Broadcast requires another review and confirmation.

## Choose a wallet

1. Start on Sepolia. Mainnet starts offline. To enable online tools on Mainnet, reopen the network menu and verify the RPC endpoint before opting in. A mainnet transaction may spend real assets.
2. Select **Connect wallet**. TxCanvas uses wagmi to discover browser providers through [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963). When providers announce themselves, choose one by name. With no announcements, **Browser wallet** uses the legacy injected provider at `window.ethereum`.
3. Check the extension that actually opens. Wallet names and icons are self-reported. Confirm the site origin, account and network in the wallet. If the provider is missing or ambiguous, check the wallet's site permissions and reload the page.
4. Open the account control to check the full address. A network mismatch disables signing. Change the network yourself in the wallet if needed. TxCanvas does not switch the wallet's chain. The workbench uses its selected RPC for reads and simulation.

TxCanvas keeps its browser connection in tab memory. Extensions may retain permissions separately. Use **Disconnect** in the account dialog and review site access in the wallet.

## Review and sign a transaction

1. Open **Transfer** or **Builder**, prepare the transaction and select **Review transaction**. Check the actual target, native value and calldata. For token calls, check the contract and the recipient or spender inside the calldata.
2. Choose **Prepare signing file**. Verify the nonce, gas limit and both fee caps for the intended account. Select **Preview signing file**. The signer must match the sender and the wallet must be on the selected network.
3. If the wallet supports signing without submission, review the complete type 2 transaction, tick the sign-only confirmation and choose **Sign in wallet**. Compare the wallet's display with the review. Reject unexpected requests. The workbench requests `eth_signTransaction` and checks the returned signed bytes against the unsigned draft and recovered account.
4. After successful verification, **Save signed HEX** keeps a copy for later. **Open broadcast review** transfers the signed bytes into the separate Broadcast tool. Either way, keep signed bytes private. Anyone holding a valid signed transaction may be able to submit it.

### If signing is unavailable

| What happened | Next step |
| --- | --- |
| The account or chain changed | Review closes. Check the new account and network, then prepare the transaction again. Recheck the nonce and fees. |
| The wallet rejected the request | Review the reason in the wallet. A new request requires fresh confirmation. |
| The wallet does not support `eth_signTransaction` | Use **Download JSON** or **Download HEX**. Verify the [unsigned format](architecture.md#unsigned-eip-1559-files) and chain in a compatible external signer. The app never falls back to a combined sign-and-send method. |
| The returned sender or transaction differs from the review | Discard the result. Recheck the selected provider and the complete transaction independently. |
| A prompt remains open after stopping the request | Reject it directly in the wallet. **Stop waiting** discards the local result and cannot withdraw a prompt from an extension. |

## Hardware and external signers

TxCanvas has no direct USB or Bluetooth transport to a hardware wallet. A mobile wallet's in-app browser or an extension connected to a hardware device may expose a compatible provider. Verify which wallet and device are handling the request. No hardware device has been tested.

If your wallet cannot sign through the browser, use the file workflow with a compatible external application.

1. In **Preview signing file**, choose **Download JSON** for the complete unsigned type 2 fields, or **Download HEX** for the serialized unsigned transaction before hashing. Neither contains the sender. Confirm the external application can import that exact format and return signed type 2 bytes without submitting them.
2. Transfer the file through a trusted channel. Select the intended account in the external signer. Compare the chain, address, value, token or contract call, nonce, gas limit and fee caps against the original intent and the device display. Stop if the device cannot show enough information for review.
3. Retain a private copy of the resulting raw signed HEX. Import it into **Broadcast** for review. A detached message signature, an unsigned HEX file or a transaction hash cannot substitute for a complete signed transaction. The download workflow does not pair devices or establish support for any particular wallet's file format.

## Broadcast separately

Use **Broadcast** to review a signed type 2 HEX file or pasted transaction. A wallet connection is optional here. Review runs locally, including on offline Mainnet. Enabling online tools clears the form, so retain a secure copy first. Check the recovered signer, network, destination, value, calldata, nonce, fee caps and transaction hash. Confirm the exact submission only after checking every field. A pending or unknown receipt can follow a successful submission. See [signing and broadcast safety](security.md#signing-and-broadcast) before considering a retry.

## Review or sign messages

Open **Messages** and choose the format. Inputs are limited to 64 KiB. A message signature can authorize a login, token spending or an order without a transaction appearing in TxCanvas. Verify the requesting site, purpose and every field. Keep the resulting signature private.

| Format | What to review | Wallet method |
| --- | --- | --- |
| [Text · EIP-191](https://eips.ethereum.org/EIPS/eip-191) | Exact readable text, including spaces and line breaks. Inspect the UTF-8 bytes if needed. The app rejects raw `0x`-prefixed HEX, bare 64-digit hex strings and invisible control characters. Personal signatures have no built-in chain restriction. | `personal_sign` with UTF-8 HEX and the account |
| [Typed · EIP-712](https://eips.ethereum.org/EIPS/eip-712) | Provide `types`, `primaryType`, `domain` and `message`. The domain chain ID must match the selected network. Verify the domain, contract, declared types and all values. Check nonce and expiry where applicable. | `eth_signTypedData_v4` with the account and JSON string |

Typed input must match its schema. Quote integers outside JavaScript's safe range as decimal strings. The app rejects duplicate and undeclared fields and derives the standard domain schema when `EIP712Domain` is omitted. Review the complete payload shown after validation. [Replay protection](https://eips.ethereum.org/EIPS/eip-712#replay-attacks) depends on the application accepting the message.

- **Verify an existing signature.** Enter the **Expected signer** and choose **Review message**. Paste a 65-byte HEX signature into **Existing signature** and choose **Verify locally**. This works offline without a wallet. Verification recovers an externally owned account (EOA). Smart contract signature checks are outside this workflow.
- **Request a new signature.** Connect the wallet before entering a message. Ensure the wallet network and account match the review. After checking the message and its consequences, tick both confirmations and choose **Sign message in wallet**. TxCanvas checks the returned signature locally. It never falls back to `eth_sign` or submits the signature on-chain. Changing the wallet account or network clears the message form.

## Compatibility evidence

Tests use synthetic [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) providers in Playwright Chromium. The names **Mock MetaMask** and **Mock Rabby** identify simulated providers with different capabilities. They make no claim about actual extension behavior or version support.

| Test suite | Coverage |
| --- | --- |
| [Multi-wallet selection](../tests/connectors.spec.ts) | Two announced providers, a conflicting legacy global, account request fallback, isolated provider selection, account and chain events, late responses, unsupported signing and unsigned export. |
| [Injected wallet](../tests/wallet.spec.ts) | Legacy provider connection, rejected access, disconnect, explicit balance checks and network mismatch. |
| [Signing and submission](../tests/submission.spec.ts) | Mock signature and RPC responses, independent sign and broadcast consent, signed file checks and receipt handling. |
| [Message validation](../packages/core/src/messages.test.ts) and [wallet flow](../tests/messages.spec.ts) | Local encoding, typed fields, network matching, signature verification and stale wallet responses. |

These tests use no real wallet, key, live signature or live submission. They cannot verify any particular MetaMask or Rabby release, mobile wallet browser, hardware device or third-party signer's file support.
