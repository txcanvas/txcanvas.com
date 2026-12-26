import assert from "node:assert/strict";
import { createRequire } from "node:module";
import process from "node:process";
import { URL } from "node:url";
import { createEVM } from "@ethereumjs/evm";
import { Account, createAddressFromString } from "@ethereumjs/util";
import { issuanceProxy, issuanceProxyRuntime } from "../../packages/core/src/issuance-proxy.ts";

const requireCore = createRequire(new URL("../../packages/core/package.json", import.meta.url));
const {
  bytesToHex,
  concatHex,
  decodeFunctionResult,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  getContractAddress,
  hexToBytes,
  keccak256,
  zeroAddress,
} = requireCore("viem");

export async function checkEvm(abi, bytecode) {
  const proxy = createAddressFromString(issuanceProxy);
  const evm = await createEVM();
  const runtime = hexToBytes(issuanceProxyRuntime);
  assert.equal(runtime.length, 69);
  await evm.stateManager.putAccount(proxy, new Account());
  await evm.stateManager.putCode(proxy, runtime);
  const caller = "0x1111111111111111111111111111111111111111";
  const recipient = "0x2222222222222222222222222222222222222222";
  const salt = "0x" + "01".repeat(32);
  const supply = 123456789n;
  const init = (owner, amount) =>
    encodeDeployData({
      abi,
      bytecode,
      args: ["Example Token", "EXT", 6, owner, amount],
    });
  const initCode = init(recipient, supply);
  const expected = getContractAddress({ opcode: "CREATE2", from: issuanceProxy, salt, bytecode: initCode });
  async function run(to, data, from = caller) {
    const { execResult } = await evm.runCall({
      to,
      caller: createAddressFromString(from),
      gasLimit: 3000000n,
      data: hexToBytes(data),
      value: 0n,
    });
    return execResult;
  }
  const deploy = (code) => run(proxy, concatHex([salt, code]));
  const result = await deploy(initCode);
  assert.ifError(result.exceptionError);
  assert.equal(getAddress(bytesToHex(result.returnValue)), expected);
  const token = createAddressFromString(expected);
  async function call(functionName, args = [], from) {
    const data = encodeFunctionData({ abi, functionName, args });
    const result = await run(token, data, from);
    assert.ifError(result.exceptionError);
    return decodeFunctionResult({ abi, functionName, data: bytesToHex(result.returnValue) });
  }
  assert.equal(await call("name"), "Example Token");
  assert.equal(await call("symbol"), "EXT");
  assert.equal(await call("decimals"), 6);
  assert.equal(await call("totalSupply"), supply);
  assert.equal(await call("balanceOf", [recipient]), supply);
  assert.equal(await call("balanceOf", [caller]), 0n);
  assert.equal(await call("balanceOf", [issuanceProxy]), 0n);
  assert.equal(await call("transfer", [caller, 1n], recipient), true);
  assert.equal(await call("balanceOf", [caller]), 1n);
  assert.equal(await call("totalSupply"), supply);
  assert.ok((await deploy(initCode)).exceptionError, "Duplicate deployment should fail");
  assert.ok((await deploy(init(zeroAddress, supply))).exceptionError, "Zero recipient should fail");
  assert.ok((await deploy(init(recipient, 0n))).exceptionError, "Zero supply should fail");
  process.stdout.write(
    "Local EVM verified CREATE2 deployment at " +
      expected +
      "\nProxy hash " +
      keccak256(issuanceProxyRuntime) +
      "\nInit code hash " +
      keccak256(initCode) +
      "\n",
  );
}
