import { oftChains, stargateChains, type DraftChainId } from "@txcanvas/core";
import { isHash, padHex, type Address, type Hex } from "viem";

type Input = {
  source: DraftChainId;
  destination: DraftChainId;
  asset: "ETH" | "USDT0";
  hash: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

type Report = { status: string; guid?: Hex; destinationHash?: Hex };

const endpoint = "https://scan.layerzero-api.com/v1/messages/tx/";
const maxBytes = 128 * 1024;
const statuses = new Set([
  "INFLIGHT",
  "CONFIRMING",
  "DELIVERED",
  "FAILED",
  "BLOCKED",
  "PAYLOAD_STORED",
  "APPLICATION_BURNED",
  "APPLICATION_SKIPPED",
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkedHash(value: unknown): Hex {
  if (typeof value !== "string" || !isHash(value) || BigInt(value) === 0n) {
    throw new Error("Expected a nonzero 32-byte transaction hash or message GUID.");
  }
  return value.toLowerCase() as Hex;
}

function appMatches(app: unknown, expected: Address) {
  if (!record(app) || typeof app.address !== "string") return false;
  const address = app.address.toLowerCase();
  return address === expected.toLowerCase() || address === padHex(expected).toLowerCase();
}

function checkPayload(asset: Input["asset"], payload: unknown) {
  // Scan's optional source.tx.payload is a string. Only recognize direct
  // messages. TaxiCodec prepends type 1 and Stargate's ETH asset ID 13.
  const layout =
    asset === "ETH"
      ? /^0x01000d0{24}([a-f0-9]{40})([a-f0-9]{16})$/i
      : /^0x0{24}([a-f0-9]{40})([a-f0-9]{16})$/i;
  const match = typeof payload === "string" && layout.exec(payload);
  if (!match || !BigInt("0x" + match[1]) || !BigInt("0x" + match[2])) {
    throw new Error("Unrecognized direct LayerZero transfer payload.");
  }
}

async function scan(hash: Hex, signal: AbortSignal): Promise<unknown> {
  const active = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  try {
    const response = await fetch(endpoint + hash, {
      method: "GET",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: active,
    });
    active.throwIfAborted();
    if (
      response.redirected ||
      response.status !== 200 ||
      !response.body ||
      Number(response.headers.get("content-length")) > maxBytes
    ) {
      void response.body?.cancel().catch(() => undefined);
      if (!response.redirected && response.status === 404) return { data: [] };
      throw new Error();
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let raw = "";
    try {
      while (true) {
        const chunk = await reader.read();
        active.throwIfAborted();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > maxBytes) throw new Error();
        raw += decoder.decode(chunk.value, { stream: true });
      }
      raw += decoder.decode();
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    // Count members before JSON.parse silently discards duplicate fields.
    const keys = raw.match(/"(?:[^"\\]|\\.)*"|:/g)?.filter((token) => token === ":").length ?? 0;
    let members = 0;
    const body: unknown = JSON.parse(raw, (key, value: unknown, context?: { source?: string }) => {
      if (record(value)) members += Object.keys(value).length;
      if ((key === "srcEid" || key === "dstEid") && context?.source && context.source !== String(value)) {
        throw new Error();
      }
      return value;
    });
    if (keys !== members) throw new Error();
    return body;
  } catch {
    signal.throwIfAborted();
    throw new Error("Could not verify the LayerZero Scan response.");
  }
}

/** One explicit explorer lookup. A pathway match does not prove payment or finality. */
export async function trackLayerZero(input: Input): Promise<Report> {
  const { source, destination, asset, signal } = input;
  signal.throwIfAborted();
  if (input.offline !== false || input.confirmed !== true) {
    throw new Error("Go online and confirm the LayerZero Scan lookup first.");
  }
  const chains = asset === "ETH" ? stargateChains : asset === "USDT0" ? oftChains : [];
  const from = chains.find((chain) => chain.chainId === source);
  const to = chains.find((chain) => chain.chainId === destination);
  if (!from || !to || source === destination) throw new Error("Choose a supported direct LayerZero route.");
  const hash = checkedHash(input.hash.trim());
  const result = await scan(hash, signal);
  signal.throwIfAborted();
  if (!record(result) || !Array.isArray(result.data) || result.nextToken) {
    throw new Error("Expected a single page of LayerZero messages.");
  }
  if (!result.data.length) return { status: "PENDING" };
  const [message] = result.data;
  if (result.data.length !== 1 || !record(message)) {
    throw new Error("Only a single LayerZero message can be tracked.");
  }
  const { pathway, source: origin, destination: target, status, guid } = message;
  if (
    !record(origin) ||
    !record(origin.tx) ||
    checkedHash(origin.tx.txHash) !== hash ||
    !record(pathway) ||
    pathway.srcEid !== from.eid ||
    pathway.dstEid !== to.eid ||
    !appMatches(pathway.sender, "oft" in from ? from.oft : from.tokenMessaging) ||
    !appMatches(pathway.receiver, "oft" in to ? to.oft : to.tokenMessaging)
  )
    throw new Error("The message does not match the source transaction and selected pathway.");
  if ("payload" in origin.tx) checkPayload(asset, origin.tx.payload);
  if (!record(status) || typeof status.name !== "string" || !statuses.has(status.name)) {
    throw new Error("Unsupported LayerZero message status.");
  }
  const report: Report = { status: status.name };
  if (guid !== undefined) report.guid = checkedHash(guid);
  if (target != null) {
    if (!record(target)) throw new Error("Invalid LayerZero destination.");
    if (target.tx != null) {
      if (!record(target.tx)) throw new Error("Invalid LayerZero destination transaction.");
      if (target.tx.txHash !== undefined) report.destinationHash = checkedHash(target.tx.txHash);
    }
  }
  return report;
}
