# AGENTS.md

## Project
- Учебный проект Хекслета «Календарь звонков» (бронирование календаря). Не переименовывать репозиторий и `.github/workflows/hexlet-check.yml` — на них завязаны автотесты Хекслета.

## Agent skills

### Issue tracker

Issues and specs are tracked in [this repository's GitHub Issues](https://github.com/Timur-P/ai-for-developers-project-387/issues). See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles use their default label names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout with a root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

## Стек
- Backend: Node.js 22.20.0, Fastify 5, TypeScript. Исходники — `backend/src/`, точки входа — `src/server.ts` и `src/app.ts`.
- Frontend: React + Vite + Material UI (MUI), инициализирован через Vite (React/TS).
- Контракт API: TypeSpec → OpenAPI → openapi-typescript + openapi-fetch.
- Прямые зависимости всех workspace фиксируются без `^`/`~`; общий lockfile npm workspaces — корневой `package-lock.json`.

## Команды
- `npm ci` — воспроизводимая установка зависимостей всех workspace из корня по `package-lock.json`.
- `npm run dev` — одновременный запуск frontend и backend.
- `npm run dev:server` — backend в watch-режиме на `http://localhost:3000`.
- `npm run build` — генерация OpenAPI/SDK и production-сборка frontend/backend.
- `npm run openapi:generate` — повторная генерация OpenAPI и frontend SDK из TypeSpec.
- `npm run openapi:check` — генерация и проверка чистого diff для `openapi/openapi.yaml` и `frontend/src/client/api.d.ts`.
- `npm run lint` — ESLint и проверка форматирования Prettier для frontend/backend.
- `npm run typecheck` — проверка чистой генерации OpenAPI/SDK и типов frontend/backend через `tsc`.
- `npm run test` — Vitest для frontend и backend; unit, repository, API и jsdom UI-тесты.
- `npm run test:e2e` — production-сборка и Playwright Chromium против настоящего backend с изолированными портами и файловой SQLite; требуется `npx playwright install chromium` после установки зависимостей.
- `npm run test:docker` — сборка production-образа, HTTP health/homepage, создание данных через owner API, restart с тем же временным volume, проверка сохранности и полный cleanup.
- `npm run check` — строго последовательный запуск `lint -> typecheck -> test`; любая ошибка завершает команду с ненулевым кодом.

### Backend
- `npm run dev -w backend` — запуск с перезагрузкой через `tsx watch`.
- `npm run build -w backend` — очистка `backend/dist/`, компиляция TypeScript и копирование миграций в `backend/dist/`.
- `npm run start -w backend` — запуск собранного `dist/server.js`.
- `npm run typecheck -w backend` — проверка типов без генерации JS.
- Healthcheck: `GET http://localhost:3000/health` → `200 {"status":"ok"}`.

### Docker
- `docker build -t call-calendar .` — сборка единого образа с production-сборками frontend и backend.
- `docker run --rm -p 3000:3000 -e PORT=3000 call-calendar` — запуск приложения на `http://localhost:3000`.
- В образе по умолчанию используются `PORT=3000` и `DATABASE_PATH=:memory:`; внешние сервисы и БД не требуются, данные хранятся в памяти процесса.
- Проверки после запуска: `curl --fail http://localhost:3000/` и `curl --fail http://localhost:3000/health`.

## CI
- `.github/workflows/check.yml` последовательно запускает `npm run build`, `npm run check`, `npm run test:race`, `npm run test:e2e` и `npm run test:docker` на Node.js 22.20.0 для pull request и push в `main`, предварительно устанавливая Playwright Chromium. Retry отключены, браузерные артефакты загружаются при падении.
- `.github/workflows/hexlet-check.yml` запускается на каждый push/tag и вызывает `hexlet/project-action@release` с секретом `HEXLET_ID`. Не удалять и не редактировать.
- `.github/workflows/kimi.yml` запускает Kimi Code CLI 2.10.2 по командам `/oc` и `/opencode` в новых комментариях Issues/PR. Доверенный автор — только `Timur-P`; PR из fork отклоняются в preflight до выдачи секретов модели и PAT. Для каждого PR действует лимит 3 попыток по максимальному `run_attempt` каждого run, включая Re-run и текущую попытку; Issues и независимое ревью бюджет не расходуют. Agent job получает 45 минут, вызов модели — 40 минут; checkpoint push выполняется до длительных проверок, а после ошибки workflow сохраняет уже созданные коммиты feature-ветки. Отдельный job с `if: always()` публикует `limit_exhausted`, `timeout`, `infra` или `agent_failed` с SHA и ссылкой на логи.
- `.github/workflows/kimi-triage.yml` запускает предварительный разбор новых Issues от `Timur-P` на `issues: opened`, пропускает ботов и Issues с метками опубликованных спецификаций/подготовленных тикетов из `docs/agents/triage-labels.md`. Агент только читает репозиторий и готовит один комментарий с вопросами и следующим шагом; timeout — 10 минут, concurrency — по репозиторию и номеру Issue.
- `.github/workflows/kimi-review.yml` независимо проверяет точный head SHA недрафтовых PR от `Timur-P` в текущем репозитории на `opened`, `synchronize`, `reopened` и `ready_for_review`. Ревьюер использует подготовленный workflow контекст и `REVIEW.md`, не выполняет Bash/Write/Edit и публикует результат только через обёртку; timeout — 20 минут, concurrency отменяет устаревшее ревью по номеру PR.
- `.github/workflows/pr-browser.yml` запускает существующие Playwright-сценарии с trace `on` против production-сборки и настоящего backend на точном head SHA доверенного PR. Артефакт `pr-browser-<PR>-<run ID>` с SHA и результатами загружается через `if: always()`.
- `.github/workflows/kimi-audit.yml` ежедневно в 06:17 Europe/Moscow и по `workflow_dispatch` собирает Lighthouse-отчёт либо использует фиксированный demo fixture. Fingerprint приложения, нормализованного пути и audit ID предотвращает дубли Issues; один служебный журнал хранит итог каждого run. Права — `contents: read`, `issues: write`; отчёты остаются в `RUNNER_TEMP` и загружаются artifact на 30 дней.

## Правила для агента
- Все коммиты оформляются по Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:` и т.д.). Пример: `feat: add booking form`.
- Каждый коммит реализации ссылается на тикет, который закрывает, в формате Conventional Commits. Пример: `feat: запись на свободный слот (#12)`.
- Не менять имя репозитория и путь к workflow Хекслета.
- Любые изменения проверять сборкой (`npm run build`) перед коммитом.
- Не добавлять тяжёлые зависимости без явной необходимости; Material UI (MUI) — единственный UI-кит.

## Что не делать
- Не писать общие советы по React/JS — они очевидны из стека.
- Не создавать README/инструкции вне `AGENTS.md` без запроса.
