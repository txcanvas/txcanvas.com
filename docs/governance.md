# Governor drafts

**Governance** prepares local calls for compatible [OpenZeppelin Governor contracts](https://docs.openzeppelin.com/contracts/5.x/api/governance). Choose the network and verify the Governor address independently. Previewing a draft makes no RPC or wallet requests. **Open in builder** transfers the exact outer call to the selected chain's Builder. It carries zero ETH.

## Vote

1. Enter the Governor address and a proposal ID as an unsigned decimal or `0x` hex integer up to 256 bits.
2. Select **Against**, **For** or **Abstain**. These encode support values 0, 1 and 2 under the [Bravo counting convention](https://docs.openzeppelin.com/contracts/5.x/api/governance#IGovernor-COUNTING_MODE--). Verify the Governor's counting mode and the voting window.
3. Leave the reason empty for `castVote(uint256,uint8)`. Adding a reason selects `castVoteWithReason(uint256,uint8,string)`. A submitted reason is public.
4. Compare the full ID, Governor, choice, reason and calldata with the intended vote. TxCanvas does not check voting power, delegation, proposal status or previous votes.

## Propose and compare an ID

Enter a description and 1–32 calls in execution order. For each call, supply the target, ETH amount and calldata. Blank values mean zero ETH and blank calldata means `0x`. Combined target data is limited to 128 KiB. The encoded [proposal](https://docs.openzeppelin.com/contracts/5.x/governance) requests future calls. The displayed sum is the ETH requested at execution. Verify that the actual executor can fund the calls and has the required permissions.

The preview computes the standard [Governor proposal hash](https://github.com/OpenZeppelin/openzeppelin-contracts/blob/v5.4.0/contracts/governance/Governor.sol#L98-L126) using Solidity ABI encoding.

```solidity
bytes32 descriptionHash = keccak256(bytes(description));
uint256 proposalId = uint256(keccak256(abi.encode(targets, values, calldatas, descriptionHash)));
```

Values in the hash use wei. The description uses its exact UTF-8 bytes, including ordinary spaces and LF line breaks. The browser text area normalizes pasted line endings to LF. Descriptions and reasons are limited to 16,384 UTF-16 code units. Invisible controls and whitespace-only text are rejected.

Enter a known ID in **Expected proposal ID** to compare it with the calculated decimal and hex values. A mismatch blocks opening the proposal in Builder. The default hash omits chain ID and Governor address. Custom Governors may assign different IDs. Verify the deployed implementation and compare with its proposal event before voting.

**Use example** fills synthetic addresses for local practice. Never sign the examples.
