# Contributing to dumpdown

Thanks for helping! dumpdown aims to stay small, readable and easy to self-host, so the bar for
a change is "does it help self-hosters, and is it simple?".

## Reporting bugs and asking for features

Use the issue templates. For a bug, tell us how you run dumpdown (Docker image tag or commit,
LLM server and model), what you did, what you expected and what happened. Logs help too: run
`docker compose logs app`. Never paste your `DUMPDOWN_API_TOKEN`, `LLM_API_KEY` or ICS URLs,
because ICS links are secrets.

Please report security problems privately through
[GitHub security advisories](https://github.com/rootstrap/dumpdown/security/advisories/new),
not in a public issue.

## Setting up

You need Node.js 24 and npm. Docker is optional and only needed to test the image.

```sh
npm install
DUMPDOWN_DEMO=1 DATABASE_PATH=./data/demo.db npm run dev   # http://localhost:5173 with sample data
```

`better-sqlite3` builds a native module if no prebuilt binary matches your platform, so you may
need `python3`, `make` and a C++ compiler.

## Making a change

- **Discuss first:** open or comment on an issue before starting anything large, so we can agree
  on the approach.
- **Keep it focused:** one pull request per topic, following the existing code style.
- **Code layout:** server code goes in `src/lib/server/`, with plain functions that take a
  `better-sqlite3` database. Routes stay thin.
- **Schema changes:** add a new numbered migration in `src/lib/server/db/migrations/`. Never edit
  one that has shipped.
- **Tests:** add Vitest specs next to the code (`*.spec.ts`). Use `createTestDb()` from
  `src/lib/server/testing/db.ts` for an in-memory database.
- **Documentation:** update the README when behavior, configuration or the UI changes. If the UI
  changes visibly, refresh the screenshots with `npm run screenshots`. It needs Google Chrome, or
  set `CHROME_PATH`.
- **Privacy:** no telemetry, and no network calls beyond the user-configured LLM endpoint and ICS
  URLs.

Before opening a pull request, run the same checks as CI:

```sh
npm run lint       # prettier + eslint (npm run format fixes formatting)
npm run check      # svelte-check
npm test           # vitest
npm run build
```

CI also builds the Docker image and checks that it starts on an empty volume.

## Releases

Maintainers tag a release `vX.Y.Z` on `main`. The release workflow then publishes
`ghcr.io/rootstrap/dumpdown` for `linux/amd64` and `linux/arm64`, tagged `X.Y.Z`, `X.Y`, `X` and
`latest`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
