import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("creates local payable drafts from the writable ABI entries and transfers the exact draft to Builder", async ({
  page,
  baseURL,
}) => {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    throw new Error("Contract drafting must stay local.");
  });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Contract").click();
  await button("Write").click();
  const destination = "0x2222222222222222222222222222222222222222";
  await page.getByLabel("Contract address").fill(destination);
  await button("Import ABI").click();
  await page.getByLabel("ABI JSON").fill(
    JSON.stringify([
      {
        type: "function",
        name: "totalSupply",
        inputs: [],
        outputs: [{ type: "uint256" }],
        stateMutability: "view",
      },
      { type: "function", name: "deposit", inputs: [], outputs: [], stateMutability: "payable" },
      { type: "function", name: "pause", inputs: [], outputs: [], stateMutability: "nonpayable" },
    ]),
  );
  await button("Load functions").click();
  const select = page.getByLabel("Write function");
  await expect(select.locator("option")).toHaveCount(2);
  await select.selectOption("pause()");
  await button("Use function").click();
  await page.getByLabel("ETH value").fill("1");
  await button("Build contract call").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("payable");
  await button("Import ABI").click();
  await select.selectOption("deposit()");
  await button("Use function").click();
  await page.getByLabel("ETH value").fill("0.000000000000000001");
  await button("Build contract call").click();
  const draft = JSON.parse(await page.locator("pre").innerText());
  expect(draft).toMatchObject({ to: destination, value: "0x1", data: "0xd0e30db0" });
  await button("Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(destination);
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.000000000000000001");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(draft.data);
  await button("Review transaction").click();
  await page.getByText("Safe multisig").click();
  const pending = page.waitForEvent("download");
  await button("Download Safe JSON").click();
  const result = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  expect(result.transactions).toMatchObject([{ to: destination, value: "1", data: draft.data }]);
});
