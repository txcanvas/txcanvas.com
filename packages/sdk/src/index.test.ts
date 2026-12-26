import { encodeCall, type Transaction } from "@txcanvas/core";
import { encodeAbiParameters, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSepoliaClient } from "./index";

const address = "0x1111111111111111111111111111111111111111";
const token = "0x2222222222222222222222222222222222222222";
const tx: Transaction = { to: token, value: 42n, data: "0x1234" };
const sepoliaId = "0xaa36a7";
const endpoint = "https://rpc.example.com/redacted-key";

type RequestBody = { id: number; method: string; params?: unknown[] };

// Keep viem's real HTTP encoder and decoder in the loop, but never send test traffic.
function mockRpc(reply: (request: RequestBody) => unknown) {
  const requests: RequestBody[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = (await new Request(input, init).json()) as RequestBody;
    requests.push(request);
    const result = reply(request);
    const body = result instanceof Error ? { error: { code: 3, message: result.message } } : { result };
    return Response.json({ id: request.id, jsonrpc: "2.0", ...body });
  });
  return { requests, client: createSepoliaClient(endpoint) };
}

afterEach(() => vi.unstubAllGlobals());

describe("Sepolia RPC boundary", () => {
  it("does no work at construction and checks the chain on each operation", async () => {
    let chain = sepoliaId;
    const { client, requests } = mockRpc(({ method }) => {
      if (method === "eth_chainId") return chain;
      if (method === "eth_blockNumber") return "0x2a";
      if (method === "eth_gasPrice") return "0x30";
    });
    expect(requests).toEqual([]);
    await expect(client.getStatus()).resolves.toEqual({ blockNumber: 42n, gasPrice: 48n });
    chain = "0x1";
    await expect(client.simulate(tx, address)).rejects.toThrow("chain ID 11155111");
    expect(requests[0]?.method).toBe("eth_chainId");
    expect(
      requests
        .slice(1, -1)
        .map(({ method }) => method)
        .sort(),
    ).toEqual(["eth_blockNumber", "eth_gasPrice"]);
    expect(requests.at(-1)?.method).toBe("eth_chainId");
  });

  it.each([null, 11155111, "11155111", "0x1"])("fails closed on chain ID %s", async (id) => {
    const { client, requests } = mockRpc(() => id);
    await expect(client.getBalance(address)).rejects.toThrow("Sepolia");
    expect(requests.map(({ method }) => method)).toEqual(["eth_chainId"]);
  });

  it("stops after an unavailable RPC check and never retries with a different provider", async () => {
    const { client, requests } = mockRpc(() => {
      throw new Error("offline");
    });
    await expect(client.getToken(token)).rejects.toThrow("Could not reach the Sepolia RPC");
    expect(requests.map(({ method }) => method)).toEqual(["eth_chainId"]);
  });

  it("rejects invalid input before sending requests", async () => {
    const { client, requests } = mockRpc(() => sepoliaId);
    await expect(client.getToken("0x123")).rejects.toThrow();
    await expect(client.getBalance(address, "")).rejects.toThrow();
    await expect(client.simulate(tx, "invalid")).rejects.toThrow();
    await expect(client.simulate({ ...tx, value: -1n })).rejects.toThrow();
    await expect(client.simulate({ ...tx, data: "0x0" })).rejects.toThrow();
    await expect(client.simulate({ ...tx, data: "0xZZ" })).rejects.toThrow();
    await expect(client.readContract(token, "0x95d89b41", "symbol()")).rejects.toThrow("view");
    await expect(client.readContract(token, "0x95d89b41", "name() view returns (string)")).rejects.toThrow(
      "selector",
    );
    expect(requests).toEqual([]);
  });

  it("reads native and ERC-20 balances and token metadata without losing precision", async () => {
    const balance = 2n ** 180n + 1n;
    const { client } = mockRpc(({ method, params }) => {
      if (method === "eth_chainId") return sepoliaId;
      if (method === "eth_getBalance" && params?.[0] === address) return toHex(balance);
      const call = params?.[0] as { to: string; data: string };
      if (method !== "eth_call" || call.to !== token) throw new Error("Unexpected request");
      switch (call.data) {
        case "0x95d89b41":
          return encodeAbiParameters([{ type: "string" }], ["UNIT"]);
        case "0x313ce567":
          return toHex(6n, { size: 32 });
        case encodeCall("balanceOf(address)", JSON.stringify([address])):
          return toHex(balance, { size: 32 });
      }
    });
    await expect(client.getBalance(address)).resolves.toBe(balance);
    await expect(client.getBalance(address, token)).resolves.toBe(balance);
    await expect(client.getToken(token)).resolves.toEqual({ symbol: "UNIT", decimals: 6 });
  });

  it("decodes a read using the requested output type", async () => {
    const { client, requests } = mockRpc(({ method }) =>
      method === "eth_chainId" ? sepoliaId : toHex(4321n, { size: 32 }),
    );
    const signature = "totalSupply() view returns (uint256)";
    const data = encodeCall(signature, "[]");
    await expect(client.readContract(token, data, signature)).resolves.toBe(4321n);
    expect(requests[1]).toMatchObject({ method: "eth_call", params: [{ to: token, data }, "latest"] });
  });

  it("rejects control characters in untrusted token symbols", async () => {
    const { client } = mockRpc(({ method, params }) => {
      if (method === "eth_chainId") return sepoliaId;
      const call = params?.[0] as { data: string };
      return call.data === "0x95d89b41"
        ? encodeAbiParameters([{ type: "string" }], ["U\u202eSD"])
        : toHex(18n, { size: 32 });
    });
    await expect(client.getToken(token)).rejects.toThrow("ERC-20 symbol and decimals");
  });

  it("uses the same inputs for the call and gas estimate and preserves raw return data", async () => {
    const result = toHex(0n, { size: 32 });
    const { client, requests } = mockRpc(({ method }) => {
      if (method === "eth_chainId") return sepoliaId;
      if (method === "eth_call") return result;
      if (method === "eth_estimateGas") return "0x5208";
      if (method === "eth_gasPrice") return "0x3";
    });
    await expect(client.simulate(tx, address)).resolves.toEqual({
      gas: 21_000n,
      gasPrice: 3n,
      fee: 63_000n,
      result,
    });
    expect(requests[0]?.method).toBe("eth_chainId");
    expect(
      requests
        .slice(1)
        .map(({ method }) => method)
        .sort(),
    ).toEqual(["eth_call", "eth_estimateGas", "eth_gasPrice"]);
    for (const method of ["eth_call", "eth_estimateGas"]) {
      const request = requests.find((item) => item.method === method);
      expect(request?.params?.[0]).toMatchObject({
        to: token,
        from: address,
        value: "0x2a",
        data: tx.data,
      });
    }
  });

  it("does not leak RPC credentials or untrusted revert reasons", async () => {
    const { client } = mockRpc(({ method }) =>
      method === "eth_chainId" ? sepoliaId : new Error("execution reverted: spoofed message"),
    );
    await expect(client.simulate(tx)).rejects.toThrow(
      /^Simulation failed\. Check sender funds, calldata and contract conditions\.$/,
    );
  });

  it("distinguishes an empty call result from an invalid response", async () => {
    let result: string | null = "0x";
    const { client } = mockRpc(({ method }) => {
      if (method === "eth_chainId") return sepoliaId;
      if (method === "eth_call") return result;
      if (method === "eth_estimateGas") return "0x5208";
      if (method === "eth_gasPrice") return "0x3";
    });
    await expect(client.simulate(tx)).resolves.toMatchObject({ result: "0x" });
    result = null;
    await expect(client.simulate(tx)).rejects.toThrow("Simulation failed");
  });
});
