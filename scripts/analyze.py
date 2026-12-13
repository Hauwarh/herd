"""Herd analysis: cluster Solana tokens by how they actually move, compare with CoinGecko labels.

Input: data/raw (from scripts/fetch.py). Output: web/data/herd.json (everything the site shows).
Every number in the output is computed here from CoinGecko data; nothing is hand-written.
"""
import json, math, pathlib, re, time
from collections import Counter, defaultdict
import numpy as np, pandas as pd, networkx as nx
from scipy.cluster.hierarchy import linkage, fcluster
from scipy.spatial.distance import squareform
from scipy.optimize import linear_sum_assignment
from sklearn.metrics import silhouette_score, adjusted_rand_score, normalized_mutual_info_score

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "web" / "data"; OUT.mkdir(parents=True, exist_ok=True)
WINDOW = 90          # trading days of returns used for clustering
SHIFT = 7            # weekly shift: compare with the window ending 7 days earlier
SEED = 42

meta = json.loads((RAW / "tokens.json").read_text())
tokens = meta["tokens"]

# ---------- 1. official label from CoinGecko categories (first rule that matches wins)
RULES = [
    ("Liquid staked SOL", r"liquid stak|staked sol"),
    ("Wrapped / bridged", r"wrapped|bridged|crypto-backed"),
    ("Tokenized stock", r"tokenized stock|xstocks|ondo global|tokenized etf"),
    ("Gold / commodity", r"gold|commodit"),
    ("Yield / RWA fund", r"tokenized treasur|treasury bill|yield-bearing|tokenized fund|real world asset"),
    ("Meme", r"meme"),
    ("AI", r"artificial intelligence|\bai\b|ai agent|ai framework"),
    ("DePIN", r"depin"),
    ("Gaming", r"gaming|gamefi|metaverse|play to earn"),
    ("DeFi", r"decentralized finance|defi|decentralized exchange|dex|lending|derivatives|perpetual|yield aggregator|launchpad|exchange-based"),
    ("Infrastructure / L1", r"smart contract platform|layer 1|layer 0|oracle|infrastructure|interoperab|cross-chain|zero knowledge|privacy"),
]
def label_of(cats):
    low = [c.lower() for c in cats if c != "Solana Ecosystem"]
    for name, rx in RULES:
        if any(re.search(rx, c) for c in low):
            return name
    return "Other"

# Assets that are copies of something else (or barely move) are excluded from clustering;
# they'd form trivial groups. The wallet check maps LSTs to SOL instead.
EXCLUDE_LABELS = {"Liquid staked SOL", "Wrapped / bridged", "Yield / RWA fund"}

# ---------- 2. daily prices -> log returns
series = {}
for cid in tokens:
    p = RAW / "chart" / f"{cid}.json"
    if not p.exists():
        continue
    pr = json.loads(p.read_text()).get("prices") or []
    s = pd.Series({pd.to_datetime(t, unit="ms").normalize(): v for t, v in pr if v and v > 0})
    s = s[~s.index.duplicated(keep="first")]  # keep the 00:00 UTC close, drop intraday "now" point
    series[cid] = s
px = pd.DataFrame(series).sort_index()
px = px.iloc[:-1] if len(px) > 1 and px.iloc[-1].isna().sum() > px.iloc[-2].isna().sum() else px
rets = np.log(px).diff().iloc[1:]
for cid in tokens:
    tokens[cid]["label"] = label_of(tokens[cid]["categories"])

def universe(r):
    keep = []
    for cid in r.columns:
        if cid == "solana" or tokens[cid]["label"] in EXCLUDE_LABELS:
            continue
        col = r[cid]
        if col.notna().sum() < 0.85 * len(r):
            continue
        if col.std() < 0.004:  # < 0.4%/day: pegged or near-pegged
            continue
        keep.append(cid)
    return keep

def residualize(r, cols):
    """Remove the market factor: regress each token's returns on SOL and on the equal-weighted
    average of all tokens in the universe (the broad 'crypto beta'), keep the residuals."""
    m = r["solana"]; ew = r[cols].mean(axis=1)
    X = np.column_stack([np.ones(len(r)), m.values, ew.values])
    res, betas = {}, {}
    for c in cols:
        ok = r[c].notna().values & np.isfinite(X).all(1)
        coef = np.linalg.lstsq(X[ok], r[c].values[ok], rcond=None)[0]
        res[c] = r[c] - X @ coef
        # simple (univariate) beta to SOL, for display
        d = pd.concat([r[c], m], axis=1).dropna()
        betas[c] = float(np.cov(d.iloc[:, 1], d.iloc[:, 0])[0, 1] / np.var(d.iloc[:, 1], ddof=1))
    return pd.DataFrame(res), betas

MIN_HERD = 3

def cluster(r):
    cols = universe(r)
    res, betas = residualize(r, cols)
    C = res.corr(min_periods=int(0.8 * len(res))).fillna(0).to_numpy().copy()
    np.fill_diagonal(C, 1.0)
    D = np.sqrt(np.clip(2 * (1 - C), 0, None)); np.fill_diagonal(D, 0)
    # (a) Louvain community detection on the thresholded residual-correlation graph = the herds
    iu = np.triu_indices(len(cols), 1)
    thr = float(max(0.20, np.quantile(C[iu], 0.90)))
    G = nx.Graph(); G.add_nodes_from(cols)
    for i, j in zip(*iu):
        if C[i, j] >= thr:
            G.add_edge(cols[i], cols[j], weight=float(C[i, j]))
    comms = sorted(nx.community.louvain_communities(G, weight="weight", seed=SEED), key=len, reverse=True)
    modularity = nx.community.modularity(G, comms, weight="weight")
    herd_of = {}
    hid = 0
    for comm in comms:
        if len(comm) >= MIN_HERD:
            for c in comm: herd_of[c] = hid
            hid += 1
        else:
            for c in comm: herd_of[c] = -1   # loner: no strong co-movement partner
    # (b) hierarchical clustering (Ward), k picked by silhouette = robustness check
    Z = linkage(squareform(D, checks=False), method="ward")
    best, sil = None, {}
    for k in range(3, 16):
        lab = fcluster(Z, k, criterion="maxclust")
        sc = silhouette_score(D, lab, metric="precomputed"); sil[k] = round(float(sc), 4)
        if best is None or sc > best[0]: best = (sc, k, lab)
    return dict(cols=cols, res=res, betas=betas, C=C, G=G, thr=thr, modularity=modularity,
                herd_of=herd_of, n_herds=hid, hier=dict(zip(cols, best[2])), k=best[1], sil=best[0], sil_curve=sil)

now = cluster(rets.iloc[-WINDOW:])
prev = cluster(rets.iloc[-WINDOW - SHIFT:-SHIFT])
cols, C, G, thr, herd_of = now["cols"], now["C"], now["G"], now["thr"], now["herd_of"]
idx = {c: i for i, c in enumerate(cols)}
louv_sizes = [sum(1 for c in cols if herd_of[c] == h) for h in range(now["n_herds"])]
ari_lv = adjusted_rand_score([herd_of[c] for c in cols], [now["hier"][c] for c in cols])
ari_lab_lv = adjusted_rand_score([tokens[c]["label"] for c in cols], [now["hier"][c] for c in cols])
louv_id = herd_of
big = list(range(now["n_herds"]))
print(f"universe {len(cols)} tokens, herds={now['n_herds']} sizes={louv_sizes} modularity={now['modularity']:.3f}; ward k={now['k']} sil={now['sil']:.3f}")

mc = lambda c: tokens[c].get("market_cap") or 0
herds = []
for h in range(len(big)):
    mem = sorted([c for c in cols if herd_of[c] == h], key=mc, reverse=True)
    lc = Counter(tokens[c]["label"] for c in mem)
    sub = C[np.ix_([idx[c] for c in mem], [idx[c] for c in mem])]
    within = float(sub[np.triu_indices(len(mem), 1)].mean()) if len(mem) > 1 else None
    top_label, top_n = lc.most_common(1)[0]
    herds.append(dict(id=h, size=len(mem), members=mem, label_mix=dict(lc.most_common()),
                      dominant_label=top_label, dominant_share=round(top_n / len(mem), 3),
                      within_corr=round(within, 3) if within is not None else None,
                      median_beta=round(float(np.median([now["betas"][c] for c in mem])), 2),
                      name=(f"{top_label}-led herd" if top_n / len(mem) >= 0.4 else ("Low-beta herd" if np.median([now["betas"][c] for c in mem]) < 0.5 else "Mixed herd")) + " · " + ", ".join(tokens[c]["symbol"].upper() for c in mem[:3])))
loners = [c for c in cols if herd_of[c] == -1]

y_true = [tokens[c]["label"] for c in cols]
y_herd = [herd_of[c] if herd_of[c] >= 0 else 1000 + i for i, c in enumerate(cols)]
ari = adjusted_rand_score(y_true, y_herd); nmi = normalized_mutual_info_score(y_true, y_herd)

# Null model: how much do labels and herds agree if labels were shuffled?
rng = np.random.default_rng(SEED)
null = [adjusted_rand_score(rng.permutation(y_true), y_herd) for _ in range(500)]
p_ari = float((np.sum(np.array(null) >= ari) + 1) / (len(null) + 1))

# Per-label purity: share of a label's tokens that sit in that label's most common herd
purity = {}
for L in sorted(set(y_true)):
    mem = [c for c in cols if tokens[c]["label"] == L]
    hs = Counter(herd_of[c] for c in mem)
    h, n = hs.most_common(1)[0]
    # within-label vs cross-label residual correlation
    ii = [idx[c] for c in mem]; oo = [idx[c] for c in cols if tokens[c]["label"] != L]
    w = float(C[np.ix_(ii, ii)][np.triu_indices(len(ii), 1)].mean()) if len(ii) > 1 else None
    x = float(C[np.ix_(ii, oo)].mean()) if ii and oo else None
    purity[L] = dict(n=len(mem), herds_spanned=len(hs), top_herd=int(h), top_herd_share=round(n / len(mem), 3),
                     within_corr=round(w, 3) if w is not None else None,
                     cross_corr=round(x, 3) if x is not None else None)

# ---------- raw (not residual) co-movement: does everything move together in sell-offs?
raw = rets.iloc[-WINDOW:][cols + ["solana"]]
win = 14
rows = []
for e in range(win, len(raw) + 1):
    w_ = raw.iloc[e - win:e]
    cc = w_[cols].corr(min_periods=10).values
    rows.append((raw.index[e - 1], float(np.nanmean(cc[np.triu_indices(len(cols), 1)])), float(w_["solana"].sum())))
roll = pd.DataFrame(rows, columns=["date", "avg_corr", "sol_ret"]).set_index("date")
lo_t, hi_t = roll["sol_ret"].quantile([1 / 3, 2 / 3])
sell = roll[roll.sol_ret <= lo_t]["avg_corr"].mean(); rally = roll[roll.sol_ret >= hi_t]["avg_corr"].mean()
rho_sell = float(np.corrcoef(roll["sol_ret"], roll["avg_corr"])[0, 1])

# ---------- weekly shifts (align previous herds to current ones by maximum overlap)
ph = prev["herd_of"]
common = [c for c in cols if c in ph]
cur_ids = sorted(set(herd_of[c] for c in common) - {-1}); prv_ids = sorted(set(ph[c] for c in common) - {-1})
M = np.zeros((len(prv_ids), len(cur_ids)))
for c in common:
    if ph[c] >= 0 and herd_of[c] >= 0:
        M[prv_ids.index(ph[c]), cur_ids.index(herd_of[c])] += 1
r_, c_ = linear_sum_assignment(-M)
mapping = {prv_ids[a]: cur_ids[b] for a, b in zip(r_, c_) if M[a, b] > 0}
movers = []
for c in common:
    was = mapping.get(ph[c], -2) if ph[c] >= 0 else -1   # -2 = was in a herd that no longer exists
    isn = herd_of[c]
    if was != isn:
        movers.append(dict(id=c, symbol=tokens[c]["symbol"].upper(), from_herd=was, to_herd=isn))
ari_week = adjusted_rand_score([ph[c] for c in common], [herd_of[c] for c in common])
stay_share = 1 - len(movers) / max(1, len(common))

# ---------- 2-D map layout (spring layout on residual-correlation graph, deterministic)
Gl = nx.Graph(); Gl.add_nodes_from(cols)
for i, c in enumerate(cols):  # 3 nearest neighbours each, keeps map readable
    for j in np.argsort(-C[i])[1:4]:
        Gl.add_edge(c, cols[j], weight=float(max(C[i, j], 0.01)))
for u, v, d in G.edges(data=True):
    Gl.add_edge(u, v, weight=d["weight"])
pos = nx.spring_layout(Gl, weight="weight", seed=SEED, k=1.6 / math.sqrt(len(cols)), iterations=300)
xs = np.array([p[0] for p in pos.values()]); ys = np.array([p[1] for p in pos.values()])
def norm(v, a):
    lo, hi = np.percentile(a, 3), np.percentile(a, 97)
    return float(np.clip((v - lo) / (hi - lo + 1e-9), -0.04, 1.04) * 0.92 + 0.04)

# ---------- findings, generated only from numbers above
F = []
def find(kind, title, body, stat, **kw):
    F.append(dict(kind=kind, title=title, body=body, stat=stat, **kw))

meme_herds = {h["id"] for h in herds if h["dominant_label"] == "Meme"}
for L in ["AI", "DePIN", "DeFi", "Gaming", "Infrastructure / L1"]:
    mem = [c for c in cols if tokens[c]["label"] == L]
    if len(mem) < 3:
        continue
    wm = [c for c in mem if herd_of[c] in meme_herds]
    if len(wm) >= 2:
        find("label_vs_meme", f"{len(wm)} of {len(mem)} '{L}' tokens run with the meme herd",
             f"After removing the market-wide move, {', '.join(tokens[c]['symbol'].upper() for c in wm[:5])} move in the same herd as the memecoins.",
             f"{len(wm)}/{len(mem)}", label=L, tokens=wm)
for L, p in sorted(purity.items(), key=lambda kv: -kv[1]["n"]):
    if p["n"] >= 4 and L not in ("Other",):
        if p["herds_spanned"] >= 3 and p["top_herd_share"] < 0.6:
            find("label_split", f"'{L}' isn't one sector, it's {p['herds_spanned']} herds",
                 f"Its {p['n']} tokens are spread over {p['herds_spanned']} herds; the biggest group holds only {round(100*p['top_herd_share'])}%. Within-label residual correlation is {p['within_corr']} vs {p['cross_corr']} with everything else.",
                 f"{p['herds_spanned']} herds", label=L)
        elif p["top_herd_share"] >= 0.7 and p["within_corr"] is not None and p["within_corr"] > (p["cross_corr"] or 0) + 0.05:
            find("label_holds", f"'{L}' is a real herd",
                 f"{round(100*p['top_herd_share'])}% of its {p['n']} tokens land in the same herd (residual correlation {p['within_corr']} inside vs {p['cross_corr']} outside).",
                 f"{round(100*p['top_herd_share'])}%", label=L)
find("labels_overall", f"Labels explain {'little' if ari < 0.2 else 'some' if ari < 0.4 else 'much'} of how tokens move",
     f"Agreement between CoinGecko labels and the measured herds: adjusted Rand index {ari:.2f}, NMI {nmi:.2f} (0 = random, 1 = identical). Shuffled-label baseline p = {p_ari:.3f}.",
     f"ARI {ari:.2f}")
if not math.isnan(sell) and not math.isnan(rally):
    find("selloff", "Diversification shrinks when SOL falls" if sell > rally else "Sell-offs did not raise co-movement this quarter",
         f"Average pairwise correlation of raw daily returns was {sell:.2f} in the 14-day windows where SOL fell most, vs {rally:.2f} where it rose most (corr between SOL's 14-day return and co-movement: {rho_sell:+.2f}).",
         f"{sell:.2f} vs {rally:.2f}")
beta_med = float(np.median(list(now["betas"].values())))
find("sol_beta", f"The typical token moves {beta_med:.2f}x SOL",
     f"Median beta to SOL across {len(cols)} tokens over {WINDOW} days. That shared pull is removed before herds are found, so herds show what's specific.",
     f"{beta_med:.2f}x")
find("weekly", f"{len(movers)} tokens changed herd this week",
     f"Comparing the latest {WINDOW}-day window with the one ending {SHIFT} days earlier, {round(100*stay_share)}% of tokens kept their herd (ARI {ari_week:.2f}).",
     f"{len(movers)} moved")

# ---------- export
mint_map = {}
for cid, t in tokens.items():
    if t.get("mint"):
        mint_map[t["mint"]] = cid
SOL_MINT = "So11111111111111111111111111111111111111112"
mint_map[SOL_MINT] = "solana"
wallet_ids = cols + ["solana"]
raw_all = rets.iloc[-WINDOW:][wallet_ids]
Craw = raw_all.corr(min_periods=int(0.8 * WINDOW)).fillna(0).to_numpy().copy()
vol = raw_all.std().values
alias = {cid: "solana" for cid, t in tokens.items() if t["label"] == "Liquid staked SOL" or cid == "wrapped-solana"}

out = dict(
    generated_at=int(time.time()), fetched_at=meta["fetched_at"], window_days=WINDOW,
    start=str(rets.index[-WINDOW].date()), end=str(rets.index[-1].date()),
    method=dict(n_herds=int(now["n_herds"]), modularity=round(float(now["modularity"]), 3), k=int(now["k"]), silhouette=round(float(now["sil"]), 3), silhouette_curve=now["sil_curve"],
                louvain_threshold=round(thr, 3), louvain_sizes=louv_sizes, ari_hier_vs_louvain=round(ari_lv, 3),
                ari_labels_vs_louvain=round(ari_lab_lv, 3), n_universe=len(cols), n_excluded=len(tokens) - len(cols) - 1),
    agreement=dict(ari=round(ari, 3), nmi=round(nmi, 3), p_shuffled=round(p_ari, 4)),
    selloff=dict(avg_corr_selloff=round(float(sell), 3), avg_corr_rally=round(float(rally), 3), corr=round(rho_sell, 3),
                 series=[dict(d=str(d.date()), c=round(r.avg_corr, 3), s=round(r.sol_ret, 4)) for d, r in roll.iterrows()]),
    herds=herds, loners=loners, purity=purity, findings=F,
    weekly=dict(moved=movers, stay_share=round(stay_share, 3), ari=round(ari_week, 3), n_common=len(common),
                prev_end=str(rets.index[-SHIFT - 1].date())),
    tokens={c: dict(symbol=tokens[c]["symbol"].upper(), name=tokens[c]["name"], image=tokens[c]["image"],
                    label=tokens[c]["label"], cats=[x for x in tokens[c]["categories"] if x != "Solana Ecosystem"][:6],
                    herd=herd_of[c], louvain=louv_id[c], x=round(float(norm(pos[c][0], xs)), 4), y=round(float(norm(pos[c][1], ys)), 4),
                    beta=round(now["betas"][c], 3), mcap=tokens[c]["market_cap"], price=tokens[c]["price"],
                    chg7d=tokens[c]["chg7d"]) for c in cols},
    edges=[[u, v, round(d["weight"], 3)] for u, v, d in G.edges(data=True)],
    wallet=dict(ids=wallet_ids, corr=np.round(Craw, 2).tolist(), vol=np.round(vol, 4).tolist(),
                prices={c: tokens[c]["price"] for c in wallet_ids}, sol_price=tokens["solana"]["price"],
                mints=mint_map, alias=alias),
)
(OUT / "herd.json").write_text(json.dumps(out, separators=(",", ":")))
print(json.dumps(dict(nh=now["n_herds"], k=now["k"], sil=now["sil"], ari=ari, nmi=nmi, p=p_ari, ari_lv=ari_lv, thr=thr,
                      sizes=[h["size"] for h in herds], loners=len(loners), moved=len(movers), sell=sell, rally=rally), default=float))
for h in herds: print(h["name"], h["size"], h["label_mix"], h["within_corr"])
for f in F: print("-", f["title"], "|", f["body"])
print(json.dumps(purity))
