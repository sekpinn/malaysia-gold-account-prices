# Malaysia gold account prices

**Page:** https://sekpinn.github.io/malaysia-gold-account-prices/ (Gold Sheet: today's three readings side by side, the ranking and where each price came from).

A free-to-view tracker of the gold prices that Malaysian banks publish for their gold investment accounts. It is collected three times a day, every day, by GitHub Actions.

| Reading (Malaysia time) | First pull | First retry | Final retry |
|---|---|---|---|
| Morning | 11:35 am | 12:35 pm | 1:35 pm |
| Afternoon | 4:00 pm | 5:00 pm | 6:00 pm |
| Overnight | 10:00 pm | 11:00 pm | Midnight the following day |

GitHub can delay a start. Each attempt accepts a start within 40 minutes of its target. Once a reading publishes at least one usable price, its remaining retries skip. Missing accounts stay blank. After three unsuccessful attempts the slot stays blank and the next reading starts on its own schedule. Late and retried readings keep their scheduled slot. A midnight retry goes under the prior evening in the board and chart. `run_at_myt` remains the real pull time in both CSVs. The board allows up to 10 extra minutes after the final start window for processing and publication.

GitHub's cron also stayed silent for this new repository, so the main timer is `clock.yml`: a chain of ticks about 41 minutes apart, each held by the 40-minute wait timer on the `clock` environment (no runner is used while waiting). A tick that wakes up to 45 minutes before a reading sleeps until that minute and starts the price run; every price run restarts the clock if no tick is waiting. Cron stays as a second trigger; duplicates do nothing. `run_at_myt` records when each run actually happened.

A separate heartbeat workflow checks the clock every four hours, restarts a stopped chain, and fails visibly in Actions if the public feed goes 36 weekday hours without a reading. The collector contacts independent sources concurrently. Before replacing the displayed trading day it recovers any missing encrypted archives from the current snapshot. A successful snapshot update followed by an interrupted Git push can therefore be repaired on the next job without collecting different prices. An open page checks for new readings every five minutes while visible and retries after temporary network failures.

## Current readings and historical downloads

[Gold Sheet](https://sekpinn.github.io/malaysia-gold-account-prices/) displays the latest trading day's bank buy and sell quotes. Historical readings are free to view and download.

- [Bank buy and sell prices](https://sekpinn.github.io/malaysia-gold-account-prices/history/bank-prices.csv)
- [Underlying gold benchmarks](https://sekpinn.github.io/malaysia-gold-account-prices/history/gold-benchmark.csv)

Join both files by `run_at_myt` and `session`. The benchmark converts Gold API USD per troy ounce to MYR per gram using the ECB daily USD/MYR rate via Frankfurter. It includes the source timestamps and started after the bank log. Each successful run checks the bank and benchmark CSV rows against its captured reading before publishing it and also writes an encrypted backup.

## Sources

| Account | Source |
|---|---|
| UOB Gold Savings Account | UOB's rates feed (`uob.com.my/wsm/stayinformed.do?path=gia`) |
| Public Bank GIA | pbebank.com gold rates page |
| CIMB eGIA (CIMB Clicks) | cimb.com.my gold rates page: the daytime price, and the evening rate after about 5pm |
| Maybank GIA, MIGA-i (below 100 g) | maybank2u.com.my gold and silver rates page. The collector retries its public counter-rate page and tries the same URL in the runner’s standard browser after a timeout. If both fail, the source table shows the error and labels any qualifying rates.my fallback |
| RHB Paper Gold, RHB iGold (CMMCA-i) | rhbgroup.com precious metals rates page, each with its own update time |
| HSBC Gold Account | [HSBC Malaysia FX board](https://www.hsbc.com.my/investments/products/foreign-exchange/currency-rate/), dated indicative GLD bid/offer per 0.10 troy ounce, converted to RM/gram. Transactions are branch-only. |
| Bank Islam BIGA-i | bankislam.com product page |
| BSN MyGold Account-i | bsn.com.my product page |
| Bank Muamalat Gold-i Account and EasiGold | [Bank Muamalat daily gold price](https://www.muamalat.com.my/gold-investment/muamalat-gold-i-account/), using the account row and the EasiGold tier below RM15,000 |
| Cross-check and fallback | rates.my gold page (MBSB PrimeGold-i qualifies only with a fresh, non-estimated quote. Public Gold is a non-bank provider) |

**Which price counts** (`gold_log/choose.py`): every source is read at every run. A bank's own page states when its price was set, so it is the source of truth; a price set on an earlier day is `stale` and never compared (a late 10pm run after midnight still counts as that evening). rates.my only states when it last checked, so it is used only when the bank's page cannot be read, or is stale while rates.my shows a different price, and only if it is not estimated and was checked within 3 hours.

**Evening rate:** CIMB's daytime spread is under RM10/g. After about 5pm it quotes a wider evening spread; that is the real price at 10pm, so it counts and is flagged `after_hours`.

Not covered: KFH, TNG e-Mas, Bank Rakyat and OCBC, which publish no public price.

## Notes

- cimb.com.my sends an incomplete certificate chain. `certs/` holds the missing public intermediate (GlobalSign GCC R46 OV TLS CA 2025, from secure.globalsign.com). It is used only if normal verification fails, and the chain must still reach a trusted root.

- Every price here is an indicative price as published. Banks say to check the live price in their app before trading.
- This project is not affiliated with any bank and is not financial advice.
- Run it yourself with `python scrape.py` (Python 3.10+, standard library only). Test with `python -m unittest discover -s tests`.
- Optional: set the repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to get a short summary in Telegram after each run.
- GitHub pauses scheduled workflows in a repository with no activity for 60 days. The workflow re-enables itself once a week (Sunday night) and its data commits count as activity; if it is ever paused anyway, re-enable it in the Actions tab.

Source code licence: CC0 1.0. Historical CSVs are freely accessible from the links above.
