// Raw program calls for the UP01 payout path, used by the devnet e2e until the SDK wraps them
// (UP03). Everything goes through the generated IDL via `client.program`.
import type { BackstopClient } from "@backstop/sdk";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import anchor from "@anchor-lang/core";
const { BN } = anchor as any;

export const PM_AMM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const pda = (client: BackstopClient, ...seeds: (Buffer | Uint8Array)[]) =>
  PublicKey.findProgramAddressSync(seeds, client.programId)[0];
export const payoutAuthority = (c: BackstopClient) => pda(c, Buffer.from("payout_authority"));
export const riskPda = (c: BackstopClient) => pda(c, Buffer.from("risk"));
export const payoutLedger = (c: BackstopClient, pmMarket: PublicKey) => pda(c, Buffer.from("payout"), pmMarket.toBuffer());

async function send(client: BackstopClient, ixs: any[]): Promise<string> {
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...ixs);
  const provider: any = (client.program as any).provider;
  return provider.sendAndConfirm(tx, [], { commitment: "confirmed" });
}

/** Posts a Hermes update with full verification and leaves the account open; returns its address. */
export async function postPriceUpdate(client: BackstopClient, base64: string, feedHex: string): Promise<{ account: PublicKey; sigs: string[] }> {
  const { PythSolanaReceiver } = await import("@pythnetwork/pyth-solana-receiver");
  const receiver = new PythSolanaReceiver({ connection: client.connection, wallet: client.wallet as never });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: false });
  await builder.addPostPriceUpdates([base64]);
  const account = builder.getPriceUpdateAccount(`0x${feedHex}`);
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  const sigs = await receiver.provider.sendAll(txs, { skipPreflight: false });
  return { account, sigs };
}

export async function setRiskParams(admin: BackstopClient, p: { reserveBps: number; maxAllocationBps: number; depositCapUsd: number; payoutFeeBps: number }) {
  const ix = await (admin.program.methods as any)
    .setRiskParams(p.reserveBps, p.maxAllocationBps, new BN(Math.round(p.depositCapUsd * 1e6)), p.payoutFeeBps)
    .accountsPartial({ admin: admin.wallet.publicKey, risk: riskPda(admin) })
    .instruction();
  return send(admin, [ix]);
}

export async function fetchRisk(c: BackstopClient): Promise<any | null> {
  return (c.program.account as any).riskState.fetchNullable(riskPda(c));
}

/** `payout` with `caller` = the client's wallet; `holder` signs only if it is the caller. */
export async function payout(caller: BackstopClient, p: { holder: PublicKey; pmMarket: PublicKey; yesMint: PublicKey; usdcMint: PublicKey; vaultUsdc: PublicKey; rawAmount: bigint }) {
  const pa = payoutAuthority(caller);
  const ix = await (caller.program.methods as any)
    .payout(new BN(p.rawAmount.toString()))
    .accountsPartial({
      caller: caller.wallet.publicKey,
      holder: p.holder,
      holderYes: getAssociatedTokenAddressSync(p.yesMint, p.holder, true),
      holderUsdc: getAssociatedTokenAddressSync(p.usdcMint, p.holder, true),
      vaultUsdc: p.vaultUsdc,
      touchMarket: caller.touchMarketAddress(p.pmMarket),
      pmMarket: p.pmMarket,
      yesMint: p.yesMint,
      collateralMint: p.usdcMint,
      payoutAuthority: pa,
      payoutYes: getAssociatedTokenAddressSync(p.yesMint, pa, true),
      payoutLedger: payoutLedger(caller, p.pmMarket),
      risk: riskPda(caller),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();
  return send(caller, [ix]);
}

export async function collectPayout(caller: BackstopClient, p: { pmMarket: PublicKey; yesMint: PublicKey; noMint: PublicKey; pmVault: PublicKey; usdcMint: PublicKey; vaultUsdc: PublicKey }) {
  const pa = payoutAuthority(caller);
  const ix = await (caller.program.methods as any)
    .collectPayout()
    .accountsPartial({
      caller: caller.wallet.publicKey,
      risk: riskPda(caller),
      vaultUsdc: p.vaultUsdc,
      payoutLedger: payoutLedger(caller, p.pmMarket),
      pmMarket: p.pmMarket,
      collateralMint: p.usdcMint,
      yesMint: p.yesMint,
      noMint: p.noMint,
      pmVault: p.pmVault,
      payoutAuthority: pa,
      payoutYes: getAssociatedTokenAddressSync(p.yesMint, pa, true),
      payoutNo: getAssociatedTokenAddressSync(p.noMint, pa, true),
      payoutUsdc: getAssociatedTokenAddressSync(p.usdcMint, pa, true),
      pmAmmProgram: PM_AMM_ID,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();
  return send(caller, [ix]);
}
