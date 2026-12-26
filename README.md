# TxCanvas

[TxCanvas](https://txcanvas.com/) is an EVM transaction workbench. Prepare transfers and contract calls, compare unsigned files, simulate asset changes and review transactions or messages before signing. All local tools work without a wallet.

TxCanvas supports [Ethereum, OP, Base, Arbitrum, Unichain, Zora, World Chain, Mode, Ink, Linea, Soneium, MegaETH, Morph, Shape, Robinhood Chain, Metal L2, Katana, Taiko, ZKsync Era, Settlus, Hemi, LightLink Phoenix, Codex, Boba Network and Edge](docs/architecture.md#network-sessions-and-rpc) on mainnet and their test networks. **Ethereum Sepolia** (chain ID `11155111`) is the default. Every mainnet starts offline. To enable online actions, reopen the selected network, check the endpoint, acknowledge the risk and choose **Go online on mainnet**. The header shows **LIVE**. Use **Return to offline mode** to disconnect the workbench from mainnet. Leaving the network or reloading ends the opt-in. Changes to the network or mode clear the active form and leave the wallet network unchanged.

## Run locally

Use Node.js 24 (minimum 22.13.0) and pnpm 9.15.9.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). The local tools work without a wallet or RPC connection. After `pnpm build`, run `pnpm preview` to inspect the [static export](http://127.0.0.1:4173).

## Try it

1. Open **Encoder**, select **Use example** and choose **Encode calldata**. The ERC-20 transfer selector is `0xa9059cbb`. Copy the output to **Decoder** to inspect the recipient and integer amount.
2. In **Transfer**, enter the example recipient `0x1111111111111111111111111111111111111111` and `0.000000000000000001` ETH. Choose **Review transaction**. The unsigned JSON should contain `"value": "0x1"`, exactly one wei.
3. For a read-only network check, open **Contract** and choose **Use example** and **Read contract**. This calls Multicall3's `getBlockNumber()` on Sepolia. No funds are needed.

| Tool | Use | Where it runs |
| --- | --- | --- |
| Transfer | Prepare ETH or ERC-20 transfers using explicit token decimals | Local, optional online token lookup |
| Batch | Prepare a distribution or a collection with separate transactions and fees | Local |
| Assets | Prepare ERC-721 and ERC-1155 transfers, manage approvals or build mint and burn calls | Local, optional online approval reads |
| Builder | Combine a destination, native value and raw calldata | Local |
| Prepare signing file | Review a type 2 request and download unsigned JSON or HEX | Local on either chain |
| Inspect | Review an unsigned file or compare two files across JSON and HEX | Local |
| [Swap](docs/routes.md) | Wrap and unwrap ETH or compare direct and two-hop exact-input routes for ETH and selected tokens on twenty-one mainnets | Manual quote offline, optional RPC quotes |
| [Bridge](docs/bridge.md) | Prepare ETH and 407 Ethereum–L2 token pairs, [track delivery](docs/bridge-history.md), check withdrawals or transfer native ETH, USDC and USDT/USDT0 across supported networks | Local drafts, optional route checks, fees, attestations and tracking |
| [Issue token](docs/issuance.md) | Create a fixed-supply ERC-20 deployment draft and predict its contract address | Local, optional code and nonce check |
| [Multisig](docs/multisig.md) | Review a Safe proposal, verify owner signatures and assemble an execution draft | Local, optional RPC checks and owner signing |
| [Governance](docs/governance.md) | Build Governor votes and proposals with one or more calls | Local |
| [Automation](docs/automation.md) | Watch a time, block or gas threshold, or build a TimelockController call | Local UTC timer, optional RPC polling |
| Fee analysis | Compare fee caps against a sample base fee and view recent priority fees | Local arithmetic, optional block fee history |
| Messages | Review EIP-191 text or EIP-712 typed data, verify an existing signature or request a new one | Local review and verification, optional online wallet signing |
| Contract | Read a `view` or `pure` function or prepare a payable or nonpayable call | Online reads, local write drafts |
| Encoder / Decoder | Encode or decode calldata using a signature or an imported JSON ABI | Local |
| Simulate / Asset changes | Estimate gas and inspect execution, balances and allowances | Online RPC |
| Sign in wallet | Request a signature for a fully reviewed draft | Connected wallet in online mode |
| Broadcast | Verify a signed HEX file, submit it separately and check for a receipt | Local review, online submission and receipt lookup |

For a transfer simulation, enter a funded Sepolia sender under **Simulation settings** or connect a [compatible wallet](docs/wallets.md). **Asset changes** uses `eth_simulateV1` where supported and checks only the displayed accounts. A call can return `false` without reverting. Session history lives in tab memory and can be cleared at any time.

### Recover a withdrawal

[Bridge history](docs/bridge-history.md) finds destination receipts from the original source transaction, including older transfers when the RPC supports historical queries. Verified delivery triggers a local alert. You can opt in to browser notifications or allow checks while the tab is hidden. For [closed-page tracking](docs/bridge-history.md#background-push), turn on device history, review the individual transfer, then choose **Start background push**. This authorizes server checks for up to 14 days, even when you switch networks or close the site.

**Test this device** under [Bridge history](https://txcanvas.com/#bridge-history) sends an optional, generic push without a wallet or transaction. Watch its status or open it to acknowledge receipt. On iPhone and iPad, open the installed Home Screen app. On Android, use a supported browser or install the app. Tap a new delivery notification to see the matching source and destination transactions. See the [mobile test guide](docs/mobile-push.md). [Notification retries](docs/bridge-history.md#notification-retries) only resend the alert.

For direct transfers, open **Bridge** on the source network. [Direct ETH](docs/stargate.md) connects Ethereum, OP Mainnet, Arbitrum One, Base, Linea, Unichain and Soneium in 42 directions via native pools. The transaction value includes the amount and the messaging fee. [Direct USDC](docs/cctp.md) supports 110 mainnet directions, including Codex and Edge, and a separate set of 110 testnet directions. Keep the burn transaction hash and use **Track & receive** on the destination. [Direct USDT0](docs/oft.md) supports 30 directions across Ethereum (USDT), OP Mainnet, Ink, Arbitrum One, MegaETH and Morph. For ETH and USDT0, **Track delivery** checks the LayerZero message with your consent. On the destination network, open [**Verify & retry**](docs/layerzero-delivery.md) to verify the payout or prepare a simulated retry. For USDC, supply the mint hash in **Track & receive** to verify the net amount. Never repeat the source transfer to fix destination delivery.

Open **Bridge → Track & claim** on the matching Ethereum network. Supply the original L2 hash, review the two RPCs and choose **Check status**. TxCanvas can prepare [Standard Bridge proofs and claims](docs/op-claims.md) and [Arbitrum ETH and standard token claims](docs/arbitrum-claims.md). Review every L1 draft in Builder. A proof or claim never signs or submits itself.

### Download an unsigned file

1. For offline mainnet preparation, click **Sepolia** in the header and select **Ethereum Mainnet** in the **Network** dialog. Leave the network offline.
2. Use **Transfer** or **Builder**, then choose **Review transaction**. For ERC-20, verify the contract and enter token decimals manually when offline. Check the recipient and amount encoded in the calldata.
3. Choose **Prepare signing file**. Enter **Nonce**, **Gas limit**, **Max fee (Gwei)** and **Priority fee (Gwei)**. When online with a sender, **Suggest fees** can populate editable estimates. Some zero-value Sepolia calls use the [export minimum](docs/architecture.md#validation-limits) if it exceeds the RPC estimate. Verify the nonce independently. The files omit `from`.
4. Choose **Preview signing file** and check the chain, destination, value, data, nonce and fees. **Download JSON** saves the full type 2 fields. **Download HEX** saves the unsigned bytes as `0x`-prefixed text.

Both files are unsigned. The HEX file contains the full payload before hashing. Check the [file formats](docs/architecture.md#unsigned-eip-1559-files) against the intended signer's import requirements. An offline draft does not verify current chain state.

### Review, sign and broadcast

1. To use a connected wallet, choose **Connect wallet** before preparing a signing file. Verify the active account, network, target, ETH amount, raw calldata, nonce and fees in the preview. Acknowledge the review and choose **Sign in wallet**. Ensure that the wallet itself shows the intended action. If the wallet lacks [sign-only support](https://viem.sh/docs/actions/wallet/signTransaction), download the unsigned file and use a compatible external signer.
2. The app verifies signed bytes against the draft and connected account. Use **Save signed HEX** or **Open broadcast review**. A signed file can be submitted by anyone who holds it. Keep it private.
3. In **Broadcast**, choose a signed file or paste a single type 2 HEX transaction. Select **Review signed transaction** to recover the signer and compute the transaction hash locally. Check the entire transaction against the intended action. Online submission needs a separate acknowledgment and a click on **Broadcast on Sepolia** or **Broadcast on Mainnet**. Mainnet submission can move real assets and incur fees.
4. Keep the hash and choose **Check receipt** to request the current execution status. A failed or missing RPC response can leave submission uncertain. Check the hash independently before retrying.

### Batch and multisig

Use **Batch → Distribute** with one `recipient,amount` per row and a starting nonce. **Collect** takes `source,amount,nonce` per row and one destination. Each source must authorize its own transfer. Keep the row order for matching files to accounts. Each export omits the sender. **All JSON** is a JSON array and **All HEX** is one unsigned transaction per line. Review and export individual rows for single-transaction tools.

**Build multisig proposal** carries a reviewed draft into the [Safe workflow](docs/multisig.md). You can also export a call or distribution in [Safe Transaction Builder format](https://docs.safe.global/advanced/cli-reference/unattended-commands). Verify the account, chain and imported calls in Safe.

### Inspect and compare files

Open **Inspect** and choose a local JSON or HEX file, or paste its contents. Use the full **Prepare signing file** export. The shorter draft from **Review transaction** lacks the nonce and fees. Inspect accepts unsigned type 2 files for all fifty supported networks with an empty access list, up to 4 MiB each. To try the comparison with sample data, choose **Use example** and then **Compare files**.

Check the file's chain ID, destination, value, calldata, nonce, gas limit and fee caps. Add a second file to compare the unsigned bytes and see which fields differ. For a quick check, compare the JSON and HEX downloads from the same preview. A chain mismatch raises a warning without switching networks. Inspection uses no wallet or RPC and adds nothing to session history.

### Use a contract ABI

In **Encoder**, **Decoder** or **Contract**, choose **Import ABI**. Open a local file up to 2 MiB, or paste JSON and select **Load functions**. Use an ABI array or a contract artifact with an `abi` array. Select the full function signature to distinguish overloads, then choose **Use function**. Import and calldata conversion run locally. **Read contract** sends the target and encoded call to the selected RPC. **Write** prepares a local draft. Use **Open in builder** to review or simulate it.

### Network and privacy

See [network IDs, RPCs and public build settings](docs/architecture.md#network-sessions-and-rpc). An RPC can see request metadata, addresses, calldata and submitted transactions. Every configured URL is public. Never embed keys or credentials. On OP, Base, Unichain, Zora, World Chain, Mode, Ink, Soneium, Shape, Metal L2, Settlus and Hemi, allow for L1 data and applicable operator fees beyond the displayed gas cost. Use fresh gas estimates on Arbitrum.

Connect an injected browser wallet or download an unsigned transaction for an external signer. Check [wallet compatibility](docs/wallets.md) before relying on a specific extension or device.

## Development

Source and issues are on [GitHub](https://github.com/txcanvas/txcanvas.com).

| Path | Contents |
| --- | --- |
| [apps/web](apps/web) | Next.js App Router, Tailwind CSS, wagmi and React Query |
| [packages/ui](packages/ui) | Shared shadcn/ui components |
| [packages/core](packages/core) | Pure TypeScript and viem transaction and ABI utilities |
| [packages/sdk](packages/sdk) | Chain-checked RPC reads, wallet signing and independent raw transaction submission |
| [tests](tests) | Playwright tests with mocked RPC and wallet providers |

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

The [CI workflow](.github/workflows/ci.yml) verifies changes. A maintainer publishes `apps/web/out` and `apps/watcher/out/worker.mjs` together to [txcanvas.com](https://txcanvas.com/) through Wrangler. The static preview omits the opt-in push API. See the [release guide](docs/release.md) and [read-only Sepolia check](docs/sepolia-check.md).

See the [product design](docs/product.md), [technical architecture](docs/architecture.md), [security design](docs/security.md), [reporting policy](SECURITY.md) and [contributing guide](CONTRIBUTING.md).

Licensed under [Apache 2.0](LICENSE).
