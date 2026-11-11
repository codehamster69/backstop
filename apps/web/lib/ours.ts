// Wallets the project itself runs (public addresses): the deploy wallet, the keeper and the test trader on devnet.
// Everything else counts as outside usage. Add more through OURS_WALLETS (comma separated) on the server.
export const OUR_WALLETS_DEVNET = [
  "EXFuUdWadRvT777xukKf3iiLuAG128owdti7qVD26NEH", // admin / deployer
  "DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE", // keeper
  "6YXxFLc8axoKyoC81rBBAYsCEAiKWaPU6hjgSZ5NXjC9", // test trader
  "AQyooiXua88P6PH1VhLm1FVfpzgUTBTFS3RZmSER8yZj", // trial faucet treasury (wallets it funds are outside users)
];

export function ourWallets(extra = process.env.OURS_WALLETS ?? ""): Set<string> {
  return new Set([...OUR_WALLETS_DEVNET, ...extra.split(",").map((s) => s.trim()).filter(Boolean)]);
}
