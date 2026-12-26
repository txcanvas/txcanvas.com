import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Fixed synthetic Sepolia transaction from submission.spec.ts. No wallet key or extension is involved.
const fixture = {
  signer: "0x1388e22FDf43526E086e05703c912c7FAc8e2051",
  other: "0x2222222222222222222222222222222222222222",
  target: "0x1111111111111111111111111111111111111111",
  raw: "0x02ee83aa36a707843b9aca008506fc23ac008252089411111111111111111111111111111111111111110180c0800101",
};
type Call = { wallet: string; method: string; params?: unknown[] };
type Harness = {
  calls: Call[];
  changeAccount: () => void;
  changeChain: (chainId: string) => void;
  finishSigning?: () => void;
};
type TestWindow = typeof window & { mocks: Harness };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const calls = (page: Page) => page.evaluate(() => (window as TestWindow).mocks.calls);

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    await route.abort();
    throw new Error("Wallet selection and sign-only review must not use network RPC.");
  });
  await page.addInitScript(({ signer, other, raw }) => {
    type Listener = (data: unknown) => void;
    const log: Call[] = [];
    function install(name: string, rdns: string, initialAccount: string, canSign: boolean) {
      let chain = "0xaa36a7";
      let account = initialAccount;
      const listeners = new Map<string, Set<Listener>>();
      const info = { name, rdns, uuid: crypto.randomUUID(), icon: "data:image/svg+xml,<svg/>" };
      const provider = {
        on(event: string, handler: Listener) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(handler);
          return provider;
        },
        removeListener(event: string, handler: Listener) {
          listeners.get(event)?.delete(handler);
          return provider;
        },
        async request({ method, params }: Omit<Call, "wallet">) {
          log.push({ wallet: name, method, params });
          if (method === "eth_chainId") return chain;
          if (method === "eth_accounts" || method === "eth_requestAccounts") return [account];
          if (method === "wallet_revokePermissions") return null;
          if (method === "wallet_requestPermissions" && !canSign)
            return [{ parentCapability: "eth_accounts", caveats: [{ value: [account] }] }];
          if (method === "eth_signTransaction" && canSign) {
            return new Promise((resolve) => {
              mocks.finishSigning = () => resolve({ raw });
            });
          }
          throw Object.assign(new Error("Unsupported wallet method"), { code: 4200 });
        },
      };
      const announce = () =>
        window.dispatchEvent(
          new CustomEvent("eip6963:announceProvider", {
            detail: Object.freeze({ info, provider }),
          }),
        );
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
      return {
        provider,
        changeAccount() {
          account = other;
          listeners.get("accountsChanged")?.forEach((fn) => fn([account]));
        },
        changeChain(next: string) {
          chain = next;
          listeners.get("chainChanged")?.forEach((fn) => fn(chain));
        },
      };
    }
    // Keep the legacy global pointed at the first wallet even when the other is selected.
    const first = install("Mock MetaMask", "io.metamask", other, false);
    const second = install("Mock Rabby", "io.rabby", signer, true);
    const mocks: Harness = {
      calls: log,
      changeAccount: second.changeAccount,
      changeChain: second.changeChain,
    };
    Object.assign(window, { ethereum: first.provider, mocks });
  }, fixture);
  await page.goto("/");
  await button(page, "Connect wallet").click();
  await expect(button(page, "Mock MetaMask")).toHaveCount(1);
  await expect(button(page, "Mock Rabby")).toHaveCount(1);
  await expect(button(page, "Browser wallet")).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
});

test.afterEach(async ({ page }) => {
  // Reject all other methods, including switchChain, eth_sendTransaction and wallet_sendCalls.
  const allowed = [
    "eth_chainId",
    "eth_accounts",
    "eth_requestAccounts",
    "wallet_requestPermissions",
    "wallet_revokePermissions",
    "eth_signTransaction",
  ];
  for (const { method } of await calls(page)) expect(allowed).toContain(method);
  expect(await page.pageErrors()).toEqual([]);
});

async function preview(page: Page) {
  await page.getByLabel("Recipient address").fill(fixture.target);
  await page.getByLabel("Amount", { exact: true }).fill("0.000000000000000001");
  await button(page, "Review transaction").click();
  await button(page, "Prepare signing file").click();
  await page.getByLabel("Nonce", { exact: true }).fill("7");
  await page.getByLabel("Gas limit").fill("21000");
  await page.getByLabel("Max fee (Gwei)").fill("30");
  await page.getByLabel("Priority fee (Gwei)").fill("1");
  await button(page, "Preview signing file").click();
}

async function consent(page: Page) {
  await expect(button(page, "Sign in wallet")).toBeDisabled();
  await page.getByRole("checkbox", { name: /Sign only/ }).check();
  await expect(button(page, "Sign in wallet")).toBeEnabled();
}

test("routes connection and signature to the chosen provider instead of the legacy global", async ({
  page,
}) => {
  await button(page, "Mock Rabby").click();
  await preview(page);
  await consent(page);
  await button(page, "Sign in wallet").click();
  await expect(button(page, "Stop waiting")).toBeVisible();
  await page.waitForFunction(() => !!(window as TestWindow).mocks.finishSigning);
  await page.evaluate(() => (window as TestWindow).mocks.finishSigning!());
  await expect(button(page, "Save signed HEX")).toBeVisible();
  const log = await calls(page);
  expect(log.every((call) => call.wallet === "Mock Rabby")).toBe(true);
  expect(log.some((call) => call.method === "eth_requestAccounts")).toBe(true);
  const signatures = log.filter((call) => call.method === "eth_signTransaction");
  expect(signatures).toHaveLength(1);
  expect(signatures[0].params?.[0]).toMatchObject({ from: fixture.signer, chainId: "0xaa36a7" });
});

test("unsupported sign-only method leaves unsigned downloads available without a send fallback", async ({
  page,
}) => {
  await button(page, "Mock MetaMask").click();
  await preview(page);
  await consent(page);
  await button(page, "Sign in wallet").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("external signer");
  await expect(button(page, "Sign in wallet")).toBeDisabled();
  await expect(button(page, "Open broadcast review")).toHaveCount(0);
  const pending = page.waitForEvent("download");
  await button(page, "Download JSON").click();
  const json = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  expect(json).toMatchObject({ chainId: "0xaa36a7", to: fixture.target, nonce: "0x7", value: "0x1" });
  for (const key of ["from", "r", "s", "yParity"]) expect(json).not.toHaveProperty(key);
  const log = await calls(page);
  expect(log.every((call) => call.wallet === "Mock MetaMask")).toBe(true);
  expect(log.filter((call) => call.method === "eth_signTransaction")).toHaveLength(1);
});

test("a wallet chain change invalidates consent and leaves the workbench on Sepolia", async ({ page }) => {
  await button(page, "Mock Rabby").click();
  await preview(page);
  await consent(page);
  await page.evaluate(() => (window as TestWindow).mocks.changeChain("0x1"));
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(button(page, "Sepolia")).toBeVisible();
  await preview(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Signing disabled");
  await expect(button(page, "Sign in wallet")).toHaveCount(0);
  await page.evaluate(() => (window as TestWindow).mocks.changeChain("0xaa36a7"));
  await expect(page.getByRole("dialog")).toBeHidden();
  await preview(page);
  await expect(button(page, "Sign in wallet")).toBeDisabled();
  expect((await calls(page)).some((call) => call.method === "eth_signTransaction")).toBe(false);
});

test("an account change discards a late signature and requires a fresh review", async ({ page }) => {
  await button(page, "Mock Rabby").click();
  await preview(page);
  await consent(page);
  await button(page, "Sign in wallet").click();
  await page.waitForFunction(() => !!(window as TestWindow).mocks.finishSigning);
  await page.evaluate(() => (window as TestWindow).mocks.changeAccount());
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.evaluate(() => (window as TestWindow).mocks.finishSigning!());
  await preview(page);
  await expect(page.getByRole("dialog")).toContainText(fixture.other);
  await expect(button(page, "Save signed HEX")).toHaveCount(0);
  await expect(button(page, "Open broadcast review")).toHaveCount(0);
  await expect(button(page, "Sign in wallet")).toBeDisabled();
  expect((await calls(page)).filter((call) => call.method === "eth_signTransaction")).toHaveLength(1);
});
