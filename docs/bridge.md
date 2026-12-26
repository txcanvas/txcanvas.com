# Bridge

Choose **Bridge** on the source network to prepare a deposit or withdrawal. **Track & claim** runs on the Ethereum parent. Mainnet and Sepolia never mix. Preparing transfers works offline. Checking withdrawal status requires explicit online access.

[Bridge history](bridge-history.md) tracks deposits, withdrawals and direct transfers across the routes below.

## Direct transfers

Open **Bridge** on the source network. Direct routes do not require an Ethereum withdrawal or redeposit. The route depends on the selected asset.

| Asset | Mainnets | Delivery |
| --- | --- | --- |
| [Direct ETH](stargate.md) | Ethereum, OP Mainnet, Arbitrum One, Base, Linea, Unichain, Soneium | Send native ETH through a Stargate V2 pool. Include the messaging fee in the call value and reserve gas separately. |
| [Direct USDC](cctp.md) | OP Mainnet, Arbitrum One, Base, Unichain, World Chain, Ink, Linea, Morph, Codex, Edge, Ethereum | Approve the exact amount if needed, then burn native USDC. Save the hash. Switch to the destination for a separate mint with a Circle attestation. |
| [Direct USDT0](oft.md) | Ethereum, OP Mainnet, Arbitrum One, Ink, MegaETH, Morph | Ethereum uses USDT and an adapter with a separate exact approval. L2s use USDT0. Pay the messaging fee in ETH. |

For native USDC, choose **Receive on** the destination after a burn or open **Direct USDC → Track & receive** on that network. To work offline, paste the message and attestation. To query Circle and simulate the mint, enable online mode on the destination and approve the lookup separately. Check the recipient and amount before preparing a mint. The USDC burn and mint are distinct transactions. Standard Ethereum withdrawals below follow their own settlement process.

For **Direct ETH** and **Direct USDT0**, use **Track delivery** on the source network to check a LayerZero message. On the destination, open [**Verify & retry**](layerzero-delivery.md) for the selected asset. Enter both hashes to verify payment. An eligible retry uses the original message and recipient and requires a fresh simulation. Only destination gas is needed. Never repeat the source send to fix a destination failure. ETH amounts must be multiples of 0.000001 ETH. These routes exclude wrapped ETH, legacy bridged USDC, other USDT contracts and testnets. Linea supports direct native ETH and USDC. MegaETH supports direct USDT0. For test USDC, use one of the [eleven supported test networks](cctp.md#test-networks), including Linea Sepolia. MegaETH Testnet has no bridge preset.

## Track a withdrawal

1. Keep the **original L2 transaction hash**. On the L2, choose **Track on Ethereum Mainnet** or **Track on Ethereum Sepolia** to select its parent. Alternatively, select the correct Ethereum network and open **Bridge → Track & claim**. Switching clears the active form. For mainnet, enable online tools in the network menu first.
2. Select the withdrawal network and paste the original hash. Verify both RPC addresses and approve read-only checks. **Check status** reads the source receipt and destination settlement state. Optional one-minute refresh runs only on this screen until an actionable result, a terminal state, or an error. Editing the lookup cancels the current check.
3. For [OP, Base, Unichain, Zora, World Chain, Mode, Ink, Soneium, Shape, Metal L2, Settlus, Boba and Hemi](op-claims.md), wait for an eligible proposal. When ready, verify the generated proof and submit the L1 proof transaction separately. Check again using the same L2 hash after the proof matures. The final claim is a second L1 transaction. For [Arbitrum](arbitrum-claims.md), the Outbox verifies the proof during the claim itself.
4. Compare the amount, recipient, matched contracts, evidence and raw calldata with independent records. **Download L1 draft** saves the proposed call and source reference without signing fields. To sign, open the proof or claim in Builder. Simulate and review it, then use **Prepare signing file** for full EIP-1559 JSON or HEX. Signing and broadcasting each need their own confirmation. Each L1 action has zero native value and needs ETH for gas.
5. Check the original hash again after settlement. If a withdrawal is already claimed, inspect the recipient balance and transfer events. Do not retry based only on a missing balance. An RPC error, missing history or unavailable proof method can prevent verification even when a withdrawal is valid.

## Start a transfer

1. Select a destination when depositing. The L2 fixes the parent for withdrawals. Check contract addresses and verify that the destination account can receive the asset.
2. Choose ETH or a supported token and enter a positive amount. Review the recipient and raw calldata. Arbitrum token deposits also carry ETH to fund a retryable ticket. Open the proposed call in Builder to verify source-chain fees and prepare the transaction.
3. Retain the source transaction hash. Confirm delivery independently before retrying a deposit. Use the steps above for withdrawals.

## Standard ERC-20 routes

| Ethereum ↔ L2 mainnet | Supported L2 tokens |
| --- | --- |
| OP (108) | 0xBTC, 1INCH, AAVE, aCRV, ACX, AJNA, AMKT, ARPA, ATH, BAL, BANK, BICO, BOBA, BOSON, BRIGHT, BRZ, BTRST, bwAJNA, CANA, cbETH, COR, CRV, crvUSD, CRYO, CTRAVL, CTSI, D2D, DF, DHT, DIMO, DOLA, ENS, ePendle, EPOCH, EQB, FIS, FOAM, FOX, GIV, GRG, GROW, GTC, GYSR, HAIR, HAN, HAUS, IBEX, IPT, KNC, KRL, KROM, LDO, LINK, LITKEY, LPF, LRC, LUSD, MASK, MET, MTA, MUGLOO, OCEAN, OLAS, PENDLE, PEPE, PERP, POOL, PREMIA, RAI, RAZOR, rETH, RPL, SARCO, sDAI, SHU, Silo, SIPHER, SMT, SNT, SPC, SUKU, SUSHI, T, THALES, TKN, TRB, UBI, UDT, UMA, UNI, USDC.e, USDT, VITA, VSP, VUSD, WAD, WBTC, WCT, WLD, WOO, xKTON, xRING, XYO, YFI, ZRX, ZUN, zunETH, zunUSD |
| Base (188) | 0xBTC, 1INCH, AAVE, ABT, ADS, ADX, AJNA, ALI, ALT, AMKT, AMP, APU, ARIA20, ARPA, ATH, ATTN, AXGT, AZUR, BAL, BEPRO, BICO, BKN, BOBA, BOBO, BOSON, BRZ, BTRST, bwAJNA, CANA, cbETH, CIOTX, COMP, COR, CRV, crvUSD, CRYO, CTRAVL, CTSI, CTX, CXT, D2D, DAI, DF, DIMO, DOG, DOLA, DRIP, EPOCH, ETHIX, eUSD, EVERY, F, FACTR, FARM, FET, FLAY, FOAM, FORT, FORTH, FOX, FXN, fxUSD, GENOME, GFI, GGTK, GHST, GRG, GROW, GRT, GURU, GYFI, HAIR, HAN, HEU, HUNT, ICNT, IDRISS, iFARM, IOTX, IPOR, JAM, JRT, KIBSHI, KNC, KRL, KROM, LCX, LIF3, LITKEY, LOCG, LORDS, LQTY, LRC, LRDS, LSK, LUSD, MASK, MASQ, MBS, MCADE, MET, MLN, MNRY, Mog, MORPHO, MTA, MUGLOO, MVL, NCT, NFD, NOGS, NSTR, OGN, OL, OLAS, OVR, PAL, PENDLE, PEPE, PERP, POLS, POOL, PRE, PRO, PSTAKE, QUICK, RAC, RAZOR, REKT, rETH, rgUSD, RNBW, RPL, RSC, RSR, RSS3, SARCO, sDAI, SEAM, SHU, Silo, SIPHER, SKAI, SMT, SNT, SNX, SOFI, SOSO, SPC, SPOT, SQT, SUDO, SUSHI, SYND, TEL, TETU, THALES, TKN, TOWER, TOWNS, TRAC, TRB, UDT, UNI, UOMI, USD3, USDbC, USDT, VEE, VIDYA, VITA, VSP, VUSD, WAD, WALLET, WAMPL, wPOKT, xKTON, xRING, XYO, YFI, YGG, ZENT, ZKC, ZRX, ZUN, zunETH, zunUSD |
| Unichain (69) | 1INCH, AAVE, ABT, ACX, ALI, ALT, AMP, APU, ARPA, BAL, BOBA, BTRST, CANA, cbETH, COMP, CRV, CTSI, CTX, CXT, DAI, ENS, FARM, FIS, FORTH, FOX, GHST, GRG, GRT, GTC, IOTX, JAM, LCX, LDO, LINK, LQTY, LRC, LRDS, LUSD, MASK, MLN, Mog, NCT, OCEAN, OGN, PEPE, PERP, PRO, PSTAKE, RAI, rETH, RSR, SNT, SNX, SPX, SUKU, SUSHI, T, TRAC, TRB, UMA, UNI, USDT, WAMPL, WBTC, WOO, XYO, YFI, YGG, ZRX |
| Zora (1) | USDzC |
| World Chain (3) | MVP, WBTC, WLD |
| Mode (11) | AAVE, BAL, bwAJNA, DAI, LINK, sDAI, SMT, SNX, UNI, USDT, WBTC |
| Ink (1) | rETH |
| Soneium (5) | EL, QUICK, rETH, SUPER, TRALA |
| Metal L2 (3) | CTRAVL, MTL, MUGLOO |
| Hemi (13) | AAVE, bwAJNA, cbBTC, COMP, DAI, LINK, MET, rETH, SUSHI, tBTC, UNI, VSP, WBTC |
| [Arbitrum One](arbitrum-bridge.md) | WBTC, AAVE, LINK, UNI, CRV |

The [pair table](../packages/core/src/bridge-deployments.ts) includes 402 [Standard Bridge](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/StandardBridge.sol) pairs and five [Arbitrum gateway pairs](../packages/core/src/arb-bridge.ts). Each pair uses the same decimals on both sides. Canonical Sepolia routes are ETH only.

- OP, Base, Unichain, Mode, Ink, Soneium and Metal L2 use the [Superchain token list](https://github.com/ethereum-optimism/ethereum-optimism.github.io/blob/master/optimism.tokenlist.json) entries with the matching standard bridge addresses on both sides.
- The [Hemi list](https://github.com/hemilabs/token-list/blob/master/src/hemi.tokenlist.json) supplies the Ethereum mapping in `extensions.bridgeInfo["1"]`. Hemi cbBTC here is `0x1596bE338B999E2376675C908168A7548C8B0525`. Its separately listed OFT representation is incompatible with this bridge.
- World Chain MVP comes from the same Superchain token list. World Chain [WBTC](https://sourcify.dev/server/v2/contract/480/0x03c7054bcb39f7b2e5b2c7acb37583e32d70cfa3?fields=all) and [WLD](https://sourcify.dev/server/v2/contract/480/0x2cFc85d8E48F8EAB294be644d9E25C3030863003?fields=all) use the L1 token, L2 Standard Bridge and decimals embedded in the verified runtime.
- USDT on OP Mainnet, Base and Unichain uses the standard Ethereum token bridge. Verify the L2 contract separately from USDT0 on LayerZero. OP WLD has a different address from World Chain WLD.
- Ethereum USDC pairs with legacy USDC.e on OP, USDbC on Base and [USDzC on Zora](https://github.com/Uniswap/smart-order-router/blob/main/src/providers/token-provider.ts). Verify the [Zora token](https://sourcify.dev/server/v2/contract/7777777/0xCccCCccc7021b32EBb4e8C08314bD62F7c653EC4?fields=all) mapping and pause state before use. For native USDC use the separate [CCTP flow](cctp.md).

Offline previews use a fixed list. To compare with current contract state, enable the source mainnet, review both endpoints, opt into read-only checks and choose **Verify token pair**. Check the Ethereum and L2 token addresses and decimals. A failed check blocks the current pair until a successful recheck or a route change. Results can go stale and do not verify escrow balances or future settlement.

### OP Stack tokens

The call is `bridgeERC20To(localToken,remoteToken,recipient,amount,minGasLimit,extraData)` with an empty extra-data field. A deposit transfers tokens into escrow. Check the L1 allowance in **Assets** and revoke a previous allowance before replacing it. If needed, prepare the exact approval separately, then return to Bridge after confirmation. A withdrawal burns the bridge-minted L2 representation and releases the L1 token on finalization. It needs no separate L2 approval. Never assume matching tickers imply matching contracts.

## Paired networks and L1 contracts

| Ethereum parent | L2 | L1 deposit target | Deployment reference |
| --- | --- | --- | --- |
| Mainnet · 1 | OP Mainnet · 10 | `0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1` | [OP registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/op.toml) |
| Sepolia · 11155111 | OP Sepolia · 11155420 | `0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1` | [OP Sepolia registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/sepolia/op.toml) |
| Mainnet · 1 | Base · 8453 | `0x3154Cf16ccdb4C6d922629664174b904d80F2C35` | [Base contracts](https://docs.base.org/specifications/reference/base-contracts) |
| Sepolia · 11155111 | Base Sepolia · 84532 | `0xfd0Bf71F60660E2f608ed56e1659C450eB113120` | [Base contracts](https://docs.base.org/specifications/reference/base-contracts) |
| Mainnet · 1 | Arbitrum One · 42161 | `0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f` | [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) |
| Sepolia · 11155111 | Arbitrum Sepolia · 421614 | `0xaAe29B0366299461418F5324a79Afc425BE5ae21` | [Arbitrum SDK](https://github.com/OffchainLabs/arbitrum-sdk/blob/main/packages/sdk/src/lib/dataEntities/networks.ts) |
| Mainnet · 1 | Unichain · 130 | `0x81014F44b0a345033bB2b3B21C7a1A308B35fEeA` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Unichain Sepolia · 1301 | `0xea58fcA6849d79EAd1f26608855c2D6407d54Ce2` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Zora · 7777777 | `0x3e2Ea9B92B7E48A52296fD261dc26fd995284631` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Zora Sepolia · 999999999 | `0x5376f1D543dcbB5BD416c56C189e4cB7399fCcCB` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | World Chain · 480 | `0x470458C91978D2d929704489Ad730DC3E3001113` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Mode Mainnet · 34443 | `0x735aDBbE72226BD52e818E7181953f42E3b0FF21` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | World Chain Sepolia · 4801 | `0xd7DF54b3989855eb66497301a4aAEc33Dbb3F8DE` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Mode Sepolia · 919 | `0xbC5C679879B2965296756CD959C3C739769995E2` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Ink · 57073 | `0x88FF1e5b602916615391F55854588EFcBB7663f0` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Ink Sepolia · 763373 | `0x33f60714BbD74d62b66D79213C348614DE51901C` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Soneium · 1868 | `0xeb9bf100225c214Efc3E7C651ebbaDcF85177607` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Soneium Minato · 1946 | `0x5f5a404A5edabcDD80DB05E8e54A78c9EBF000C2` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Metal L2 · 1750 | `0x6d0f65D59b55B0FEC5d2d15365154DcADC140BF3` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Boba Network · 288 | `0xdc1664458d2f0B6090bEa60A8793A4E66c2F1c00` | [Boba deployment](https://github.com/bobanetwork/boba/blob/dcd47741032267f043d699f29f64e9ee390e68f6/overlays/contracts-bedrock/deployments/boba-mainnet/1.json) |
| Sepolia · 11155111 | Boba Sepolia · 28882 | `0x244d7b81EE3949788Da5F1178D911e83bA24E157` | [Boba Sepolia deployment](https://github.com/bobanetwork/boba/blob/dcd47741032267f043d699f29f64e9ee390e68f6/overlays/contracts-bedrock/deployments/boba-sepolia/11155111.json) |
| Mainnet · 1 | Hemi · 43111 | `0x5eaa10F99e7e6D177eF9F74E519E319aa49f191e` | [Hemi registry](https://github.com/hemilabs/hemi-viem/blob/738d820d60de47c632217965cb51b745e13d1ca8/src/chains/hemi.ts) |
| Sepolia · 11155111 | Hemi Sepolia · 743111 | `0xc94b1BEe63A3e101FE5F71C80F912b4F4b055925` | [Hemi Sepolia registry](https://github.com/hemilabs/hemi-viem/blob/738d820d60de47c632217965cb51b745e13d1ca8/src/chains/hemi-sepolia.ts) |
| Mainnet · 1 | Settlus · 5371 | `0xFD4918e51d1e5aa2195C42654CF769b152C9d9C0` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Mainnet · 1 | Shape · 360 | `0x62Edd5f4930Ea92dCa3fB81689bDD9b9d076b57B` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Metal L2 Testnet · 1740 | `0x21530aAdF4DCFb9c477171400E40d4ef615868BE` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Settlus Sepolia · 5373 | `0x1Fe9c3b11Ed334fC049aE9a92Ec290aA69C39267` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |
| Sepolia · 11155111 | Shape Sepolia · 11011 | `0x341ab1DAFdfB73b3D6D075ef10b29e3cACB2A653` | [Superchain registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/extra/addresses/addresses.json) |

## OP Stack native ETH

For Boba, these are ETH-only routes through the [Standard Token Bridge](https://docs.boba.network/basics/bridging/index). Boba's separate Light Bridge and L1-to-L1 routes use different contracts. Keep the original transaction hash for withdrawal proof and claim checks.

Both directions use the payable [Standard Bridge](https://github.com/ethereum-optimism/optimism/blob/develop/packages/contracts-bedrock/src/universal/StandardBridge.sol) method `bridgeETHTo(address,uint32,bytes)`. A deposit calls the L1 proxy above. A withdrawal calls the [L2 Standard Bridge](https://specs.optimism.io/protocol/predeploys.html#l2standardbridge) at `0x4200000000000000000000000000000000000010` on the selected OP Stack network. The review shows the destination recipient, minimum relay gas and empty extra data.

The interface defaults to 200,000 gas and accepts 100,000–1,000,000 for message execution on the **destination**. Set source transaction gas separately. Check the recipient's ability to accept ETH. Finalization can fail if the recipient reverts, requires more gas, or is the receiving bridge or messenger. TxCanvas blocks known system recipients including the [OP messengers](https://github.com/ethereum-optimism/optimism/blob/v1.7.0/packages/sdk/src/utils/chain-constants.ts#L27-L31) and [Base messengers](https://docs.base.org/specifications/reference/base-contracts). This check cannot determine account ownership or contract behavior.

For a withdrawal, retain the L2 receipt, prove the withdrawal on Ethereum, wait for the applicable finalization and proof maturity requirements and finalize on Ethereum. Budget gas for those later L1 transactions. Check the [OP withdrawal process](https://docs.optimism.io/op-stack/bridging/withdrawal-flow) or [Base withdrawal rules](https://docs.base.org/base-chain/network-information/ecosystem-bridges). Timings vary by network and proof status.

## Arbitrum native ETH

A deposit calls the parent chain's **Delayed Inbox** with `depositEth()`. The [Inbox implementation](https://github.com/OffchainLabs/nitro-contracts/blob/main/src/bridge/Inbox.sol#L192-L205) determines the L2 recipient from the caller. The call has no recipient or minimum gas argument. TxCanvas requires confirmation that the deposit will be a direct call from an externally owned account without code or delegation, controlled on both chains. Verify the actual signer again in Builder. The draft cannot pin or verify the eventual sender.

**Do not route this deposit through a Safe, forwarder, account with delegated code or another contract.** The Inbox can credit the caller's [aliased L2 address](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l1-to-l2-messaging), which you may be unable to control. Changing the sender can change the recipient.

A withdrawal calls [ArbSys](https://docs.arbitrum.io/arbitrum-essentials/precompiles) at `0x0000000000000000000000000000000000000064` using `withdrawEth(address)` with the L1 recipient. Wait for the assertion containing the withdrawal to be confirmed after the challenge period. Then [execute the message with its proof](https://docs.arbitrum.io/how-arbitrum-works/deep-dives/l2-to-l1-messaging) through the matching L1 Outbox. Verify the [network-specific contracts](https://docs.arbitrum.io/arbitrum-essentials/reference/contract-addresses) and budget for L1 execution.

## Scope and verification

**Track & claim** covers standard withdrawals and direct Arbitrum ETH or supported standard gateway withdrawals initiated with supported call formats. Use [Bridge history](bridge-history.md) for canonical deposit tracking. Arbitrary cross-chain messages, automatic relaying, automatic retries and other direct L2 assets are outside this tool. Synthetic tests check call encoding, protective checks and provider responses. They cannot prove availability, timing or settlement of any live transfer.
