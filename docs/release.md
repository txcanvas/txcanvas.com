# TxCanvas releases

The deployment target is [txcanvas.com](https://txcanvas.com/). The `txcanvas` Cloudflare Worker serves the static Next.js export from `apps/web/out`. The Worker handles no credentials or RPC calls. [GitHub Actions](https://github.com/txcanvas/txcanvas.com/actions) runs checks on pushes to `main` and on pull requests. On a successful push to main, the workflow retains the tested static export as the txcanvas-site artifact for seven days. A maintainer deploys the site separately.

## Configuration

Use Node.js 24 and pnpm 9.15.9. Set public variables in the build environment **before** the build, including the header generation step. The default RPC origins are listed in the [network table with all forty public build variables](architecture.md#network-sessions-and-rpc). Do not include credentials, secret keys or access tokens in public variables. A changed endpoint requires a new build. The generated policy uses [CSP host sources](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy#host-source) for the RPC allowlist. They inherit HTTPS from the production site and keep the header within the [Cloudflare line limit](https://developers.cloudflare.com/workers/static-assets/headers/). The build still requires HTTPS endpoints and prohibits wildcard hosts. Check the generated connection policy for the configured RPC origins, https://iris-api.circle.com and https://scan.layerzero-api.com. Mainnet offline flows must contact neither.

## Verify and publish

1. Start from a reviewed commit on `main`. Check the remote CI result for the same SHA, the dependency lockfile, the list of public variables and the target route in [wrangler.jsonc](../wrangler.jsonc).
2. Run the commands below in a clean workspace. The final dry run checks the asset list and configuration without publishing.
3. For an explicit end-to-end read check, run the [Sepolia check](sepolia-check.md). Never submit a real transaction or request a wallet signature during release testing.
4. Verify the active Cloudflare account, record the current Worker version for rollback and deploy. Use `pnpm run deploy` to run the package script. Do not pass credentials to the command line.
5. Verify TLS, HTTP 200 on the homepage, 404 for an unknown URL, response headers, hydration, local file comparison and the mainnet opt-in. Verify the static release on narrow screens and a fresh browser profile. Re-run the Sepolia read check on the public URL.

```sh
pnpm install --frozen-lockfile
npm --prefix contracts/token ci --ignore-scripts --no-audit --no-fund
npm --prefix contracts/token run check
pnpm exec playwright install chromium
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
pnpm deploy:check
```

[Cloudflare static headers](https://developers.cloudflare.com/workers/static-assets/headers/) are generated from the final HTML and allow only the inline script hashes in that build. A stale header file can break hydration. The policy denies embedding and restricts network connections to the configured origins. Do not enable HTML rewriting, third-party scripts or injected analytics.

## Rollback

Inspect the release history with `pnpm dlx wrangler@4.177.0 deployments list --name txcanvas`. For an incident, verify the last known-good version ID and use `pnpm dlx wrangler@4.177.0 rollback VERSION_ID --name txcanvas`. Recheck the production site and retain a redacted record of the affected build. Rolling back a site cannot undo a signature or an on-chain submission.
