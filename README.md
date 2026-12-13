# 🐃 Herd: before you buy your next Solana token, check it's really a new bet

Herd tells you whether a Solana token **actually spreads your risk or just doubles a bet you already have**. It measures which ~225 Solana tokens really rise and fall together (using CoinGecko price history), and turns that into a risk report for any wallet plus a weekly report on how Solana tokens really group.

Entered in the **Analytics, Data & Media** track: the product is a read-and-share report (wallet risk report, labels-vs-herds chart, findings and weekly shifts), with a small decision aid on top. All price, market-cap, category and liquidity data is from the [CoinGecko API](https://www.coingecko.com/en/api).

> Live demo: [herd-orcin.vercel.app](https://herd-orcin.vercel.app/) · Demo video: _add link_

![Herd home](docs/01-hero-wallet-box.png)

## Who it's for
Someone who holds a few Solana tokens and is about to buy another. They think "AI + DePIN + memes" is diversified; Herd shows how many *independent* bets they really hold, whether the token they're eyeing adds anything, and which liquid tokens would genuinely spread the risk. It also gives researchers and creators a shareable, data-backed view of where sector labels hold up and where they don't.

## What it does
- **Paste a wallet** (or tap a sample, or build a pretend wallet from any tokens). Read-only: no wallet connection, no signatures, no transactions.
- **Wallet report**: a scorecard ("You hold N tokens across M labels, but it's really X bets") plus a plain-language breakdown of which holdings are effectively the same bet, grouped by herd with their share of value.
- **Would this token diversify me?** Type a token; Herd computes the change in independent bets if you add it (at your average holding size, or a $ amount you set) and says so in plain words, e.g. *"Adds 0.0 bets: it moves with VIRTUAL, GRASS and ATH, which you already hold."*
- **Suggestions**: the best token from each herd you don't hold, ranked by bets added, only if CoinGecko onchain pool liquidity is at least $250k. *Not financial advice: diversification analysis only.*
- **Everything shareable**: scorecard, token check and each finding export as PNG cards or X posts.
- **Proof underneath**: the labels-vs-herds flow chart (CoinGecko label → real herd), a force-directed herd map, auto-generated findings, and weekly herd shifts. A 30 / 90 / 180-day switch re-computes everything (tokens without enough history drop out of longer windows).

### Example outputs (13 Dec 2026, 90-day window)
- A pretend wallet of the 5 biggest "AI" tokens (RENDER, GRASS, VIRTUAL, ATH, ZETA): **5 tokens, 1 label, really 1.7 bets**. Adding PUMP (a "DeFi" token): **+0.0 bets, it moves with VIRTUAL, GRASS and ATH**. Top suggestion, ANTFUN: **+1.1 bets, genuinely different** (1.7 → 2.8), liquidity about $5M.
- A "mixed bag" pretend wallet (SOL + a meme + a DeFi token + a tokenized stock + gold + an AI token): **6 tokens, 6 labels, still only 1.7 bets**.

## Current findings (generated 13 Dec 2026; refreshed daily)
| | 30d | 90d | 180d |
|---|---|---|---|
| Tokens analysed | 231 | 225 | 219 |
| Too new for the window | 5 | 11 | 17 |
| Herds found | 8 | 8 | 9 |
| Labels vs herds, adjusted Rand index (shuffle test p) | 0.15 (0.002) | 0.15 (0.002) | 0.16 (0.002) |
| Avg pairwise correlation when SOL fell most vs rose most | 0.52 vs 0.28 | 0.41 vs 0.28 | 0.37 vs 0.24 |
| Tokens that changed herd in the last week | 104 of 230 | 77 of 225 | 86 of 219 |

- Labels carry real but weak information: the shuffled-label test is significant, yet ARI is only ~0.15.
- In the 90-day view, **11 of 25 "AI" tokens** (e.g. VIRTUAL, ATH, ZETA, IO, HOLO) sit in the meme-led herd, and "AI", "DeFi", "Gaming" and "Infrastructure / L1" are each split over 4–8 herds.
- **Sanity checks that the method works:** tokenized stocks (residual correlation ~0.3-0.4 inside vs ~0 outside) and gold tokens form their own herds.
- **Diversification shrinks in sell-offs** in all three windows.
- Herds are *tendencies*, not walls: silhouette scores are low (~0.05-0.1), which is normal for daily crypto returns, and week-to-week herd membership is unstable (55-66% stay). The site says so.

## How CoinGecko API is used
| Endpoint | Used for |
|---|---|
| `/coins/markets?category=solana-ecosystem` and `solana-meme-coins` | Universe: ~1,800 listed tokens, filtered to market cap ≥ $2M and 24h volume ≥ $100k; live price, market cap, 7d change |
| `/coins/{id}` | Each token's CoinGecko **categories** (the "labels") and its **Solana mint address** (`platforms.solana`), used to keep only real Solana tokens and to map wallet balances to tokens |
| `/coins/{id}/market_chart?days=200&interval=daily` | Daily price history for returns, correlations, windows and the week-on-week comparison |
| `/onchain/networks/solana/tokens/multi/{mints}` | **Liquidity filter for suggestions**: total pool reserve (USD) and 24h volume per token, cached in the daily data (the browser never needs the key) |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | (one-off) used to find the public sample wallets |

The key is read from `COINGECKO_API_KEY` (env or `.env`). `scripts/fetch.py` auto-detects a Pro/Analyst key (`pro-api.coingecko.com`, `x-cg-pro-api-key`) or a Demo key, and falls back to the keyless public API with slow rate limiting. The key is only used server-side or in CI; the browser only reads the generated JSON.

## How Solana is used
- The universe is Solana tokens only: a token is kept only if CoinGecko lists a **Solana mint address** for it.
- **Wallet check** reads live on-chain balances for any address: SOL via `getBalance` and SPL / Token-2022 balances via `getParsedTokenAccountsByOwner` on Solana mainnet RPC. If the public RPC refuses (it rate-limits and often blocks), it falls back to Jupiter's keyless balances API, which also reads Solana chain state. Mints are mapped to CoinGecko ids; liquid-staked SOL (JitoSOL, mSOL…) counts as SOL.
- The wallet score uses measured correlations: **independent bets** = (Σ wᵢσᵢ / √(wᵀΣw))², the squared diversification ratio; **effective herds** = 1 / Σ(herd weight²).

## Method
1. **Universe & filters**: Solana tokens with market cap ≥ $2M and 24h volume ≥ $100k. Stablecoins, liquid-staked SOL, wrapped/bridged copies, yield/RWA funds and near-pegged assets (< 0.4%/day volatility) are excluded. A token needs ≥ 90% of the window's days of price history.
2. **Remove the market factor**: daily log returns; each token is regressed on SOL and on the equal-weighted average of all tokens; herds are found on the residuals.
3. **Herds** = Louvain community detection (networkx, seed 42) on the graph of residual correlations ≥ max(2/√n, 90th percentile). The Louvain resolution is raised from 1.0 in steps until no herd holds more than 25% of tokens (at 1.0 a single weakly-linked blob swallowed a third of the universe). Communities under 3 tokens are "loners".
4. **Robustness**: Ward hierarchical clustering with k picked by silhouette, compared with Louvain via ARI.
5. **Labels vs herds**: each token gets one label from its CoinGecko categories (rules in `scripts/analyze.py`). Agreement is measured with ARI/NMI plus a 500-shuffle permutation test, and per-label purity and within- vs cross-label correlation.
6. **Sell-offs**: rolling average pairwise correlation of raw returns (14-day windows; 7-day for the 30-day view), split by SOL's return in that window.
7. **Weekly shifts**: herds recomputed on the window ending 7 days earlier and matched to the current herds (Hungarian algorithm on overlap).
8. **Herd names** come from the dominant label (≥ 40% of members) of each herd, e.g. "Meme-led herd"; otherwise "Mixed herd", with the biggest members in brackets when names repeat.

## Run it yourself
```bash
git clone https://github.com/Hauwarh/herd && cd herd
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # paste your CoinGecko key (optional: works keyless, just slower)
python scripts/fetch.py       # ~600 API calls + 10 onchain liquidity calls, cached in data/raw/
python scripts/analyze.py     # writes web/data/herd-30|90|180.json and prints the findings
python -m http.server 8000 -d web   # open http://localhost:8000
```
Screenshots: `node scripts/screenshots.mjs http://127.0.0.1:8000` (needs Google Chrome).

## Live refresh
`ci/refresh.yml` is a daily GitHub Action (01:15 UTC): fetch → analyze → commit `web/data/*.json`. To enable it, copy it to `.github/workflows/refresh.yml` (GitHub web UI: Add file → Create new file) and add the repository secret `COINGECKO_API_KEY`. Vercel redeploys on each commit.

## Deploy
Static site in `web/` (see `vercel.json`). On Vercel: *Add New → Project → import this repo* → Deploy. No build step and no env vars needed.

## Screenshots (412 px phone width)
| Home | Wallet report + checks | Labels vs herds |
|---|---|---|
| ![](docs/01-hero-wallet-box.png) | ![](docs/06-wallet-report-ai-preset.png) | ![](docs/02-flow-labels-vs-herds.png) |

More: [map by herd](docs/03-map-by-herd.png), [map by label](docs/04-map-by-label.png), [findings](docs/05-findings.png), [real wallet report](docs/07-wallet-report-real.png).

## Honest limits
- Daily crypto returns are noisy; herds are tendencies and shift week to week.
- Labels are CoinGecko categories collapsed into one label per token by simple rules; a different rule set would change the ARI somewhat.
- Wallet check covers tokens in the filtered universe plus SOL (and liquid-staked SOL). NFTs, tiny, new and stablecoin balances are not scored.
- "Bets added" comes from the same diversification-ratio maths as the scorecard on 90 days of daily returns; it is a description of past co-movement, not a forecast. A very volatile token with low correlation can score high. Not financial advice.
- Sample wallets are public addresses taken from CoinGecko top-holder data. They are not endorsements.

## Attribution and disclaimer
Data provided by [CoinGecko](https://www.coingecko.com/en/api). Wallet balances from the Solana blockchain. Not financial advice.

License: MIT
