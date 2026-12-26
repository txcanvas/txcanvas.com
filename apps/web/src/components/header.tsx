import { useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect } from "wagmi";
import { chainRegistry, isProductionChain, type DraftChainId } from "@txcanvas/core";
import { formatEther, formatGwei } from "viem";
import { ArrowUpRight, Check, ChevronDown, CircleHelp, ExternalLink, History, Wallet, X } from "lucide-react";
import { Button } from "@txcanvas/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@txcanvas/ui/dialog";
import { networks, shorten } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CopyButton, EthMark, ErrorNote, Row, useRequest } from "./common";

export type Entry = { title: string; output: string; time: string };

function WalletButton() {
  const network = useNetwork();
  const { address, chainId } = useConnection();
  const { mutate, isPending, error, reset } = useConnect();
  const connectors = useConnectors();
  const wallets = connectors.length > 1 ? connectors.filter((c) => c.id !== "injected") : connectors;
  const disconnect = useDisconnect();
  const [open, setOpen] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(show) => {
        reset();
        setOpen(show);
      }}
    >
      <DialogTrigger asChild>
        <Button
          className="max-sm:h-9 max-sm:px-3 max-[480px]:px-2.5"
          aria-label={address ? shorten(address) : "Connect wallet"}
        >
          <Wallet />
          <span className="max-[480px]:hidden">
            {address ? (
              shorten(address)
            ) : (
              <>
                Connect<span className="hidden sm:inline"> wallet</span>
              </>
            )}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent
        title={address ? "Connected wallet" : "Connect wallet"}
        description="Use a browser wallet to supply a public sender address. Building a draft requires no wallet or signature."
      >
        {address ? (
          <div className="grid gap-4">
            <div className="font-mono break-all">{address}</div>
            {chainId !== network.chainId && (
              <ErrorNote>
                Wallet on another network. Signing is disabled. Reads and simulations stay on {network.name}.
              </ErrorNote>
            )}
            <Balance key={address} address={address} />
            <div className="flex items-center justify-between">
              <CopyButton text={address} label="Copy address" />
              <Button
                variant="outline"
                onClick={() => disconnect.mutate({}, { onSuccess: () => setOpen(false) })}
              >
                Disconnect
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            {wallets.map((connector) => (
              <Button
                key={connector.uid}
                variant="outline"
                className="justify-start"
                disabled={isPending}
                onClick={() => mutate({ connector }, { onSuccess: () => setOpen(false) })}
              >
                <Wallet />
                {connector.id === "injected" ? "Browser wallet" : connector.name}
                <ArrowUpRight className="ml-auto" />
              </Button>
            ))}
            {isPending && <p role="status">Confirm the connection in your wallet.</p>}
            {error && (
              <ErrorNote>
                {error.name === "UserRejectedRequestError"
                  ? "Connection declined. You can continue without a wallet."
                  : "Unable to connect. Check that your browser wallet is installed, enabled and unlocked."}
              </ErrorNote>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Balance({ address }: { address: string }) {
  const { rpc, name } = useNetwork();
  const balance = useRequest<bigint>();
  return (
    <>
      <Button
        disabled={balance.pending}
        variant="outline"
        onClick={() => balance.run(() => rpc.getBalance(address))}
      >
        {balance.pending ? "Checking…" : "Check " + name + " balance"}
      </Button>
      <ErrorNote>{balance.error}</ErrorNote>
      {balance.result !== undefined && <p>{formatEther(balance.result)} ETH</p>}
    </>
  );
}

type ChainPicker = { chainId: DraftChainId; switchNetwork: (id: DraftChainId, online?: boolean) => void };

const families = [
  { mainnet: 1, testnet: 11155111, color: "bg-indigo-300" },
  { mainnet: 10, testnet: 11155420, color: "bg-rose-400" },
  { mainnet: 8453, testnet: 84532, color: "bg-blue-500" },
  { mainnet: 42161, testnet: 421614, color: "bg-sky-300" },
  { mainnet: 130, testnet: 1301, color: "bg-pink-400" },
  { mainnet: 7777777, testnet: 999999999, color: "bg-violet-400" },
  { mainnet: 480, testnet: 4801, color: "bg-slate-200" },
  { mainnet: 34443, testnet: 919, color: "bg-lime-300" },
  { mainnet: 57073, testnet: 763373, color: "bg-purple-400" },
  { mainnet: 59144, testnet: 59141, color: "bg-cyan-300" },
  { mainnet: 1868, testnet: 1946, color: "bg-orange-300" },
  { mainnet: 4326, testnet: 6343, color: "bg-teal-300" },
  { mainnet: 2818, testnet: 2910, color: "bg-emerald-400" },
  { mainnet: 1750, testnet: 1740, color: "bg-slate-400" },
  { mainnet: 747474, testnet: 737373, color: "bg-yellow-300" },
  { mainnet: 167000, testnet: 167013, color: "bg-pink-500" },
  { mainnet: 324, testnet: 312, color: "bg-blue-300" },
  { mainnet: 5371, testnet: 5373, color: "bg-cyan-300" },
  { mainnet: 43111, testnet: 743111, color: "bg-orange-400" },
  { mainnet: 1890, testnet: 1891, color: "bg-cyan-400" },
  { mainnet: 81224, testnet: 812242, color: "bg-blue-400" },
  { mainnet: 288, testnet: 28882, color: "bg-lime-400" },
  { mainnet: 3343, testnet: 33431, color: "bg-emerald-300" },
  { mainnet: 360, testnet: 11011, color: "bg-zinc-300" },
  { mainnet: 4663, testnet: 46630, color: "bg-green-300" },
] as const;

function Network({ chainId, switchNetwork }: ChainPicker) {
  const { offline, rpc, endpoint } = useNetwork();
  const status = useRequest<Awaited<ReturnType<typeof rpc.getStatus>>>();
  const [consent, setConsent] = useState(false);
  const [open, setOpen] = useState(false);
  function toggle(show: boolean) {
    setConsent(false);
    status.reset();
    setOpen(show);
  }
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button
          aria-label={networks[chainId].short}
          variant="outline"
          data-production={isProductionChain(chainId)}
          className="gap-2 bg-transparent px-3 max-sm:h-9 max-sm:px-2 data-[production=true]:border-amber-400/40 data-[production=true]:text-amber-200"
        >
          <span className="max-[480px]:hidden">
            <EthMark size={18} />
          </span>
          <span className="max-[560px]:hidden">{networks[chainId].short}</span>
          <span className="min-[561px]:hidden text-xs">{networks[chainId].compact}</span>
          {isProductionChain(chainId) && !offline && (
            <span aria-hidden="true" className="text-[11px] font-semibold text-amber-200">
              LIVE
            </span>
          )}
          <ChevronDown className="size-3.5 text-muted-foreground max-[480px]:hidden" />
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Network"
        className="max-sm:p-4"
        description="Changing the draft network clears the current form and results. Your wallet network stays unchanged."
      >
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          {(["mainnet", "testnet"] as const).map((kind) => (
            <div key={kind} className="grid min-w-0 content-start gap-1.5">
              <span
                className={
                  kind === "mainnet"
                    ? "text-xs font-medium text-amber-200"
                    : "text-xs font-medium text-muted-foreground"
                }
              >
                {kind === "mainnet" ? "Mainnets · Real assets" : "Testnets · Test assets"}
              </span>
              {families.map((family) => {
                const id = family[kind];
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={id === chainId}
                    aria-label={networks[id].name}
                    onClick={() => {
                      toggle(false);
                      if (id !== chainId) switchNetwork(id);
                    }}
                    className="flex items-center gap-2 rounded-xl border border-line bg-inset px-3 py-1.5 text-left hover:border-accent aria-pressed:border-primary aria-pressed:bg-primary/10 max-sm:px-2"
                  >
                    <span
                      aria-hidden="true"
                      className={"size-2 shrink-0 rounded-full max-[435px]:hidden " + family.color}
                    />
                    <span className="flex-1">
                      <span className="block font-medium max-sm:text-xs">{networks[id].name}</span>
                      <span className="block text-[11px] leading-4 text-muted-foreground">{id}</span>
                    </span>
                    {id === chainId && <Check className="size-4 shrink-0 text-accent" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {offline && (
          <div className="mt-4 grid gap-3 rounded-xl border border-amber-300/25 bg-amber-300/5 p-4 text-[13px] leading-relaxed">
            <p className="text-amber-200">
              {networks[chainId].name} uses real assets. Online actions may share addresses and calldata with
              this RPC.
            </p>
            <code className="break-all text-xs">{endpoint}</code>
            <label className="flex items-start gap-2">
              <input
                className="mt-1"
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Enable online tools for this session. Signing and broadcasting each require confirmation.
            </label>
            <Button
              disabled={!consent}
              onClick={() => {
                toggle(false);
                switchNetwork(chainId, true);
              }}
            >
              Go online on mainnet
            </Button>
          </div>
        )}
        {isProductionChain(chainId) && !offline && (
          <Button
            variant="outline"
            className="mt-4 w-full"
            onClick={() => {
              toggle(false);
              switchNetwork(chainId);
            }}
          >
            Return to offline mode
          </Button>
        )}
        <dl className="mt-5 grid gap-4">
          <Row label="Chain ID">{chainId}</Row>
          {status.result && (
            <>
              <Row label="Block">{status.result.blockNumber.toLocaleString("en-US")}</Row>
              <Row label="Gas price">{formatGwei(status.result.gasPrice)} Gwei</Row>
            </>
          )}
        </dl>
        {!offline && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <Button disabled={status.pending} onClick={() => status.run(rpc.getStatus)}>
              {status.pending ? "Checking…" : "Check network"}
            </Button>
            <Button asChild variant="link">
              <a href={chainRegistry[chainId].blockExplorers.default.url} target="_blank" rel="noreferrer">
                Explorer <ExternalLink />
              </a>
            </Button>
            <ErrorNote>{status.error}</ErrorNote>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Guide() {
  return (
    <Dialog>
      <DialogTrigger aria-label="Docs" className="nav-link">
        <span className="hidden sm:inline">Docs</span>
        <CircleHelp className="size-5 sm:hidden" />
      </DialogTrigger>
      <DialogContent
        title="Workbench guide"
        description="Prepare a draft locally. Never paste a private key or recovery phrase."
      >
        <div className="grid gap-4 leading-relaxed text-muted-foreground [&_strong]:font-medium [&_strong]:text-white">
          <p>
            <strong>Inspect</strong> reads an unsigned TxCanvas JSON or HEX file locally. Add a second file to
            compare the complete unsigned transaction. Check the network shown in the file. Matching bytes
            cannot establish that the transaction is safe.
          </p>
          <p>
            <strong>Import ABI</strong> accepts a JSON ABI array or an artifact containing one. Select the
            full function signature to distinguish overloads.
          </p>
          <p>
            <strong>Messages</strong> lets you review text and typed data or verify a signature offline.
            Signing a message can authorize spending. Check the full request before signing in your wallet.
          </p>
          <p>
            <strong>Network</strong> defaults to Ethereum Sepolia. Every mainnet starts offline. Open the
            network menu again to enable online actions. Switching networks or reloading resets your choice.
          </p>
          <p>
            <strong>Prepare signing file</strong> is available after reviewing a transfer or custom draft.
            Enter the intended account’s nonce, gas limit and EIP-1559 fee caps. Review and download unsigned
            JSON or HEX for an external signer. Neither file includes a sender address.
          </p>
          <p>
            <strong>Transfer</strong> prepares ETH or ERC-20 transfers. Enter a token contract and its
            decimals or look up its metadata online. Verify both before relying on the amount.
          </p>
          <p>
            <strong>Builder</strong> accepts a destination, an ETH value and raw calldata. Review the exact
            unsigned JSON and copy it for further inspection.
          </p>
          <p>
            <strong>Contract</strong> reads a view or pure function online. Write builds a local draft. Enter
            arguments as a JSON array in parameter order.
          </p>
          <p>
            <strong>Encoder and Decoder</strong> convert between function arguments and calldata locally.
            Quote large integers as decimal strings. A matching selector does not prove what a contract will
            do.
          </p>
          <p>
            <strong>Batch</strong> prepares distributions or collections. Export individual files or a whole
            batch.
            <strong> Assets</strong> supports NFT transfers, approvals, minting and burning.
          </p>
          <p>
            <strong>Swap</strong> compares direct and two-hop routes on supported mainnets. Check the path,
            spender, minimum output and expiry. <strong>Bridge</strong> prepares ETH and supported token
            transfers between Ethereum and 13 L2 networks. Direct ETH, USDC and USDT/USDT0 routes run
            via Stargate V2, Circle CCTP and LayerZero OFT. For a standard withdrawal, open Track &amp; claim
            on Ethereum and check the original L2 hash. Review each proof or claim in Builder.
          </p>
          <p>
            <strong>Bridge history</strong> checks receipts in this tab. For alerts after closing the site,
            save history on this device and enable background push for each transfer. Stop these independent
            checks in Bridge history before clearing site data.
          </p>
          <p>
            <strong>Issue token</strong> builds a fixed-supply ERC-20 deployment. Verify the factory, supply
            and initial holder. <strong>Multisig</strong> collects Safe owner approvals for a single call.
            Treat approved execution data as sensitive.
          </p>
          <p>
            <strong>Governance</strong> prepares Governor votes and proposals.
            <strong> Automation</strong> watches a condition while the tool stays open, or builds a
            TimelockController call. Execution requires a separate transaction.
          </p>
          <p>
            <strong>Simulate</strong> sends the draft to the selected RPC to estimate gas and inspect the raw
            result. Diagnostics can compare balances and allowances. Results may change with network state.
          </p>
          <p>
            <strong>Sign</strong> requests a signature from a compatible wallet after you review fees.
            <strong> Broadcast</strong> separately verifies and submits a signed transaction. Keep signed
            files private.
          </p>
          <DialogClose asChild>
            <Button>Back to workbench</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Header({
  entries,
  clear,
  chainId,
  switchNetwork,
}: { entries: Entry[]; clear: () => void } & ChainPicker) {
  const { offline } = useNetwork();
  return (
    <header className="border-b border-line/75 bg-[#0c0f15]">
      <div className="shell flex h-[72px] items-center justify-between gap-2 max-sm:h-[62px]">
        <a
          href="#workbench"
          className="flex items-center gap-2 text-[23px] font-semibold tracking-[-.055em] max-sm:text-lg"
        >
          <svg viewBox="0 0 40 36" fill="none" className="w-9 max-sm:w-7" aria-hidden="true">
            <path d="M2 4h26l-2 7h-9l-6 21H3l6-21H0Z" fill="#6385ff" />
            <path d="M18 14h8l12 18h-8Z" fill="#6385ff" />
            <path d="M32 14h8L23 32h-8Z" fill="#adc7ff" />
          </svg>
          TxCanvas
        </a>
        <nav
          aria-label="Main"
          className="flex h-full items-center gap-6 sm:ml-7 sm:mr-auto lg:ml-12 lg:gap-8 max-sm:gap-1"
        >
          <a
            href="#workbench"
            aria-current="page"
            className="hidden h-full items-center border-b-2 border-primary pt-0.5 font-medium md:flex"
          >
            Workbench
          </a>
          <Dialog>
            <DialogTrigger aria-label="History" className="nav-link">
              <span className="hidden sm:inline">History</span>
              <History className="size-5 sm:hidden" />
            </DialogTrigger>
            <DialogContent
              title="Session history"
              description="The last 10 reviewed drafts and tool results in this tab. This list does not track signatures or submissions."
            >
              {entries.length ? (
                <div className="grid min-w-0 gap-3">
                  {entries.map(({ title, time, output }, i) => (
                    <details
                      key={entries.length - i + time + title}
                      className="min-w-0 rounded-lg border border-line p-3"
                    >
                      <summary className="cursor-pointer">
                        {title}
                        <span className="float-right text-muted-foreground">{time}</span>
                      </summary>
                      <pre className="my-3 max-h-60 overflow-auto text-xs leading-relaxed break-all whitespace-pre-wrap">
                        {output}
                      </pre>
                      <CopyButton text={output} />
                    </details>
                  ))}
                  <Button variant="outline" onClick={clear}>
                    <X />
                    Clear history
                  </Button>
                </div>
              ) : (
                <p>No activity yet.</p>
              )}
            </DialogContent>
          </Dialog>
          <Guide />
        </nav>
        <div className="flex items-center gap-3 max-sm:gap-1.5">
          <a
            href="https://github.com/txcanvas/txcanvas.com"
            target="_blank"
            rel="noreferrer"
            aria-label="TxCanvas on GitHub"
            className="mr-2 hidden text-muted-foreground hover:text-white lg:block"
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
              <path d="M12 .7A11.6 11.6 0 0 0 8.3 23.3c.6.1.8-.3.8-.6v-2.2c-3.2.7-3.9-1.3-3.9-1.3-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.2-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0C17.2 5.1 18.2 5.4 18.2 5.4c.7 1.6.3 2.8.2 3.1.7.8 1.2 1.8 1.2 3.1 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v3.1c0 .3.2.7.8.6A11.6 11.6 0 0 0 12 .7Z" />
            </svg>
          </a>
          <Network chainId={chainId} switchNetwork={switchNetwork} />
          {!offline ? (
            <WalletButton />
          ) : (
            <span className="hidden items-center gap-2 text-[13px] text-amber-200 sm:flex">
              <span className="size-1.5 rounded-full bg-amber-300" />
              Offline
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
