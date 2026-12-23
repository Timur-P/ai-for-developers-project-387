# Календарь звонков (продолжение)

[![hexlet-check](https://github.com/Timur-P/ai-for-developers-project-387/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/Timur-P/ai-for-developers-project-387/actions)

Интегрируйте работу агентов в GitHub проект

Учебный проект Хекслета: https://ru.hexlet.io/programs/ai-for-developers
Как это должно работать: https://files.hexlet.app/a/2ipc5m

## Открыть приложение

Публичный задеплоенный сервис: **https://call-calendar-vs84.onrender.com/**

## Стек

- Node.js 22.20.0, Fastify, TypeScript.
- React, Vite, Material UI (MUI).
- TypeSpec → OpenAPI → openapi-typescript + openapi-fetch.

## Установка

```bash
git clone https://github.com/Timur-P/ai-for-developers-project-387.git
cd ai-for-developers-project-387
npm ci
```

## Использование

Для одновременного запуска фронтенда и бекенда в режиме разработки:

```bash
npm run dev
```

Frontend доступен на http://localhost:5173, backend — на http://localhost:3000.

Проверки и production-сборка:

```bash
npm run check
npm run build
```

Запуск в Docker:

```bash
docker compose up --build
```

Приложение будет доступно на http://localhost:3000.

## Kimi Code CLI в GitHub Actions

Workflow `.github/workflows/kimi.yml` использует **Kimi Code CLI вместо OpenCode**, чтобы локально и в CI работал один и тот же агент. Устанавливаются закреплённый npm-пакет `@moonshot-ai/kimi-code@2.10.2`, Node.js 24 и модель `kimi-for-coding`. Используется Kimi Code API с Base URL `https://api.kimi.ai/coding/v1` и квота подписки Kimi Code, а не pay-as-you-go Kimi Open Platform.

Агент запускается по новым комментариям:

- `issue_comment` — в обычных Issues и в обсуждении Pull Request;
- `pull_request_review_comment` — в комментариях к коду Pull Request.

Доступны две исторические команды-алиаса: `/oc` и `/opencode`. Обе фактически запускают Kimi Code CLI. Например:

```text
/oc explain this issue
```

Финальный ответ публикуется комментарием в том же Issue или PR. Журнал запуска находится в **Actions → Kimi Code → Run Kimi Code CLI**; полный `stream-json` сохраняется в JSONL-файл внутри временного каталога runner.

Запуск разрешён только логину `Timur-P`. Боты, ответы агента и комментарии без команды игнорируются; редактирование комментария не создаёт повторный запуск. Отдельный preflight без `KIMI_CODE_API_KEY` и PAT определяет тип объекта и отклоняет PR из fork до checkout с `AGENT_GITHUB_TOKEN` и до вызова модели. Для agent job действуют timeout 15 минут и concurrency с отменой предыдущего запуска по паре «репозиторий + номер Issue/PR».

Необходимые GitHub Actions Secrets:

- `KIMI_CODE_API_KEY` — ключ Kimi Code API, созданный в [Kimi Code Console](https://www.kimi.ai/code/console);
- `AGENT_GITHUB_TOKEN` — токен checkout, push и создания PR.

Обычные Issues и комментарии используют автоматический `GITHUB_TOKEN`. Значения секретов не хранятся в `.github/kimi/config.toml`. Аутентификация выполняется только ключом из Kimi Code Console; локальные OAuth credentials не переносятся.

Ограничения Kimi отличаются от OpenCode `external_directory`: вместо отдельного параметра используются deny-правила `Read`/`Write`/`Edit` для секретов, SSH/cloud credentials, системных и пользовательских каталогов, а также deny-правила опасных команд. Чтение `~/.agents/skills` разрешено. Это практические ограничения инструментов, а не полная изоляция файловой системы; основные границы — ephemeral runner, allowlist автора, запрет fork, минимальные GitHub permissions и deny-правила.

## Подключение MCP Render

Конфигурация сервера находится в `.kimi-code/mcp.json`; секреты в репозитории не хранятся.

### Через OAuth

Не задавайте переменную окружения `RENDER_API_KEY`. В Kimi Code выполните:

```text
/mcp-config login render
```

Откройте появившуюся ссылку в браузере, войдите в Render и подтвердите доступ. Проверить состояние подключения можно командой `/mcp`.

### Через API key

Конфигурация читает ключ из переменной окружения `RENDER_API_KEY`. Завершите текущую сессию Kimi Code, затем в терминале выполните:

```bash
read -rsp "Render API key: " RENDER_API_KEY; echo
export RENDER_API_KEY
kimi
```

Ключ вводится скрыто и не записывается в `.kimi-code/mcp.json`.

## История проекта

- [Исходный репозиторий ai-for-developers-project-386](https://github.com/Timur-P/ai-for-developers-project-386).
- [Исходная спецификация первого проекта](https://github.com/Timur-P/ai-for-developers-project-386/issues/15).
- [ADR первого проекта](https://github.com/Timur-P/ai-for-developers-project-386/tree/main/docs/adr).
- [GLOSSARY.md первого проекта](https://github.com/Timur-P/ai-for-developers-project-386/blob/main/GLOSSARY.md).

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
