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

## Triage

On **Review**, _Triage all new dumps_ sends each new dump to the configured LLM, which proposes
tasks (title, notes, project, due date). Nothing is saved as a task until you accept it: edit a
proposal and accept it, or reject it. Once every proposal for a dump is reviewed, the dump is
marked triaged. If the LLM finds nothing, the dump stays in the queue until you mark it triaged
or ask again. Invalid replies are retried once. Accepted tasks are on **Tasks**, filterable by
project.

With the bundled Ollama, pull the model first: `docker compose exec ollama ollama pull llama3.2`.
No data leaves your server unless you point `LLM_BASE_URL` at a hosted API.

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
