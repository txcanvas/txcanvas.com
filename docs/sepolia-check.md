# Live Sepolia check

Run this optional check after changing the UI, RPC client or deployment. It opens a clean Chromium session and drives the workbench over its normal browser connection. The regular unit and Playwright suites use mocked RPCs and do not invoke it.

## Running the check

Use Node.js 24 and the repository's pnpm version. For a local preview, build the current checkout first.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm preview
```

With the preview running, use a second terminal at the repository root.

```sh
node scripts/check-sepolia.mjs
```

The default target is `http://127.0.0.1:4173/`. To check a trusted deployment instead, supply the public HTTPS URL. Leave credentials, query parameters and fragments out of the URL.

```sh
node scripts/check-sepolia.mjs https://txcanvas.com/
```

## What it checks

1. **Network** verifies Sepolia chain ID `11155111` and reads the current block and gas price.
2. **Contract** runs the built-in [Multicall3](https://github.com/mds1/multicall3) example, `getBlockNumber()`, at `0xca11bde05977b3631167028862be2a173976ca11`.
3. **Builder** simulates the same four-byte call (`0x42cbb15c`) with zero ETH, verifies its return data and checks for a positive gas estimate. The two call results must be within 32 blocks of the network reading. A zero-value call may cost less than 21,000 gas under [EIP-2780](https://eips.ethereum.org/EIPS/eip-2780).
4. **Suggest fees** uses the public test sender `0x000000000000000000000000000000000000dead`. The check compares the nonce and fee caps with the observed RPC responses and verifies that the gas limit covers the estimate. The [export minimum](architecture.md#validation-limits) can raise this limit. The check stops at the fee form.

The script never connects a wallet, requests a signature or broadcasts a transaction. It limits workbench fetches to local site resources and the default Sepolia PublicNode endpoint. No RPC key or personal address is required. The site and public RPC can see network metadata, including the browser's IP address. The script uses the native browser fetch path so cross-origin restrictions still apply.

## Interpreting failures

- Exit code `0` means all four checks passed, with 14 read-only RPC responses. This covers the tested browser and site origin at the time of the run.
- Exit code `1` indicates a check failed. A failure opening the site with zero responses points to the preview server, the site's HTTPS connection, missing assets or the initial UI. Check the deployed build and TLS certificate before investigating RPC settings.
- For CORS or HTTP errors, inspect the browser's network panel for the failing origin, preflight, rate limit or network policy. The probe allows only `https://ethereum-sepolia-rpc.publicnode.com/`. A custom RPC build needs a separately reviewed allowlist. The probe does not switch providers.
- If the call succeeds but fee suggestions fail, check support for `eth_getTransactionCount` with `pending`, `eth_maxPriorityFeePerGas`, `eth_estimateGas` and the latest block's base fee. Confirm that the deployed build handles Sepolia's current gas rules.
- Exit code `2` indicates invalid command-line arguments.

This check does not validate mainnet, signed payloads, transaction delivery or the optional `eth_simulateV1` method.
