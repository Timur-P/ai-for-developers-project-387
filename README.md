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
