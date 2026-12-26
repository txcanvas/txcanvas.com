# Contributing to TxCanvas

Start with the [product scope](docs/product.md) and [workspace architecture](docs/architecture.md). For suspected vulnerabilities, follow [SECURITY.md](SECURITY.md) before sharing details.

## Local setup

Use Node.js 24 (minimum 22.13.0) and pnpm 9.15.9. Run the following from the root of [txcanvas/txcanvas.com](https://github.com/txcanvas/txcanvas.com).

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm dev
```

Open the local URL printed by Next.js. No wallet or API key is needed for local transaction building and ABI conversion. For live reads, use Sepolia and public test data. To override the default provider, put `NEXT_PUBLIC_SEPOLIA_RPC_URL` in `apps/web/.env.local` and restart the dev server. The endpoint is public in the built app. Never embed credentials.

## Making a change

- Put deterministic transaction and ABI logic in `packages/core`. Keep RPC and wallet operations in `packages/sdk`, reusable controls in `packages/ui` and workflows in `apps/web`.
- Use TypeScript, English UI copy, accessible labels and actionable errors. Preserve exact decimal inputs and handle on-chain integers with `bigint`.
- Cover the expected outcome and a relevant failure. Use synthetic addresses, mocked providers and reproducible fixtures. Never use private keys, sign messages or submit transactions for testing.
- Update the relevant documentation and commit `pnpm-lock.yaml` when changing dependencies.

## Verification

Run these checks at the repository root. Stop the development server before building to avoid sharing its output directory.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

For UI changes, check the affected flow on a narrow screen and with the keyboard. For export changes, compare the preview, downloaded JSON and decoded unsigned HEX on all supported chains. Check invalid fee inputs, a network change with a draft in progress and zero wallet or RPC calls in offline mainnet mode. Use mocked providers to verify mainnet opt-in, independent confirmations, rejection, cancellation, wrong-chain responses and byte mismatches. Keep live checks read-only on Sepolia. The [security checklist](docs/security.md) gives concrete cases.

## Pull requests

Explain the user-visible change, how you verified it and any remaining limitations. Include redacted screenshots for visual changes. Highlight changes to RPC methods, wallet permissions, dependencies or data leaving the browser. Keep unrelated refactors separate.

The project uses the [Apache License 2.0](LICENSE). Section 5 describes the terms for contributions.
