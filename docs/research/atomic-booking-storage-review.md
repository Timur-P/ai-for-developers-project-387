# Независимый аудит механизмов атомарного бронирования

Research-тикет: [#9](https://github.com/Timur-P/ai-for-developers-project-386/issues/9). Аудит ограничен ключевыми утверждениями отчёта `atomic-booking-storage.md` и официальной документацией. Выбор хранилища не производится.

## Общий вывод

Основные утверждения подтверждены:

- PostgreSQL `EXCLUDE USING gist` обеспечивает проверку ограничения на обычном `READ COMMITTED`; прямое нарушение даёт SQLSTATE `23P01`.
- MySQL/InnoDB parent-row `SELECT ... FOR UPDATE` сериализует участников протокола и делает последующий overlap check + insert безопасным на `READ COMMITTED` и `REPEATABLE READ`.
- SQLite `BEGIN IMMEDIATE` сразу начинает write transaction и устраняет промежуток между read и upgrade-to-write. API `node:sqlite` в Node 22 синхронен.

Дополнения ниже уточняют эксплуатационные ограничения и обработку ошибок.

## PostgreSQL

`EXCLUDE` создаёт поддерживающий индекс и требует, чтобы для любой пары строк хотя бы одно сравнение было `false` или `null`. `READ COMMITTED` является уровнем по умолчанию, а `23P01` официально обозначает `exclusion_violation`. Документация `INSERT` также допускает ожидание на уникальных индексах при конкурирующей записи; это согласуется с выполненной race-проверкой. Источники: [Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html#DDL-CONSTRAINTS-EXCLUSION), [CREATE TABLE](https://www.postgresql.org/docs/18/sql-createtable.html), [INSERT](https://www.postgresql.org/docs/18/sql-insert.html), [Error Codes](https://www.postgresql.org/docs/18/errcodes-appendix.html).

Важные уточнения:

1. `READ COMMITTED` достаточен именно потому, что непересечение поддерживает само ограничение. Этот уровень сам по себе не делает произвольный check + insert сериализуемым и не защищает другие бизнес-инварианты ([Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED)).
2. В составном варианте `(owner_id WITH =, slot WITH &&)` все участвующие колонки должны быть `NOT NULL`. Сравнение с `NULL` даёт `NULL`, а этого достаточно для выполнения exclusion constraint; nullable `owner_id` может обойти запрет пересечений. Существующий `slot NOT NULL` корректен, ограничение важно при добавлении ресурсной части ([Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html#DDL-CONSTRAINTS-EXCLUSION)).

## MySQL / InnoDB

`SELECT ... FOR UPDATE` выполняет current read последних доступных данных, устанавливает exclusive locks и удерживает их до `COMMIT`/`ROLLBACK`. Locking read требует отключённого autocommit или явной транзакции. Поэтому блокировка существующей родительской строки перед overlap check сериализует writers независимо от gap locks ([Locking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html), [Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)).

Дополнения:

1. Родительская строка должна заранее существовать, быть доступна по уникальному ключу и не удаляться/пересоздаваться в рамках протокола. `FOR UPDATE` по отсутствующей строке не даёт нужной стабильной блокировки. Гарантия распространяется только на writers, блокирующих ту же родительскую строку до проверки.
2. Ошибку `1205` нельзя считать полным откатом транзакции. При default `innodb_rollback_on_timeout=OFF` InnoDB откатывает только последний statement. Перед retry следует явно выполнить `ROLLBACK` либо гарантированно закрыть соединение; нельзя возвращать в pool соединение с сохранившейся транзакцией. Для deadlock `1213` приложение должно повторять всю транзакцию ([innodb_rollback_on_timeout](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_rollback_on_timeout), [Handling Deadlocks](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks-handling.html)).

## SQLite и Node.js 22

`BEGIN IMMEDIATE` сразу начинает write transaction и может сам получить `SQLITE_BUSY`. Обычный deferred read при последующем upgrade также может получить `SQLITE_BUSY`, а в WAL — `SQLITE_BUSY_SNAPSHOT`. Вывод исходного отчёта подтверждается ([Transactions](https://sqlite.org/lang_transaction.html), [Isolation](https://sqlite.org/isolation.html)).

Нужные уточнения:

1. `busy_timeout` задаёт busy-handler для конкретного соединения. Наличие handler не гарантирует его вызов: SQLite возвращает `SQLITE_BUSY` сразу, если ожидание могло бы привести к deadlock. Поэтому обработка `SQLITE_BUSY` обязательна даже при ненулевом timeout ([sqlite3_busy_timeout](https://sqlite.org/c3ref/busy_timeout.html), [sqlite3_busy_handler](https://sqlite.org/c3ref/busy_handler.html)).
2. `SQLITE_BUSY` возможен также на `COMMIT`, например при открытых read connections. В этом случае транзакция остаётся активной и `COMMIT` можно повторить позже. Retry-логика должна различать повтор `COMMIT`, `ROLLBACK` и перезапуск всей операции; безусловный повтор всей последовательности небезопасен ([Transactions](https://sqlite.org/lang_transaction.html)).
3. В `node:sqlite` API соединения и prepared statements синхронен, а constructor option `timeout` по умолчанию равен `0`. Следовательно, без явной настройки ожидания блокировки его нет, а при настройке ожидание блокирует JavaScript-поток ([Node.js 22.20.0: SQLite](https://nodejs.org/docs/v22.20.0/api/sqlite.html)).
4. Синхронность отдельных вызовов не защищает общее соединение от логического interleaving между `BEGIN` и `COMMIT`. Транзакции через `BEGIN` не вкладываются, а изоляции между операциями одного соединения нет; чужие операции и `await` внутри этого участка на общем соединении нужно исключить ([Transactions](https://sqlite.org/lang_transaction.html), [Isolation](https://sqlite.org/isolation.html)).

Эти дополнения не опровергают результаты race-проверок, но должны войти в критерии реализации и эксплуатации выбранного варианта.
