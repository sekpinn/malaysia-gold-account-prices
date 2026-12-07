# Malaysia gold account prices

**Chart:** https://sekpinn.github.io/malaysia-gold-account-prices/ (morning, afternoon or overnight runs; RM per gram or % above the cheapest account).

A free, open log of the gold prices that Malaysian banks publish for their gold investment accounts. It is collected three times a day, every day, by GitHub Actions.

| Run (Malaysia time) | Session |
|---|---|
| about 11:35 am | `am` |
| about 4:00 pm | `afternoon` |
| about 10:00 pm | `overnight` |

GitHub can start scheduled runs late or occasionally skip one, so each slot has a backup run about 40 minutes later that does nothing if the main run already logged. `run_at_myt` records when each run actually happened.

## Data

- `data/prices.csv` holds every run, one row per account per source.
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
| `after_hours` | `true` for prices that are not daytime prices (see below) |

## Use the data
```python
import pandas as pd

url = "https://raw.githubusercontent.com/sekpinn/malaysia-gold-account-prices/main/data/prices.csv"
df = pd.read_csv(url, parse_dates=["run_at_myt"])

# Morning buy price per account, one row per day (daytime prices only)
am = df[(df.session == "am") & (df.estimated == False) & (df.after_hours == False)]
am = am.sort_values("source").drop_duplicates(["run_at_myt", "key"])  # "official" sorts before "rates.my"
daily = am.pivot_table(index=am.run_at_myt.dt.date, columns="key", values="bank_sells_rm_g", aggfunc="last")

# % above the cheapest account each morning
print(daily.div(daily.min(axis=1), axis=0).sub(1).mul(100).round(2))
```

## Sources

| Account | Source |
|---|---|
| UOB Gold Savings Account | UOB's rates feed (`uob.com.my/wsm/stayinformed.do?path=gia`) |
| Public Bank GIA | pbebank.com gold rates page |
| CIMB Clicks / Branch | cimb.com.my gold rates page. It only shows the 5:10 pm price, so these rows are always `after_hours` |
| Bank Islam BIGA-i | bankislam.com product page |
| BSN MyGold Account-i | bsn.com.my product page |
| UOB, CIMB, Maybank GIA and MIGA-i, Public Bank, RHB, BSN, Bank Islam, MBSB, Public Gold | rates.my gold page, which refreshes about every 30 minutes from 9am to 6pm |

**After-hours rule:** CIMB's daytime spread is under RM10/g. A CIMB quote with a spread of RM10/g or more is evening pricing and is flagged `after_hours`.

Not covered: KFH, TNG e-Mas, Bank Rakyat, HSBC and OCBC, which publish no public price. Maybank's own page does not respond to scripts, so Maybank comes through rates.my.

## Notes

- cimb.com.my sends an incomplete certificate chain. `certs/` holds the missing public intermediate (GlobalSign GCC R46 OV TLS CA 2025, from secure.globalsign.com). It is used only if normal verification fails, and the chain must still reach a trusted root.

- Every price here is an indicative price as published. Banks say to check the live price in their app before trading.
- This project is not affiliated with any bank and is not financial advice.
- Run it yourself with `python scrape.py` (Python 3.10+, standard library only). Test with `python -m unittest discover -s tests`.
- Optional: set the repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to get a short summary in Telegram after each run.
- GitHub pauses scheduled workflows in a repository with no activity for 60 days. The workflow re-enables itself on every run to prevent this; if it is ever paused anyway, re-enable it in the Actions tab.

Licence: CC0 1.0 (public domain) for both the code and the data.
