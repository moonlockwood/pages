# Data: how the pages ask, and how to add a source or a page

The rule: be responsible and careful, and never hammer anything. However many
people are watching, no source is asked more often than its line allows.

## The pieces

- `sources.json` is the one registry. Each source has one line: its id, name,
  endpoint, kind, cadence, etiquette, terms, credit, and the pages that use it.
  `assets` lists the files the pages load that are not data (code, type, map
  geometry, the project's own places), each with its credit. Every one is
  served from the site itself: third-party code, type and geometry are pinned
  in `vendor/` with their licences (see `vendor/README.md`), never loaded from
  a CDN, which a blocker or a browser's protections may refuse.
- A source is one of two kinds.
  - A **stream** is built for public clients (a WebSocket, an event stream).
    Each viewer's browser opens it, with one narrow subscription. Its cadence
    is the least time between a browser's reconnects.
  - A **polled** source is asked only by the scheduled job, once for every
    viewer, and never by a page. Its cadence is the least time, in seconds,
    between two visits of the job. One visit may make the several requests its
    etiquette describes.
- `jobs/fetcher.py` is the one polite fetcher. A page's job asks a polled
  source only through `Fetcher.visit(id, work)`. It refuses (nothing asked)
  until the cadence has passed since the last visit, and after a failure it
  backs off: the cadence times 2, 4, 8... up to six hours. It names the project
  in its User-Agent and asks for gzip. Its record of every source (last asked,
  last worked, failures, next allowed) is `fetcher.json` on the data branch, so
  the refusal holds from run to run.
- `.github/workflows/data.yml` runs every page's job, `<page>/job/run.py`, every
  10 minutes. Each job writes its files under `<page>/` on the branch `data`.
  The branch is published as one commit with no history, even when a job
  failed, so what was asked stays recorded. A page reads its files from
  `https://raw.githubusercontent.com/moonlockwood/pages/data/<page>/`.

## Adding a source

1. Read its terms and its published limits. Note what it asks of clients: a
   User-Agent, a contact, a client name, a limit a day.
2. Add its line to `sources.json`.
   - The cadence is the least time between asks, never less than the source
     publishes or asks for. The scheduler runs a minute or two early or late,
     so for a source the job should ask every run, set it a little under the
     run's 10 minutes (480 seconds is used today).
   - The credit's text is the words the page shows, exactly.
   - The pages list names every page that uses it.
3. A polled source: ask it from the page's job through the fetcher, under the
   line's id. A page never asks it; the page reads the job's file.
4. A stream: open it from the page, narrowly, and reconnect no sooner than its
   cadence, backing off.
5. Show the credit on the page.

A polled source belongs to one page's job. If another page needs it, that
page reads the first job's file rather than asking again.

## Adding a page

1. The page lives in its own folder, `<page>/`, with an `index.html` that shows
   the credit of each source it uses.
2. If it needs polled data, its job is `<page>/job/run.py`, run as
   `python <page>/job/run.py OUT`, where OUT is the data branch's folder. It
   writes only under `OUT/<page>/`. It names its sources in a `SOURCES`
   mapping (each with the `id` of its line) and asks them only through
   `jobs/fetcher.py`. The workflow finds it by its path; nothing else to
   register.
3. Add the page's name to the `pages` of each line it uses.

## The tests

    python -m unittest discover -s jobs/tests
    node --test jobs/tests/

The first fail when:

- a page's code holds the address of a polled source;
- the fetcher would ask a source sooner than its cadence or its backoff, or a
  page's job run again at once asks anything, or a page's job reaches the
  network other than through the fetcher;
- a source in use has no line, a line has no credit, or a line's credit is not
  on its page.

They read the addresses written in the code. The second watches each page
at run time: it opens the page in headless Edge, muted, for two minutes and
records every request the page makes, and every request of each worker the
page starts: dedicated, shared and service workers, and a worker's own
workers. Each is held before it runs until its requests are watched. It fails
if any goes anywhere but a stream's host, the site's own files (any page's,
and `vendor/`), or the data branch. A request to anywhere else is blocked
before it leaves the machine. It catches what the first cannot: an address a
page or its worker takes from data while it runs. It proves itself on a
broken page, written for the test into a folder outside the site, whose
dedicated, shared and service workers each ask an unregistered host; all
three must be caught. It needs Microsoft Edge.

Each page's own tests run beside its code: for the internet weather,
`python -m unittest discover -s internet-weather/job/tests` and, in
`internet-weather/`, `node --test tests/`; for the DSN page,
`node --test dsn/tests/`; for the weather above the weather,
`python -m unittest discover -s weather-above/job/tests` and, in
`weather-above/`, `npm test`; for the solar system, `node --test solar-system/tests/`
(it needs Edge).
