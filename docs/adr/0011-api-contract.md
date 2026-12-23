# API-контракт записи на звонок

API использует REST-ресурсы под `/api`, JSON и TypeSpec как единственный источник схем. Публичные операции ограничиваются каталогом, слотами, созданием записи и read-only подтверждением; управление владельца защищено cookie-сессией, CSRF и проверкой источника.

## Considered Options

- RPC-маршруты и префикс `/api/v1` отклонены: ресурсная модель лучше выражает операции, а версионирование уже обеспечивает сам OpenAPI-контракт.
- Unix milliseconds в публичном API отклонены: RFC 3339 `date-time` стандартнее для OpenAPI; числовые milliseconds остаются внутренним форматом SQLite.
- RFC 9457 Problem Details отклонён для текущего единственного TypeScript-клиента: компактный JSON envelope проще и не требует второго Content-Type.
- Хранимый per-session CSRF-токен и double-submit cookie отклонены: первый требует восстановления исходного токена, второй добавляет cookie и слабее связан с сессией. Stateless HMAC позволяет безопасному GET вернуть токен без изменения состояния.
- Запрос слотов по одной дате отклонён: ответ за всё окно одновременно даёт доступные даты и слоты без дополнительного ресурса.
- Гранулярные PATCH строк расписания отклонены: полная атомарная замена лучше соответствует модели SQLite и смене часового пояса.
- REST, компактный error envelope, HMAC-CSRF и целиком возвращаемое окно слотов приняты.

## Consequences

### Общие соглашения

- Все ресурсы, кроме `/health`, находятся под `/api`. Поля используют `camelCase`, идентификаторы — UUID-строки, длительности — целые минуты.
- Моменты времени передаются как RFC 3339 `date-time` в UTC с `Z` и миллисекундами, например `2026-12-21T09:00:00.000Z`. Локальная дата календаря имеет формат `YYYY-MM-DD`.
- Одиночная сущность возвращается без `data`-обёртки, коллекции используют `items`, пагинация — `nextCursor`. Создание возвращает `201`, чтение и обновление — `200`, удаление и выход — `204`.
- Все `/api`-ответы имеют `Cache-Control: no-store`. Запросы принимают только JSON UTF-8 размером до 64 KiB; превышение даёт `413 PAYLOAD_TOO_LARGE`, другой Content-Type — `415 UNSUPPORTED_MEDIA_TYPE`.
- Неизвестные поля тела и query отклоняются `400 INVALID_REQUEST`. Malformed JSON даёт `400 MALFORMED_JSON`. Все ошибки, включая ошибки фреймворка, используют общий envelope.
- OpenAPI содержит server URLs `http://localhost:3000` для разработки и `/` для same-origin production. Frontend использует `VITE_API_URL` или текущий origin по умолчанию.

### Ошибки

```json
{
  "error": {
    "code": "SLOT_CONFLICT",
    "message": "Выбранное время больше недоступно. Выберите другое",
    "fieldErrors": [
      {
        "field": "guestPhone",
        "message": "Введите телефон в международном формате"
      }
    ]
  }
}
```

- `code` и безопасное `message` обязательны, `fieldErrors` присутствует только при ошибках полей. HTTP-статус в теле не дублируется; SQL, stack trace, чужие записи и новые слоты не возвращаются.
- `400`: `MALFORMED_JSON`, `INVALID_REQUEST`.
- `401`: `INVALID_CREDENTIALS` при входе, `UNAUTHENTICATED` при отсутствии или истечении сессии.
- `403`: `CSRF_INVALID`, `INVALID_CURRENT_PASSWORD`.
- `404`: `MEETING_TYPE_NOT_FOUND`, `CONFIRMATION_NOT_FOUND`, `NOT_FOUND`.
- `409`: `MEETING_TYPE_UNAVAILABLE`, `MEETING_TYPE_CHANGED`, `SLOT_CONFLICT`, `SLOT_UNAVAILABLE`, `IDEMPOTENCY_KEY_CONFLICT`, `MEETING_TYPE_HAS_BOOKINGS`.
- `422`: `VALIDATION_ERROR`, `SLOT_INVALID`, `INVALID_CURSOR`.
- `429`: `RATE_LIMITED` с `Retry-After`; `503`: `TEMPORARY_UNAVAILABLE` с `Retry-After`; `500`: `INTERNAL_ERROR` без технических деталей.
- Попытки входа ограничиваются по логину и IP, создание и идемпотентные повторы бронирования — по IP.

### Доступ владельца и CSRF

- `POST /api/owner/session` принимает `login` и `password`, проверяет `Origin` и rate limit, возвращает `200` с `csrfToken` и устанавливает session cookie. CSRF-заголовок до создания сессии не требуется.
- `GET /api/owner/session` возвращает `login` и `csrfToken`, не изменяя состояние. `DELETE /api/owner/session` требует CSRF и возвращает `204`.
- `PUT /api/owner/password` принимает `currentPassword` и `newPassword`. Успех атомарно меняет хеш, отзывает все сессии, создаёт новую и возвращает `200` с `csrfToken` и новой cookie. Неверный текущий пароль даёт `403 INVALID_CURRENT_PASSWORD` без выхода; невалидный новый — `422 VALIDATION_ERROR`.
- Изменяющие защищённые запросы требуют `X-CSRF-Token` и проверку источника. Токен — HMAC-SHA-256 от `id_hash` сессии с отдельным секретом `CSRF_SECRET` энтропией не менее 256 бит. Схему сессий SQLite менять не нужно.
- Cookie соответствует ADR-0004: `HttpOnly`, `SameSite=Lax`, `Path=/`, без `Domain`, с `Secure` в production. Браузерный клиент использует `credentials: include`.

### Гостевой каталог и слоты

- `GET /api/meeting-types` возвращает активные типы в порядке `(createdAt, id)` без пагинации. Элемент содержит `id`, `name`, `description`, `durationMinutes`, `createdAt` и вычисляемый `hasAvailableSlots`.
- `GET /api/meeting-types/{meetingTypeId}` возвращает активный тип для прямой страницы записи. Отсутствующий или удалённый даёт `404 MEETING_TYPE_NOT_FOUND`, архивный — `409 MEETING_TYPE_UNAVAILABLE`.
- `GET /api/meeting-types/{meetingTypeId}/slots?timeZone=...` требует IANA-зону гостя и возвращает `timeZone`, полуоткрытое `window { startAt, endAt }` и `days`.
- Каждый элемент `days` содержит локальную `date` и упорядоченные `slots` с `startAt` и `endAt`. Сервер группирует моменты по датам устройства гостя; включаются только даты со слотами, их может быть до 15 внутри 14-дневного окна владельца.
- Пустая доступность возвращает `200` с `days: []`. Ошибки типа совпадают с каталогом, неверная зона — `422 VALIDATION_ERROR`.

### Создание и подтверждение бронирования

- `POST /api/bookings` требует `Idempotency-Key` из `1–255` видимых ASCII-символов без пробелов. Тело содержит `meetingTypeId`, `startAt`, `expectedDurationMinutes` и `guest { name, phone, email?, comment? }`. Отсутствие и `null` необязательных полей нормализуются одинаково.
- Первичное создание возвращает `201`, успешный идемпотентный повтор — `200`. Оба ответа содержат `booking` и новый `confirmationToken`; frontend формирует `/confirmation/{token}`.
- Публичное `booking` содержит `meetingType { name, description, durationMinutes }`, `startAt`, `endAt`, `status = 'confirmed'`. Внутренний UUID и контакты не возвращаются.
- Ошибки создания соответствуют ADR-0006: `400` для схемы, `422` для данных и невалидного слота, `404` для отсутствующего типа, `409` для архива, изменённой длительности, занятости и ключа, `429` и `503` для временных ограничений.
- `GET /api/confirmations/{token}` возвращает то же публичное `booking` без контактов, UUID и idempotency-данных. Неверный токен даёт `404 CONFIRMATION_NOT_FOUND`. Методов изменения или отзыва нет.

### Управление типами

- `GET /api/owner/meeting-types?status=active|archived` возвращает без пагинации обе группы или выбранную; порядок — `(createdAt, id)` внутри состояния.
- `POST /api/owner/meeting-types` создаёт активный тип и возвращает `201`.
- `GET /api/owner/meeting-types/{id}` возвращает активный или архивный тип.
- `PATCH /api/owner/meeting-types/{id}` частично меняет `name`, `description`, `durationMinutes` только активного типа.
- `POST /api/owner/meeting-types/{id}/archive` и `/restore` меняют состояние. Повтор операции с уже достигнутым состоянием возвращает текущий ресурс `200`.
- `DELETE /api/owner/meeting-types/{id}` удаляет только неиспользованный тип и возвращает `204`; использованный даёт `409 MEETING_TYPE_HAS_BOOKINGS`.
- Ресурс содержит `id`, `name`, `description`, `durationMinutes`, `status`, `createdAt`. Редактирование архивного даёт `409 MEETING_TYPE_UNAVAILABLE`.

### Доступность владельца

- `GET /api/owner/availability` возвращает текущие настройки, `PUT /api/owner/availability` атомарно заменяет их и возвращает `200` с новым состоянием.
- Тело содержит `timeZone`, `weeklyWorkingHours` и `unavailabilityPeriods`. Рабочий интервал включает `weekday` (`0` — воскресенье, `6` — суббота), `startMinute`, `endMinute`; период недоступности — `startAt`, `endAt`.
- Ответ дополнительно содержит назначенные сервером `id` интервалов. При полной замене входные ID не нужны, набор строк пересоздаётся. Пустые массивы допустимы.
- Рабочие интервалы не пересекают полночь и друг друга в пределах дня; периоды недоступности могут пересекаться. Существующие бронирования не меняются.

### Список встреч владельца

- `GET /api/owner/bookings?view=upcoming|past&cursor=...` использует `view = upcoming` по умолчанию и фиксированные 20 записей без параметра `limit`.
- Элемент содержит `id`, `meetingType { id, status }`, `meetingTypeSnapshot { name, description, durationMinutes }`, полные данные `guest`, `startAt`, `endAt`, `createdAt` и `status`. UUID доступен только защищённому клиенту; UI может игнорировать `createdAt` и `status`.
- `guest.email` и `guest.comment` обязательны в ответе как `string | null`. В request-моделях гостя эти поля optional/nullable.
- `nextCursor` равен `null` при отсутствии следующей страницы. Курсор связан с `view`, направлением и `(startAt, id)`; повреждение или другое `view` даёт `422 INVALID_CURSOR`.
- Предстоящие сортируются по возрастанию `startAt`, прошедшие — по убыванию.

### TypeSpec и проверки

- Переиспользуемые модели: `PublicMeetingType`, `OwnerMeetingType`, `GuestInput`, `BookingConfirmation`, `OwnerBooking`, `Availability`, `ErrorResponse`, `FieldError`. Общие aliases описывают UUID, IANA-зону, cursor и `utcDateTime`.
- Каждая операция явно перечисляет успешные и ошибочные ответы, обязательные заголовки и схемы. SDK получает discriminated unions по HTTP-статусу вместо `unknown`.
- `npm run openapi:typespec` и `npm run openapi:client` генерируют все производные файлы без ручных правок. CI повторяет генерацию и требует отсутствия diff в `openapi/openapi.yaml` и `frontend/src/client/api.d.ts`.
- Contract-тесты Fastify проверяют статусы, машинные коды, заголовки и JSON-схемы, включая malformed JSON, неизвестные поля, Content-Type, размер payload, сессию, CSRF, курсор и конфликты ADR-0006.
- Frontend проходит TypeScript typecheck на реальных SDK-вызовах. Параллельное создание записи проверяется реальными HTTP-запросами по ADR-0010.
