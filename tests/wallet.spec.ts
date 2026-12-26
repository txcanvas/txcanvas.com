import { expect, test, type Page } from "@playwright/test";

const account = "0x1111111111111111111111111111111111111111";
const sepolia = "0xaa36a7";

type RpcCall = { method: string; params?: unknown[] };

async function openWorkbench(page: Page, options: { decline?: boolean; walletChain?: string } = {}) {
  // Install an EIP-1193 provider before wagmi initializes. Record even rejected methods.
  await page.addInitScript(
    ({ account, decline, walletChain }) => {
      const walletCalls: RpcCall[] = [];
      Object.assign(window, {
        walletCalls,
        ethereum: {
          on() {},
          removeListener() {},
          async request({ method, params }: RpcCall) {
            walletCalls.push({ method, params });
            if (method === "eth_chainId") return walletChain;
            if (method === "eth_accounts") return [account];
            if (method === "wallet_revokePermissions") return null;
            if (method === "wallet_requestPermissions" || method === "eth_requestAccounts") {
              if (decline) throw Object.assign(new Error("User rejected the request"), { code: 4001 });
              if (method === "eth_requestAccounts") return [account];
              return [{ parentCapability: "eth_accounts", caveats: [{ value: [account] }] }];
            }
            throw new Error("Unexpected wallet call: " + method);
          },
        },
      });
    },
    { account, decline: options.decline, walletChain: options.walletChain ?? sepolia },
  );

  const calls: RpcCall[] = [];
  const results: Record<string, string> = {
    eth_chainId: sepolia,
    eth_getBalance: "0xde0b6b3a7640000",
    eth_blockNumber: "0xbc614e",
    eth_gasPrice: "0x59682f00",
  };
  // Intercept POSTs even when a developer has overridden the default RPC endpoint.
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const { id, method, params } = request.postDataJSON();
    calls.push({ method, params });
    if (!Object.hasOwn(results, method)) return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { jsonrpc: "2.0", id, result: results[method] },
    });
  });
  await page.goto("/");
  const header = page.getByRole("banner");
  const connect = header.getByRole("button", { name: /^Connect/ });
  await expect(connect).toBeVisible();
  return { calls, results, header, connect };
}

function walletCalls(page: Page) {
  return page.evaluate(() => (window as typeof window & { walletCalls: RpcCall[] }).walletCalls);
}

test.afterEach(async ({ page }) => {
  // No signature, chain switch, transaction approval, or broadcast is ever needed.
  const allowed = [
    "eth_chainId",
    "eth_accounts",
    "eth_requestAccounts",
    "wallet_requestPermissions",
    "wallet_revokePermissions",
  ];
  for (const call of await walletCalls(page)) {
    expect(allowed).toContain(call.method);
    if (call.method.startsWith("wallet_")) expect(call.params).toEqual([{ eth_accounts: {} }]);
  }
});

test("connects an account, checks only its Sepolia balance on demand and disconnects", async ({ page }) => {
  const { calls, header, connect } = await openWorkbench(page, { walletChain: "0x1" });
  expect(await walletCalls(page)).toEqual([]);
  await connect.click();
  const browserWallet = page.getByRole("button", { name: "Browser wallet" });
  await expect(browserWallet).toBeVisible();
  expect(await walletCalls(page)).toEqual([]);
  await browserWallet.click();
  await header.getByRole("button", { name: /0x111111/ }).click();
  const dialog = page.getByRole("dialog", { name: "Connected wallet" });
  await expect(dialog.getByText(account, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Wallet on another network");
  expect(calls).toEqual([]);

  await dialog.getByRole("button", { name: "Check Sepolia balance" }).click();
  await expect(dialog.getByText("1 ETH", { exact: true })).toBeVisible();
  expect(calls.map(({ method }) => method)).toEqual(["eth_chainId", "eth_getBalance"]);
  expect(calls[1].params).toEqual([account, "latest"]);
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await expect(connect).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(calls).toHaveLength(2);
});

test("a declined wallet connection leaves the workbench disconnected", async ({ page }) => {
  const { calls, connect } = await openWorkbench(page, { decline: true });
  await connect.click();
  const dialog = page.getByRole("dialog", { name: "Connect wallet" });
  await dialog.getByRole("button", { name: "Browser wallet" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Connection declined");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(connect).toBeVisible();
  expect(calls).toEqual([]);
});

test("network status rejects a wrong chain and displays a fresh Sepolia result on retry", async ({
  page,
}) => {
  const { calls, results, header } = await openWorkbench(page);
  await header.getByRole("button", { name: "Sepolia" }).click();
  const dialog = page.getByRole("dialog", { name: "Network" });
  const check = dialog.getByRole("button", { name: "Check network" });
  await expect(dialog.getByRole("definition").filter({ hasText: /^11155111$/ })).toBeVisible();
  expect(calls).toEqual([]);
  results.eth_chainId = "0x1";
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText("did not report Sepolia");
  expect(calls.map(({ method }) => method)).toEqual(["eth_chainId"]);

  results.eth_chainId = sepolia;
  await check.click();
  await expect(dialog.getByRole("alert")).toBeHidden();
  await expect(dialog.getByText("12,345,678")).toBeVisible();
  await expect(dialog.getByText("1.5 Gwei")).toBeVisible();
  expect(calls[1].method).toBe("eth_chainId");
  expect(
    calls
      .slice(2)
      .map(({ method }) => method)
      .sort(),
  ).toEqual(["eth_blockNumber", "eth_gasPrice"]);
  expect(await walletCalls(page)).toEqual([]);
});
