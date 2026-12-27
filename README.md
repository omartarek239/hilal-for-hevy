# Hilal for Hevy

**Your Hevy routines, ready for Ramadan.** Hilal reads the routines you already run and writes a lighter version for the fast, one short session for the last ten nights, and a week to build back after Eid. English and Arabic.

**[Open the app](https://hilal-for-hevy.vercel.app)** · [See a sample, no account needed](https://hilal-for-hevy.vercel.app/?sample) · [بالعربية](https://hilal-for-hevy.vercel.app/?sample&lang=ar)

Built for Hevy Labs 2026, Niche solution. An independent companion for Hevy, not made or endorsed by Hevy.

![The month](docs/month.jpg)

![The lighter routines](docs/routines.jpg)

## Try it

1. Open the app and press **Connect Hevy**, or **Try a sample** to look around without an account.
2. Choose when you train: before iftar, after iftar, or after taraweeh. Set days, minutes and city.
3. Check the plan. Every set can be put back or taken out.
4. Press **Save**. New routines appear in Hevy in a folder called “Ramadan 2027”.

Your original routines are never changed. Free Hevy accounts hold 4 routines, so they may need to delete one first or follow the plan from the page.

To remove the plan later, delete its routines first, then the folder. Deleting only the folder in Hevy moves its routines to “My Routines”.

## How it decides

| | Before iftar | After iftar | After taraweeh | Week after Eid |
|---|---|---|---|---|
| Working sets kept | 60% | 70% | 65% | 75% |
| Weight | same | same | same | same |
| Reps | 1–2 fewer | same | same | same |
| Rest | +30 s | same | same | same |

- It uses the routines you ran in the last six weeks (or the last six weeks you logged, after a longer break), your usual weekdays, and your own minutes per set to fit the time you have.
- Your heaviest sets stay. Drop sets are the first to go, then the lightest sets. Sets to failure become normal sets.
- The last ten nights get one full-body session, twice, placed so that neither falls on an odd night. The evening of day 20 is already the night of the 21st, so it stays free too.
- Timed and distance sets before iftar get about a quarter shorter, at the same pace.
- Day one is free, and so are the first two days of Eid.
- A bar for each muscle shows the weekly sets kept, with a line at one third.

**What is evidence and what is choice.** A trial of 40 men training in Ramadan found no loss of muscle or strength, and slightly better strength when training after iftar ([Triki 2023](https://pubmed.ncbi.nlm.nih.gov/37068775/)). A second trial by the same group also found better strength gains after iftar and did not report muscle size ([Triki 2024](https://pubmed.ncbi.nlm.nih.gov/39628468/)). After a 16-week programme, a third of that training kept muscle for 32 weeks in adults aged 20 to 35 ([Bickel 2011](https://pubmed.ncbi.nlm.nih.gov/21131862/)). The exact percentages above are coaching choices. No study sets them.

## Privacy

No database, no analytics, no AI provider. The plan is worked out in your browser. The access token stays in an HttpOnly cookie for an hour at most, and the refresh token is discarded. See [privacy.html](privacy.html).

Scopes: `read-workout`, `read-exercise`, `modify-routine` (which includes reading routines).

## Run it yourself

Python 3.10 or newer, nothing to install.

```
python tests/fake_hevy.py      # the whole app against a stand-in for Hevy, at http://127.0.0.1:5179
python tests/test_server.py    # server tests
```

Engine tests run in the browser at `/tests/engine.html`.

For the real API, create an OAuth app at [developers.hevy.com/apps](https://developers.hevy.com/apps) with the redirect URI `https://your-domain/api/callback`, and set `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET` and `APP_BASE_URL`. The repo deploys to Vercel as it is.

| File | Job |
|---|---|
| `engine.js` | The planning rules, as pure functions |
| `app.js`, `i18n.js`, `app.css` | The page, in two languages |
| `api/index.py` | Sign-in and a narrow bridge to the Hevy API |
| `demo.js` | The sample lifter |

MIT licence. The Alexandria font is under the [SIL Open Font License](fonts/OFL.txt).
