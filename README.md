# movie-recommender

A full-stack movie recommendation app: a FastAPI backend, a React single-page app, and Supabase (Postgres with pgvector, Auth, Storage), with a content-based recommender built on TMDB data.

Work in progress. The full README arrives in Milestone 10; until then, [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) describes the project.

## Local setup

### Prerequisites

- Git
- Docker Desktop, running
- [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 for you)
- Node.js 22 (`.nvmrc`; for example `nvm use`)
- [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)

### First run

```sh
git clone https://github.com/aansar06/movie-recommender.git
cd movie-recommender

# Environment: copy the example and fill in the values.
cp .env.example .env
#   ENVIRONMENT=development
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres

# Dependencies
(cd backend && uv sync)
(cd frontend && npm ci)

# Local Supabase (Postgres + pgvector, Auth, Storage), then the migrations
supabase start
make migrate
```

`supabase status` prints the local database URL if you need it again.

### Google sign-in (optional)

Email sign-in works with no extra setup. For Google sign-in locally, create your own OAuth client once:

1. In Google Cloud, set up the OAuth consent screen (External, in Testing) and add your Google account as a test user.
2. Create an OAuth client of type **Web application** with the JavaScript origin `http://localhost:5173` and the redirect URI `http://127.0.0.1:54321/auth/v1/callback`.
3. Put its ID and secret in `.env` as `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`, then restart with `supabase stop && supabase start`.

This client is for local use only; production has its own (plan A54).

### Everyday commands

| Command | Does |
| --- | --- |
| `make api` | Run the API with reload on http://localhost:8000 (health check: `/api/v1/health`) |
| `make web` | Run the frontend on http://localhost:5173 |
| `make test` | Backend and frontend tests (backend integration tests need `supabase start`) |
| `make lint` | ruff, mypy, eslint and tsc |
| `make format` | Apply ruff's formatting to the backend |
| `make api-types` | Regenerate the frontend's API types after changing the API (CI fails if they're out of date) |
| `supabase stop` | Stop the local Supabase containers |

### Troubleshooting

- **`supabase start` fails with `docker-credential-desktop` not found (macOS).** Docker Desktop's helper isn't on your `PATH`. Add this to `~/.zshrc` and open a new terminal:

  ```sh
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
  ```

- **`/api/v1/health` returns 503 `database_unavailable`.** The local database isn't running, or `DATABASE_URL` in `.env` is wrong. Run `supabase start`, then check `supabase status`.

## License

[MIT](LICENSE)
