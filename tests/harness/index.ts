import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TestSvm } from "./svm";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createInitializeMint2Instruction,
  getMinimumBalanceForRentExemptMint,
} from "@solana/spl-token";

const HERE = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = join(HERE, "..", "fixtures");

export const PM_AMM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const TOKEN_METADATA_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const PYTH_RECEIVER_ID = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

/** Start of the simulated clock, unix seconds. */
export const START_TS = 1_800_000_000n;

export { TestSvm } from "./svm";

/** A LiteSVM with pm-AMM, Metaplex Token Metadata and the Pyth receiver loaded. */
export function createSvm(): TestSvm {
  const svm = new TestSvm();
  svm.addProgramFromFile(PM_AMM_ID, join(FIXTURES, "programs", "pm_amm.so"));
  svm.addProgramFromFile(TOKEN_METADATA_ID, join(FIXTURES, "programs", "mpl_token_metadata.so"));
  svm.addProgramFromFile(PYTH_RECEIVER_ID, join(FIXTURES, "programs", "pyth_receiver.so"));
  const clock = svm.getClock();
  clock.unixTimestamp = START_TS;
  svm.setClock(clock);
  return svm;
}

export function fundedKeypair(svm: TestSvm, lamports = 100_000_000_000n): Keypair {
  const kp = Keypair.generate();
  svm.airdrop(kp.publicKey, lamports);
  return kp;
}

/** Sends a transaction and throws with program logs if it fails. */
export function send(svm: TestSvm, ixs: TransactionInstruction[], payer: Keypair, extraSigners: Keypair[] = []) {
  const tx = new Transaction();
  tx.recentBlockhash = svm.latestBlockhash();
  tx.feePayer = payer.publicKey;
  tx.add(...ixs);
  tx.sign(payer, ...extraSigners);
  const res = svm.sendTransaction(tx);
  if ("err" in res) {
    const msg = `transaction failed: ${String(res.err())}\n${res.meta().logs().join("\n")}`;
    svm.expireBlockhash();
    throw new Error(msg);
  }
  svm.expireBlockhash();
  return res;
}

/** Creates a 6-decimal mock USDC mint. */
export function createMockUsdc(svm: TestSvm, payer: Keypair): PublicKey {
  const mint = Keypair.generate();
  const rent = svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE));
  send(
    svm,
    [
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint.publicKey,
        lamports: Number(rent),
        space: MINT_SIZE,
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(mint.publicKey, 6, payer.publicKey, null),
    ],
    payer,
    [mint],
  );
  return mint.publicKey;
}

// ---- pm-AMM helpers -------------------------------------------------------

const u64le = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
const i64le = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(n);
  return b;
};
const str = (s: string) => {
  const body = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length);
  return Buffer.concat([len, body]);
};

export function pmMarketPda(marketId: bigint): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("market"), u64le(marketId)], PM_AMM_ID)[0];
}

export function pmMarketAccounts(marketId: bigint) {
  const market = pmMarketPda(marketId);
  const pda = (seed: string) => PublicKey.findProgramAddressSync([Buffer.from(seed), market.toBuffer()], PM_AMM_ID)[0];
  const yesMint = pda("yes_mint");
  const noMint = pda("no_mint");
  const vault = pda("vault");
  const metadata = (mint: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_ID.toBuffer(), mint.toBuffer()],
      TOKEN_METADATA_ID,
    )[0];
  return { market, yesMint, noMint, vault, yesMetadata: metadata(yesMint), noMetadata: metadata(noMint) };
}

// Discriminator comes from the vendored IDL (idl/pm_amm.json).
const IDL = JSON.parse(readFileSync(join(FIXTURES, "idl", "pm_amm.json"), "utf8"));
const disc = (name: string): Buffer => {
  const ix = IDL.instructions.find((i: { name: string }) => i.name === name);
  if (!ix) throw new Error(`pm-AMM instruction ${name} not in IDL`);
  return Buffer.from(ix.discriminator);
};

/** pm-AMM `initialize_market` signed directly by `authority`. */
export function initializeMarketIx(p: {
  authority: PublicKey;
  collateralMint: PublicKey;
  marketId: bigint;
  endTs: bigint;
  name: string;
  initialPriceBps: number;
}): TransactionInstruction {
  const a = pmMarketAccounts(p.marketId);
  const bps = Buffer.alloc(2);
  bps.writeUInt16LE(p.initialPriceBps);
  const data = Buffer.concat([disc("initialize_market"), u64le(p.marketId), i64le(p.endTs), str(p.name), bps]);
  const keys = [
    { pubkey: p.authority, isSigner: true, isWritable: true },
    { pubkey: a.market, isSigner: false, isWritable: true },
    { pubkey: p.collateralMint, isSigner: false, isWritable: false },
    { pubkey: a.yesMint, isSigner: false, isWritable: true },
    { pubkey: a.noMint, isSigner: false, isWritable: true },
    { pubkey: a.vault, isSigner: false, isWritable: true },
    { pubkey: a.yesMetadata, isSigner: false, isWritable: true },
    { pubkey: a.noMetadata, isSigner: false, isWritable: true },
    { pubkey: TOKEN_METADATA_ID, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
  ];
  return new TransactionInstruction({ programId: PM_AMM_ID, keys, data });
}
