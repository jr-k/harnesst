.PHONY: dev-stack migrate dev-backend dev-frontend dev build sandbox-image up down reset rebuild desktop-runtime desktop-dev desktop-dist

dev-stack:
	mkdir -p .runtime/dbhub
	docker compose -f docker-compose.dev.yml up -d --remove-orphans

dev-backend: dev-stack
	until docker exec harnesst-postgres pg_isready -q; do sleep 0.5; done
	cd backend && uv run alembic upgrade head
# --timeout-graceful-shutdown: a reload must not wait forever on the chat
# page's long-lived protocol SSE session (POST /threads/{id}/stream/events);
# uvicorn otherwise blocks the restart until every client disconnects.
	cd backend && uv run uvicorn app.main:app --reload --timeout-graceful-shutdown 5

dev-frontend:
	cd web && npm i
	@echo "Waiting for backend to be ready..."
	@t=0; until curl -sf -o /dev/null http://localhost:8000/docs; do \
		t=$$((t+1)); \
		if [ $$t -ge 600 ]; then echo "Backend still not ready after 5 minutes — check the dev-backend logs."; exit 1; fi; \
		sleep 0.5; \
	done
	cd web && npm run dev

dev:
	make -j 3 dev-stack dev-backend dev-frontend

build: sandbox-image
	docker compose build

# The sandboxes' default image, built on this machine: OpenSandbox only pulls
# it when the Docker daemon does not already have it.
sandbox-image:
	docker build -t ghcr.io/jr-k/harnesst-sandbox:latest backend/sandbox-image

rebuild:
	docker compose build --no-cache

up:
	docker compose up -d

down:
	docker compose down

reset:
	docker compose down -v --remove-orphans

# Desktop app (desktop/): bundles Python, PostgreSQL and the web server for
# the current platform. `desktop-runtime PARTS="web backend"` redoes only those.
desktop-runtime:
	cd desktop && npm i && node tools/prepare-runtime.mjs $(PARTS)

desktop-dev:
	cd desktop && npm start

desktop-dist: desktop-runtime
	cd desktop && npm run dist
