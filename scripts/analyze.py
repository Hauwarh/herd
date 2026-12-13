"""Herd analysis. For each window (30 / 90 / 180 days) cluster Solana tokens by how they actually
move and compare the clusters with CoinGecko's labels.

Input: data/raw (from scripts/fetch.py). Output: web/data/herd-{window}.json.
Every number in the output is computed here from CoinGecko data; nothing is hand-written.
"""
import json, math, pathlib, re, time
from collections import Counter
import numpy as np, pandas as pd, networkx as nx
from scipy.cluster.hierarchy import linkage, fcluster
from scipy.spatial.distance import squareform
from scipy.optimize import linear_sum_assignment
from sklearn.metrics import silhouette_score, adjusted_rand_score, normalized_mutual_info_score

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "web" / "data"; OUT.mkdir(parents=True, exist_ok=True)
WINDOWS = [30, 90, 180]
SHIFT = 7            # weekly shift: compare with the window ending 7 days earlier
SEED = 42
MIN_HERD = 3
GAMMAS = [1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0]
MAX_HERD_SHARE = 0.25
MIN_COVERAGE = 0.9   # a token needs >= 90% of the window's days of price history
MIN_STD = 0.004      # < 0.4%/day = pegged / near-pegged

meta = json.loads((RAW / "tokens.json").read_text())
tokens = meta["tokens"]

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
EXCLUDE_LABELS = {"Liquid staked SOL", "Wrapped / bridged", "Yield / RWA fund"}
LIQ = json.loads((RAW / "liquidity.json").read_text()) if (RAW / "liquidity.json").exists() else {}
for cid in tokens:
    tokens[cid]["label"] = label_of(tokens[cid]["categories"])
    tokens[cid]["liq"] = (LIQ.get(cid) or {}).get("reserve_usd")

# ---------- daily prices -> log returns
series = {}
for cid in tokens:
    p = RAW / f"chart{meta['days']}" / f"{cid}.json"
    if not p.exists():
        continue
    pr = json.loads(p.read_text()).get("prices") or []
    s = pd.Series({pd.to_datetime(t, unit="ms").normalize(): v for t, v in pr if v and v > 0})
    series[cid] = s[~s.index.duplicated(keep="first")]
px = pd.DataFrame(series).sort_index()
px = px[px.notna().mean(axis=1) > 0.7]          # drop a partial, still-forming final day
rets = np.log(px).diff().iloc[1:]
print(f"{px.shape[1]} tokens with charts, {len(rets)} daily returns, {px.index[0].date()} -> {px.index[-1].date()}")

def universe(r):
    keep = []
    for cid in r.columns:
        if cid == "solana" or tokens[cid]["label"] in EXCLUDE_LABELS:
            continue
        col = r[cid]
        if col.notna().sum() < MIN_COVERAGE * len(r) or col.std() < MIN_STD:
            continue
        keep.append(cid)
    return keep

def residualize(r, cols):
    """Remove the market factor: regress each token on SOL and on the equal-weighted average of the
    universe (broad crypto beta); keep the residuals."""
    m = r["solana"]; ew = r[cols].mean(axis=1)
    X = np.column_stack([np.ones(len(r)), m.values, ew.values])
    res, betas = {}, {}
    for c in cols:
        ok = r[c].notna().values & np.isfinite(X).all(1)
        coef = np.linalg.lstsq(X[ok], r[c].values[ok], rcond=None)[0]
        res[c] = r[c] - X @ coef
        d = pd.concat([r[c], m], axis=1).dropna()
        betas[c] = float(np.cov(d.iloc[:, 1], d.iloc[:, 0])[0, 1] / np.var(d.iloc[:, 1], ddof=1))
    return pd.DataFrame(res), betas

def cluster(r):
    cols = universe(r)
    res, betas = residualize(r, cols)
    n = len(r)
    C = res.corr(min_periods=int(0.8 * n)).fillna(0).to_numpy().copy()
    np.fill_diagonal(C, 1.0)
    D = np.sqrt(np.clip(2 * (1 - C), 0, None)); np.fill_diagonal(D, 0)
    iu = np.triu_indices(len(cols), 1)
    # edge threshold: top decile of pairs, but never below ~2 standard errors of a zero correlation
    thr = float(max(2 / math.sqrt(n), np.quantile(C[iu], 0.90)))
    G = nx.Graph(); G.add_nodes_from(cols)
    for i, j in zip(*iu):
        if C[i, j] >= thr:
            G.add_edge(cols[i], cols[j], weight=float(C[i, j]))
    # Louvain resolution: smallest gamma at which no herd holds more than 25% of the universe
    # (at gamma=1 one weakly-linked blob swallows a third of all tokens, which says nothing).
    for gamma in GAMMAS:
        comms = sorted(nx.community.louvain_communities(G, weight="weight", resolution=gamma, seed=SEED), key=len, reverse=True)
        if len(comms[0]) <= MAX_HERD_SHARE * len(cols):
            break
    modularity = nx.community.modularity(G, comms, weight="weight", resolution=gamma)
    herd_of, hid = {}, 0
    for comm in comms:
        if len(comm) >= MIN_HERD:
            for c in comm: herd_of[c] = hid
            hid += 1
        else:
            for c in comm: herd_of[c] = -1
    Z = linkage(squareform(D, checks=False), method="ward")
    best, sil = None, {}
    for k in range(3, 21):
        lab = fcluster(Z, k, criterion="maxclust")
        sc = silhouette_score(D, lab, metric="precomputed"); sil[k] = round(float(sc), 4)
        if best is None or sc > best[0]: best = (sc, k, lab)
    return dict(cols=cols, betas=betas, C=C, G=G, thr=thr, modularity=modularity, herd_of=herd_of,
                n_herds=hid, gamma=gamma, hier=dict(zip(cols, best[2])), k=best[1], sil=best[0], sil_curve=sil, n=n)

def analyze(W):
    R = rets.iloc[-W:]
    now = cluster(R)
    prev = cluster(rets.iloc[-W - SHIFT:-SHIFT]) if len(rets) >= W + SHIFT else None
    cols, C, G, thr, herd_of = now["cols"], now["C"], now["G"], now["thr"], now["herd_of"]
    idx = {c: i for i, c in enumerate(cols)}
    mc = lambda c: tokens[c].get("market_cap") or 0
    ari_hier = adjusted_rand_score([herd_of[c] for c in cols], [now["hier"][c] for c in cols])

    herds = []
    for h in range(now["n_herds"]):
        mem = sorted([c for c in cols if herd_of[c] == h], key=mc, reverse=True)
        lc = Counter(tokens[c]["label"] for c in mem)
        sub = C[np.ix_([idx[c] for c in mem], [idx[c] for c in mem])]
        within = float(sub[np.triu_indices(len(mem), 1)].mean())
        top_label, top_n = lc.most_common(1)[0]
        mb = float(np.median([now["betas"][c] for c in mem]))
        if top_label not in ("Other",) and top_n / len(mem) >= 0.4:
            base = f"{top_label}-led herd"
        else:
            base = "Low-beta herd" if mb < 0.5 else "Mixed herd"
        herds.append(dict(id=h, size=len(mem), members=mem, label_mix=dict(lc.most_common()), dominant_label=top_label,
                          dominant_share=round(top_n / len(mem), 3), within_corr=round(within, 3), median_beta=round(mb, 2), base=base))
    cnt = Counter(h["base"] for h in herds)
    for h in herds:   # make names unique, readable, and tied to the biggest members
        top = ", ".join(tokens[c]["symbol"].upper() for c in h["members"][:2])
        h["name"] = h["base"] + (f" ({top})" if cnt[h["base"]] > 1 else "")
        h["top"] = ", ".join(tokens[c]["symbol"].upper() for c in h["members"][:3])
    loners = [c for c in cols if herd_of[c] == -1]

    y_true = [tokens[c]["label"] for c in cols]
    y_herd = [herd_of[c] if herd_of[c] >= 0 else 1000 + i for i, c in enumerate(cols)]
    ari = adjusted_rand_score(y_true, y_herd); nmi = normalized_mutual_info_score(y_true, y_herd)
    rng = np.random.default_rng(SEED)
    null = [adjusted_rand_score(rng.permutation(y_true), y_herd) for _ in range(500)]
    p_ari = float((np.sum(np.array(null) >= ari) + 1) / (len(null) + 1))

    purity = {}
    for L in sorted(set(y_true)):
        mem = [c for c in cols if tokens[c]["label"] == L]
        hs = Counter(herd_of[c] for c in mem)
        hh, nn = hs.most_common(1)[0]
        ii = [idx[c] for c in mem]; oo = [idx[c] for c in cols if tokens[c]["label"] != L]
        w = float(C[np.ix_(ii, ii)][np.triu_indices(len(ii), 1)].mean()) if len(ii) > 1 else None
        x = float(C[np.ix_(ii, oo)].mean()) if ii and oo else None
        purity[L] = dict(n=len(mem), herds_spanned=len(hs), top_herd=int(hh), top_herd_share=round(nn / len(mem), 3),
                         within_corr=None if w is None else round(w, 3), cross_corr=None if x is None else round(x, 3))

    # raw (not residual) co-movement in rolling windows, split by SOL's move
    raw = R[cols + ["solana"]]
    win = 14 if W >= 90 else 7
    rows = []
    for e in range(win, len(raw) + 1):
        w_ = raw.iloc[e - win:e]
        cc = w_[cols].corr(min_periods=max(5, win - 3)).values
        rows.append((raw.index[e - 1], float(np.nanmean(cc[np.triu_indices(len(cols), 1)])), float(w_["solana"].sum())))
    roll = pd.DataFrame(rows, columns=["date", "avg_corr", "sol_ret"]).set_index("date")
    lo_t, hi_t = roll["sol_ret"].quantile([1 / 3, 2 / 3])
    sell = float(roll[roll.sol_ret <= lo_t]["avg_corr"].mean()); rally = float(roll[roll.sol_ret >= hi_t]["avg_corr"].mean())
    rho = float(np.corrcoef(roll["sol_ret"], roll["avg_corr"])[0, 1])

    # weekly shifts
    movers, stay, ari_week, n_common, prev_end = [], None, None, 0, None
    if prev is not None:
        ph = prev["herd_of"]; common = [c for c in cols if c in ph]; n_common = len(common)
        cur_ids = sorted(set(herd_of[c] for c in common) - {-1}); prv_ids = sorted(set(ph[c] for c in common) - {-1})
        mapping = {}
        if cur_ids and prv_ids:
            M = np.zeros((len(prv_ids), len(cur_ids)))
            for c in common:
                if ph[c] >= 0 and herd_of[c] >= 0:
                    M[prv_ids.index(ph[c]), cur_ids.index(herd_of[c])] += 1
            r_, c_ = linear_sum_assignment(-M)
            mapping = {prv_ids[a]: cur_ids[b] for a, b in zip(r_, c_) if M[a, b] > 0}
        for c in common:
            was = mapping.get(ph[c], -2) if ph[c] >= 0 else -1
            if was != herd_of[c]:
                movers.append(dict(id=c, symbol=tokens[c]["symbol"].upper(), from_herd=int(was), to_herd=int(herd_of[c])))
        stay = 1 - len(movers) / max(1, n_common)
        ari_week = adjusted_rand_score([ph[c] for c in common], [herd_of[c] for c in common])
        prev_end = str(rets.index[-SHIFT - 1].date())

    # ---- layout: herd-aware spring layout (hub node per herd pulls members together)
    Gl = nx.Graph(); Gl.add_nodes_from(cols)
    for i, c in enumerate(cols):
        for j in np.argsort(-C[i])[1:4]:
            Gl.add_edge(c, cols[j], weight=float(max(C[i, j], 0.01)))
    for u, v, d in G.edges(data=True):
        Gl.add_edge(u, v, weight=d["weight"])
    for h in herds:
        hub = f"__hub{h['id']}"
        for c in h["members"]:
            Gl.add_edge(hub, c, weight=0.35)
    pos = nx.spring_layout(Gl, weight="weight", seed=SEED, k=1.4 / math.sqrt(len(Gl)), iterations=400)
    P = np.array([pos[c] for c in cols])
    lo, hi = np.percentile(P, 2, axis=0), np.percentile(P, 98, axis=0)
    Pn = np.clip((P - lo) / (hi - lo + 1e-9), -0.05, 1.05) * 0.9 + 0.05

    # display edges: strongest pairs only
    E = sorted(G.edges(data=True), key=lambda e: -e[2]["weight"])[: max(250, 4 * len(cols))]

    F = []
    def find(kind, title, body, stat, **kw): F.append(dict(kind=kind, title=title, body=body, stat=stat, **kw))
    sym = lambda ids, n=5: ", ".join(tokens[c]["symbol"].upper() for c in ids[:n])
    meme_herds = {h["id"] for h in herds if h["base"] == "Meme-led herd"}   # only herds that are genuinely meme-led (>= 40% memes)
    for L in ["AI", "DePIN", "DeFi", "Gaming", "Infrastructure / L1"]:
        mem = [c for c in cols if tokens[c]["label"] == L]
        if len(mem) < 4: continue
        wm = [c for c in mem if herd_of[c] in meme_herds]
        if len(wm) >= 2:
            find("label_vs_meme", f"{len(wm)} of {len(mem)} '{L}' tokens run with the memecoins",
                 f"After removing the market-wide move, {sym(wm)} sit in a meme-led herd.", f"{len(wm)}/{len(mem)}", label=L, tokens=wm)
    for L, p in sorted(purity.items(), key=lambda kv: -kv[1]["n"]):
        if p["n"] >= 5 and L != "Other":
            if p["herds_spanned"] >= 3 and p["top_herd_share"] < 0.6:
                find("label_split", f"'{L}' isn't one sector, it's {p['herds_spanned']} herds",
                     f"Its {p['n']} tokens spread over {p['herds_spanned']} herds; the biggest holds only {round(100*p['top_herd_share'])}%. Residual correlation inside the label {p['within_corr']} vs {p['cross_corr']} with everything else.",
                     f"{p['herds_spanned']} herds", label=L)
            elif p["top_herd_share"] >= 0.6 and p["within_corr"] is not None and p["within_corr"] > (p["cross_corr"] or 0) + 0.05:
                find("label_holds", f"'{L}' is a real herd",
                     f"{round(100*p['top_herd_share'])}% of its {p['n']} tokens land in one herd (residual correlation {p['within_corr']} inside vs {p['cross_corr']} outside). A sanity check that the method finds real groups.",
                     f"{round(100*p['top_herd_share'])}%", label=L)
    find("labels_overall", f"Labels explain {'little' if ari < 0.2 else 'some' if ari < 0.4 else 'much'} of how tokens move",
         f"Agreement between CoinGecko labels and measured herds: adjusted Rand index {ari:.2f}, NMI {nmi:.2f} (0 = random, 1 = identical). Shuffled-label test p = {p_ari:.3f}.", f"ARI {ari:.2f}")
    if len(roll) >= 10 and not math.isnan(sell):
        find("selloff", "Diversification shrinks when SOL falls" if sell > rally else "Sell-offs did not raise co-movement here",
             f"Average pairwise correlation of raw daily returns was {sell:.2f} in the {win}-day windows where SOL fell most vs {rally:.2f} where it rose most (correlation of SOL's {win}-day return with co-movement: {rho:+.2f}).",
             f"{sell:.2f} vs {rally:.2f}")
    bm = float(np.median(list(now["betas"].values())))
    find("sol_beta", f"The typical token moves {bm:.2f}x SOL", f"Median beta to SOL across {len(cols)} tokens over {W} days. That shared pull is removed before herds are found.", f"{bm:.2f}x")
    if stay is not None:
        find("weekly", f"{len(movers)} tokens changed herd this week",
             f"Comparing the latest {W}-day window with the one ending {SHIFT} days earlier, {round(100*stay)}% of {n_common} tokens kept their herd (ARI {ari_week:.2f}).", f"{len(movers)} moved")

    # ---- wallet block (raw returns: the market move counts as risk)
    ids = cols + ["solana"]
    Craw = R[ids].corr(min_periods=int(0.8 * W)).fillna(0).to_numpy()
    mint_map = {t["mint"]: c for c, t in tokens.items() if t.get("mint") and (c in ids)}
    mint_map["So11111111111111111111111111111111111111112"] = "solana"
    alias = {c: "solana" for c, t in tokens.items() if t["label"] == "Liquid staked SOL" or c == "wrapped-solana"}
    for c, t in tokens.items():
        if alias.get(c) and t.get("mint"): mint_map[t["mint"]] = c

    return dict(
        window=W, generated_at=int(time.time()), fetched_at=meta["fetched_at"],
        start=str(R.index[0].date()), end=str(R.index[-1].date()),
        method=dict(n_universe=len(cols), n_candidates=len(tokens), n_herds=int(now["n_herds"]), modularity=round(float(now["modularity"]), 3),
                    louvain_threshold=round(thr, 3), louvain_resolution=now["gamma"], k=int(now["k"]), silhouette=round(float(now["sil"]), 3),
                    ari_hier_vs_louvain=round(ari_hier, 3), rolling_days=win,
                    dropped_short_history=len([c for c in tokens if c not in cols and tokens[c]["label"] not in EXCLUDE_LABELS and c != "solana"
                                               and c in rets.columns and rets[c].iloc[-W:].notna().sum() < MIN_COVERAGE * W]),
                    filters=dict(min_mcap=2_000_000, min_volume=100_000, min_coverage=MIN_COVERAGE, min_daily_std=MIN_STD)),
        agreement=dict(ari=round(ari, 3), nmi=round(nmi, 3), p_shuffled=round(p_ari, 4)),
        selloff=dict(avg_corr_selloff=round(sell, 3), avg_corr_rally=round(rally, 3), corr=round(rho, 3)),
        herds=herds, loners=loners, purity=purity, findings=F,
        weekly=dict(moved=movers, stay_share=None if stay is None else round(stay, 3), ari=None if ari_week is None else round(ari_week, 3), n_common=n_common, prev_end=prev_end),
        tokens={c: dict(symbol=tokens[c]["symbol"].upper(), name=tokens[c]["name"], label=tokens[c]["label"],
                        cats=[x for x in tokens[c]["categories"] if x != "Solana Ecosystem"][:5], herd=herd_of[c],
                        x=round(float(Pn[i][0]), 4), y=round(float(Pn[i][1]), 4), beta=round(now["betas"][c], 2),
                        mcap=tokens[c]["market_cap"], price=tokens[c]["price"], liq=None if tokens[c].get("liq") is None else round(tokens[c]["liq"]), chg7d=tokens[c]["chg7d"],
                        peers=[tokens[cols[j]]["symbol"].upper() for j in np.argsort(-C[i])[1:4]])
                for i, c in enumerate(cols)},
        edges=[[u, v, round(d["weight"], 2)] for u, v, d in E],
        wallet=dict(ids=ids, corr=np.round(Craw, 2).tolist(), vol=np.round(R[ids].std().fillna(0).values, 4).tolist(),
                    prices={c: tokens[c]["price"] for c in ids}, mints=mint_map, alias=alias),
    )

if __name__ == "__main__":
    for f in OUT.glob("herd*.json"): f.unlink()
    for W in WINDOWS:
        out = analyze(W)
        (OUT / f"herd-{W}.json").write_text(json.dumps(out, separators=(",", ":")))
        m = out["method"]
        print(f"\n=== {W}d {out['start']} -> {out['end']}: {m['n_universe']} tokens (dropped for short history: {m['dropped_short_history']}), {m['n_herds']} herds, "
              f"{len(out['loners'])} loners, modularity {m['modularity']}, ARI {out['agreement']['ari']} NMI {out['agreement']['nmi']} p={out['agreement']['p_shuffled']}")
        for h in out["herds"]: print("  ", h["name"], h["size"], dict(list(h["label_mix"].items())[:4]), h["within_corr"])
        for f in out["findings"]: print("  -", f["title"], "|", f["stat"])
    (OUT / "windows.json").write_text(json.dumps(WINDOWS))
