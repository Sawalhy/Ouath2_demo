.PHONY: doctor deps up down migrate test test-ci restart logs

# Check all dependencies and prompt for installation if missing
doctor:
	@echo "=== Checking dependencies ==="
	@command -v docker >/dev/null 2>&1 || { \
		echo "❌ Docker is not installed."; \
		echo "   Install from: https://docs.docker.com/get-docker/"; \
		exit 1; \
	}
	@echo "✅ Docker: $$(docker --version)"
	@docker compose version >/dev/null 2>&1 || { \
		echo "❌ Docker Compose is not available."; \
		echo "   It should come with Docker Desktop, or install the plugin:"; \
		echo "   https://docs.docker.com/compose/install/"; \
		exit 1; \
	}
	@echo "✅ Docker Compose: $$(docker compose version --short)"
	@docker info >/dev/null 2>&1 || { \
		echo "❌ Docker daemon is not running."; \
		echo "   Please start Docker Desktop or the Docker service."; \
		exit 1; \
	}
	@echo "✅ Docker daemon is running"
	@test -f .env || { \
		echo "❌ .env file is missing."; \
		echo "   Run: cp env.example .env"; \
		exit 1; \
	}
	@echo "✅ .env file exists"
	@echo "=== All dependencies OK ==="

# Verify dependencies and show ready message
deps: doctor
	@echo ""
	@echo "Ready to run! Use 'make up' to start services."

# Start database and app services
up: doctor
	docker compose up -d db app
	@echo ""
	@echo "Services started. App available at http://localhost:3000"
	@echo "Use 'make logs' to view logs, 'make down' to stop."

# Stop all services and remove volumes
down:
	docker compose down -v

# Run database migrations
migrate:
	docker compose run --rm app npx prisma db push

# Run integration tests
test: doctor
	docker compose run --rm test

# CI-style test (builds and exits with test status code)
test-ci:
	docker compose up --build --exit-code-from test test

# Restart app (useful after .env changes)
restart:
	docker compose restart app

# View app logs
logs:
	docker compose logs -f app
