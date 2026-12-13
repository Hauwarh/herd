"""Fetch Solana-ecosystem token data from CoinGecko and cache it to data/raw/.

Reads COINGECKO_API_KEY from the environment (or a local .env file).
Auto-detects Pro/Analyst (pro-api.coingecko.com, x-cg-pro-api-key) vs Demo
(api.coingecko.com, x-cg-demo-api-key). With no key it uses the keyless public API
slowly. The key is never written to disk or logged.
"""
import json, os, sys, time, pathlib
import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
RAW.mkdir(parents=True, exist_ok=True)
N_TOKENS = int(os.environ.get("HERD_N_TOKENS", "150"))
DAYS = int(os.environ.get("HERD_DAYS", "120"))


def load_env():
    p = ROOT / ".env"
    if p.exists():
        for line in p.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))


def detect():
    key = os.environ.get("COINGECKO_API_KEY", "").strip()
    if not key:
        return "https://api.coingecko.com/api/v3", {}, 6.5, "public"
    for base, hdr, gap, name in [
        ("https://pro-api.coingecko.com/api/v3", "x-cg-pro-api-key", 0.4, "pro"),
        ("https://api.coingecko.com/api/v3", "x-cg-demo-api-key", 2.2, "demo"),
    ]:
        try:
            r = requests.get(base + "/ping", headers={hdr: key}, timeout=20)
            if r.status_code == 200:
                return base, {hdr: key}, gap, name
        except requests.RequestException:
            pass
    sys.exit("COINGECKO_API_KEY was rejected by both Pro and Demo endpoints")


load_env()
BASE, HEADERS, GAP, PLAN = detect()
print(f"CoinGecko plan detected: {PLAN}")
_last = [0.0]


def get(path, params=None, tries=6):
    for i in range(tries):
        wait = GAP - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            r = requests.get(BASE + path, params=params, headers=HEADERS, timeout=30)
        except requests.RequestException as e:
            print("  network error", e); time.sleep(5 * (i + 1)); continue
        if r.status_code == 200:
            return r.json()
        if r.status_code in (429, 500, 502, 503, 504):
            back = 15 * (i + 1)
            print(f"  {r.status_code} on {path}, backing off {back}s"); time.sleep(back); continue
        print(f"  {r.status_code} on {path}: {r.text[:120]}")
        return None
    return None


def cached(name, fn, max_age_h):
    p = RAW / name
    if p.exists() and (time.time() - p.stat().st_mtime) < max_age_h * 3600:
        return json.loads(p.read_text())
    data = fn()
    if data is not None:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data))
    return data


def main():
    markets = []
    for page in (1, 2):
        m = get("/coins/markets", {"vs_currency": "usd", "category": "solana-ecosystem",
                                   "order": "market_cap_desc", "per_page": 250, "page": page,
                                   "price_change_percentage": "7d,30d"})
        markets += m or []
    (RAW / "markets.json").write_text(json.dumps(markets))
    print("markets:", len(markets))
    # SOL itself is the market benchmark; make sure it is present
    if not any(c["id"] == "solana" for c in markets):
        s = get("/coins/markets", {"vs_currency": "usd", "ids": "solana"})
        markets = (s or []) + markets

    chosen, details = [], {}
    for c in markets:
        if len(chosen) >= N_TOKENS:
            break
        if not c.get("market_cap"):
            continue
        cid = c["id"]
        d = cached(f"coin/{cid}.json", lambda: get(f"/coins/{cid}", {
            "localization": "false", "tickers": "false", "market_data": "false",
            "community_data": "false", "developer_data": "false", "sparkline": "false"}), 24 * 7)
        if not d:
            continue
        cats = [x for x in (d.get("categories") or []) if x]
        mint = (d.get("platforms") or {}).get("solana") or ""
        if cid != "solana" and not mint:
            continue  # only tokens that actually live on Solana
        low = " ".join(cats).lower()
        if "stablecoin" in low:
            continue  # stablecoins don't move, so they carry no co-movement signal
        details[cid] = {"categories": cats, "mint": mint, "symbol": c["symbol"], "name": c["name"],
                        "image": c.get("image"), "market_cap": c.get("market_cap"),
                        "price": c.get("current_price"),
                        "chg7d": c.get("price_change_percentage_7d_in_currency"),
                        "chg30d": c.get("price_change_percentage_30d_in_currency")}
        chosen.append(cid)
    print("solana tokens chosen:", len(chosen))

    for i, cid in enumerate(chosen):
        mc = cached(f"chart/{cid}.json", lambda: get(f"/coins/{cid}/market_chart",
                    {"vs_currency": "usd", "days": DAYS, "interval": "daily"}), 20)
        if i % 25 == 0:
            print(f"  charts {i}/{len(chosen)}")
        if mc:
            details[cid]["has_chart"] = True
    (RAW / "tokens.json").write_text(json.dumps({"fetched_at": int(time.time()), "plan": PLAN,
                                                  "days": DAYS, "tokens": details}, indent=0))
    print("done")


if __name__ == "__main__":
    main()
