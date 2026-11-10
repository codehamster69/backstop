// Idempotent devnet setup, run by deploy-devnet.sh right after the program is deployed/upgraded:
// funds the keeper and trader wallets, calls `initialize` and `init_vault` if not done yet, points
// `fee_destination` at the vault USDC account, and writes deploy/devnet.json.
//
// `initialize` needs an existing USDC token account as fee_destination, and the vault account only
// exists after `init_vault`, which needs Config. So: initialize with the deployer's USDC ATA, then
// init_vault, then set_config(fee_destination = vault USDC).
import { BackstopClient, BACKSTOP_PROGRAM_ID, configPda, decodeConfig, marketAuthorityPda } from "@backstop/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import {
  DEPLOY_DIR, DEVNET_MUSDC, RPC_URL, connection, ensureSol, loadKeypair, walletFor,
} from "./lib/common.js";

const GRACE_SECS = Number(process.env.GRACE_SECS ?? 120); // short on devnet so a NO run resolves quickly

const deployer = loadKeypair("deployer-devnet");
const keeper = loadKeypair("keeper-devnet");
const trader = loadKeypair("trader-devnet");
const client = new BackstopClient(connection, walletFor(deployer), { cluster: "devnet" });
const pda = (seed: string) => PublicKey.findProgramAddressSync([Buffer.from(seed)], BACKSTOP_PROGRAM_ID)[0];
const PROGRAM_DATA = PublicKey.findProgramAddressSync(
  [BACKSTOP_PROGRAM_ID.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];
const m = client.program.methods as any;

async function send(label: string, ixs: any[]) {
  const sig = await client.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...ixs]);
  console.log(`${label}: ${sig}`);
  return sig;
}

async function main() {
  console.log(`deployer ${deployer.publicKey.toBase58()} balance ${(await connection.getBalance(deployer.publicKey)) / 1e9} SOL`);
  await ensureSol(deployer, keeper.publicKey, Number(process.env.KEEPER_SOL ?? 3) * 1e9);
  await ensureSol(deployer, trader.publicKey, 0.5e9);

  const deployerUsdc = getAssociatedTokenAddressSync(DEVNET_MUSDC, deployer.publicKey);
  const sigs: Record<string, string> = {};
  const hasConfig = !!(await connection.getAccountInfo(configPda()));

  if (!hasConfig) {
    // Whoever calls initialize first becomes admin, so do it before anything else.
    await send("create deployer mUSDC ATA", [
      createAssociatedTokenAccountIdempotentInstruction(deployer.publicKey, deployerUsdc, deployer.publicKey, DEVNET_MUSDC),
    ]);
    const ix = await m
      .initialize(keeper.publicKey, deployerUsdc, new (await import("@anchor-lang/core")).BN(GRACE_SECS))
      .accountsPartial({
        admin: deployer.publicKey,
        collateralMint: DEVNET_MUSDC,
        feeDestination: deployerUsdc,
        programData: PROGRAM_DATA, // initialize must be signed by the upgrade authority (the deployer)
      })
      .instruction();
    sigs.initialize = await send("initialize", [ix]);
  } else console.log("Config exists, skipping initialize");

  const vaultInfo = await connection.getAccountInfo(pda("vault"));
  if (!vaultInfo) {
    const ix = await m
      .initVault()
      .accountsPartial({ admin: deployer.publicKey, config: configPda(), collateralMint: DEVNET_MUSDC })
      .instruction();
    sigs.initVault = await send("init_vault", [ix]);
  } else console.log("Vault exists, skipping init_vault");

  const vaultAuthority = pda("vault_authority");
  const vaultUsdc = getAssociatedTokenAddressSync(DEVNET_MUSDC, vaultAuthority, true);
  const cfg = decodeConfig((await connection.getAccountInfo(configPda()))!.data);
  if (!cfg.feeDestination.equals(vaultUsdc) || !cfg.keeper.equals(keeper.publicKey) || cfg.graceSecs !== GRACE_SECS) {
    const BN = (await import("@anchor-lang/core")).BN;
    const ix = await m
      .setConfig(keeper.publicKey, vaultUsdc, new BN(GRACE_SECS))
      .accountsPartial({ admin: deployer.publicKey, config: configPda(), feeDestination: vaultUsdc })
      .instruction();
    sigs.setConfig = await send("set_config (fee_destination = vault USDC)", [ix]);
  }

  const prevSigs = fs.existsSync(`${DEPLOY_DIR}/devnet.json`) ? JSON.parse(fs.readFileSync(`${DEPLOY_DIR}/devnet.json`, "utf8")).initSignatures ?? {} : {};
  const final = decodeConfig((await connection.getAccountInfo(configPda()))!.data);
  const programData = PublicKey.findProgramAddressSync(
    [BACKSTOP_PROGRAM_ID.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];
  const out = {
    cluster: "devnet",
    rpc: RPC_URL,
    programId: BACKSTOP_PROGRAM_ID.toBase58(),
    programData: programData.toBase58(),
    deploySignature: process.env.DEPLOY_SIGNATURE ?? null,
    deployedAt: new Date().toISOString(),
    config: configPda().toBase58(),
    admin: final.admin.toBase58(),
    keeper: final.keeper.toBase58(),
    collateralMint: final.collateralMint.toBase58(),
    feeDestination: final.feeDestination.toBase58(),
    graceSecs: final.graceSecs,
    marketAuthority: marketAuthorityPda().toBase58(),
    vault: pda("vault").toBase58(),
    vaultAuthority: vaultAuthority.toBase58(),
    shareMint: pda("share_mint").toBase58(),
    vaultUsdc: vaultUsdc.toBase58(),
    traderWallet: trader.publicKey.toBase58(),
    initSignatures: { ...prevSigs, ...sigs },
  };
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  fs.writeFileSync(`${DEPLOY_DIR}/devnet.json`, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${DEPLOY_DIR}/devnet.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
