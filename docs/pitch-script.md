# Pitch video script (3 minutes maximum)

Voice lines are the quoted paragraphs that start with `>`. They total about 335 words, about 2 minutes 15 seconds at 150 words per minute, with the sting and end card filling the rest. The scene marked **LATER PASS** depends on UP09 (devnet traction); until it is real, record the line as written. Never say anything the live product does not do.

Say "cover", "cover line" and "premium", never "YES token" or "barrier" (system names are for the walkthrough). Say "devnet" and "test money" out loud while on devnet. Shot-by-shot URLs and clicks: [video-kit/shot-list.md](video-kit/shot-list.md).

## 1. The number (0:00 to 0:15)

Picture: sting, then the landing page opening number.

> A twenty-times SOL long was wicked to liquidation on twenty-eight of the last hundred and eighty days. On thirteen of them, the price was back above the line within the hour. That is a lot of money lost to a few minutes.

## 2. The wick (0:15 to 0:35)

Picture: `hero-loop.webm`, or the live 3D hero: the price falls, strikes the brass bar, the payout counts up.

> Nobody sells protection against that wick. Backstop does. Pay a premium. If the price touches your cover line before expiry, your cover pays.

## 3. Cover in two clicks (0:35 to 1:05)

Picture: live app, a real Jupiter Perps wallet, the position appears, drag the slider, Protect position, cover slip prints.

> Paste a wallet. Backstop reads its Jupiter Perps positions, finds the market whose cover line sits at the liquidation price, and quotes it in one sentence. I pick how much to cover, press Protect, approve in my wallet, and the slip prints.

## 4. The touch, and the money lands (1:05 to 1:45)

Picture: the Portfolio page, a short test market just beyond spot touching, the status turning to Paid, then the wallet balance, then the explorer transaction.

> Now the price touches. I do nothing. A keeper posts the verified Pyth price, our program latches the touch, and the vault pays me one dollar per cover, straight into my wallet, before the market has even expired. That works because the touch cannot be undone, and only our program can resolve the market. Wicked out, paid out.

## 5. The proof (1:45 to 2:05)

Picture: the landing proof panel, then `/status`.

> Everything is checkable. The landing page shows live depth, live quotes at fixed sizes, and every settled market with its transaction link. The keeper has a public status page.

## 6. Underwriters (2:05 to 2:25)

Picture: Underwrite page.

> Someone takes the other side. Underwriters deposit USDC into a vault. A third stays liquid to pay touches, no market gets more than a fifth, and the creator half of every swap fee comes back to the vault. Underwriters can lose money, so the vault is small on purpose.

## 7. Where it runs today (2:25 to 2:40)

Picture: `pnpm --filter @backstop/scripts stats` output.

> Today this runs on devnet with test money, on purpose. Mainnet is the step after the hackathon. There are no outside users yet, and we say so. **LATER PASS** (UP09): if there are outside devnet wallets by recording day, replace the last sentence with their count.

## 8. The ask and close (2:40 to 3:00)

Picture: end card.

> We built on pm-AMM because a touch cover needs a market that always quotes and settles from an oracle with no admin. We would ask pm-AMM for one thing: early resolution. Backstop. The line pays.
