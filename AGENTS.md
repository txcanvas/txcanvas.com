# Working on TxCanvas

The repository is a pnpm workspace coordinated by Turborepo. Read [the product scope](docs/product.md) and [security design](docs/security.md) before changing transaction behavior.

## Code boundaries

- Place presentation and browser state in `apps/web`. Keep the interface English-first and usable with a keyboard and on narrow screens. Pages must build as a static Next.js export.
- Put shared visual controls in `packages/ui`, deterministic viem conversions in `packages/core` and provider interactions in `packages/sdk`. Keep the core independent of React, RPC providers and browser APIs.
- Keep amounts and fees as decimal strings until validation, then use `bigint` for wei and token base units. Use one validated draft and the selected chain for review and unsigned EIP-1559 JSON and HEX. Omit `from` and transaction signatures. Preserve the full unsigned payload in HEX.
- Default to Ethereum Sepolia. Every mainnet starts offline with wallet and RPC access disabled. Require explicit session consent for each mainnet session. Clear inputs and cancel requests on network or mode changes. Never switch the injected wallet's chain.
- Separate transaction signing and broadcast. Each requires a complete review and its own confirmation. Verify the selected account, network, unsigned bytes and recovered signer. Never fall back to a combined sign-and-send method or retry submissions automatically.
- Keep EIP-191 and EIP-712 message review and signature verification local. Require confirmation before requesting a browser wallet signature. Invalidate the review on account, chain or message changes.
- Preserve unsigned local use without a wallet. Treat provider data, pasted input and token metadata as untrusted. Discard stale responses when inputs change.
- Use synthetic examples and mock providers in tests. Never request keys, real wallet signatures or live broadcasts during development. Never send assets. Keep live checks explicit and read-only on Sepolia.

## Verification

Use Node.js 24 and pnpm 9.15.9. Run `pnpm install --frozen-lockfile` to reproduce the installed versions. Keep dependency edits and the lockfile together.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` from the root. Install the browser with `pnpm exec playwright install chromium` when needed. The Playwright suite uses the static build on port 4173. Rebuild after changing browser code.

For export changes, compare both downloads with their preview on all supported chains and verify offline mainnet flows make no RPC or wallet requests. Document changes to chain support, data sent to providers and transaction semantics. Report the checks performed and any unverified paths. Leave commits, remote pushes and deployments to the maintainer unless requested.
