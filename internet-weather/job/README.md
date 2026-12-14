# The internet weather's scheduled job

What a browser can't read, or shouldn't ask for once per viewer, is fetched here
once for everyone and published as small JSON files under `internet-weather/`
on the branch `data` (one commit, force-pushed, no history). The page reads
them from `https://raw.githubusercontent.com/moonlockwood/pages/data/internet-weather/<file>`,
which allows any origin and is cached for 5 minutes.

The job is one of every page's jobs run by `.github/workflows/data.yml`, every
10 minutes (scheduled workflows run only from the default branch). Every
source is asked through the shared polite fetcher, `jobs/fetcher.py`, and has
its line in `sources.json` at the repository's root: its cadence, etiquette,
terms and credit. See `DATA.md`. Python 3 standard library only; no keys, no
accounts, no secrets.

## The files

Every file starts with the same envelope:

- `source`, `about`: whose data, and what every field means;
- `ok`, `error`: whether this run's attempt worked;
- `attemptedAt`: when the job last tried;
- `fetchedAt`: when it last succeeded;
- `refersTo`: the time the data refers to, which is not when it was fetched.

A source that fails keeps its last good data, with that data's own `fetchedAt`
and `refersTo`, and says `ok: false` with the error. A source that never
worked has no data. Nothing stale is ever restamped as fresh.

| file | source (line in `sources.json`) | cadence | holds |
| --- | --- | --- | --- |
| `routing.json` | RIPE RIS update dumps (`ris-dumps`) | every run | per collector: the latest 5-minute dump's UPDATE counts (all, announcing, withdrawing) and per second; a baseline per hour of the week (median and spread over four weeks); `history`: how many of the last four weeks' 672 hours are counted, and how many are gaps |
| `outages.json` | IODA, Georgia Tech (`ioda`) | 30 min | per country: BGP, active probing and darknet, each the newest real point with its time, against the median and spread of its own last 24 hours |
| `tides.json` | Netnod, INEX, LONAP traffic statistics (`ixp-traffic`) | every run (they publish every 5 minutes) | per exchange: the newest bits a second and its time, and its own daily curve (48 half hours, median and spread over the last week's earlier days, remade daily) |
| `births.json` | every usable or qualified CT log in Google's log list (`ct-logs`) | every run | per log: size, the time it refers to, rate since the last reading; the total entries a second; an hour-of-day baseline from the job's own last week |
| `countries.json` | the five RIRs' delegated statistics (`rir-delegated`) | daily | registered country per AS, as merged `[first, last, country]` ranges; `registries`: each one's end date, when its table was read, and this visit's error if it failed |
| `meta.json` | | every run | per source: `ok`, `error`, `attemptedAt`, `fetchedAt`, `refersTo`, failures, and when it will next be tried |
| `state/routing-hours.json` | | every run | the job's own hourly counts for the last four weeks, from which the routing baseline is made |
| `state/registries/<rir>.json` | | daily | each registry's last good table, so one that fails keeps its earlier part and never throws away the other four's |

The routing baseline fits the page's `createBaseline({ slots: 168, periodMs, offsetMs })`
with the values in `routing.json`'s `baselineSlots`; slot 0 is Monday 00:00 UTC.
A slot's `expected` is null until at least two weeks of that hour were counted;
until then the page shows deviation as unknown.

**The backfill.** So the baseline need not wait four weeks, each run also counts
one past dump per hour (the one starting at half past) for the hours of the
last four weeks not yet in the history, oldest first, at most six a run. From
an empty history the 672 hours are counted in 112 runs, about 19 hours at one
run every 10 minutes: every slot holds two weeks after about 9 hours and four
after about 19. After that only an hour the job missed is backfilled. An hour's
rate is the mean of whichever of its dumps were counted (twelve when the job
ran all hour, one when backfilled), so a backfilled hour is a sample of five
minutes standing for the hour; the spread shows how much such samples vary. A
past dump RIS lacks is recorded as a gap and not asked for again.

## Manners

- Every request names the project in its User-Agent, asks for gzip, and is
  made once per cadence for every viewer.
- RIS: only the dumps published since the last run, at most six (30 minutes)
  when catching up, one on the first run. A dump is looked for 6 minutes after
  its window starts; one still missing after 30 minutes is skipped as a gap.
  The backfill adds at most six past dumps a run (each about 5 MB), until its
  672 hours are counted.
- IODA: one call per signal (its raw-signals call takes one datasource),
  every country in each call.
- RIRs: each file once a day.
- Exchanges: each one's last day once a run (about 30 to 50 KB), its last week once a day.
  DE-CIX answers this job's named request with 403 and is not asked again.
- CT logs: the log list and one tree head or checkpoint per log once a run, eight at a time.
  The page asks no log itself.
- The fetcher refuses a source until its cadence in `sources.json` has passed
  since it was last asked, across runs: 8 minutes for the every-run sources,
  28 for IODA, 23 hours 58 for the RIRs (the job runs every 10 minutes, 30 and
  daily, and the scheduler runs a minute or two early or late).
- After a failure a source waits its cadence times 2, 4, 8... up to six hours.

## Running it

    python internet-weather/job/run.py OUT [--cache DIR]
    python -m unittest discover -s internet-weather/job/tests

OUT is the data branch's folder: the files go to `OUT/internet-weather/`, the
fetcher's record to `OUT/fetcher.json`. A second run into the same OUT asks
nothing that is not yet due.

`--cache DIR` keeps the RIR files between local runs (`cache/` here is ignored by git).

## The samples

`samples/` is the job's real files after five runs on 13 Dec 2026 (10:38,
10:52, 11:06, 11:49 and 12:01 UTC) starting from nothing: the routing history
holds the hours counted live and the first 24 backfilled hours, from 15 Nov,
so the baseline is still forming and says so. Births has rates from its two
readings; its baseline and the tides' curves are as the sources' own last
week and the job's own first hour make them. `samples/failed/` is the next run, made
offline from those files with every fetch failing ("network cut for this
demonstration"): routing and outages say `ok: false` with the error, keep their
10:35 and 09:55 data times, and back off. Countries was not due, so it is
unchanged. They were made before the job stopped saying, per log, whether a
browser may read it, so their births files still carry a `cors` field that
nothing reads.
