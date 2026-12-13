# 🐃 Herd — how Solana tokens really move together

**Five tokens, five labels… one bet?** Herd groups the top Solana tokens by how their prices *actually* move together, compares those "herds" with the labels CoinGecko lists them under (AI, DePIN, Meme, DeFi…), and lets anyone paste a Solana wallet to see how many **independent bets** it really holds.

Built for the CoinGecko × Superteam hackathon (Long Tail: Analytics, Data & Media). All price, market-cap and category data is from the [CoinGecko API](https://www.coingecko.com/en/api).

> Live demo: _add the Vercel URL here_ · Demo video: _add link_

![Herd map](docs/01-map.png)

## What it shows
- **Herd map**: an interactive network of ~85 Solana tokens. Tokens that co-move sit together. Toggle the colours between *real herd* and *CoinGecko label* to see where they disagree.
- **Findings**: headline insights generated from the numbers on every refresh (nothing hand-written), each downloadable as a PNG card or shareable to X.
- **This week**: which tokens switched herd compared with the window ending 7 days earlier.
- **Check a wallet**: paste any public Solana address (or tap a sample). Read-only: no wallet connection, no signatures, no transactions.

## Current findings (90 days to 2026-12-12)
- 5 of 10 tokens labelled **AI** (RENDER, VIRTUAL, ATH, IO, HOLO) sit in the meme-led herd once the market-wide move is removed.
- Labels explain little of how tokens move: adjusted Rand index **0.19**, NMI **0.43** between labels and herds (shuffled-label test p = 0.002, so labels aren't meaningless, just weak).
- **Diversification shrinks in sell-offs**: average pairwise correlation 0.48 in the 14-day windows where SOL fell most vs 0.32 where it rose most.
- "DeFi" and "AI" are each spread across 5 herds; "Meme" is the most coherent crypto label (75% in one herd). Tokenized stocks form their own tight herd (residual corr 0.55).
- 25 of 85 tokens changed herd week-on-week (70% stayed; ARI 0.53).

These numbers change with each daily refresh; the site always shows the current ones.

## How CoinGecko API is used
| Endpoint | Used for |
|---|---|
| `/coins/markets?category=solana-ecosystem` | Universe: top Solana-ecosystem tokens by market cap, live price, market cap, 7d/30d change |
| `/coins/{id}` | Each token's CoinGecko **categories** (the "labels") and its **Solana mint address** (`platforms.solana`), used to keep only real Solana tokens and to map wallet balances to tokens |
| `/coins/{id}/market_chart?days=120&interval=daily` | Daily price history for returns, correlations and the week-on-week comparison |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | (one-off) used to pick the public sample wallets |

The key is read from `COINGECKO_API_KEY` (env or `.env`). `scripts/fetch.py` auto-detects a Pro/Analyst key (`pro-api.coingecko.com`, `x-cg-pro-api-key`) or a Demo key (`api.coingecko.com`, `x-cg-demo-api-key`), and falls back to the keyless public API with slow rate limiting. The key is only used server-side/in CI; the browser only reads the generated `web/data/herd.json`.

## How Solana is used
- The universe is Solana tokens only: a token is kept only if CoinGecko lists a **Solana mint address** for it.
- **Wallet check** reads live on-chain balances for any address: SOL via `getBalance` and SPL / Token-2022 balances via `getParsedTokenAccountsByOwner` on Solana mainnet RPC. If the public RPC refuses (it rate-limits), it falls back to Jupiter's keyless balances API, which also reads Solana chain state. Mints are mapped to CoinGecko ids; liquid-staked SOL (JitoSOL, mSOL…) counts as SOL.
- The wallet score uses the measured correlations: **independent bets** = (Σ wᵢσᵢ / √(wᵀΣw))², the squared diversification ratio; **effective herds** = 1 / Σ(herd weight²).

## Method
1. Daily log returns over the last 90 days. Stablecoins, liquid-staked SOL, wrapped/bridged copies, yield/RWA funds and near-pegged assets (<0.4%/day volatility) are excluded so they don't form trivial clusters.
2. **Remove the market factor**: each token's returns are regressed on SOL and on the equal-weighted average of all tokens; herds are found on the residuals.
3. **Herds** = Louvain community detection (networkx, seed 42) on the graph of residual correlations ≥ max(0.20, 90th percentile). Communities under 3 tokens are "loners".
4. **Robustness check**: Ward hierarchical clustering with k chosen by silhouette, compared with Louvain via ARI. Silhouettes are low (~0.09), which is normal for daily crypto returns: herds are tendencies, and the site says so.
5. **Labels vs herds**: each token gets one label from its CoinGecko categories (first matching rule in `scripts/analyze.py`). Agreement is measured with ARI/NMI plus a 500-shuffle permutation test, and per-label purity and within- vs cross-label correlation.
6. **Sell-offs**: rolling 14-day average pairwise correlation of raw returns, split by SOL's 14-day return (bottom vs top third).
7. **Weekly shifts**: herds are recomputed on the window ending 7 days earlier and matched to the current herds (Hungarian algorithm on overlap).

## Run it yourself
```bash
git clone https://github.com/Hauwarh/herd && cd herd
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # paste your CoinGecko key (optional: works keyless, just slower)
python scripts/fetch.py       # ~300 API calls, cached in data/raw/
python scripts/analyze.py     # writes web/data/herd.json and prints the findings
python -m http.server 8000 -d web   # open http://localhost:8000
```
Screenshots: `node scripts/screenshots.mjs http://127.0.0.1:8000` (needs Google Chrome).

## Live refresh
`.github/workflows/refresh.yml` runs daily at 01:15 UTC: fetch → analyze → commit `web/data/herd.json`. Add the key as the repository secret `COINGECKO_API_KEY`. Vercel redeploys on each commit.

## Deploy
Static site in `web/` (see `vercel.json`). On Vercel: *Add New → Project → import this repo* → Deploy. No build step and no env vars are needed on Vercel.

## Screenshots
| Map | Findings | Wallet |
|---|---|---|
| ![](docs/01-map.png) | ![](docs/02-findings.png) | ![](docs/05-wallet.png) |

## Attribution and disclaimer
Data provided by [CoinGecko](https://www.coingecko.com/en/api). Wallet balances from the Solana blockchain. Not financial advice.

License: MIT
