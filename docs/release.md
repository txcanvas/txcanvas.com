# TxCanvas releases

The deployment target is [txcanvas.com](https://txcanvas.com/). The `txcanvas` Cloudflare Worker serves the static Next.js export from `apps/web/out`. The bundled worker at `apps/watcher/out/worker.mjs` serves the optional push API and performs read-only receipt checks for explicitly enrolled transfers. [GitHub Actions](https://github.com/txcanvas/txcanvas.com/actions) runs checks on pushes to `main` and on pull requests. On a successful push to main, the workflow retains both build outputs as the txcanvas-site artifact for seven days. A maintainer deploys the site separately.

## Configuration

Use Node.js 24 and pnpm 9.15.9. Set public variables in the build environment **before** the build, including the header generation step. The default RPC origins are listed in the [network table with all fifty public build variables](architecture.md#network-sessions-and-rpc). Do not include credentials, secret keys or access tokens in public variables. A changed endpoint requires a new build. The generated policy uses [CSP host sources](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy#host-source) for the RPC allowlist. They inherit HTTPS from the production site and keep the header within the [Cloudflare line limit](https://developers.cloudflare.com/workers/static-assets/headers/). The build still requires HTTPS endpoints and prohibits wildcard hosts. Check the generated connection policy for the configured RPC origins, https://iris-api.circle.com, https://iris-api-sandbox.circle.com and https://scan.layerzero-api.com. Mainnet offline flows must contact neither.

## Background service

Deploy both outputs together. The CI archive contains `web/out` and `watcher/out` under their common `apps` root. Extract them into `apps/` alongside the same commit's Wrangler configuration. Keep the server bundle outside the public assets. Use the public default RPCs for a push-enabled deployment. The server reads the fixed registry in core. Custom client overrides do not change the server.

The [Durable Object migration](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) creates an isolated SQLite-backed watcher per device. [Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) schedule one job at a time and remove expired state. Keep the binding, migration tag and `fetch_redirect_error` compatibility flag in subsequent releases. The rate limit bindings bound request volume per location. Monitor usage and provider availability without logging request bodies, device tokens or endpoints.

Set the Worker secret `WEB_PUSH_KEY` once per deployment environment. This is a dedicated [VAPID](https://www.rfc-editor.org/rfc/rfc8292.html) P-256 private JWK, unrelated to any wallet. For initial setup, generate it with Node's `generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" })`. Supply the serialized JWK string as the value of `WEB_PUSH_KEY` in a temporary private JSON file outside the checkout. Use Wrangler's `deploy --secrets-file` on the first release and remove the file immediately. Subsequent deploys preserve the secret. Rotation requires users to re-enroll existing subscriptions. Never place the secret in client variables or CI artifacts.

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

[Cloudflare static headers](https://developers.cloudflare.com/workers/static-assets/headers/) are generated from the final HTML and allow only the inline script hashes in that build. The release step replaces the generated 404 documents with a script-free page to keep the policy within the header limit. Verify the app manifest, icons, service worker and 404 after publication. Verify a same-origin JSON POST to `/api/bridge-watch` with action `key` returns a public key and a no-store response. Test device isolation, cancellation and alarm delivery with synthetic data and mocked outbound traffic. A stale header file can break hydration. The policy denies embedding and restricts network connections to the configured origins. Do not enable HTML rewriting, third-party scripts or injected analytics.

## Live device verification

To send a single generic notification to a temporary local Chrome profile, run `node scripts/check-push.mjs https://txcanvas.com chrome` after installing Chrome. For Playwright Firefox use `firefox` as the last argument. This opt-in integration check uses real browser push services. Keep it out of ordinary tests. It registers a subscription, closes the site tab and checks the browser receipt on reopening. It clears the test and unsubscribes the temporary profile. No transaction, wallet, RPC or existing browser profile is used.

Run the [physical phone checks](mobile-push.md) separately on iOS and Android. Record any unavailable devices as untested. Also check **Test this device** on the target browser. Open the notice to confirm the click stage. A display acknowledgement cannot establish visibility on a particular lock screen.

## Rollback

Inspect the release history with `pnpm dlx wrangler@4.177.0 deployments list --name txcanvas`. A release predating a Durable Object migration can be incompatible with rollback. In that case republish the known-good static build with a compatible watcher and bindings. Preserve cancellation and expiry. For a compatible release, verify the last known-good version ID and use `pnpm dlx wrangler@4.177.0 rollback VERSION_ID --name txcanvas`. Recheck the production site and retain a redacted record of the affected build. Rolling back a site cannot undo a signature or an on-chain submission.
