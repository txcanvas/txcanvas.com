"use client";

import { useState } from "react";
import { mainnet, sepolia } from "viem/chains";
import { isProductionChain, type DraftChainId, type Transaction } from "@txcanvas/core";
import {
  ArrowUpRight,
  Blocks,
  Braces,
  FileCode2,
  FileSearch,
  LockKeyhole,
  ScanLine,
  Send,
  Layers3,
  Shapes,
  Radio,
  FileSignature,
  ArrowLeftRight,
  Waypoints,
  Coins,
  Users,
  Vote,
  Timer,
} from "lucide-react";
import { cn } from "@txcanvas/ui";
import { Header, type Entry } from "@/components/header";
import { TransactionTool } from "@/components/transaction";
import { AbiTool } from "@/components/abi";
import { InspectTool } from "@/components/inspect";
import { AssetsTool } from "@/components/assets";
import { BatchTool } from "@/components/batch";
import { BroadcastTool } from "@/components/broadcast";
import { MessagesTool } from "@/components/messages";
import { MultisigTool } from "@/components/multisig";
import { IssuanceTool } from "@/components/issuance";
import { GovernanceTool } from "@/components/governance";
import { AutomationTool } from "@/components/automation";
import type { DirectRoute } from "@/components/cctp";
import { BridgeHistoryProvider, TrackingIndicator } from "@/components/use-bridge-history";
import { Bridge } from "@/components/bridge";
import { RoutesTool } from "@/components/routes";
import { createSession, NetworkContext } from "@/lib/network";
import { networks } from "@/lib/ethereum";

const tools = [
  { id: "transfer", label: "Transfer", icon: Send, color: "text-[#80a3ff]" },
  { id: "batch", label: "Batch", icon: Layers3, color: "text-[#6dd6ef]" },
  { id: "assets", label: "Assets", icon: Shapes, color: "text-[#f7ad72]" },
  { id: "builder", label: "Builder", icon: Blocks, color: "text-[#b497ff]" },
  { id: "contract", label: "Contract", icon: FileCode2, color: "text-[#5edac5]" },
  { id: "encoder", label: "Encoder", icon: Braces, color: "text-[#f9b76d]" },
  { id: "decoder", label: "Decoder", icon: ScanLine, color: "text-[#ec90c9]" },
  { id: "inspect", label: "Inspect", icon: FileSearch, color: "text-[#6bd6ff]" },
  { id: "swap", label: "Swap", icon: ArrowLeftRight, color: "text-[#6bd6ff]" },
  { id: "bridge", label: "Bridge", icon: Waypoints, color: "text-[#baa1ff]" },
  { id: "issuance", label: "Issue token", icon: Coins, color: "text-[#f9b76d]" },
  { id: "governance", label: "Governance", icon: Vote, color: "text-[#8fe1bd]" },
  { id: "automation", label: "Automation", icon: Timer, color: "text-[#80a3ff]" },
  { id: "multisig", label: "Multisig", icon: Users, color: "text-[#ec90c9]" },
  { id: "messages", label: "Messages", icon: FileSignature, color: "text-[#baa1ff]" },
  { id: "broadcast", label: "Broadcast", icon: Radio, color: "text-[#8fe1bd]" },
] as const;
type Tool = (typeof tools)[number]["id"];

export default function Home() {
  const [active, setActive] = useState<Tool>("transfer");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [data, setData] = useState<string | Transaction>("");
  const [signed, setSigned] = useState("");
  const [direct, setDirect] = useState<DirectRoute>();
  const [claimSource, setClaimSource] = useState<DraftChainId>();
  const [session, setSession] = useState(() => createSession(sepolia.id));
  const { chainId, offline } = session;

  function switchNetwork(id: DraftChainId, online = false) {
    if (id === chainId && offline === (isProductionChain(id) && !online)) return;
    session.close();
    if (id !== chainId) {
      setClaimSource(undefined);
      setDirect(undefined);
    }
    setData("");
    setSigned("");
    setSession(createSession(id, online));
  }

  function openBuilder(draft: Transaction | string) {
    setData(draft);
    setActive("builder");
  }

  function record(title: string, output: string) {
    // Safe execution calldata carries transferable approvals.
    if (/6a761202/i.test(output)) return;
    const time = new Date().toLocaleTimeString("en-GB");
    setEntries((prev) =>
      [{ title: networks[chainId].short + " · " + title, output, time }, ...prev].slice(0, 10),
    );
  }

  return (
    <NetworkContext.Provider value={session}>
      <BridgeHistoryProvider>
        <div id="workbench" className="flex min-h-dvh flex-col">
          <Header
            key={"header-" + chainId + String(offline)}
            entries={entries}
            clear={() => setEntries([])}
            chainId={chainId}
            switchNetwork={switchNetwork}
          />
          <main key={chainId + String(offline)} className="shell flex-1">
            <div className="intro relative isolate flex flex-col justify-center">
              <h1 className="font-semibold tracking-[-.045em]">Transaction workbench</h1>
              <p className="mt-2 text-[16px] text-muted-foreground">
                {offline
                  ? `Build unsigned ${chainId === mainnet.id ? "Ethereum mainnet" : networks[chainId].name} transactions offline.`
                  : isProductionChain(chainId)
                    ? `${networks[chainId].short} online · Broadcasting can move real assets.`
                    : `Build, simulate, and review ${networks[chainId].name} transactions.`}
              </p>
            </div>
            <TrackingIndicator
              show={() => {
                setData("");
                setSigned("");
                setActive("bridge");
              }}
            />
            <nav
              className="grid grid-cols-8 gap-2 max-[1080px]:grid-cols-4 max-sm:gap-1.5"
              aria-label="Transaction tools"
            >
              {tools.map(({ id, label, icon: Icon, color }) => (
                <button
                  key={id}
                  type="button"
                  className="tool"
                  aria-pressed={active === id}
                  onClick={() => {
                    setData("");
                    setSigned("");
                    setActive(id);
                  }}
                >
                  <Icon className={cn("size-[21px] stroke-[1.75]", color)} />
                  {label}
                </button>
              ))}
            </nav>
            {active === "transfer" || active === "builder" ? (
              <TransactionTool
                key={active + chainId}
                chainId={chainId}
                builder={active === "builder"}
                initialData={data}
                openMultisig={(draft) => {
                  setData(draft);
                  setActive("multisig");
                }}
                openBroadcast={(raw) => {
                  setSigned(raw);
                  setData("");
                  setActive("broadcast");
                }}
                record={record}
              />
            ) : active === "assets" ? (
              <AssetsTool chainId={chainId} openBuilder={openBuilder} />
            ) : active === "batch" ? (
              <BatchTool chainId={chainId} />
            ) : active === "multisig" ? (
              <MultisigTool initial={typeof data === "string" ? undefined : data} openBuilder={openBuilder} />
            ) : active === "issuance" ? (
              chainId === 324 || chainId === 312 ? (
                <p className="panel panel-body mt-6">
                  Token issuance is unavailable on ZKsync. This tool uses an Ethereum CREATE2 factory and
                  bytecode.
                </p>
              ) : (
                <IssuanceTool chainId={chainId} openBuilder={openBuilder} />
              )
            ) : active === "governance" ? (
              <GovernanceTool chainId={chainId} openBuilder={openBuilder} />
            ) : active === "automation" ? (
              <AutomationTool chainId={chainId} openBuilder={openBuilder} />
            ) : active === "swap" ? (
              <RoutesTool chainId={chainId} openBuilder={openBuilder} />
            ) : active === "bridge" ? (
              <Bridge
                switchNetwork={switchNetwork}
                openBuilder={openBuilder}
                claimSource={claimSource}
                direct={direct}
                onDirect={(route) => {
                  const id = route.receiving ? route.destination : route.source;
                  if (id !== chainId) switchNetwork(id);
                  setClaimSource(undefined);
                  setDirect(route);
                }}
                onTrack={(source, parent) => {
                  if (parent !== undefined && parent !== chainId) switchNetwork(parent);
                  setDirect(undefined);
                  setClaimSource(source);
                }}
              />
            ) : active === "messages" ? (
              <MessagesTool />
            ) : active === "broadcast" ? (
              <BroadcastTool initialRaw={signed} clearInitial={() => setSigned("")} />
            ) : active === "inspect" ? (
              <InspectTool key={chainId} chainId={chainId} />
            ) : (
              <AbiTool
                key={active + chainId}
                mode={active}
                chainId={chainId}
                record={record}
                openBuilder={openBuilder}
              />
            )}
          </main>
          <footer className="shell mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 py-6 text-[13px] text-muted-foreground">
            <span className="flex items-center gap-2">
              <LockKeyhole size={14} />
              Non-custodial <span aria-hidden="true">·</span> Open source
            </span>
            <a
              className="inline-flex items-center gap-1 hover:text-white"
              href="https://github.com/txcanvas/txcanvas.com"
              target="_blank"
              rel="noreferrer"
            >
              GitHub <ArrowUpRight size={15} />
            </a>
          </footer>
        </div>
      </BridgeHistoryProvider>
    </NetworkContext.Provider>
  );
}
