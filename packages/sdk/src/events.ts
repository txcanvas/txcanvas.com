import {
  decodeEventLog,
  encodeAbiParameters,
  getAddress,
  isAddress,
  isHex,
  parseAbi,
  type Address,
  type Hex,
} from "viem";

const erc20 = parseAbi([
  "event Transfer(address indexed from,address indexed to,uint256 value)",
  "event Approval(address indexed owner,address indexed spender,uint256 value)",
]);
const erc721 = parseAbi([
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
  "event Approval(address indexed owner,address indexed spender,uint256 indexed tokenId)",
]);
const other = parseAbi([
  "event TransferSingle(address indexed operator,address indexed from,address indexed to,uint256 id,uint256 value)",
  "event ApprovalForAll(address indexed owner,address indexed operator,bool approved)",
]);

type EventHint = {
  contract: Address;
  type: string;
  values: Record<string, string>;
};

// Treat logs as untrusted hints, including when the known ABI decodes successfully.
function readEvent(raw: unknown): EventHint | undefined {
  if (!raw || typeof raw !== "object") return;
  const { address, topics, data } = raw as Record<string, unknown>;
  if (
    typeof address !== "string" ||
    !isAddress(address) ||
    !Array.isArray(topics) ||
    ![3, 4].includes(topics.length) ||
    !topics.every((t) => typeof t === "string" && /^0x[0-9a-f]{64}$/i.test(t)) ||
    typeof data !== "string" ||
    ![2, 66, 130].includes(data.length) ||
    !isHex(data)
  )
    return;
  try {
    const contract = getAddress(address);
    const abi = topics.length === 4 ? (data === "0x" ? erc721 : other) : [...erc20, ...other];
    const decoded = decodeEventLog({ abi, topics: topics as [Hex, ...Hex[]], data, strict: true });
    const args = decoded.args;
    if (decoded.eventName === "TransferSingle") {
      if (topics.length !== 4 || data.length !== 130) return;
    } else if (decoded.eventName === "ApprovalForAll") {
      if (
        topics.length !== 3 ||
        encodeAbiParameters([{ type: "bool" }], [decoded.args.approved]) !== data.toLowerCase()
      )
        return;
    } else if (topics.length === 3 && data.length !== 66) return;
    const standard =
      decoded.eventName === "ApprovalForAll"
        ? "NFT"
        : decoded.eventName === "TransferSingle"
          ? "ERC-1155"
          : topics.length === 4
            ? "ERC-721"
            : "ERC-20";
    const values = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]));
    return { contract, type: standard + " " + decoded.eventName, values };
  } catch {
    return;
  }
}

export function eventHints(logs: unknown) {
  if (!Array.isArray(logs)) return { events: [], skipped: 0 };
  const events = logs
    .slice(0, 64)
    .map(readEvent)
    .filter((log): log is EventHint => !!log);
  return { events, skipped: logs.length - events.length };
}
