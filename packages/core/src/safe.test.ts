import { expect, it } from "vitest";
import { prepareSafeBatch } from "./safe";
import { buildTransaction } from "./transaction";

const to = "0x1111111111111111111111111111111111111111";
const call = buildTransaction({ to, value: "1.000000000000000001", data: "0xff00" });

it("exports only ordered raw Safe calls, preserving wei and calldata", () => {
  const altered = { ...call, nonce: 5, operation: 1, from: to };
  const batch = JSON.parse(prepareSafeBatch([altered, { ...call, value: 0n, data: "0x" }], 11155111, 1234));
  expect(batch).toMatchObject({ version: "1.0", chainId: "11155111", createdAt: 1234 });
  expect(batch.transactions).toEqual([
    { to, value: "1000000000000000001", data: "0xff00", contractMethod: null, contractInputsValues: null },
    { to, value: "0", data: "0x", contractMethod: null, contractInputsValues: null },
  ]);
});

it("rejects empty batches and invalid embedded drafts", () => {
  expect(() => prepareSafeBatch([], 1, 0)).toThrow();
  expect(() => prepareSafeBatch([{ ...call, value: -1n }], 1, 0)).toThrow();
});
