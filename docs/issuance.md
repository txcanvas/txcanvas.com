# Fixed-supply ERC-20 drafts

**Issue token** prepares a zero-ETH call to the [Deterministic Deployment Proxy](https://github.com/Arachnid/deterministic-deployment-proxy#proxy-address). Previewing the draft and opening Builder are local operations. Signing and broadcasting remain separate actions. A broadcast can spend gas and permanently create a contract.

## Review the allocation

The [Solidity template](../contracts/token/FixedSupplyToken.sol) uses [OpenZeppelin ERC20 v5.6.1](https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.6.1/contracts/token/ERC20/ERC20.sol). The constructor mints the entire supply once to the specified recipient. The sender and the factory receive no special privileges. There is no owner, upgrade path, public mint or burn. Standard transfers and approvals remain available. Review the recipient carefully. The template has no recovery mechanism.

1. Enter an ASCII name of 1–64 characters, starting with a letter or digit. Subsequent characters may also include spaces, dots, hyphens and underscores. The symbol takes 1–12 ASCII letters or digits.
2. Choose 0–18 decimals and a positive supply in **tokens**, including any permitted fraction. TxCanvas rejects excess precision and amounts above the `uint256` limit in base units. For example, `123.456789` with six decimals mints `123456789` base units.
3. Enter the supply recipient and a 32-byte hex salt. **Generate salt** uses browser randomness. The salt is public. Save it along with the exact inputs and compiler artifact.
4. Select **Preview token**. Compare the recipient, supply, predicted address, salt, init code hash and full factory calldata. The sample address is synthetic. Never sign it as a real allocation.
5. When online, **Check deployment** optionally sends the proxy address and predicted token address to the selected RPC. It checks the proxy code and the predicted address's code and nonce at the displayed block. A failed check, proxy mismatch or occupied address disables the handoff to Builder. Retry a failed request before proceeding. Edits and network changes clear the result.
6. Choose **Open in builder** to review the transaction and export unsigned JSON or HEX for the selected chain. Changing the destination, value or data can change what executes. Rebuild and verify the draft after any change.

## Verify independently

The [factory code](https://github.com/Arachnid/deterministic-deployment-proxy/blob/master/source/deterministic-deployment-proxy.yul) reads the first 32 bytes of calldata as the salt and the rest as init code. There is no function selector. Init code consists of the compiled creation bytecode followed by ABI-encoded constructor arguments in the order `(string name, string symbol, uint8 decimals, address recipient, uint256 supplyInBaseUnits)`.

[CREATE2](https://eips.ethereum.org/EIPS/eip-1014) takes the last 20 bytes of `keccak256(0xff || proxy || salt || keccak256(initCode))`. The user's address and chain ID do not enter this formula. The signed transaction still binds the chain. An identical call on a different chain can produce the same address there.

| Check | Expected result |
| --- | --- |
| Destination | `0x4e59b44847b379578588920ca78fbf26c0b4956c` |
| Native value | 0 wei |
| Keccak-256 of the proxy's 69-byte deployed code | `0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989` |
| Code and nonce at the predicted address before deployment | Empty code and zero nonce |
| Successful simulation return data | Exactly 20 bytes equal to the predicted address |

Check the code and nonce on the intended chain using a trusted independent source. The proxy hash comes from the upstream project's published deployment transaction. Abort if the proxy is absent, differs or the predicted address is occupied. An empty result can mean the target has no code. A successful call alone does not establish a deployment.

Builder simulation requires network access and shares the draft and sender with the RPC. Mainnet starts offline. Anyone with the data can submit the same deployment first, including after a simulation. The recipient is fixed in the init code, but a later attempt may revert and still cost gas. Never fund a predicted address on the strength of a preview.

## Reproduce the embedded artifact

Use Node.js 24 and the workspace's pnpm version from the repository root. The compiler and local EVM have an isolated [npm lockfile](../contracts/token/package-lock.json). Only the generated constructor ABI and bytecode are required by the web app.

```sh
pnpm install --frozen-lockfile
npm ci --prefix contracts/token --ignore-scripts --no-audit --no-fund
npm --prefix contracts/token run check
```

[compile.mjs](../contracts/token/compile.mjs) runs [solc 0.8.35](https://github.com/ethereum/solidity/releases/tag/v0.8.35) with the Paris EVM target, optimizer enabled for 200 runs and LF-normalized sources. The check compares the [generated module](../packages/core/src/issuance-bytecode.ts) byte for byte after line-ending normalization. It then runs the proxy and token in an isolated EthereumJS EVM with synthetic inputs. Checks cover the returned address, supply, balances, metadata, a transfer and rejection of duplicate creation, zero recipient and zero supply.

To inspect the exact [Standard JSON compiler input](https://docs.soliditylang.org/en/latest/using-the-compiler.html#compiler-input-and-output-json-description), run `node contracts/token/compile.mjs --input`. To regenerate the module after a reviewed source change, run `npm --prefix contracts/token run build`. Review changes to the creation bytecode, fixture hashes and predicted addresses before accepting them.

These tests model deployment locally. No live deployment or independent security audit has been performed.
