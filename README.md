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
DATABASE_PATH=./data/dumpdown.db node build   # http://localhost:3000
```

## Docker

```sh
docker compose up -d --build                  # app on http://localhost:3000, data in the dumpdown-data volume
docker compose --profile llm up -d --build    # also start a local Ollama at http://ollama:11434
```

Or without compose:

```sh
docker build -t dumpdown .
docker run -d -p 3000:3000 -v dumpdown-data:/data dumpdown
```

The image runs as a non-root user and stores everything in `/data`. `GET /healthz` reports
whether the app and database are up.
