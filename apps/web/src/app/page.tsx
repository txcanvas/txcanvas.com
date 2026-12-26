"use client";

import { useState } from "react";
import { mainnet, sepolia } from "viem/chains";
import type { DraftChainId, Transaction } from "@txcanvas/core";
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
  { id: "messages", label: "Messages", icon: FileSignature, color: "text-[#baa1ff]" },
  { id: "broadcast", label: "Broadcast", icon: Radio, color: "text-[#8fe1bd]" },
] as const;
type Tool = (typeof tools)[number]["id"];

export default function Home() {
  const [active, setActive] = useState<Tool>("transfer");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [data, setData] = useState<string | Transaction>("");
  const [signed, setSigned] = useState("");
  const [session, setSession] = useState(() => createSession(sepolia.id));
  const { chainId, offline } = session;

  function switchNetwork(id: DraftChainId, online = false) {
    if (id === chainId && offline === (id === mainnet.id && !online)) return;
    session.close();
    setData("");
    setSigned("");
    setSession(createSession(id, online));
  }

  function openBuilder(draft: Transaction | string) {
    setData(draft);
    setActive("builder");
  }

  function record(title: string, output: string) {
    const time = new Date().toLocaleTimeString("en-GB");
    setEntries((prev) =>
      [{ title: networks[chainId].short + " · " + title, output, time }, ...prev].slice(0, 10),
    );
  }

  return (
    <NetworkContext.Provider value={session}>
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
                ? "Build unsigned Ethereum mainnet transactions offline."
                : chainId === mainnet.id
                  ? "Mainnet online · Broadcasting can move real assets."
                  : "Build, simulate, and review Ethereum transactions."}
            </p>
          </div>
          <nav
            className="grid grid-cols-10 gap-2 max-[1100px]:grid-cols-5 max-sm:grid-cols-6 max-sm:gap-1.5"
            aria-label="Transaction tools"
          >
            {tools.map(({ id, label, icon: Icon, color }) => (
              <button
                key={id}
                type="button"
                className="tool max-sm:col-span-2 max-sm:[&:nth-child(n+7)]:col-span-3"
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
    </NetworkContext.Provider>
  );
}
