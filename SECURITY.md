# Security policy

TxCanvas supports unsigned files, message review and wallet signing for Ethereum Mainnet and Sepolia. Mainnet starts offline. Online mainnet requires explicit consent for the current session. Transaction signing and broadcast require separate confirmations. Reject unexpected prompts. Never enter a recovery phrase or private key, and keep message signatures and signed transaction bytes out of reports.

## Report a vulnerability

1. Open [TxCanvas's Security tab](https://github.com/txcanvas/txcanvas.com/security). Choose **Report a vulnerability** if available.
2. If [private reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately) is unavailable, [open an issue](https://github.com/txcanvas/txcanvas.com/issues/new) asking the maintainer for a private contact. Keep all details private until you have a secure channel.
3. Share the affected revision or URL, browser, wallet type if relevant, expected and observed behavior, potential impact and a minimal reproduction. Use synthetic addresses and mocked responses. Redact secrets, RPC credentials and identifying information from logs and screenshots.

Report unexpected wallet prompts, RPC requests in offline mode, incorrect chain IDs, unintended broadcasts and differences between a preview and its copied, signed or downloaded payload. Use synthetic files to illustrate discrepancies. Unsigned files can still reveal private transaction plans.

## Scope and review

Reports about the current `main` branch and any deployed TxCanvas build are welcome. Include the deployment origin so maintainers can distinguish a site incident from a source-code defect. Do not probe other users' wallets or submit real transactions to demonstrate a problem.

Maintainers should reproduce the issue privately, identify affected builds, prepare a fix and regression test, and coordinate disclosure with the reporter. For changes to transaction handling or wallet access, review the [security design](docs/security.md) before release.
