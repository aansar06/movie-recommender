# Developer commands (plan Section 17). Run from the repo root.

.PHONY: migrate api web test test-backend test-frontend lint lint-backend lint-frontend format

migrate: ## Apply pending migrations to the local Supabase database (needs `supabase start`)
	supabase migration up

api: ## Run the FastAPI dev server with reload on http://localhost:8000
	cd backend && uv run uvicorn --factory app.main:create_app --reload

web: ## Run the Vite dev server on http://localhost:5173
	cd frontend && npm run dev

test: test-backend test-frontend ## Run all tests (backend integration tests need `supabase start`)

test-backend:
	cd backend && uv run pytest

test-frontend:
	cd frontend && npm test

lint: lint-backend lint-frontend ## Lint, format-check and type-check everything

lint-backend:
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy .

lint-frontend:
	cd frontend && npm run lint && npm run typecheck

format: ## Apply ruff's import sorting and formatting (backend)
	cd backend && uv run ruff check --select I --fix . && uv run ruff format .
