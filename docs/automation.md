# Automation

**Automation** offers a local reminder and two drafts for an existing OpenZeppelin TimelockController. Nothing signs, submits or executes automatically. **Open in builder** copies a reviewed transaction. Any signature and submission require separate steps.

## Local watch

1. Select **Local watch**. Choose one condition and enter a target address, ETH amount and calldata. Blank values default to zero ETH and `0x`. Calldata is limited to 64 KiB.
2. Choose **Review task**. Check the chain, threshold, full target, value and data. **Export JSON** saves the reminder locally. Keep downloads private.
3. Choose **Start watching** to begin. Keep the tool open. **Stop watching**, changing a field, changing network or mode, leaving the tool and reloading all end the watch. An RPC failure also stops it.
4. When a sample meets the condition, polling stops and an in-page notice shows the observation time. **Check again** starts a new watch. Confirm the reviewed fields before opening Builder. Recheck conditions before signing because block and gas observations can change.

| Condition | Match | Checks |
| --- | --- | --- |
| UTC time | Device clock reaches or passes the chosen UTC instant | Every second, including offline |
| Block number | Latest reported block is at least the target | Online only |
| Gas price | Reported gas price is at most the target in Gwei | Online only |

Online checks start immediately after **Start watching**, then wait 20 seconds after each response. The selected RPC receives [`eth_chainId`, `eth_blockNumber` and `eth_gasPrice`](https://ethereum.org/developers/docs/apis/json-rpc/#eth-gasprice). The browser compares the threshold locally. The RPC receives no task fields. Gas price is a node estimate and does not set a transaction fee cap. Browser throttling, computer sleep, clock drift and provider errors can delay or mislead the reminder. A condition places no execution restriction on the Builder transaction.

Mainnet opens offline. To use an online watch on Mainnet, export the reminder before enabling online mode. Changing modes clears the form. Import the file after reviewing the RPC and explicitly enabling access.

## Local task file

**Import JSON** fills the editable fields. It never starts a watch or switches networks. A version 1 file must match the selected chain and contain exactly the fields below. Use plain ASCII strings for amounts and thresholds. Duplicate keys, extra fields, escaped fields and files over 256 KiB are rejected.

```json
{
  "version": 1,
  "chainId": 11155111,
  "condition": "utc",
  "threshold": "2032-02-29T15:00:00Z",
  "to": "0x1111111111111111111111111111111111111111",
  "valueEth": "0.04",
  "data": "0x"
}
```

The synthetic example uses UTC with seconds. For `block`, use a decimal integer string. For `gas`, use positive Gwei with up to nine decimal places. The file contains no account, nonce, fees or signature. It cannot prove who created the task.

## TimelockController

Choose **Timelock · Schedule** or **Timelock · Execute** for a single call. Both templates are local and work offline. Verify the controller address, [proposer and executor permissions](https://docs.openzeppelin.com/contracts/5.x/api/governance#TimelockController), balance and operation state independently.

- **Schedule** requires the delay in seconds, limited here to an unsigned 64-bit integer. Check the controller's current minimum delay. The waiting period starts when the schedule transaction succeeds on-chain.
- **Execute** uses the same target, ETH amount, data, predecessor and salt. Verify that the operation is ready and its predecessor has completed. Execution requires a separate transaction. The controller funds the target's ETH from its balance. Both outer transactions carry zero ETH.
- The predecessor and salt are 32-byte hex values. A blank predecessor means no dependency. Use a distinct salt to distinguish repeated calls. The [operation ID](https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.4.0/contracts/governance/TimelockController.sol#L212-L221) is `keccak256(abi.encode(target, value, data, predecessor, salt))`. It omits the chain, controller and delay. Compare these separately.

No scheduler runs after leaving the tool. A scheduled operation on-chain remains subject to its contract's rules.
