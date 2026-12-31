# Local container shortcuts. Run `make` or `make help` to list targets.
SUPABASE := npx supabase
COMPOSE  := docker compose

.DEFAULT_GOAL := help
.PHONY: help docker up dev down stop restart rebuild logs ps status shell env \
        reset migration studio mail cron-morning cron-lunch cron-dinner cron-night cron-career \
        test build install

help: ## List available targets
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

# ---------- stack ----------
docker: ## Start Colima if the Docker daemon isn't running
	@docker info >/dev/null 2>&1 || colima start

up: docker ## Start Supabase + app in the background (http://localhost:3000)
	@# Retry once: on a cold start the db container can report "not ready" the first time
	@$(SUPABASE) start || (sleep 5 && $(SUPABASE) start)
	@sh scripts/docker-env.sh
	$(COMPOSE) up --build -d
	@echo "App: http://localhost:3000  ·  Studio: http://127.0.0.1:54323  ·  Mail: http://127.0.0.1:54324"

dev: docker ## Same as `up` but attached, with app logs in the terminal (Ctrl+C stops the app)
	@$(SUPABASE) start || (sleep 5 && $(SUPABASE) start)
	@sh scripts/docker-env.sh
	$(COMPOSE) up --build

down: ## Stop the app container and local Supabase (data is kept)
	-$(COMPOSE) down
	-$(SUPABASE) stop

stop: ## Stop only the app container (Supabase keeps running)
	$(COMPOSE) down

restart: ## Restart the app container
	$(COMPOSE) restart web

rebuild: env ## Rebuild the app image and recreate it (after package.json or .env.local changes)
	$(COMPOSE) up --build -d --force-recreate

logs: ## Follow app logs
	$(COMPOSE) logs -f web

ps: ## Show app container status
	$(COMPOSE) ps

status: ## Show local Supabase status, URLs and keys
	$(SUPABASE) status

shell: ## Open a shell inside the app container
	$(COMPOSE) exec web sh

env: ## Regenerate .env.docker from local Supabase + .env.local
	@sh scripts/docker-env.sh

# ---------- database ----------
reset: ## Drop and recreate the local DB from migrations + seed data
	$(SUPABASE) db reset

migration: ## New migration file: make migration name=add_something
	@test -n "$(name)" || (echo "Usage: make migration name=<snake_case_name>" && exit 1)
	$(SUPABASE) migration new $(name)

studio: ## Open Supabase Studio
	open http://127.0.0.1:54323

mail: ## Open the local inbox (Mailpit)
	open http://127.0.0.1:54324

# ---------- crons (Vercel crons don't fire locally) ----------
cron-morning: ## Send the morning push reminder now
	@sh scripts/cron-local.sh reminders morning
cron-lunch: ## Send the lunch push reminder now
	@sh scripts/cron-local.sh reminders lunch
cron-dinner: ## Send the 19:00 push reminder now
	@sh scripts/cron-local.sh reminders dinner
cron-night: ## Send the bedtime push reminder now
	@sh scripts/cron-local.sh reminders night
cron-career: ## Run the Career radar cron now
	@sh scripts/cron-local.sh career

# ---------- host tooling ----------
install: ## npm install on the host
	npm install

test: ## Run unit tests (vitest) on the host
	npm test

build: ## Production build on the host
	npx next build
