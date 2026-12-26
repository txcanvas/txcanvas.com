# Security design

TxCanvas aims to preserve the transaction the user reviewed from draft through signing and submission. The site bundle and browser are inside the trust boundary. Wallet extensions, token contracts, RPC responses, files and pasted data all supply external input. A compromised interface can misrepresent a transaction. Compare the details with an independent wallet display before authorizing it.

## Current boundaries

- Ethereum Sepolia, chain ID `11155111`, is the starting network. [All twenty-five mainnets](architecture.md#network-sessions-and-rpc) start offline. Offline tools build and inspect files without RPC or wallet access. The browser still loads the site's static assets.
- To enable a mainnet connection, open the network menu again, verify the listed RPC and acknowledge the risk. Consent applies only to that chain in that session. Switching networks or returning to offline mode resets the form and cancels pending work. Reloading starts on Sepolia. TxCanvas never requests a wallet network switch.
- The selected RPC reports its chain ID before each operation. A dishonest provider can misreport both the chain and state. The workbench checks the wallet account and chain independently before requesting a transaction signature.
- A connected wallet retains the signing keys. Never paste a private key or recovery phrase. Reject unexpected signature, approval, transaction and network prompts. A signed file can authorize an irreversible transfer even if it never leaves your device through TxCanvas.

### What leaves the browser

| User action | Recipient and data |
| --- | --- |
| Prepare a draft, import an ABI, inspect a file or export a batch | Local browser only. Downloads, clipboard contents and site assets have separate privacy risks. |
| Check balances, allowances, token metadata or contract state | The selected RPC receives addresses and encoded read arguments. |
| Compare swap routes, verify issuance or check a Safe proposal | The RPC sees the quote amount and path, the factory and predicted addresses, or the Safe and proposed call. Checking allowance also reveals owner and spender. |
| Direct USDC | Circle Iris (sandbox on testnets) receives a fee route or a burn hash and source domain. With consent the RPCs receive receipt and block queries. The destination RPC also receives the nonce and, for simulations, a message and attestation. A separate confirmation sends the expired message nonce to Circle for renewal. |
| Direct USDT0 | A requested source RPC quote discloses the remote endpoint, recipient and token amount. Check the source OFT, return address and ETH fee separately. |
| Direct ETH | The source RPC receives the destination endpoint, recipient and ETH amount for requested quotes. Review the source pool, minimum receipt and refund address. The transaction value includes both the bridged ETH and the messaging fee. |
| Track delivery | With separate consent, `scan.layerzero-api.com` receives the source transaction hash for ETH or USDT0. A message status from this third party cannot establish payment. Verify the destination receipt and balance. |
| Start background push | TxCanvas receives the selected route, public hashes, added date, provider choices and push subscription details (endpoint, public encryption key and subscription authentication secret). The browser stores a device credential for status and cancellation. Server checks use the public RPCs and the same protocol providers as receipt checks. The push service receives a padded encrypted receipt request. Existing endpoint-only subscriptions use empty pushes. |
| Test this device or retry a notification | TxCanvas receives the browser subscription. Test notifications require no transfer. A manual resend uses the stored verified transfer and the renewed subscription. Display and open receipts contain only a routing identifier, a per-notification acknowledgement token and the stage. |
| Verify & retry | The source and destination RPCs receive transaction hashes and requests for logs, contract state, block data and retry simulation. Optional destination hash discovery sends the source hash to LayerZero Scan. |
| Track an L2 withdrawal | After the two-chain confirmation, the L2 RPC receives the hash and message or proof requests. The Ethereum RPC sees settlement queries and may receive message data, the proof and a submitter address in read-only calls. Optional refresh repeats these checks every minute while waiting. |
| Load fee history or start a block or gas watch | The RPC sees network status or fee requests. A local UTC watch needs no RPC. |
| Approve a Safe proposal | The owner wallet receives the typed SafeTx. Execution bytes carry the collected signatures, including when passed to an RPC for simulation. |
| Simulate, run diagnostics or request fee suggestions | The RPC receives draft fields and sender context. Diagnostic probes include account and token addresses. |
| Connect a browser wallet | The selected provider receives an account access request and can see the site origin. |
| Sign with a wallet | The chosen provider sees the account and the transaction or message being signed. It may perform its own network calls. |
| Submit signed bytes or check a receipt | The RPC receives the raw signed transaction or its hash. Broadcast can make the transaction public. |

[Bridge history](bridge-history.md) is separate from recent activity. Public hashes may reveal addresses, amounts and timing. By default they stay in tab memory. Device storage is optional, unencrypted and limited to validated routes, dates and transaction hashes. Reopening a saved record restores no evidence or permissions. Clear history before sharing a device. If storage is blocked, remove any older saved copies in browser settings.

In-app delivery alerts require verified payment evidence. Browser notifications need a user action in each tab, even if the browser remembers the site's permission. Only a generic notice is sent to the OS. No address, amount, hash or network appears in it. The browser or OS can retain notifications and show them on the lock screen. Closing the page stops tab-based tracking. Background checks while the page is hidden require separate consent per transfer.

[Background push](bridge-history.md#background-push) has separate per-transfer consent. It survives tab closure and network changes. This gives the server read-only tracking access for up to 14 days. The endpoint and device credential are sensitive. Anyone with the credential can read or change this browser's watches. Stop watches before clearing site data. A notification or stored destination hash is only a prompt to verify the receipt independently. The notification worker never intercepts page requests or handles wallet interactions.

New encrypted pushes include a separate random link reference. A click opens a fixed same-origin path with a short-lived fragment that the page removes. The fragment alone cannot read a watch or acknowledge a notice. The browser requests the list with its existing credential, then matches the link, route and saved record. The click neither writes a destination hash nor authorizes network switching, a blockchain lookup, signing or submission. The unlocked device can show transfer details after a click. Older notices can still open the history list.

Starting receipt monitoring requires a destination session and separate consent per transfer. Either RPC can see addresses, log filters, hashes, current and historical state and proof queries or simulation data. USDC queries also share the source hash and domain with Circle. Sharing a hash with LayerZero Scan is an independent opt-in. The tracker only reads data. It never renews an attestation or submits a transaction.

The host can observe page requests. An RPC provider can associate proposed transactions with timing and network metadata. A wallet may remember connection permissions. The tab's recent activity can retain reviewed drafts or decoded data. Clear it before sharing a screen. Keep signed bytes out of logs, analytics, URLs and application history.

## Reviewing an unsigned file

1. Open **Inspect** and confirm the file's chain, full destination, native value and calldata. A chain warning leaves the selected network unchanged. For token transfers, verify the contract, decimals and encoded recipient on the intended chain.
2. Verify the nonce for the intended sender independently. The [file formats](architecture.md#unsigned-eip-1559-files) omit `from`. Offline validation cannot establish the current account nonce, available balance, token metadata, execution gas or network fees.
3. Compare the downloaded fields with the preview, including both fee caps, gas limit and empty access list. A match between two files establishes that they encode the same unsigned transaction. Verify the original intent and the receiving tool's interpretation independently.
4. Treat downloads as sensitive transaction plans. Files can persist in the downloads folder, backups and synced storage after the browser tab closes.

### Batch and Safe review

Review each row against the recipient list. Confirm the shared token contract and decimals, starting nonce or per-source nonce, gas limits and combined fees. Collection source addresses are review labels. Match each file to its own signer independently. Distribution and collection produce independent transactions, so some rows can succeed while others fail. A pending earlier nonce can delay later transactions from the same account.

For a Safe export, check the selected Safe address, chain, owners, threshold, nonce, call order, destination, native value and calldata in the receiving application. A Safe acts as the caller. Verify any allowance or transfer relative to the Safe's assets. A Safe JSON file contains proposed calls without owner approvals.

### Interpreting contract calls

For [`approve(address,uint256)`](https://eips.ethereum.org/EIPS/eip-20#approve), verify the spender and allowance in raw token units. A maximum `uint256` allowance can give the spender effectively unlimited access. Before replacing an existing allowance, consider revoking it and checking the updated allowance. The owner supplied to a lookup is independent of the signer. A small or zero ETH value says little about token exposure.

[ERC-721](https://eips.ethereum.org/EIPS/eip-721#specification) shares the `approve(address,uint256)` and `transferFrom(address,address,uint256)` signatures with ERC-20. Its integer is a token ID. An apparent ERC-20 revocation with a nonzero spender can grant that spender control of NFT number zero. Confirm the token standard before signing.

An NFT operator can have authority over a whole collection. Check the exact operator address and `false` flag for revocation. Individual ERC-721 approvals require separate review. For a safe transfer verify the owner, recipient, token ID, quantity and receiver data. Check the receiving contract's behavior. A mint or burn template does not prove that a contract implements the expected function or that the signer has permission to use it.

An imported ABI or recognized selector suggests how to decode bytes. Neither authenticates the contract or predicts actual asset movements. Check the full signature, target address and network independently, especially when choosing between overloads.

## Message authorization

Review the requesting site, purpose and every field. [EIP-191](https://eips.ethereum.org/EIPS/eip-191) personal signatures have no built-in network restriction. For [EIP-712](https://eips.ethereum.org/EIPS/eip-712#replay-attacks), check the domain, verifying contract, amounts, spender, expiry and nonce where applicable. A matching domain chain ID alone cannot prevent replay. A valid signature can authorize an order or token spending without a transaction from this interface.

Local verification checks a signature against an expected externally owned account. It cannot establish the requester's identity, permissions or current on-chain state. Protect message signatures like signed transactions. Reject unwanted prompts in the wallet even after choosing **Stop waiting**.

## Signing and broadcast

1. Confirm the intended account, chain ID, target, native value, calldata, nonce, gas limit, fee caps and maximum cost. Review any change in full. Estimates can become stale. Check the [L2 fee components](architecture.md#network-sessions-and-rpc) separately before signing. The [export minimum](architecture.md#validation-limits) can raise a zero-value Sepolia gas suggestion and does not guarantee execution.
2. In online mode, use the wallet signature step only with a trusted provider. TxCanvas uses `eth_signTransaction` and checks the recovered sender and unsigned fields in the returned bytes. If unsupported, use the unsigned download with a compatible external signer. A wallet may already have signed by the time a local cancellation takes effect.
3. Treat signed bytes as transferable authorization. Anyone with a copy may submit them while the transaction remains valid. Never send signed bytes to an untrusted decoder or share a signed file to request support.
4. In **Broadcast**, verify the signed transaction independently. Match the recovered sender, network, fields and locally computed hash. Confirm submission separately. A mainnet broadcast may spend real funds. The provider may receive the transaction even if the user closes the tab or an error appears.
5. If submission times out or a different hash is returned, preserve the local hash and check the transaction and account nonce independently before any retry. Check the receipt manually. A missing receipt is inconclusive. An included transaction can revert and still consume gas. Confirm any expected asset or permission change separately.

## Controls to preserve

| Risk | Required behavior | How to check |
| --- | --- | --- |
| Address or amount substitution | Reject malformed and zero destinations. Check mixed-case addresses, enforce decimal precision and bound integer amounts. Use one validated request for display, export and simulation. | Compare a one-wei preview and copied JSON. Reject a nineteenth fractional ETH digit. |
| Token impersonation | Identify tokens by chain and contract address. Treat symbols as untrusted text. Never infer decimal precision from a familiar symbol. | Test two contracts with the same symbol and different decimals. Verify that a failed lookup cannot reuse prior metadata. |
| Misleading ABI output | Keep the bytes available. Explain decoded arguments as an interpretation under a particular signature. | Try unknown selectors, truncated data and a mismatched signature. A selector alone cannot identify the contract's actual behavior. |
| Stale result or wrong network | Discard results when relevant inputs change. Reject an RPC reporting a different chain. | Delay a Sepolia response, switch to offline Mainnet and release the response. Verify the form resets and no mainnet RPC calls follow. |
| Export mismatch | Build both formats from the reviewed draft and explicit fee fields. | Compare parsed HEX with the JSON and preview on each chain. Check that invalid inputs block download. |
| Misleading file comparison | Validate each input before comparing the canonical unsigned bytes. | Change only the nonce in a JSON export. Compare with the original HEX and confirm the nonce is flagged. Reject signed input. |
| Secret or intent leakage | Keep credentials, raw wallet errors, sensitive calldata and complete drafts out of logs, URLs, analytics, persisted app state and screenshots. | Inspect network requests, storage and the production bundle using synthetic inputs. |
| Unintended authority | Keep connection, reads, signing and submission separate. Avoid combined sign-and-send methods. | Capture methods with a mock wallet. Confirm that connecting, preparing and signing never trigger submission. |
| Wallet substitution | Recheck wallet network and account. Verify the recovered sender and the entire unsigned payload. | Mock a changed chain, account, nonce or destination and reject mismatched results. |
| Unintended submission | Require independent confirmation, chain and payload checks. Prevent duplicate submissions and automatic retries. | Mock a wrong RPC chain, cancellation, double click, timeout and incorrect returned hash. Check the request count. |

## What a simulation proves

Treat simulated event logs as contract claims. The UI limits event decoding to the first 64 logs and identifies omitted entries. A token can emit a transfer event without changing a balance. An ERC-721 approval and an ERC-20 allowance can use the same selector. Verify the collection and token ID independently.

The [CCTP mint](cctp.md) is permissionless. Anyone with the attestation can submit it for the fixed recipient. Offline parsing cannot authenticate it or rule out a spent nonce. Online checks rely on the RPC and a single block snapshot. Never infer arrival from a confirmed burn. [OFT](oft.md) delivery does not require a separate mint call in this tool. Obtain fresh quotes and inspect the delivery status independently before retrying.

Keep [Safe execution calldata](multisig.md) private. Do not submit it to an untrusted simulator. Compare every [swap](routes.md) and [bridge](bridge.md) destination, unit, deadline and minimum output. Refresh time-sensitive drafts before signing. A source-chain bridge receipt does not confirm delivery. Initiating a withdrawal can require follow-up proof and claim transactions. Use a direct sender without code for Arbitrum Inbox deposits to avoid address aliasing. The optional Bridge checks require consent to contact **both** listed RPCs. A pair check discloses public contract addresses. A retryable estimate also shares the sender, recipient and amount. Verify the Ethereum standard gateway spender separately from the Arbitrum router. Review the ticket's native ETH cost and the source gas budget before signing. RPC metadata checks cannot establish liquidity, recoverability or successful delivery. For V3 swaps, inspect the inner call inside the deadline-bearing multicall. Verify the [issuance proxy](issuance.md) and predicted address on the selected chain and examine the supply recipient.

[Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/#eth-call) lets a node execute a call against its view of state. A successful response means the call returned. It does not establish the intended business outcome. An [ERC-20](https://eips.ethereum.org/EIPS/eip-20#token) transfer can return `false` without reverting, and a call to an address without contract code can return empty bytes. Token metadata methods are optional.

**Asset changes** uses `eth_simulateV1` to probe selected balances and allowances around a draft in a simulated block. Changes exclude gas fees. A failed probe is unavailable. Unmeasured assets, internal calls, token taxes and permission changes can escape the report. A contract can return misleading data or behave differently during execution. Check the sender, target, chain, amount and raw bytes independently. Gas estimates can change as state or prices change.

## Release review

1. Inspect changes to dependencies, lockfile, install scripts, wallet permissions, RPC URLs and generated client assets. Keep credentials out of public build variables.
2. Run the [local checks](../CONTRIBUTING.md). Use synthetic inputs, mock RPC endpoints and mock wallets for signing and broadcast flows. These checks do not verify a live wallet, provider compatibility or on-chain results. Limit any separate live checks to explicit read-only Sepolia operations with public test data.
3. Follow the [release guide](release.md) to regenerate security headers from the final static export, verify the allowed RPC origins and retain a known-good version for rollback.
4. For a suspected incident, preserve the affected revision and redacted evidence. Stop distributing the affected build when possible and follow the [reporting policy](../SECURITY.md).
