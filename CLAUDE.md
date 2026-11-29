# Movie Recommender

Full-stack movie recommendation app: FastAPI backend, React SPA, Supabase (Postgres + pgvector, Auth, Storage), TMDB data, content-based recommender. It is a portfolio project, so the owner must be able to explain every line in an interview.

**`docs/PROJECT_PLAN.md` is the source of truth.** Read the relevant section before starting any task. Section 21 holds the amendments and open questions; where the log and an older sentence disagree, the log wins.

## Rules

- Follow **Confirmed** decisions exactly. Do not substitute libraries, services or approaches.
- Do not decide **Deferred** items or open questions. Build them as settings and ask the owner.
- If something is not covered by the plan, ask. Do not invent requirements.
- Propose any new decision or plan amendment and wait for approval before writing it.
- Build in milestone order (Section 20). One subtask at a time: implement, test, verify, then wait for the owner's confirmation.
- Every subtask ships with tests. It is not done until they pass locally and CI is green on its group's PR.
- Never commit secrets, `.env` files, MovieLens data or real TMDB data. Only the synthetic fixture is committed.
- Prefer clear, conventional, well-named code over clever code. Comments explain why, and cite the plan section for non-obvious choices.

## Workflow

- Propose a group of related subtasks from one milestone, and say which push mode you recommend. Wait for the owner to approve the group; the owner may ask to split it.
- Each group gets one branch (named like `m1/clean-checkout`) and one PR. Never commit to `main` directly.
- Commit each subtask only after the owner approves it, with one commit per subtask. Plan amendments get their own commits.
- Default push mode: push the group once, after its last subtask is committed, then open the PR. For risky or unfamiliar groups: open a draft PR after the first subtask and push after each one, then mark it ready at the end. The branch may be pushed at any time as a backup; no CI runs until a PR exists.
- A fix to an already-committed subtask gets its own commit naming the subtask. Never force push.
- Each group PR's description lists its subtasks with their commits and any open CodeQL alerts.
- The owner merges with a merge commit, never a squash, once CI is green.
- Never push, merge, or change GitHub settings without asking, except pushing a group's branch as a backup (A31). Opening a PR still needs the owner's OK.
- Add a regression test for every bug fixed.

## Stack

- Backend: Python 3.12, FastAPI, Pydantic, SQLAlchemy 2.x (2.0-style API) async + asyncpg, numpy, scikit-learn, fastembed (ONNX). No PyTorch.
- Frontend: React, TypeScript (strict), Vite, React Router, TanStack Query, Tailwind, shadcn/ui, lucide-react. supabase-js is for auth only; all data goes through the API.
- Database: Supabase Postgres + pgvector. Schema changes are SQL files in `supabase/migrations/` and must be backward compatible.
- Tooling: uv, ruff, mypy, pytest, httpx, respx; npm, eslint, Vitest, React Testing Library, MSW; Playwright.

## Conventions

- Layering: routers (HTTP only) → services (business logic) → repositories (queries). No SQL in routers, no HTTP concerns in services.
- All tunable numbers live in settings, never as literals.
- API errors are always `{"code": "...", "message": "..."}`. The user id comes from the verified token, never from the URL.
- `build_vector` is the only code that builds movie vectors.
- Tests are deterministic: fixed seeds, no live network calls. Integration tests use the local Supabase database, not mocks.
- Frontend design: the frontend-design skill owns visual direction; UI/UX Pro Max is used only for UX rules, accessibility and stack guidance.

## Commands

| Command | Does |
| --- | --- |
| `supabase start` | Local Postgres, Auth, Storage and test inbox (needs Docker running) |
| `make migrate` | Apply migrations to the local database |
| `make api` | Run FastAPI with reload |
| `make web` | Run the Vite dev server |
| `make test` | Backend and frontend tests |
| `make lint` | ruff, mypy, eslint, tsc |
