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

Запуск разрешён только логину `Timur-P`. Боты, ответы агента и комментарии без команды игнорируются; редактирование комментария не создаёт повторный запуск. Отдельный preflight без `KIMI_CODE_API_KEY` и PAT определяет тип объекта и отклоняет PR из fork до checkout с `AGENT_GITHUB_TOKEN` и до вызова модели. Для agent job действуют timeout 45 минут и concurrency с отменой предыдущего запуска по паре «репозиторий + номер Issue/PR». При реализации агент публикует checkpoint после каждого связного коммита и обязательно до длительных проверок; финальные проверки дожидаются завершения foreground-задач.

### Лимит интерактивных запросов в Pull Request

На один PR допускаются **3 запроса** человека `Timur-P`: команды `/oc` и `/opencode` в `issue_comment` на PR и `pull_request_review_comment`. Обычные Issues и независимое авторевью `kimi-review.yml` этот бюджет не расходуют. Новый PR получает отдельный бюджет по своему номеру.

Попытка — это `run_attempt` текущего `kimi.yml`. Для каждого run с меткой `kimi-pr#<номер>` учитывается максимальный `run_attempt`, включая текущий запуск. Отменённые, timed out и завершившиеся ошибкой попытки тоже считаются. Re-run увеличивает `run_attempt`, поэтому повторное выполнение расходует бюджет и не позволяет обойти лимит. Источник истины — история Actions и шаги авторизации, доступные только для чтения через `GITHUB_TOKEN`; редактируемые комментарии PR и меняющийся head SHA идентификатором бюджета не являются. `AGENT_GITHUB_TOKEN` не получает права Actions.

После исчерпания лимита модель и checkout с PAT не запускаются. Отдельный job без модели публикует `reason: limit_exhausted`, актуальный head SHA, ссылку на текущий Actions run и статус «нужен человек». Сбои завершаются отчётами `timeout` (отдельный вызов ограничен 40 минутами), `infra` или `agent_failed`; каждый отчёт содержит SHA и ссылку на логи соответствующей попытки. Если агент завершился ошибкой после создания feature-ветки, workflow дополнительно публикует её существующие коммиты как checkpoint и добавляет ветку и SHA в отчёт. Незакоммиченные файлы автоматически не добавляются.

Алгоритм находится в `.github/scripts/kimi-pr-budget.mjs`; фикстурные unit-тесты запускаются командой `npm run test:kimi-pr-budget` и входят в `npm run check`.

Необходимые GitHub Actions Secrets:

- `KIMI_CODE_API_KEY` — ключ Kimi Code API, созданный в [Kimi Code Console](https://www.kimi.ai/code/console);
- `AGENT_GITHUB_TOKEN` — токен checkout, push и создания PR.

Обычные Issues и комментарии используют автоматический `GITHUB_TOKEN`. Значения секретов не хранятся в `.github/kimi/config.toml`. Аутентификация выполняется только ключом из Kimi Code Console; локальные OAuth credentials не переносятся.

Ограничения Kimi отличаются от OpenCode `external_directory`: вместо отдельного параметра используются deny-правила `Read`/`Write`/`Edit` для секретов, SSH/cloud credentials, системных и пользовательских каталогов, а также deny-правила опасных команд. Чтение `~/.agents/skills` разрешено. Это практические ограничения инструментов, а не полная изоляция файловой системы; основные границы — ephemeral runner, allowlist автора, запрет fork, минимальные GitHub permissions и deny-правила.

### Автоматический triage новых Issues

Workflow `.github/workflows/kimi-triage.yml` выполняет предварительный разбор только при событии `issues: opened`. Автозапуск разрешён для Issues авторства `Timur-P`; боты игнорируются. До установки CLI и вызова модели preflight пропускает Issues с меткой `ready-for-agent`: этой меткой `to-spec` помечает опубликованные спецификации, а `to-tickets` — подготовленные тикеты. Единый список пропусков зафиксирован в `docs/agents/triage-labels.md` и переменной `TRIAGE_SKIP_LABELS`.

Для job установлен timeout 10 минут. Concurrency действует по паре «репозиторий + номер Issue», поэтому разборы разных Issues не блокируют друг друга. Workflow имеет только права `contents: read` и `issues: write`; используются автоматический `GITHUB_TOKEN` и секрет `KIMI_CODE_API_KEY`.

Результат появляется одним комментарием в новом Issue. Журнал и ошибки запуска доступны в **Actions → Kimi Issue Triage** (workflow `kimi-triage`). Автотриаж изучает существующую функциональность, задаёт конкретные вопросы и предлагает следующий шаг. Спецификацию, декомпозицию на тикеты и реализацию человек запускает отдельно через `/oc`, например `/oc to-spec по этому Issue`, и обсуждает результат до начала реализации.

### Независимое ревью Pull Requests

Шаблон `.github/pull_request_template.md` связывает PR с исходным обращением, спецификацией, тикетами и комментарием согласования, а также требует результаты проверок, сценарии, анализ риска и план отката. Обязательные критерии календаря и формат подтверждённых замечаний зафиксированы в `REVIEW.md`.

Workflow `.github/workflows/kimi-review.yml` запускается на `pull_request` при `opened`, `synchronize`, `reopened` и `ready_for_review`. Draft PR пропускаются. Проверяются только PR авторства `Timur-P`, head repository которых совпадает с текущим репозиторием; fork не получает секрет модели. Действуют timeout 20 минут и concurrency по номеру PR с отменой устаревшего ревью. Права: `contents: read`, `issues: read`, `actions: read`, `checks: read`, `statuses: read`, `pull-requests: write`.

Checkout выполняется на `github.event.pull_request.head.sha`. Workflow сохраняет фактический `git rev-parse HEAD`, собирает описание и diff PR, комментарии, связанные тикеты, исходное обращение, спецификацию, согласование и результаты CI. Новая изолированная сессия Kimi использует `.github/kimi/review-config.toml`: `Bash`, `Write` и `Edit` запрещены. `AGENT_GITHUB_TOKEN` не передаётся. Ревью публикуется одним комментарием в PR через `GITHUB_TOKEN`; журнал находится в **Actions → Kimi PR Review**.

### Браузерная проверка Pull Requests

Workflow `.github/workflows/pr-browser.yml` запускается на тех же событиях и с теми же ограничениями доверенного PR. Ему нужен только `contents: read`; модель и секреты Kimi/PAT не используются. Команды проверки:

```bash
npm ci
npx playwright install --with-deps chromium
npm run test:e2e -- --trace on
```

Последняя команда выполняет production-сборку и запускает существующие Playwright-сценарии в Chromium против настоящего backend с изолированной файловой SQLite. Trace включается и для успешных сценариев. Облачный деплой не выполняется.

Результат находится в **Actions → PR Browser → конкретный run → Artifacts**, в артефакте `pr-browser-<номер PR>-<run ID>`. Он загружается также при failed run и содержит `summary.md`, `checked-sha.txt`, `metadata.txt`, `browser-tests.txt`, код результата и доступные Playwright trace/screenshots. Перед принятием результата нужно сравнить SHA в комментарии ревью, `summary.md` и `checked-sha.txt` с head SHA PR; локально его показывает `git rev-parse HEAD`. Номер PR и run ID в имени артефакта отличают текущий прогон от предыдущих версий.

### Регулярный аудит приложения

Workflow `.github/workflows/kimi-audit.yml` запускается ежедневно в **06:17 по Москве**: `cron: "17 6 * * *"`, `timezone: "Europe/Moscow"`. GitHub может задерживать schedule при высокой нагрузке, поэтому для сдачи используется ручной запуск: **Actions → Kimi Scheduled Audit → Run workflow**, ветка `main`. Параметр `demo=false` выполняет обычный аудит; `demo=true` использует неизменный искусственный отчёт `audit/fixtures/lighthouse-demo.json`, не обращается к приложению и создаёт только явно обозначенные учебные задачи с меткой `demo`.

Для обычного запуска задайте `APP_URL` в **Settings → Secrets and variables → Actions → Variables**. Это публичный адрес проверяемого приложения. При отсутствии переменной подготовка завершается infra-ошибкой до вызова модели. Lighthouse `12.8.2` и LHCI `0.15.1` закреплены. Недоступность приложения записывается как «нет данных» и не трактуется как отсутствие дефектов.

Права workflow: только `contents: read` и `issues: write`. `GITHUB_TOKEN` используется для Issues и комментариев, `KIMI_CODE_API_KEY` — для модели; `AGENT_GITHUB_TOKEN` не передаётся. Общий concurrency group `kimi-audit-${{ github.repository }}` с `cancel-in-progress: false` исключает параллельные аудиты репозитория.

До вызова модели `.github/scripts/kimi-audit-report.mjs` нормализует находки. Реальный fingerprint вычисляется из приложения, нормализованного пути страницы и Lighthouse audit ID; score, время, run ID и другие меняющиеся значения в него не входят. Demo-находка имеет фиксированный `audit-demo-lcp-home-v1`. Workflow заранее сопоставляет fingerprint с открытыми и закрытыми Issues, а агент повторяет проверку перед созданием задачи. Повторная находка попадает в журнал со ссылкой на существующую задачу, но не создаёт дубль или одинаковый комментарий.

Постоянный результат каждого запуска публикуется в одном Issue **«Журнал регулярных аудитов»** со стабильным скрытым маркером: дата, режим, итог, Actions run и ссылки на задачи. Полный Lighthouse JSON, summary, fingerprints и `agent-final.md` находятся в **Actions → Kimi Scheduled Audit → run → Artifacts**, артефакт `kimi-audit-<run ID>-<attempt>` хранится 30 дней. Сгенерированные файлы остаются в `RUNNER_TEMP` и не попадают в Git.

#### Фактические результаты demo-проверки

- Первый запуск: [Actions run 51435788620](https://github.com/Timur-P/ai-for-developers-project-387/actions/runs/51435788620) — успешно создана учебная задача [#17](https://github.com/Timur-P/ai-for-developers-project-387/issues/17).
- Повторный запуск: [Actions run 51436679911](https://github.com/Timur-P/ai-for-developers-project-387/actions/runs/51436679911) — успешно обработана та же demo-находка.
- Созданная учебная задача: [#17 «Учебная задача: LCP главной страницы (demo)»](https://github.com/Timur-P/ai-for-developers-project-387/issues/17).
- Журнал аудитов: [#16 «Журнал регулярных аудитов»](https://github.com/Timur-P/ai-for-developers-project-387/issues/16).

Внутри первого прогона исходный отчёт и вывод агента находятся в **Artifacts → `kimi-audit-51435788620-1`**: `lighthouse.json` — исходный учебный Lighthouse-отчёт, `agent-final.md` — финальный вывод агента. Повторный запуск нашёл существующую задачу #17 по fingerprint `audit-demo-lcp-home-v1`, не создал дубль и не добавил одинаковый комментарий; ссылка на существующую задачу записана в журнал #16.

### Личные выводы по работе агента

1. **Что агент понял сам, а что пришлось уточнить.** Агент самостоятельно нашёл существующий путь «Комментарий» через форму, API, SQLite и карточку владельца и увидел, что он скрыт внутри «Деталей встречи». Я уточнил продуктовые границы: нужна отдельная необязательная тема, одна строка до 200 символов, пробелы по краям удаляются, бронирование без темы и конфликт интервалов не меняются.
2. **Переход с OpenCode и реакция на 429.** Kimi Code CLI выбрал, чтобы локально и в CI работал один агент с одинаковыми скиллами. После ошибки 429 я не стал обновлять CLI: оставил закреплённую версию `2.10.2`, но заменил `kimi-k3.1-pro` и Moonshot Open Platform endpoint на `kimi-for-coding`, `https://api.kimi.ai/coding/v1` и `KIMI_CODE_API_KEY`, чтобы использовать квоту подписки Kimi Code.
3. **Что показал реальный сбой.** Первый 10-минутный timeout оборвал реализацию после локальных коммитов, но до push, и работа на runner потерялась. После этого я увеличил вызов до 40 минут при 45 минутах на job, потребовал checkpoint push до длительных проверок и добавил сохранение уже созданных коммитов при ошибке.
4. **Какие ограничения усилил.** Fork PR отклоняется до выдачи секрета модели и PAT; независимое ревью работает read-only с запрещёнными `Bash`, `Write` и `Edit`; на PR действует лимит 3 попыток по `run_attempt`, включая Re-run и cancelled; аудит дедуплицирует Issues по приложению, пути и Lighthouse audit ID. Повторный demo-запуск подтвердил это на задаче #17 без дубля.
5. **Что я оставил за человеком.** Я сам согласовал спецификацию #4 и тикеты #5–#7, отдельно уточнил добавление кнопки возврата в PR #13 и разбирал замечания. Merge PR #13 выполнял вручную после сверки head SHA, успешных CI и авторевью, браузерного артефакта с тем же SHA и демонстрации `limit_exhausted`.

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
