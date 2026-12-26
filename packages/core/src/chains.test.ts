import { describe, expect, it } from "vitest";
import { chainRegistry, isProductionChain, isSupportedChainId, rpcDefaults, supportedChains } from "./chains";
import { inspectSigningFile } from "./inspect";
import { reviewMessage } from "./messages";
import { buildTransfer, prepareSigningFile } from "./transaction";

const production = [1, 10, 8453, 42161, 130, 7777777, 480, 34443, 57073, 59144, 1868, 4326, 2818, 360, 4663, 1750, 747474, 167000, 324, 5371, 43111, 1890, 81224, 288, 3343];
const testnets = [
  11155111, 11155420, 84532, 421614, 1301, 999999999, 4801, 919, 763373, 59141, 1946, 6343, 2910, 11011,
  46630, 1740, 737373, 167013, 312, 5373, 743111, 1891, 812242, 28882, 33431,
];
const tx = buildTransfer({ recipient: "0x1111111111111111111111111111111111111111", amount: "1" });
const fees = { nonce: "1", gasLimit: "100000", maxFeeGwei: "3", priorityFeeGwei: "0" };

describe("network registry", () => {
  it("starts on Ethereum Sepolia and keeps RPC and wallet networks in sync", () => {
    const ids = supportedChains.map(({ id }) => id);
    expect(ids[0]).toBe(11155111);
    expect(ids.filter(isProductionChain)).toEqual(production);
    expect(ids.filter((id) => !isProductionChain(id))).toEqual(testnets);
    expect(new Set(ids)).toEqual(new Set(Object.keys(chainRegistry).map(Number)));
    expect(new Set(ids)).toEqual(new Set(Object.keys(rpcDefaults).map(Number)));
    for (const id of [0, Number.NaN, 137, 1.5, null, undefined, "10", "0xa", "constructor", [1]]) {
      expect(isSupportedChainId(id)).toBe(false);
    }
  });

  it.each(supportedChains.map(({ id }) => id))("binds exports and typed data to chain %i", (id) => {
    expect(isSupportedChainId(id)).toBe(true);
    expect(chainRegistry[id].id).toBe(id);
    expect(chainRegistry[id].nativeCurrency.symbol).toBe("ETH");
    expect(new URL(rpcDefaults[id]).protocol).toBe("https:");
    const file = prepareSigningFile(tx, id, fees);
    for (const format of ["json", "hex"] as const) {
      expect(inspectSigningFile(file[format])).toMatchObject({ chainId: id, format, tx, ...file });
    }
    const data = JSON.stringify({
      domain: { name: "Example", chainId: id },
      types: { Example: [{ name: "recipient", type: "address" }] },
      primaryType: "Example",
      message: { recipient: tx.to },
    });
    expect(reviewMessage("typed", data, id).chainId).toBe(id);
    expect(() => reviewMessage("typed", data, id === 10 ? 8453 : 10)).toThrow(/chain/i);
  });
});
