import process from "node:process";
import { URL } from "node:url";
import { chromium } from "@playwright/test";

const multicall = "0xca11bde05977b3631167028862be2a173976ca11";
const getBlockNumber = "0x42cbb15c";
const rpcOrigin = "https://ethereum-sepolia-rpc.publicnode.com";
const sender = "0x000000000000000000000000000000000000dead";
const methods = [
  "eth_chainId", "eth_blockNumber", "eth_gasPrice", "eth_call", "eth_estimateGas",
  "eth_getTransactionCount", "eth_maxPriorityFeePerGas", "eth_getBlockByNumber",
];
const print = (line) => process.stdout.write(line + "\n");

// Use the browser's native fetch, including preflight and CORS enforcement. Do not
// intercept or manufacture responses with Playwright routing in this live check.
function restrictRequests({ multicall, getBlockNumber, rpcOrigin, methods, sender }) {
  const fetch = globalThis.fetch.bind(globalThis);
  const replies = Object.create(null);
  Object.defineProperty(globalThis, "__txcanvasReadCheck", { value: replies });
  globalThis.fetch = async (input, init) => {
    const request = new globalThis.Request(input, init);
    const url = new globalThis.URL(request.url);
    if (request.method === "GET" && url.origin === globalThis.location.origin) return fetch(request);
    if (request.method !== "POST" || url.origin !== rpcOrigin || url.pathname !== "/" || url.search) {
      throw new Error("Unexpected request during the public Sepolia check.");
    }
    const { method, params = [] } = await request.clone().json();
    if (!methods.includes(method)) throw new Error("Unexpected RPC method.");
    if (method === "eth_call" || method === "eth_estimateGas") {
      const [call, block = "latest"] = params;
      if (call.to.toLowerCase() !== multicall || call.data !== getBlockNumber ||
          (call.value ?? "0x0") !== "0x0" || block !== "latest" ||
          (call.from !== undefined && call.from.toLowerCase() !== sender) ||
          Object.keys(call).some((key) => !["to", "data", "value", "from"].includes(key)) || params.length > 2) {
        throw new Error("Unexpected call parameters.");
      }
    } else if (method === "eth_getTransactionCount") {
      if (params[0]?.toLowerCase() !== sender || params[1] !== "pending" || params.length !== 2) {
        throw new Error("Unexpected account.");
      }
    } else if (method === "eth_getBlockByNumber") {
      if (params[0] !== "latest" || params[1] !== false || params.length !== 2) throw new Error();
    } else if (params.length) throw new Error("Unexpected RPC parameters.");
    const response = await fetch(request);
    if (response.ok) {
      const { result, error } = await response.clone().json();
      if (error) replies.failure = method;
      replies[method] = method === "eth_getBlockByNumber" ? result?.baseFeePerGas : result;
    }
    return response;
  };
}

async function run(site) {
  const browser = await chromium.launch({ headless: true });
  let stage = "opening the workbench";
  let problem = "";
  let cors = false;
  let requests = 0;
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.addInitScript(restrictRequests, { multicall, getBlockNumber, rpcOrigin, methods, sender });
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    page.on("console", (message) => {
      if (/CORS policy|Access-Control-Allow-Origin/i.test(message.text())) cors = true;
    });
    page.on("requestfailed", (request) => {
      problem = request.failure()?.errorText.match(/net::ERR_[A-Z_]+/)?.[0] || "network request failed";
    });
    page.on("response", (response) => {
      if (new URL(response.url()).origin !== rpcOrigin || response.request().method() !== "POST") return;
      requests++;
      if (!response.ok()) problem = "RPC HTTP " + response.status();
    });

    const result = async (locator) => {
      const error = page.getByRole("alert").filter({ hasText: /\S/ }).first();
      await locator.or(error).first().waitFor();
      if (await error.isVisible()) {
        const { failure: failed, eth_estimateGas: estimate } =
          await page.evaluate(() => globalThis.__txcanvasReadCheck);
        if (methods.includes(failed)) problem = `RPC returned an error for ${failed}`;
        else if (requests === 14 && Number.isSafeInteger(Number(estimate))) {
          problem = `workbench rejected the fee response; check gas-limit handling for ${Number(estimate)} gas`;
        }
        if ((await error.innerText()).includes("did not report Sepolia")) problem = "wrong RPC chain ID";
        throw new Error();
      }
      return locator.innerText();
    };
    const value = (parent, label) => parent.locator("dt").filter({ hasText: label }).locator("..").locator("dd");
    const number = (text) => Number(text.replaceAll(",", ""));
    await page.goto(site.href, { waitUntil: "load" });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Sepolia").click();
    const network = page.getByRole("dialog", { name: "Network" });
    if ((await value(network, "Chain ID").innerText()) !== "11155111") throw new Error();
    stage = "checking Sepolia chain ID, block and gas price";
    await button("Check network").click();
    const block = number(await result(value(network, "Block")));
    const gasPrice = await value(network, "Gas price").innerText();
    if (!Number.isSafeInteger(block) || block <= 0 || !/^\d+(\.\d+)? Gwei$/.test(gasPrice)) throw new Error();
    print(`PASS Sepolia 11155111 · block ${block} · gas price ${gasPrice}`);
    await page.keyboard.press("Escape");

    stage = "reading Multicall3.getBlockNumber()";
    await button("Contract").click();
    await button("Use example").click();
    const address = await page.getByLabel("Contract address").inputValue();
    if (address.toLowerCase() !== multicall) throw new Error();
    await button("Read contract").click();
    const observed = Number(JSON.parse(await result(page.getByRole("main").locator("pre"))));
    if (!Number.isSafeInteger(observed) || Math.abs(observed - block) > 32) throw new Error();
    print(`PASS Multicall3.getBlockNumber() · block ${observed}`);

    stage = "simulating a zero-value Multicall3 read and estimating gas";
    await button("Builder").click();
    await page.getByLabel("Destination address").fill(multicall);
    await page.getByLabel("Calldata").fill(getBlockNumber);
    await page.getByLabel("Value", { exact: true }).fill("0");
    await button("Simulate").click();
    const preview = page.getByRole("region", { name: "Transaction preview" });
    const data = (await result(preview.getByText(/^Result: /))).slice("Result: ".length).trim();
    stage = "validating the simulated block and estimated gas";
    const gas = number(await value(preview, "Estimated gas").innerText());
    if (!/^0x[0-9a-f]{64}$/i.test(data) || Math.abs(Number(data) - block) > 32) {
      problem = `unexpected simulated result (${data.length} characters, numeric value ${Number(data)})`;
      throw new Error();
    }
    // Zero-value calls can cost less than 21,000 gas on Sepolia (EIP-2780).
    if (!Number.isSafeInteger(gas) || gas <= 0 || requests !== 9) {
      problem = `expected a positive gas estimate and nine RPC responses, observed ${gas} gas`;
      throw new Error();
    }
    print(`PASS Simulation · block ${Number(data)} · ${gas} gas · ${requests} public RPC responses via Chromium`);

    stage = "requesting fee suggestions for the same public read";
    await button("Simulation settings").click();
    await page.getByLabel("Sender address").fill(sender);
    await button("Review transaction").click();
    await button("Prepare signing file").click();
    await button("Suggest fees").click();
    const dialog = page.getByRole("dialog", { name: "Prepare signing file" });
    await result(dialog.getByRole("status"));
    const input = (name) => dialog.getByLabel(name, { exact: true }).inputValue();
    const wei = (gwei) => {
      if (!/^\d+(\.\d{1,9})?$/.test(gwei)) throw new Error();
      const [whole, fraction = ""] = gwei.split(".");
      return BigInt(whole + fraction.padEnd(9, "0"));
    };
    const nonce = await input("Nonce");
    const limit = await input("Gas limit");
    const tip = wei(await input("Priority fee (Gwei)"));
    const maxFee = wei(await input("Max fee (Gwei)"));
    const replies = await page.evaluate(() => globalThis.__txcanvasReadCheck);
    const base = BigInt(replies.eth_getBlockByNumber);
    if (nonce !== BigInt(replies.eth_getTransactionCount).toString() ||
        !/^\d+$/.test(limit) || BigInt(limit) < BigInt(replies.eth_estimateGas) ||
        tip !== BigInt(replies.eth_maxPriorityFeePerGas) ||
        maxFee !== 2n * base + tip || requests !== 14) {
      problem = "fee fields do not match the observed RPC estimates";
      throw new Error();
    }
    print(`PASS Fee suggestions · nonce, gas limit (${limit}), priority and max fee verified · ${requests} responses`);
  } catch {
    const reason = cors ? "browser blocked cross-origin access; check CORS and the network path" :
      problem || "check the site build, RPC reachability and returned data";
    print(`FAIL While ${stage} · ${reason} · ${requests} RPC responses`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

let site;
try {
  site = new URL(process.argv[2] ?? "http://127.0.0.1:4173");
  const local = site.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(site.hostname);
  if (process.argv.length > 3 || (!local && site.protocol !== "https:") ||
      site.username || site.password || site.search || site.hash) throw new Error();
} catch {
  print("Usage: node scripts/check-sepolia.mjs [local HTTP or public HTTPS workbench URL without credentials]");
  process.exitCode = 2;
}
if (!process.exitCode) {
  await run(site).catch(() => {
    print("FAIL Could not launch or close Chromium. Check the installed Playwright browser.");
    process.exitCode = 1;
  });
}
