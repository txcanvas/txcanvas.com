import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const governor = "0x1111111111111111111111111111111111111111";

async function localOnly(page: Page, baseURL: string) {
  const external: string[] = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin)
      return route.continue();
    external.push(request.method());
    return route.abort();
  });
  await page.goto("/");
  return external;
}

test("requires a vote choice and passes exactly the reviewed calldata into Builder", async ({
  page,
  baseURL,
}) => {
  const external = await localOnly(page, baseURL!);
  await button(page, "Governance").click();
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Choose");
  await page.getByRole("radio", { name: "Abstain" }).check();
  await button(page, "Preview draft").click();
  const draft = page.getByRole("region", { name: "Governor draft" });
  await expect(draft).toContainText("Abstain (2)");
  await expect(draft).toContainText("castVoteWithReason");
  await page.getByLabel("Public reason").fill("");
  await expect(button(page, "Open in builder")).toHaveCount(0);
  await button(page, "Preview draft").click();
  const calldata = "0x56781388" + "2a".padStart(64, "0") + "2".padStart(64, "0");
  await expect(draft.locator("pre")).toHaveText(calldata);
  await button(page, "Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(governor);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(calldata);
  expect(external).toEqual([]);
});

test("compares ordered proposal calls on offline mainnet and invalidates the review on edits", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const external = await localOnly(page, baseURL!);
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Sepolia/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
  await button(page, "Governance").click();
  await button(page, "Propose").click();
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  const draft = page.getByRole("region", { name: "Governor draft" });
  await expect(draft).toContainText("2 calls · 0.03 ETH");
  const id = await draft
    .locator("code")
    .filter({ hasText: /^\d{65,78}$/ })
    .innerText();
  await page.getByLabel("Expected proposal ID").fill(id);
  await button(page, "Preview draft").click();
  await expect(draft).toContainText("Proposal ID matches");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, "Remove call 2").click();
  await expect(button(page, "Open in builder")).toHaveCount(0);
  await button(page, "Preview draft").click();
  await expect(draft.getByRole("alert")).toContainText("mismatch");
  await expect(button(page, "Open in builder")).toBeDisabled();
  await page.getByLabel("Expected proposal ID").fill("");
  await button(page, "Preview draft").click();
  const data = await draft.locator("pre").innerText();
  expect(data.startsWith("0x7d5e81e2")).toBe(true);
  await button(page, "Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(governor);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(external).toEqual([]);
});
