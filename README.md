# dumpdown

Self-hosted mind dump inbox, local-LLM task triage, and a monthly time audit Sankey from your calendar and timers.

## Development

Requires Node.js 24 (LTS) and npm.

```sh
npm install
npm run dev        # http://localhost:5173
```

The SQLite database lives at `DATABASE_PATH` (default `./data/dumpdown.db`). It is created
on first start, and pending migrations from `src/lib/server/db/migrations/` (numbered
`NNN_name.sql` files) are applied automatically on startup.

Checks (the same ones CI runs):

```sh
npm run lint       # prettier + eslint
npm run check      # svelte-check
npm test           # vitest
npm run build      # production build in ./build
```

Run the production build locally:

```sh
DATABASE_PATH=./data/dumpdown.db ORIGIN=http://localhost:3000 node build   # http://localhost:3000
```

## Configuration

| Variable              | Default                  | Purpose                                                                                                                                          |
| --------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_PATH`       | `./data/dumpdown.db`     | SQLite database file.                                                                                                                            |
| `ORIGIN`              | (from request)           | Public URL of the app, e.g. `http://localhost:3000`. Needed for forms to work over plain HTTP; writes from any other origin are rejected (CSRF). |
| `DUMPDOWN_API_TOKEN`  | (unset)                  | Bearer token for `POST /api/dumps`. The API is disabled (404) while unset.                                                                       |
| `LLM_BASE_URL`        | `http://ollama:11434/v1` | OpenAI-compatible API root used for triage (Ollama, llama.cpp, LM Studio, OpenAI, ...).                                                          |
| `LLM_MODEL`           | `llama3.2`               | Model name sent with each request.                                                                                                               |
| `LLM_API_KEY`         | (unset)                  | Sent as `Authorization: Bearer` when set.                                                                                                        |
| `LLM_TIMEOUT_SECONDS` | `120`                    | How long to wait for one LLM reply.                                                                                                              |
| `ICS_SYNC_MINUTES`    | `60`                     | Minutes between automatic syncs of subscribed ICS calendars; `0` turns automatic sync off.                                                       |
| `TZ`                  | (server zone)            | Time zone for calendar events without one (floating times, all-day events), e.g. `Europe/Berlin`.                                                |
| `BODY_SIZE_LIMIT`     | `512K` (`20M` in Docker) | Largest accepted request body; raise it if a large ICS upload is rejected with 413.                                                              |

## Triage

On **Review**, _Triage all new dumps_ sends each new dump to the configured LLM, which proposes
tasks (title, notes, project, due date). Nothing is saved as a task until you accept it: edit a
proposal and accept it, or reject it. Once every proposal for a dump is reviewed, the dump is
marked triaged. If the LLM finds nothing, the dump stays in the queue until you mark it triaged
or ask again. Invalid replies are retried once. Accepted tasks are on **Tasks**, filterable by
project.

With the bundled Ollama, pull the model first: `docker compose exec ollama ollama pull llama3.2`.
No data leaves your server unless you point `LLM_BASE_URL` at a hosted API.

## Calendars

On **Settings**, add an ICS URL with a name: for example a Nextcloud calendar's export link or
Google Calendar's _secret address in iCal format_ (`webcal://` links work too). It syncs right
away, then every `ICS_SYNC_MINUTES`, or whenever you press _Sync now_. On **Time** you can also
upload an `.ics` file.

Events from the last 13 months to one month ahead become calendar time entries, with recurring
events expanded (including moved, cancelled and excluded instances). Each occurrence is keyed by
its UID and original start, so syncing again updates changed events instead of duplicating them,
and events that disappear from a feed are removed. Entries older than the window are kept as
history. Uploaded files only add and update events, since a file is not a full feed; _Remove
uploaded events_ on **Time** clears them. All-day events are skipped unless you turn on _Import
all-day events_.

ICS links are secrets: the app only shows their host and never logs them. Calendars are the only
URLs the app fetches besides the LLM endpoint.

## Time

**Time** lists a month of entries from every source (calendar, timer, manual, import) with a
badge for each. Timer, manual and imported entries can be edited or deleted; calendar entries
follow their calendar, since the next sync would undo a change.

- **Timer:** start it with a description and project; it shows in the header on every page.
  Only one timer runs at a time, so starting another stops the running one.
- **Manual entry:** add a finished entry with its start and end.
- **CSV import:** upload a _detailed_ report exported from Toggl Track or Clockify, or any CSV
  with a start and an end or a duration (plus optional description and project columns, guessed
  from the header or chosen by name). _Preview_ shows the first rows and any problems without
  saving; rows that cannot be read are listed by line and skipped. Importing the same rows again
  adds nothing. Dates such as `01/02/2026` are read month first unless the file shows otherwise
  or you choose day first.

Times are shown and entered in the server's `TZ` (UTC in Docker unless you set it), and CSV
times without an offset are read in that zone too. Raise `BODY_SIZE_LIMIT` if a large export is
rejected with 413.

## Report

**Report** shows where a month went: an ECharts Sankey from source (Calendar, Timer, Manual,
Import) to category to project, with hours on each link (entries without a project appear by
title), and a table of hours per category and project. Pick a month, and use _Export CSV_ to
download the month's entries with their category and hours. Like **Time**, a month holds the
entries that start in it; a running timer counts once it stops.

Categories and their colors are set on **Settings**, along with rules that assign them. A rule
matches an entry's source, or its project or title by keyword (case-insensitive substring) or
regular expression (case-insensitive). Rules are tried in order and the first match wins; entries
no rule matches are _Uncategorized_. Move a rule up or down to change its precedence.

Calendar blocks often overlap time you tracked (timer, manual or imported entries). The report
shows how much overlaps. By default both are counted; tick _Tracked time wins over calendar_ to
count overlapping time only for the tracked entry. The CSV has the entry's full hours and the
hours counted with the chosen option.

## Capture API

Send a dump from anywhere with `POST /api/dumps` and `Authorization: Bearer $DUMPDOWN_API_TOKEN`.
The body is either plain text or JSON `{"text": "..."}`; the response is `201` with the saved dump.

```sh
curl -X POST http://localhost:3000/api/dumps \
  -H "Authorization: Bearer $DUMPDOWN_API_TOKEN" \
  -H 'Content-Type: text/plain' \
  --data-binary 'call the plumber about the leak'

curl -X POST http://localhost:3000/api/dumps \
  -H "Authorization: Bearer $DUMPDOWN_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"text": "renew passport before March"}'
```

Errors: `401` for a missing or wrong token, `400` for empty text or bad JSON, `415` for other
content types, `404` while the API is disabled.

**iOS Shortcuts:** create a shortcut with _Dictate Text_ (or _Ask for Input_), then _Get Contents
of URL_ with URL `https://your-host/api/dumps`, Method `POST`, a header `Authorization` set to
`Bearer <your token>`, and Request Body `JSON` with a `text` field set to the dictated text. Add it
to the Home Screen or the Action Button for one-tap capture.

## Docker

```sh
docker compose up -d --build                  # app on http://localhost:3000, data in the dumpdown-data volume
docker compose --profile llm up -d --build    # also start a local Ollama at http://ollama:11434
```

Or without compose:

```sh
docker build -t dumpdown .
docker run -d -p 3000:3000 -v dumpdown-data:/data \
  -e ORIGIN=http://localhost:3000 -e DUMPDOWN_API_TOKEN=change-me dumpdown
```

Set `ORIGIN` to the exact URL you open the app at (for example `http://nas.local:3000`);
otherwise saving from the inbox fails with `403 Cross-site POST requests are forbidden`.

The image runs as a non-root user and stores everything in `/data`. `GET /healthz` reports
whether the app and database are up.
