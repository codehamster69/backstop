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

## 3b. This week's work (1:05 to 1:35, **NOT YET BUILT**: record only what has merged)

Picture: a cover link from a post opened in a wallet (HW03), the Keep me covered page (HW04), a Telegram alert arriving (HW05).

> This week we added three things. A cover link: tap a shared post and the cover is in your wallet. Keep me covered: approve once and the program renews your cover every day within a budget you set. And an alert in Telegram when the price nears your line, touches, and pays.

## 4. The touch, and the money lands (1:05 to 1:45)

Picture: the Portfolio page, a short test market just beyond spot touching, the status turning to Paid, then the wallet balance, then the explorer transaction.

> Now the price touches. I do nothing. A keeper posts the verified Pyth price, our program latches the touch, and the vault pays me one dollar per cover, straight into my wallet, before the market has even expired. That works because the touch cannot be undone, and only our program can resolve the market. Wicked out, paid out.

## 5. The proof (1:45 to 2:05)

Picture: the landing proof panel, then `/status`.

> Everything is checkable. The landing page shows live depth, live quotes at fixed sizes, and every settled market with its transaction link. The keeper has a public status page.

## 6. Underwriters (2:05 to 2:25)

Picture: Underwrite page.

> Someone takes the other side. Underwriters deposit USDC into a vault. A third stays liquid to pay touches, no market gets more than a fifth, and the creator half of every swap fee comes back to the vault. Underwriters can lose money, so the vault is small on purpose.

## 7. Where it runs today, and what came first (2:25 to 2:40)

Picture: `pnpm --filter @backstop/scripts stats` output.

> The base protocol came first, in November. What you saw this week is what we added during the hackathon. It all runs on devnet with test money, on purpose. We report outside users separately and only count confirmed ones. **FINAL PASS** (HW06, Dec 7): add the window's confirmed outside-wallet count if there is one. Total spoken length must stay under 3:00; cut section 6 first if needed.

## 8. The ask and close (2:40 to 3:00)

Picture: end card.

> We built on pm-AMM because a touch cover needs a market that always quotes and settles from an oracle with no admin. We would ask pm-AMM for one thing: early resolution. Backstop. The line pays.
