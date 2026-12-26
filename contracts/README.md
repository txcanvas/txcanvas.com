# Contracts

TxCanvas needs no custom contract deployment to run. It can draft calls for existing tokens and imported ABIs. Diagnostics use Multicall3 for ETH balance observations.

**Issue token** builds a deployment draft from the [fixed-supply ERC-20 template](token/FixedSupplyToken.sol). Follow the [reproduction and verification guide](../docs/issuance.md) to compile the source, compare the embedded bytecode and exercise it in an isolated EVM. The scripts have no network deployment step.
