// Tops up the trial faucet treasury (keys/faucet-devnet.json) on devnet.
//   pnpm --filter @backstop/scripts exec tsx fund-faucet-devnet.ts [sol=1.5] [usdc=500] [fromSol=deployer-devnet] [fromUsdc=trader-devnet]
// Moves SOL and mock USDC from existing devnet keys. Run with the public devnet RPC.
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { SystemProgram, Transaction } from "@solana/web3.js";
import { DEVNET_MUSDC, connection, loadKeypair } from "./lib/common.js";

const sol = Number(process.argv[2] ?? 1.5);
const usdc = Number(process.argv[3] ?? 500);
const solFrom = loadKeypair(process.argv[4] ?? "deployer-devnet");
const usdcFrom = loadKeypair(process.argv[5] ?? "trader-devnet");
const treasury = loadKeypair("faucet-devnet");
console.log("treasury", treasury.publicKey.toBase58());

async function send(tx: Transaction, signers: Parameters<Transaction["sign"]>) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  tx.feePayer = signers[0]!.publicKey;
  tx.recentBlockhash = blockhash;
  tx.sign(...signers);
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
  return sig;
}

if (sol > 0) {
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: solFrom.publicKey, toPubkey: treasury.publicKey, lamports: Math.round(sol * 1e9) }));
  console.log("sol", await send(tx, [solFrom]));
}
if (usdc > 0) {
  const to = getAssociatedTokenAddressSync(DEVNET_MUSDC, treasury.publicKey);
  const from = getAssociatedTokenAddressSync(DEVNET_MUSDC, usdcFrom.publicKey);
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(usdcFrom.publicKey, to, treasury.publicKey, DEVNET_MUSDC),
    createTransferCheckedInstruction(from, DEVNET_MUSDC, to, usdcFrom.publicKey, Math.round(usdc * 1e6), 6),
  );
  console.log("usdc", await send(tx, [usdcFrom]));
}
