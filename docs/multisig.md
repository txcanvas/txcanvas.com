# Safe transactions

Use **Multisig** for one CALL from a [Safe 1.3 or 1.4 smart account](https://github.com/safe-global/safe-smart-account/blob/v1.4.1/contracts/Safe.sol). For a distribution with multiple calls, export Safe Transaction Builder JSON from **Batch** and inspect it in Safe.

## Prepare a proposal

1. Start with **Transfer** or **Builder**, select **Review transaction** and **Build multisig proposal**. Alternatively open **Multisig** and enter the inner target, value in ETH and calldata.
2. Check the selected network and Safe address. The Safe will be the caller. The outer transaction pays gas, with zero Safe reimbursement. The tool uses operation 0 and disables delegatecall.
3. Enter the Safe nonce, threshold and full list of owner addresses. The Safe nonce is independent of the outer sender's nonce. In online mode, **Check Safe on chain** reads the block height and calls `getOwners`, `getThreshold`, `nonce` and `getTransactionHash` at that block. It compares the contract digest against the local EIP-712 digest. This check sends the proposed call to the selected RPC. A dishonest RPC or contract can return misleading results.
4. Choose **Review proposal**. Check the Safe, chain, owners, threshold, nonce, target, ETH value and every argument. The hash commits to the domain and transaction fields. The owner list and threshold come from Safe state and can change independently. Manually entered settings are unverified.
5. **Download proposal** saves the complete EIP-712 JSON with no signatures. Other owners can load its contents into **Messages → Typed · EIP-712**, check the digest against an independent source, and authorize it in a compatible wallet. A connected owner can also sign directly in **Multisig** after both confirmations.

## Collect approvals

Paste up to the threshold number of [EOA signatures](https://docs.safe.global/advanced/smart-account-signatures), one per line. This workflow accepts 65-byte typed signatures with a final byte of `1b` or `1c`. Contract signatures, pre-approved hashes and personal signatures are unsupported. Only use independently verified owners. The tool supports up to 64 owners.

**Verify approvals** recomputes the proposal and recovers each signer locally. A duplicate owner, invalid approval or signer outside the provided owner list prevents assembly. Below the threshold only the recovered signer list is available. Once enough approvals match, the tool sorts them by owner address and encodes `execTransaction` with zero outer ETH value.

## Execution

**Open execution in Builder** prepares an outer transaction. Anyone holding the signed calldata can attempt execution. Keep it private, including in screenshots, downloads, clipboard history and RPC requests. Recheck the Safe state, nonce, guards and permissions before signing. The executor must verify the outer fees and account nonce, sign separately and confirm broadcast separately. TxCanvas never posts signatures to a Safe service.

Tests use synthetic approvals and mocked contract calls. No live Safe approvals or executions are part of release verification.
