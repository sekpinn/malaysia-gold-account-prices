# Malaysia gold account prices

**Page:** https://sekpinn.github.io/malaysia-gold-account-prices/ (Gold Sheet: today's three readings side by side, the ranking, history and where each price came from).

A free, open log of the gold prices that Malaysian banks publish for their gold investment accounts. It is collected three times a day, every day, by GitHub Actions.

| Reading (Malaysia time) | First pull | First retry | Final retry |
|---|---|---|---|
| Morning | 11:35 am | 12:35 pm | 1:35 pm |
| Afternoon | 4:00 pm | 5:00 pm | 6:00 pm |
| Overnight | 10:00 pm | 11:00 pm | Midnight the following day |

GitHub can delay a start. Each attempt accepts a start within 40 minutes of its target. Once a reading publishes at least one usable price, its remaining retries skip. Missing accounts stay blank. After three unsuccessful attempts the reading stays blank, and the next reading starts on its own schedule.

GitHub's cron also stayed silent for this new repository, so the main timer is `clock.yml`: a chain of ticks about 41 minutes apart, each held by the 40-minute wait timer on the `clock` environment (no runner is used while waiting). A tick that wakes up to 45 minutes before a reading sleeps until that minute and starts the price run; every price run restarts the clock if no tick is waiting. Cron stays as a second trigger; duplicates do nothing. `run_at_myt` records when each run actually happened.

## Data

- `data/prices.csv` holds every run, one row per account per source. `data/page.csv` is the lighter copy the web page loads (counted prices, plus every row of the last two days).
- If an account gets no price for a week, or a bank page stops being read, the run opens a GitHub issue labelled `health` (GitHub emails the owner) and closes it when prices return.
- `data/latest.json` holds the most recent run.

| Column | Meaning |
|---|---|
| `run_at_myt` | When this log read the page (Malaysia time) |
| `session` | The schedule slot: `am` (11:35 run; any run 06:00–15:29), `afternoon` (4pm run; 15:30–21:29) or `overnight` (10pm run; 21:30–05:59) |
| `key` | Stable id for the account, e.g. `uob`, `maybank-miga-i` |
| `source` | `official` (the bank's own page) or `rates.my` (aggregator) |
| `bank_sells_rm_g` | What a customer **pays to buy** 1 gram (RM) |
| `bank_buys_rm_g` | What a customer **gets when selling** 1 gram (RM) |
| `spread_pct` | (buy − sell) ÷ buy × 100 |
| `quoted_at` | The price time as the source states it. A page can stay unchanged for days, so check this column |
| `estimated` | `true` when rates.my marks the price as estimated |
| `after_hours` | `true` for CIMB's evening rate (spread of RM10/g or more), quoted after about 5pm |
| `price_time_myt` | The source's time as `YYYY-MM-DD HH:MM` Malaysia time: when the bank set the price, or when rates.my last checked |
| `status` | `used` = the price that counts for this account at this reading (one per account at most). `agrees` / `differs` = rates.my checked against a fresh bank price (more than 0.1% apart = differs). `stale` = not set on that day, never compared. `estimated` = rates.my marks it as an estimate |

## Sell prices and underlying gold

Select **Sell gold** to rank payouts from highest to lowest. The gap is (highest buyback − account buyback) ÷ highest buyback. The calculator shows indicative ringgit proceeds for grams sold before fees. The board, history, source check and time-of-day averages follow the selected side. EasiGold uses its published small-transaction tier, and Maybank MIGA-i uses its below-100g tier.

Each successful bank pull saves one row to `data/benchmark.csv` and embeds it in `data/latest.json`. Join by `run_at_myt` and `session`. The collector reads [Gold API spot XAU in USD per troy ounce](https://api.gold-api.com/price/XAU) alongside the banks and converts it with [ECB daily USD/MYR via Frankfurter](https://api.frankfurter.dev/v2/rate/USD/MYR?providers=ECB), dividing by 31.1034768 grams per troy ounce. The CSV records both inputs, their source times and the actual retrieval time. The latest available gold or FX observation may predate the run, particularly outside market hours. An unavailable source leaves an explicit gap. Earlier readings have no recorded benchmark.

The embedded [ICE gold reference on TradingView](https://www.tradingview.com/symbols/XAUMYRG/?exchange=FX_IDC) is denominated in MYR per gram. Its timestamp is independent of the scheduled bank readings.

## Use the data
```python
import pandas as pd

url = "https://raw.githubusercontent.com/sekpinn/malaysia-gold-account-prices/main/data/prices.csv"
df = pd.read_csv(url, parse_dates=["run_at_myt"])

# 11:35am buy price per account, one row per day: only the prices that count
am = df[(df.session == "am") & (df.status == "used")]
daily = am.pivot_table(index=am.run_at_myt.dt.date, columns="key", values="bank_sells_rm_g", aggfunc="last")

# % above the cheapest account each morning
print(daily.div(daily.min(axis=1), axis=0).sub(1).mul(100).round(2))
```

## Sources

| Account | Source |
|---|---|
| UOB Gold Savings Account | UOB's rates feed (`uob.com.my/wsm/stayinformed.do?path=gia`) |
| Public Bank GIA | pbebank.com gold rates page |
| CIMB eGIA (CIMB Clicks) | cimb.com.my gold rates page: the daytime price, and the evening rate after about 5pm |
| Maybank GIA, MIGA-i (below 100 g) | maybank2u.com.my gold and silver rates page. It often refuses automated requests; rates.my covers it then |
| RHB Paper Gold, RHB iGold (CMMCA-i) | rhbgroup.com precious metals rates page, each with its own update time |
| Bank Islam BIGA-i | bankislam.com product page |
| BSN MyGold Account-i | bsn.com.my product page |
| Bank Muamalat Gold-i Account and EasiGold | [Bank Muamalat daily gold price](https://www.muamalat.com.my/gold-investment/muamalat-gold-i-account/), using the account row and the EasiGold tier below RM15,000 |
| Cross-check and fallback | rates.my gold page (MBSB PrimeGold-i qualifies only with a fresh, non-estimated quote. Public Gold is a non-bank provider) |

**Which price counts** (`gold_log/choose.py`): every source is read at every run. A bank's own page states when its price was set, so it is the source of truth; a price set on an earlier day is `stale` and never compared (a late 10pm run after midnight still counts as that evening). rates.my only states when it last checked, so it is used only when the bank's page cannot be read, or is stale while rates.my shows a different price, and only if it is not estimated and was checked within 3 hours.

**Evening rate:** CIMB's daytime spread is under RM10/g. After about 5pm it quotes a wider evening spread; that is the real price at 10pm, so it counts and is flagged `after_hours`.

Not covered: KFH, TNG e-Mas, Bank Rakyat, HSBC and OCBC, which publish no public price.

## Notes

- cimb.com.my sends an incomplete certificate chain. `certs/` holds the missing public intermediate (GlobalSign GCC R46 OV TLS CA 2025, from secure.globalsign.com). It is used only if normal verification fails, and the chain must still reach a trusted root.

- Every price here is an indicative price as published. Banks say to check the live price in their app before trading.
- This project is not affiliated with any bank and is not financial advice.
- Run it yourself with `python scrape.py` (Python 3.10+, standard library only). Test with `python -m unittest discover -s tests`.
- Optional: set the repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to get a short summary in Telegram after each run.
- GitHub pauses scheduled workflows in a repository with no activity for 60 days. The workflow re-enables itself once a week (Sunday night) and its data commits count as activity; if it is ever paused anyway, re-enable it in the Actions tab.

Licence: CC0 1.0 (public domain) for both the code and the data.
