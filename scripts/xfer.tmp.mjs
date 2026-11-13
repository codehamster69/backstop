import {Connection,Keypair,PublicKey,SystemProgram,Transaction,sendAndConfirmTransaction} from "@solana/web3.js";
import fs from "fs";
const c=new Connection(process.env.R,"confirmed");
const kp=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync("/mnt/project-files/backstop/keys/deployer-devnet.json"))));
const to=new PublicKey("DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE");
const sig=await sendAndConfirmTransaction(c,new Transaction().add(SystemProgram.transfer({fromPubkey:kp.publicKey,toPubkey:to,lamports:2e9})),[kp]);
console.log(sig, (await c.getBalance(kp.publicKey))/1e9,(await c.getBalance(to))/1e9);
