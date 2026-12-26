# TxCanvas product design

TxCanvas is an English-language EVM transaction workbench. Developers and reviewers can prepare transfers and contract calls, inspect calldata, compare files and export unsigned transactions. Online tools add diagnostics, optional wallet signing and a separate broadcast step. TxCanvas has no account requirement, platform fee or platform token. Network fees still apply to transactions included on-chain.

## Who uses it

| User | Task | A useful result |
| --- | --- | --- |
| Application developer | Debug a contract integration | Encode a function call and compare the arguments against the application's calldata. |
| Token integrator | Check units and addresses | Verify the token contract, recipient and integer amount before copying a transfer request. |
| Treasury operator | Distribute assets or prepare a collection | Review individual transfers, nonces and the total maximum gas cost before exporting. |
| Transaction reviewer | Verify an exported request | Compare unsigned JSON and HEX, check the chain and identify changed fields or token approvals. |
| External signer | Check a signed transaction before submission | Confirm the recovered account, network, full call, costs and transaction hash. |

## Network selection

Start on Ethereum Sepolia (chain ID `11155111`). Each of the [twenty-five mainnets](architecture.md#network-sessions-and-rpc) starts offline. To enable online access, reopen the network menu, check the RPC endpoint, acknowledge the risk and choose **Go online on mainnet**. Changing networks or switching between online and offline clears the active form and invalidates its results. Returning to any mainnet requires a fresh opt-in. Reloading the page restores Sepolia. The workbench never switches the wallet's network.

Local tools work without a wallet. Online reads use the selected network's RPC endpoint. In-app signing requires a [compatible browser wallet](wallets.md) on that network. An externally signed transaction can be reviewed and submitted without connecting a wallet. **A mainnet broadcast can spend real funds and change permissions.**

## Supported workflows

| Tool | Inputs | Output | Network use |
| --- | --- | --- | --- |
| Transfer | Recipient, ETH or ERC-20 amount, token contract and decimals when applicable | ETH value in wei or encoded token transfer | Local, optional online token lookup |
| Batch | CSV or tab-separated rows for distribution or collection, fees and nonces | Individual or grouped unsigned files and total amounts | Local |
| Assets | NFT, approval or token supply parameters | Call preview and a draft for Builder | Local, optional online allowance or operator lookup |
| Builder | Destination, ETH value and calldata | Custom transaction ready for review | Local |
| Contract | Target address, function declaration, arguments and optional payable value | Decoded read result or a write draft for Builder | Online read, local write preparation |
| Encoder / Decoder | Function signature or JSON ABI, plus arguments or calldata | Copyable hex bytes or decoded arguments | Local |
| Inspect | One or two unsigned type 2 JSON or HEX exports | Transaction details, candidate call interpretation and differences | Local |
| Messages | EIP-191 text or EIP-712 typed data, optional expected signer and signature | Digest, complete message, recovered account or wallet signature | Local review and verification, optional online wallet signing |
| Broadcast | A signed type 2 HEX transaction | Recovered sender, call details, local hash and optional submission and receipt status | Local review, explicit online submission or lookup |

### Prepare and review

The six additional workbench tools prepare calls for the same Builder. These workflows keep the network, signer, fee review and broadcast controls in one place.

| Tool | Supported scope | Limits |
| --- | --- | --- |
| [Swap](routes.md) | V2 and Velodrome routes, direct V3 token swaps, ETH wrapping and unwrapping on twenty-one mainnets | Compares output before gas. Approval and swap are separate drafts. Pools and quotes may be unavailable. |
| [Bridge](bridge.md) | Ethereum deposits and withdrawals across fourteen L2s, 407 mainnet token pairs, [direct ETH](stargate.md), [direct USDC](cctp.md) and [direct USDT0](oft.md) | Standard withdrawal proofs, Ethereum claims, CCTP mints and verified destination retries become separate unsigned drafts. [Bridge history](bridge-history.md) finds matching receipts and alerts on verified delivery. Hidden-tab checks and closed-page Web Push each require explicit consent. [Mobile notifications](mobile-push.md) can open a matching transfer directly on this device. Device tests and notification retries never submit a transaction. Submission always requires separate confirmation. |
| [Issue token](issuance.md) | Fixed-supply ERC-20, explicit supply recipient and CREATE2 address prediction | No admin role, future minting or upgrade support. |
| [Multisig](multisig.md) | Single-call Safe proposals, local owner approvals and execution drafts | EOA owners and EIP-712 signatures only. No hosted coordination. |
| [Governance](governance.md) | Governor votes and multi-action proposals | Verify contract-specific voting rules separately. |
| [Automation](automation.md) | Time, block or gas alerts, JSON portability and TimelockController schedule or execute calls | Watchers need an open tab. The user authorizes every transaction. |

**Assets** can also read and clear one ERC-721 token approval. Collection operators have separate permissions. **Analyze gas fees** under **Prepare signing file** compares a user-supplied base fee with the entered caps. Online fee history samples the latest five blocks on request.

- **Batch** accepts up to 200 transfers of one asset. Distribute uses a starting nonce and one recipient per row. Collect uses one source and nonce per row and one shared destination. Every row is a separate transaction. Review source labels before downloading because the unsigned bytes do not identify a signer.
- **Assets** prepares ERC-721 and ERC-1155 safe transfers. Token IDs may be zero. ERC-1155 quantities must be positive. For allowances, check the intended owner and spender, then prepare an ERC-20 approval or a zero-value revocation. NFT operator revocation covers the collection. Review individual token permissions separately. Mint and burn are call templates for compatible contracts. Verify the ABI and the signer's permissions.
- **Contract** accepts a typed declaration or a selection from an ABI array or contract artifact. Select a full signature for overloaded functions. Read queries the RPC. Write prepares calldata locally and passes the full draft to Builder. Only payable functions accept a nonzero ETH value.
- **Simulation** estimates execution gas and fees. With a sender, use **Asset changes** to compare selected balances and allowances in a simulated block if the RPC supports it. Check call status, return data and simulated changes independently. These checks cannot guarantee execution or detect every asset movement.

### Export, sign or broadcast

1. Review the chain, target, value, calldata and decoded arguments. Enter the nonce, gas limit and fee caps, or request online suggestions. For some zero-value Sepolia calls the recommended gas limit exceeds the RPC estimate to meet the [export minimum](architecture.md#validation-limits). Check all fields independently.
2. Download [unsigned JSON or HEX](architecture.md#unsigned-eip-1559-files) for an external signer, or request a separate wallet signature in online mode. Verify compatibility with the receiving tool. Safe users can export call data for Safe Transaction Builder and complete proposal review in Safe.
3. After wallet signing, use **Save signed HEX** or **Open broadcast review**. In **Broadcast**, review the signed HEX from a file, pasted text or the wallet flow. Verify the recovered account, network, charges and local hash. Submission needs a distinct confirmation. Keep the hash and check the receipt manually. A missing response can mean the network received the transaction.

### Review messages

Use **Messages** to inspect readable text or typed JSON up to 64 KiB. Enter an expected signer to verify an existing 65-byte signature locally. To request a new signature, match the wallet account and chain and confirm both the message and its purpose. Message signatures can authorize spending without a broadcast from TxCanvas.

## Worked example

To check a six-decimal token integration locally, encode `transfer(address,uint256)` with the following JSON arguments.

```json
["0x1111111111111111111111111111111111111111", "1250000"]
```

The amount represents 1.25 tokens. The encoded call starts with `0xa9059cbb`. Decoding it should recover the same recipient and base-unit amount. In a transfer draft, the outer destination is the token contract. The recipient appears inside the calldata. Inspect shows the raw units because it does not look up token decimals.

## Interaction requirements

- Show the active network and distinguish a draft, file preview, pending RPC request, result and error. A simulation never produces a transaction receipt.
- Warn if an inspected file targets another chain. Leave the active network unchanged and keep the file out of session history.
- When an ABI contains overloaded functions, show the input types so users can select the intended signature.
- Preserve exact values in copyable output. Show the full target and call data during review, even when a compact account label is used elsewhere.
- Reject invalid inputs before sending a request. Explain what to correct and keep the draft editable. Never round an amount to fit the asset.
- Clear stale results after input or account changes. A rejected wallet connection, unsupported signing method or unavailable RPC should leave local tools usable.
- Keep signing separate from submission. No automatic broadcast, retry or wallet network switch. Distinguish an RPC acknowledgment from a mined receipt and a receipt from the intended business outcome.
- Support keyboard use and narrow screens. Keep field names associated with controls and provide text for status changes. Allow long addresses and calldata to wrap or scroll inside their fields.

## Scope and verification

TxCanvas leaves private keys, recovery phrases and signing permissions in the user's wallet. It runs no custodial service, automated signing service or unattended relayer. Fifty source networks support the transaction workbench. WalletConnect, direct hardware transports and additional source chains remain outside this release. Wallet and RPC tests use synthetic data and mocks. Review the [security design](security.md) before any release.
