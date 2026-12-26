# Architecture

TxCanvas exports a Next.js App Router site to `apps/web/out`. A maintainer [publishes the static files](release.md) through Wrangler to a Cloudflare Worker. The browser builds and inspects transactions, the wallet signs approved requests and a separate RPC client submits signed bytes after confirmation. The Worker serves assets and handles [opt-in background checks](bridge-history.md#background-push) without relaying transactions.

## Workspace boundaries

| Location | Responsibility | Dependencies |
| --- | --- | --- |
| [apps/web](../apps/web) | Routes, tool forms, draft state, asynchronous results, wallet connection | React, Next.js, wagmi, workspace packages |
| [apps/watcher](../apps/watcher) | Isolated per-device bridge checks, expiry and Web Push | Cloudflare Durable Objects, Web Crypto, core and SDK |
| [packages/ui](../packages/ui) | Reusable interactive controls and styles | React, shadcn/ui patterns, Tailwind CSS 4 |
| [packages/core](../packages/core) | Validation, ABI calls, asset and batch drafts, Safe export, file inspection, message hashing and verification | viem, no browser or RPC access |
| [packages/sdk](../packages/sdk) | Chain-checked reads, diagnostics, wallet interaction, signed submission and receipt checks | viem and core transaction types |

pnpm links the TypeScript workspaces. Turborepo coordinates repository tasks. Keep chain-specific logic out of reusable controls and browser state out of the transaction builders. New tools can share the same request type and simulation path.

## Local request lifecycle

1. Keep decimal inputs as strings while editing. `buildTransfer` validates addresses, converts the amount to base units and constructs the transfer. `buildTransaction` accepts a target, ETH value and raw calldata. Blank custom value and data default to zero and `0x`.
2. Both produce `Transaction = { to: Address; value: bigint; data: Hex }`. The value always denotes native wei. For ERC-20 transfers the token amount is an argument in `data`.
3. Render the preview from the validated object. `serializeTransaction(tx, chainId)` includes the selected chain ID in JSON. `DraftChainId` comes from the [chain registry](../packages/core/src/chains.ts), which also validates imported IDs and supplies the SDK and wallet configurations. Changing the selection resets the current tool's inputs without switching the wallet network.

For example, a transfer of 0.000000000000000001 ETH on Sepolia yields this draft.

```json
{
  "chainId": "0xaa36a7",
  "to": "0x1111111111111111111111111111111111111111",
  "value": "0x1",
  "data": "0x"
}
```

The initial draft omits nonce, fees and gas limit. A sender used to simulate the draft stays separate from the exported fields.

### Asset calls

`buildAssetCall` builds zero-ETH transactions targeting the asset contract. Asset quantities are integer strings in base units and must fit in `uint256`. The owner argument of an NFT transfer is independent of the transaction signer.

| Action | ABI and validation |
| --- | --- |
| [ERC-721 transfer](https://eips.ethereum.org/EIPS/eip-721) | `safeTransferFrom(address,address,uint256)` for empty data. Use the four-argument overload with a final `bytes` for nonempty receiver data. |
| [ERC-1155 transfer](https://eips.ethereum.org/EIPS/eip-1155) | `safeTransferFrom(address,address,uint256,uint256,bytes)` with a positive quantity and optional data defaulting to `0x`. |
| [ERC-20 approval](https://eips.ethereum.org/EIPS/eip-20#approve) | Use `approve(address,uint256)` with a positive amount to set an allowance. Revoke sets the amount to zero. |
| NFT operator revocation | `setApprovalForAll(address,bool)` with `false`. |
| Token supply | `mint(address,uint256)` and `burn(uint256)` templates for matching contracts. Verify their implementations independently. |

`buildApprovalQuery` encodes ERC-20 `allowance`, collection-wide `isApprovedForAll`, or ERC-721 `getApproved` by token ID. Individual revocation uses `approve(address(0), tokenId)`. The lookup owner never selects the signing account.

### Batch and Safe exports

`prepareBatch` accepts up to 200 nonempty transfer rows in a comma- or tab-separated input of up to 131,072 characters. An optional header matches the mode. Distribution uses `recipient,amount` and increments the starting nonce in row order. Collection uses `source,amount,nonce` and a shared destination. Repeated recipients in a distribution, repeated sources in a collection and self-collection fail validation. The entire batch uses one chain, asset, gas limit and pair of fee caps.

Every row runs through `buildTransfer` and `prepareSigningFile`. Batch JSON is an ordered array of unsigned objects. Batch HEX has one complete unsigned transaction per line. Source addresses appear only in the collection review. Preserve the row-to-account mapping separately. Inspect accepts an individual row in either format.

`prepareSafeBatch` exports a Safe Transaction Builder v1 JSON file for a single call or distribution. The separate [Multisig tool](multisig.md) builds single-call typed proposals, checks recovered EOA signatures locally and returns a Safe execution draft. No proposals or approvals are posted to an external coordination service.

## Unsigned EIP-1559 files

`prepareSigningFile(tx, chainId, fees)` validates the selected chain and draft again, then combines them with the reviewed nonce, gas limit and two fee caps. It returns `json`, `hex` and `maxGasCost` locally. Both formats describe the same unsigned [EIP-1559](https://eips.ethereum.org/EIPS/eip-1559#specification) transaction. Neither includes a sender or signature.

**JSON** is a flat object using JSON-RPC quantity conventions. The following synthetic mainnet fixture matches the [browser test](../tests/signing.spec.ts). The fee inputs are 30 and 1.5 Gwei per gas. The exported fees use wei per gas, and `value` uses wei.

```json
{
  "type": "0x2",
  "chainId": "0x1",
  "nonce": "0x7",
  "gas": "0x5208",
  "maxFeePerGas": "0x6fc23ac00",
  "maxPriorityFeePerGas": "0x59682f00",
  "to": "0x1111111111111111111111111111111111111111",
  "value": "0xde0b6b3a7640001",
  "data": "0x",
  "accessList": []
}
```

**HEX** is a text file holding viem's unsigned serialization. The `0x02` prefix identifies type 2. It precedes the RLP encoding of nine fields in the following order.

```text
[chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gas, to, value, data, accessList]
```

The file contains the bytes before hashing. It cannot be broadcast with `eth_sendRawTransaction`. Import formats vary by signer, so verify compatibility independently.

### Validation limits

- The nonce must be a nonnegative integer no larger than `Number.MAX_SAFE_INTEGER` for exact representation in viem.
- TxCanvas uses a conservative [calldata floor](https://eips.ethereum.org/EIPS/eip-7623#specification) as an export policy on all fifty networks. The minimum is 21,000 gas plus 10 per zero calldata byte and 40 per nonzero byte. The maximum is [16,777,216 units](https://eips.ethereum.org/EIPS/eip-7825#specification). Execution may require more than the minimum.
- Each fee accepts up to nine decimal places in Gwei. The maximum fee must be positive, and the priority fee must be between zero and that maximum. The sum of `value` and `maxGasCost = gas × maxFeePerGas` must fit in `uint256`.

## Local file inspection

Inspect reads one or two files or pasted text inputs in the browser, up to 4 MiB each. `inspectSigningFile` accepts the full unsigned JSON and HEX formats above, restricted to supported chains and an empty access list. Signed transactions, other transaction types and incomplete draft JSON are outside this format.

JSON must contain exactly the ten fields shown above, each once. Use lowercase hex quantities without leading zeros. HEX must decode to nine fields and match the bytes reconstructed by `prepareSigningFile`. Both paths apply the same address, calldata and fee checks as export.

Comparison uses the canonical unsigned bytes, so JSON layout and file format do not affect the result. If the bytes differ, Inspect identifies the changed fields. It checks the file's own chain ID against the current selection without switching networks, requesting a wallet or adding the file to history.

## ABI handling

Encoder, Decoder and Contract accept a manual signature or a function selected from an imported [JSON ABI](https://docs.soliditylang.org/en/latest/abi-spec.html#json). `importAbi` reads an array or the `abi` field of a contract artifact. It retains overloads by input type and rejects conflicting declarations for the same signature. Contract Read lists `view` and `pure` functions with return values. Write accepts `payable` and `nonpayable` functions and rejects nonzero ETH for nonpayable calls. The write path passes the target, native value and encoded data to Builder locally. Importing a declaration performs no contract read.

`encodeCall` accepts one human-readable function signature and a JSON array of arguments in declaration order. Quote large integers so the JSON parser preserves their digits. `decodeCall` uses a matching signature or checks the supported ERC-20 methods. It re-encodes the arguments and requires a byte-for-byte match to reject hidden trailing bytes and noncanonical input.

The [ABI specification](https://docs.soliditylang.org/en/latest/abi-spec.html#function-selector) defines the first four bytes of function calldata as the selector. Return types are absent from the selector, so contract reads need a declaration such as `function balanceOf(address) view returns (uint256)`.

## Network sessions and RPC

`createSession` in [the web app](../apps/web/src/lib/network.ts) binds a chain ID, endpoint, mode and abort signal. The initial session is Ethereum Sepolia. Every mainnet starts offline. An offline session starts with an aborted read signal and no submission client. Online access to each mainnet needs an explicit opt-in for that session. Changing the network or mode closes the old session, invalidates pending work and replaces the form state. No session choice persists across reloads. Cancellation cannot recall a request already received by a provider. The [Ink](https://docs.inkonchain.com/general/network-information) and [Linea](https://docs.linea.build/network/build/connect) sessions use public HTTPS RPC endpoints. Direct transfer tools retain only route selection when enabling online mode. A switch to receive on a different chain creates a new offline session. The production connection policy permits the fixed Circle Iris and LayerZero Scan origins in addition to the configured RPC origins.

| Network | Default RPC endpoint | Public build variable |
| --- | --- | --- |
| Ethereum Sepolia (11155111) | `https://ethereum-sepolia-rpc.publicnode.com` | `NEXT_PUBLIC_SEPOLIA_RPC_URL` |
| Ethereum Mainnet (1) | `https://ethereum-rpc.publicnode.com` | `NEXT_PUBLIC_MAINNET_RPC_URL` |
| OP Mainnet (10) | `https://mainnet.optimism.io` | `NEXT_PUBLIC_OP_RPC_URL` |
| Base (8453) | `https://mainnet.base.org` | `NEXT_PUBLIC_BASE_RPC_URL` |
| Arbitrum One (42161) | `https://arb1.arbitrum.io/rpc` | `NEXT_PUBLIC_ARBITRUM_RPC_URL` |
| OP Sepolia (11155420) | `https://sepolia.optimism.io` | `NEXT_PUBLIC_OP_SEPOLIA_RPC_URL` |
| Base Sepolia (84532) | `https://sepolia.base.org` | `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` |
| Arbitrum Sepolia (421614) | `https://sepolia-rollup.arbitrum.io/rpc` | `NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL` |
| Unichain (130) | `https://mainnet.unichain.org` | `NEXT_PUBLIC_UNICHAIN_RPC_URL` |
| Zora (7777777) | `https://rpc.zora.energy` | `NEXT_PUBLIC_ZORA_RPC_URL` |
| World Chain (480) | `https://worldchain-mainnet.g.alchemy.com/public` | `NEXT_PUBLIC_WORLDCHAIN_RPC_URL` |
| Mode Mainnet (34443) | `https://mainnet.mode.network` | `NEXT_PUBLIC_MODE_RPC_URL` |
| Ink (57073) | `https://rpc-gel.inkonchain.com` | `NEXT_PUBLIC_INK_RPC_URL` |
| Linea (59144) | `https://rpc.linea.build` | `NEXT_PUBLIC_LINEA_RPC_URL` |
| Soneium (1868) | `https://rpc.soneium.org` | `NEXT_PUBLIC_SONEIUM_RPC_URL` |
| MegaETH (4326) | `https://mainnet.megaeth.com/rpc` | `NEXT_PUBLIC_MEGAETH_RPC_URL` |
| Morph (2818) | `https://rpc-bgw.morph.network` | `NEXT_PUBLIC_MORPH_RPC_URL` |
| Metal L2 (1750) | `https://rpc.metall2.com` | `NEXT_PUBLIC_METAL_RPC_URL` |
| Katana (747474) | `https://rpc.katana.network` | `NEXT_PUBLIC_KATANA_RPC_URL` |
| Taiko Mainnet (167000) | `https://rpc.mainnet.taiko.xyz` | `NEXT_PUBLIC_TAIKO_RPC_URL` |
| ZKsync Era (324) | `https://mainnet.era.zksync.io` | `NEXT_PUBLIC_ZKSYNC_RPC_URL` |
| Settlus (5371) | `https://settlus-mainnet.g.alchemy.com/public` | `NEXT_PUBLIC_SETTLUS_RPC_URL` |
| LightLink Phoenix (1890) | `https://replicator.phoenix.lightlink.io/rpc/v1` | `NEXT_PUBLIC_LIGHTLINK_RPC_URL` |
| Codex (81224) | `https://rpc.codex.xyz` | `NEXT_PUBLIC_CODEX_RPC_URL` |
| Boba Network (288) | `https://mainnet.boba.network` | `NEXT_PUBLIC_BOBA_RPC_URL` |
| Edge (3343) | `https://edge-mainnet.g.alchemy.com/public` | `NEXT_PUBLIC_EDGE_RPC_URL` |
| Hemi (43111) | `https://rpc.hemi.network/rpc` | `NEXT_PUBLIC_HEMI_RPC_URL` |
| Shape (360) | `https://mainnet.shape.network` | `NEXT_PUBLIC_SHAPE_RPC_URL` |
| Robinhood Chain (4663) | `https://rpc.mainnet.chain.robinhood.com` | `NEXT_PUBLIC_ROBINHOOD_RPC_URL` |
| Unichain Sepolia (1301) | `https://sepolia.unichain.org` | `NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC_URL` |
| Zora Sepolia (999999999) | `https://sepolia.rpc.zora.energy` | `NEXT_PUBLIC_ZORA_SEPOLIA_RPC_URL` |
| World Chain Sepolia (4801) | `https://worldchain-sepolia.g.alchemy.com/public` | `NEXT_PUBLIC_WORLDCHAIN_SEPOLIA_RPC_URL` |
| Mode Sepolia (919) | `https://sepolia.mode.network` | `NEXT_PUBLIC_MODE_SEPOLIA_RPC_URL` |
| Ink Sepolia (763373) | `https://rpc-gel-sepolia.inkonchain.com` | `NEXT_PUBLIC_INK_SEPOLIA_RPC_URL` |
| Linea Sepolia (59141) | `https://rpc.sepolia.linea.build` | `NEXT_PUBLIC_LINEA_SEPOLIA_RPC_URL` |
| Soneium Minato (1946) | `https://rpc.minato.soneium.org` | `NEXT_PUBLIC_SONEIUM_MINATO_RPC_URL` |
| MegaETH Testnet (6343) | `https://carrot.megaeth.com/rpc` | `NEXT_PUBLIC_MEGAETH_TESTNET_RPC_URL` |
| Morph Hoodi (2910) | `https://rpc-hoodi-bgw.morph.network` | `NEXT_PUBLIC_MORPH_HOODI_RPC_URL` |
| Metal L2 Testnet (1740) | `https://testnet.rpc.metall2.com` | `NEXT_PUBLIC_METAL_TESTNET_RPC_URL` |
| Katana Bokuto (737373) | `https://rpc-bokuto.katanarpc.com` | `NEXT_PUBLIC_KATANA_BOKUTO_RPC_URL` |
| Taiko Hoodi (167013) | `https://rpc.hoodi.taiko.xyz` | `NEXT_PUBLIC_TAIKO_HOODI_RPC_URL` |
| ZKsync Era Testnet (312) | `https://rpc.zksync-era-testnet.zksync.dev` | `NEXT_PUBLIC_ZKSYNC_TESTNET_RPC_URL` |
| Settlus Sepolia (5373) | `https://settlus-septestnet.g.alchemy.com/public` | `NEXT_PUBLIC_SETTLUS_SEPOLIA_RPC_URL` |
| LightLink Pegasus (1891) | `https://replicator.pegasus.lightlink.io/rpc/v1` | `NEXT_PUBLIC_LIGHTLINK_PEGASUS_RPC_URL` |
| Codex Testnet (812242) | `https://rpc.codex-stg.xyz` | `NEXT_PUBLIC_CODEX_TESTNET_RPC_URL` |
| Boba Sepolia (28882) | `https://sepolia.boba.network` | `NEXT_PUBLIC_BOBA_SEPOLIA_RPC_URL` |
| Edge Testnet (33431) | `https://edge-testnet.g.alchemy.com/public` | `NEXT_PUBLIC_EDGE_TESTNET_RPC_URL` |
| Hemi Sepolia (743111) | `https://testnet.rpc.hemi.network/rpc` | `NEXT_PUBLIC_HEMI_SEPOLIA_RPC_URL` |
| Shape Sepolia (11011) | `https://sepolia.shape.network` | `NEXT_PUBLIC_SHAPE_SEPOLIA_RPC_URL` |
| Robinhood Chain Testnet (46630) | `https://rpc.testnet.chain.robinhood.com` | `NEXT_PUBLIC_ROBINHOOD_TESTNET_RPC_URL` |

[Boba Network and Boba Sepolia](https://docs.boba.network/addresses/network-eth) support ETH transfers. [Edge](https://chainid.network/chain/3343/) and [Edge Testnet](https://chainid.network/chain/33431/) use separate Circle contracts. Verify the selected network before preparing a burn or mint.

[LightLink Phoenix and Pegasus](https://docs.lightlink.io/lightlink-protocol/building-on-lightlink/live-networks), [Codex](https://chainid.network/chain/81224/) and [Codex Testnet](https://chainid.network/chain/812242/) use ETH. TxCanvas prepares standard user-paid transfers. It does not request sponsored transactions on LightLink. Check public endpoint availability and refresh fee estimates before signing.

[Hemi](https://chainid.network/chain/43111/) and [Hemi Sepolia](https://chainid.network/chain/743111/) use ETH for gas. Check the [Hemi network status](https://hemistatus.com/en) if the explorer or RPC is unavailable.

[Taiko](https://github.com/taikoxyz/taiko-mono/releases) uses Hoodi for its test network. [ZKsync Era](https://docs.zksync.io/zksync-network/zksync-era/network-details) uses the newer testnet ID 312. TxCanvas exports only type 2 transactions. Verify gas and pubdata costs and set the priority fee to zero on ZKsync. The Ethereum CREATE2 issuance preset is unavailable there. [Settlus](https://docs.settlus.org/technical-details/network-information) uses Ethereum mainnet and Sepolia as its parents.

[Metal L2](https://docs.metall2.com/builders/tools/connect/networks), [Katana](https://docs.katana.network/katana/technical-reference/network-information/) and [Bokuto](https://docs.katana.network/katana/get-started/technical-reference-testnet/) use ETH. Check fee estimates with the selected network before signing. Metal deposits and withdrawals use the corresponding Ethereum parent. Katana's Agglayer bridge is outside the Standard Bridge profile.

See the [Morph](https://docs.morph.network/docs/build-on-morph/developer-resources/contracts/), [Shape](https://docs.shape.network/technical-details/network-information) and [Robinhood Chain](https://docs.robinhood.com/chain/connecting/) network references. Public RPCs may rate-limit requests. Morph Hoodi, Metal L2 Testnet, Katana Bokuto, both Settlus networks and both Hemi networks have no pinned Multicall3 deployment here. Use basic simulation there.

Check deployment details against the network guides for [OP](https://docs.optimism.io/op-mainnet/network-information/connecting-to-op), [Base](https://docs.base.org/get-started/connect-to-base) and [Arbitrum](https://docs.arbitrum.io/for-devs/dev-tools-and-resources/chain-info). Public RPCs are best effort and may rate limit requests, restrict browser access or omit advanced methods. Use a dedicated, browser-compatible endpoint for sustained use.

All fifty networks use ETH. The file's maximum gas cost is gas limit times max fee per gas. On [OP](https://docs.optimism.io/op-stack/transactions/fees), [Base](https://docs.base.org/specifications/transaction-fees), Unichain, Zora, World Chain, Mode, Ink, Shape, Metal L2, Settlus, Hemi and [Soneium](https://docs.soneium.org/docs/builders/overview), budget separately for L1 data and any operator fees. [Arbitrum gas estimates](https://docs.arbitrum.io/arbitrum-essentials/how-to-estimate-gas) already include an allowance for L1 data. Check network-specific gas requirements on [MegaETH](https://docs.megaeth.com/developer-docs/tooling). Use a fresh estimate even for a plain ETH transfer. A fixed gas limit copied from another chain may be insufficient. Verify fees on the source chain and budget separately for any destination or withdrawal steps.

Use a browser-accessible endpoint that allows requests from the site origin. The URL appears in client code. Keep credentials out of public variables and rebuild after changes. `createReadClient` verifies `eth_chainId` against the selected chain before sending addresses or calldata. The RPC target is independent of the wallet network. The read client disables off-chain lookups, HTTP redirects and automatic retries. Errors omit raw provider messages and request details.

| Client operation | Data source | Result |
| --- | --- | --- |
| `getStatus()` | `eth_blockNumber`, `eth_gasPrice` | Block number and price in wei per gas |
| `getBalance(address, token?)` | `eth_getBalance` or token `balanceOf` | Integer balance in base units |
| `getToken(address)` | Token `symbol` and `decimals` | Display and conversion metadata |
| `readContract(address, data, signature)` | `eth_call` with a declared view or pure function | Result decoded using the declared returns |
| `simulate(tx, from?)` | `eth_call`, `eth_estimateGas`, `eth_gasPrice` | Raw result bytes, gas units, gas price and estimated fee in wei |
| `diagnose(tx, from)` | `eth_simulateV1` against the latest block | Execution status, gas used, selected balance and allowance readings, recognized errors |
| `readSafe(safe, tx)` | Block height, then four contract reads at that height | Owners, threshold, nonce and cross-checked proposal digest |
| `verifyBridgePair(request)` | Both chain IDs, block heights, token and bridge addresses, decimals, gateway or token mapping, USDzC pause flag | Public contract metadata compared with the local pair list |
| `suggestArbFees(request)` | Both chain IDs, gateway and token reads, sender, recipient, amount, fee data and an L2 estimate | Reviewable retryable ticket limits for a standard token deposit |
| `quoteCctpFee(request)` | Circle Iris receives the source and destination domains | An exact decimal fee cap, rounded up in USDC base units |
| `trackCctp(request)` | Iris receives the burn hash and source domain. The app requests both RPCs for receipts and blocks, plus nonce checks and a possible destination simulation | Verified net mint, status or a separate mint draft |
| `requestCctpReattestation(request)` | Circle receives the expired nonce via a separately approved POST | Renewal acknowledgement. Check again to retrieve the attestation. |
| `verifyLayerZeroDelivery(request)` | Source and destination receipts, contract reads and a possible destination simulation | Verified payment, pending status or a retry draft bound to the original transfer |
| `quoteOft(request)` | Source RPC receives the OFT peer, token, recipient and amount | USDT0 minimum and native messaging fee for direct OFT delivery |
| `quoteStargate(request)` | The source RPC sees the route, amount and destination recipient | Minimum ETH receipt and ETH messaging fee after checking route credit at one block |
| `trackLayerZero(request)` | With separate consent, LayerZero Scan receives a source transaction hash | Message status for one matching pathway and destination hash when available |
| `trackWithdrawal(request)` | Both chain IDs, source receipt, settlement contracts, historical blocks and proofs when needed | [Standard Bridge](op-claims.md) or [Arbitrum](arbitrum-claims.md) status, evidence and an optional zero-value L1 proof or claim draft |
| `checkDeployment(predicted)` | Block height, factory code, destination code and destination nonce | Factory runtime match and account vacancy at one block |
| `feeHistory()` | `eth_feeHistory` over five recent blocks | Next base fee and median per-block tip percentiles |
| `suggestFees(tx, from)` | Pending transaction count, gas estimate, suggested priority fee and latest block base fee | Editable nonce, gas limit and fee caps |

The fee estimate multiplies gas units by the quoted gas price. These [JSON-RPC requests](https://ethereum.org/developers/docs/apis/json-rpc/#eth-call) can observe different blocks. There is no guarantee of a consistent snapshot, inclusion or final cost.

Fee suggestions use the pending nonce and a maximum fee per gas of twice the base fee plus the suggested priority fee. For a zero-ETH Sepolia call only, an RPC estimate of at least 15,000 gas but below the export minimum is raised to that minimum. All other estimates pass unchanged to `prepareSigningFile`, which rejects out-of-range values. Basic simulation displays the original estimate. See the [read-only Sepolia check](sepolia-check.md).

Diagnostics execute a sequence of probes, the draft and the same probes again in a single simulated block. Multicall3 supplies native balance readings for the sender and destination. Canonical ERC-20 `transfer`, `approve` and `transferFrom` calldata enable token balance probes and, where applicable, allowance probes. The simulated draft uses zero gas price and validation is disabled. Deltas exclude transaction fees. Failed or malformed probes yield unavailable readings. A provider that lacks this method can still support basic simulation.

Recognized NFT calls add probes for ERC-721 ownership, ERC-1155 token balances or operator approval state. Decoded Transfer, Approval, TransferSingle and ApprovalForAll logs appear separately from measured changes. Only the first 64 logs from the simulated user call are considered. A reverted call contributes no logs.

The fee panel uses integer wei throughout. At a given base fee the effective tip is the smaller of the requested tip and the remaining fee cap. A base above the cap prevents inclusion. Each fee history column shows the median of the block-level gas-weighted P10, P50 or P90 priority fees, excluding any unavailable samples by rejecting incomplete responses. Historical values never edit the fee inputs.

[Bridge history](bridge-history.md) stores only validated route and hash records when requested. Its trackers are scoped to the destination session. A network change aborts in-flight reads and scheduled checks. Receipt checks discard any claim or retry drafts returned by lower-level trackers.

## Wallet connections and messages

The app uses wagmi to discover injected browser providers through EIP-6963, with a legacy `window.ethereum` fallback. Wallet support for transaction signing, personal messages and typed data varies by method. See [wallet compatibility](wallets.md).

`reviewMessage` accepts up to 64 KiB. The EIP-191 path preserves the exact UTF-8 text and the EIP-712 path validates the field schema and chain-specific domain. Both compute a digest locally. `verifyMessageSignature` checks a 65-byte signature against the expected externally owned account. Wallet signing rechecks the account and chain, requests only the selected message method and verifies the result locally. This path never calls the transaction submission client.

## Signing and signed submission

1. `signWithWallet` validates the reviewed unsigned bytes, chain and account. It checks `eth_accounts` and `eth_chainId` on the connected provider and requests only `eth_signTransaction`. Wallets that cannot sign without sending can use the external file workflow.
2. `inspectSignedTransaction` accepts raw type 2 HEX. Broadcast accepts text files up to 4 MiB. The signed list has the nine unsigned fields followed by parity, `r` and `s`. It validates the unsigned portion through `inspectSigningFile`, verifies canonical serialization, recovers the sender and calculates the transaction hash locally. Wallet output must match both the reviewed unsigned bytes and the connected account. The wallet context is checked again before returning the result.
3. Broadcast accepts signed bytes separately. After confirmation, `createSubmissionClient` checks the signed payload against the reviewed sender, hash and selected chain, then verifies the RPC chain. A single `eth_sendRawTransaction` must return the local hash. A missing response or mismatched hash leaves submission uncertain. There is no automatic retry.
4. A manual receipt lookup checks the chain and calls `eth_getTransactionReceipt`. A null result is inconclusive. The client checks the returned hash, block number and success or failure status. This is a provider report of inclusion and execution at a block. It cannot prove finality or the intended token movement.

The current tab tracks submission status by hash, without storing signed bytes in history. An uncertain response blocks another submission of those bytes. If a manual check finds no receipt, the user can reopen review and provide fresh consent. A missing receipt can also mean that a transaction is still pending. Check the hash independently. The in-memory guard does not span tabs or survive a reload.

## Failure handling and tests

Keep local validation independent of RPC availability. Associate each asynchronous result with the draft, network and account used for its request. Ignore late responses after input changes and label estimates as estimates. Distinguish wallet rejection from RPC failure. When the failure cause is uncertain, identify the operation that failed and the inputs to check.

Use Vitest for deterministic conversion, ABI and mocked RPC tests. Exercise browser behavior with Playwright. Keep live Sepolia checks separate from repeatable tests so a provider outage cannot produce a false application regression. See [contributing](../CONTRIBUTING.md) for local checks and the [security design](security.md) for trust boundaries.
