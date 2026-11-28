# Developer commands (plan Section 17). Run from the repo root.

.PHONY: api test lint format

api: ## Run the FastAPI dev server with reload on http://localhost:8000
	cd backend && uv run uvicorn --factory app.main:create_app --reload

test: ## Run all tests
	cd backend && uv run pytest

lint: ## Lint, format-check and type-check
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy .

format: ## Apply ruff's import sorting and formatting
	cd backend && uv run ruff check --select I --fix . && uv run ruff format .
