# Changelog

## Unreleased — Telegram and tasks

- Telegram accounts of employees (docs/TELEGRAM.md): sign-in by QR code in «Мой профиль», conversations with CRM contacts in the deal feed, replies from the deal card. Chats with people who are not in CRM are not stored. An administrator enters `api_id` and `api_hash` from my.telegram.org in Settings → Telegram.
- Tasks as in amoCRM: a card dropped on another column moves at once (the notice offers «Отменить»); the deadline is chosen on one screen with templates, a month and the day grid; the quick task window can create the next task; the task list uses amoCRM font sizes.

## Unreleased — amoCRM sync, stage 2

- A failing amoCRM proxy (`AMO_PROXY_URL`) no longer takes OpenCRM down: refused, reset, silent or garbled connections become an ordinary error of the sync cycle. Reaching the proxy is limited to 15 s instead of 60 s per attempt.
- OpenCRM → amoCRM in `AMOCRM_SYNC_MODE=both`: fields changed in OpenCRM, records, tasks and notes made here, completed tasks and the trash are written to amoCRM through API v4. `AMOCRM_SYNC_TO_AMO=dry_run` (the default) only logs the requests it would send, once per change; `on` writes. amoCRM → OpenCRM keeps working as before.
- Records made here get their amoCRM number in `amocrm_sync_links` (`amo_id` ≠ `opencrm_id`); amoCRM changes find them by that pair. After a write the record is read back from amoCRM, so the next read brings nothing back.
- Deleted here: a deal gets the tag «Удалена в OpenCRM» and goes to «Закрыто и не реализовано», a contact or company gets the tag, a task is completed with that result. «Неразобранное», unknown list options and loss reasons amoCRM does not have are logged as `unsupported` (a loss reason goes to a note).
- `GET /api/v1/sync/status`: `to_amo`, `writes_to_amo`, `lag_seconds.opencrm_to_amo` and per-direction counters in `directions`; `GET /api/v1/sync/log?direction=`.

## Unreleased — amoCRM sync, stage 1

- amoCRM → OpenCRM sync inside OpenCRM while both CRMs run (`AMOCRM_SYNC_MODE=dry_run|amo_to_opencrm`, off by default): changes in amoCRM arrive within a minute through the same transform as the move, with amoCRM numbers, compared by state against the last agreed snapshot; conflicts go by `AMOCRM_SYNC_PRIMARY`. No stage rules, distribution or stage tasks for synced records. `GET /api/v1/sync/status` and `/api/v1/sync/log` for health checks. Writing to amoCRM is stage 2. See docs/AMOCRM_SYNC.md.

## Unreleased — amoCRM bridge key

- New API key scope `mirror:write` for the bridge that keeps amoCRM and OpenCRM equal while both run: creates keep the amoCRM number, times and author (`id`, `created_at`, `updated_at`, `author_id`; 409 for a taken number, numbers must stay below OpenCRM's own), stage changes skip transition rules and the loss reason, its deals skip distribution and stage tasks. History names the employee from `author_id`; `changed_by.api_key_id` still names the key. See docs/INTEGRATIONS.md → Mirror key.
- A changed custom field (deal, contact, company) or list of deal contacts moves the record's `updated_at` and sends `deal.updated` / `contact.updated` / `company.updated` — also for «Источник», which used to leave both alone.
- New webhook and plugin events `note.updated` and `note.deleted`; contact, company, task and note events carry `changed_by` like deal events.
- `GET /api/v1/stage-changes`: `changed_by` of a change made by an employee through a key also has `api_key_id`.

## Unreleased — mail, plugin and lead access

- Sending mail needs access to the mailbox: administrators send from every mailbox, an employee from the mailbox with their own e-mail and from the mailboxes an administrator ticks for them in Settings → Mail («Кто отправляет»). Each mailbox row lists who sends from it; `user_ids` in the mailbox API.
- One letter goes to at most `MAIL_MAX_RECIPIENTS` addresses (default 10, To and Cc together), and one employee sends at most `MAIL_SEND_PER_HOUR` letters an hour (default 50); refused letters are not counted.
- Uploading or updating a plugin asks for the administrator's password, and the 2FA code when 2FA is on (`X-Confirm-Password`, `X-Confirm-Code`). Failed attempts count towards the sign-in limits and go to the security log (`auth.confirm_failed`).
- An employee with «только свои» deal access sees in «Неразобранное» only the requests they added or handled, and cannot accept or reject other requests; new-request notifications follow the same rule.

## Unreleased — load and abuse limits

- Sign-in limits use a 5-minute window: 10 failed attempts for one account from one address, 30 from one address over all accounts, 50 for one account from anywhere (not applied to a browser that signed in before). An IPv6 client counts as its /64, and a flood of new entries can no longer push out counters that are already at their limit.
- Passwords are checked with asynchronous scrypt, so sign-in attempts no longer stop the server from answering other requests.
- Every database query is limited to `DATABASE_STATEMENT_TIMEOUT_MS` (default 30 s); a request that runs out of time or waits too long for a connection gets 503 instead of hanging the CRM for everyone.
- Public lead forms accept at most 5 submissions from one address in 10 minutes across all forms (`PUBLIC_FORM_LIMIT`, `PUBLIC_FORM_WINDOW_MINUTES`); submissions refused for missing contacts are not counted.
- A POST without a JSON body gets a validation error instead of a 500 with a stack trace in the log.
- `compose.yaml` rotates container logs: at most 5 files of 10 MB per service.

## Unreleased — deal feed

- System events in the deal feed are one line each, as in amoCRM: «Сегодня 11:29 Аналитика  Поле … » with the contact or company at the right, a thin line between events; a fold of events («Изменение поля: 3 события · Развернуть») opens the same lines.
- The note composer under the feed takes the full width again (the shared `.note-compose` style, loaded later, had pushed it into the bottom right corner).

## Unreleased — dark theme

- Dark theme in the style of amoCRM (blue-black surfaces, light text): «Тема» at the bottom of the left menu and Settings → General offer «Авто» (follows the system), «Светлая», «Тёмная». The choice is saved per employee (`PUT /api/me/theme`, `theme` in `/api/me`) and in the browser, applied before the first paint, and switches with a circle spreading from the button.
- The light styles are unchanged: at build time every CSS rule that sets a color gets a dark twin under `:root[data-theme=dark]` (`scripts/dark-theme.mjs`), so new styles get the dark theme without extra work. The landing page and public forms stay light.

## Unreleased — plugins

- Plugins extend OpenCRM without changing its code: a ZIP with `plugin.json`, an optional server module and an optional browser module. Admins upload, configure, enable, update and delete them in Settings → Plugins; every action is in the security log. `OPENCRM_PLUGIN_UPLOAD=0` turns uploads off, `npm run plugin -- pack|install|list|enable|disable` works on the server.
- Server API (`ctx`): routes behind sign-in and public routes for incoming webhooks, CRM events (the webhook event list), periodic tasks, key-value storage, requests in «Неразобранное», events and notes in the deal feed, the plugin log. Settings forms are built from `plugin.json`; password settings are encrypted and never sent to the browser.
- Browser API: a page in the left menu (`/apps/<plugin>/<page>`) and a panel in the deal card, drawn with the app's React or plain DOM.
- Examples: `tilda-forms` (Tilda forms → «Неразобранное», deduplicated by `tranid`) and `hello-world`. See docs/PLUGINS.md.
- Settings → Plugins is a grid of cards (icon, name, short description, status), with search when there are more than six. A card opens the plugin page: description, switch, «Обновить» / «Удалить», addresses for external systems, settings and log; «← Все плагины» returns to the same place in the grid. A new upload opens its page. «Обновить» sends `?expect=<id>`, and the server rejects an archive with another plugin.
- `mango-office` plugin: Mango Office VPBX call summaries (signed) go to the open deal's feed, or to the contact or company history; inbound calls from unknown numbers become one request in «Неразобранное» per number. Recordings play in the deal card and on the «Звонки» page (journal with a missed-calls filter), proxied from Mango on demand. New plugin API: `ctx.crm.addCommunication` and `api.url` in the browser.

## Unreleased — closer to amoCRM

- Left menu icons in thin circles as in amoCRM (Рабочий стол — speedometer, Сделки — dollar, Задачи — check, Аналитика — chart, Настройки — wrench); the current section has a filled circle.
- A line above the deal board as in amoCRM: tasks for today, deals without tasks, overdue tasks, new deals today / yesterday and the sales forecast against the month's goals.
- Deals: clicking «Поиск и фильтр» opens the filter menu (quick filters, deal properties, tags) as in amoCRM, and typing filters the board; the field no longer stands out in the dark theme.
- «Чат» in a deal: employees write to each other about the deal (to one or several colleagues or to everyone who can open it). The message is in the deal feed with who has read it and in the recipients' «Сообщения» until they open the deal.
- The deal board scrolls sideways when you press the mouse on an empty spot and drag, as in amoCRM.
- Analytics → **Звонки**: incoming and outgoing calls of each employee with their length (by count or by duration), the average and the total, and the latest calls with links to the deal, contact or company and the recording. Counts calls loaded from amoCRM, calls recorded in the deal feed and calls of the Mango Office plugin, each once.
- Analytics → **Цели**: a monthly goal per employee by budget and by number of won deals, with progress from won deals closed that month (administrators set them in **Настройки целей**).
- Letter templates (Settings → Почта → **Шаблоны писем**): «Новое письмо» and the letter from a deal fill the subject and the text from a template.
- Stage transition rules can bind administrators too (**Правила действуют и на администраторов**), like the amoCRM funnel guard; a refused move names the stages the deal may go to.
- Distribution rules can also check other deal custom fields (for example «Подысточник» = «Автоаутрич EN»); every condition must hold, case is ignored.
- The desktop opens on «Сегодня»; board cards show how many days the earliest open task is overdue («3 дн.»).
- Distribution of new deals (Settings → Распределение, like the amoCRM widget): rules by pipeline, source and origin (API, accepted requests, created by hand) give new deals to managers in turn a few seconds after creation; the manager becomes the owner of the deal, its main contact, its company and its open tasks, then the rule's task («Связаться: Взять в работу», due at the end of the day) is created for them. Deals loaded with an old date are never redistributed. API: `/api/distribution/rules`.
- Mail sync links letters to deals through an address index built once per run: a letter takes milliseconds instead of a scan of every deal (about 18 s per letter on 7500 deals).
- `deals.source` mirrors the deal custom field «Источник» on every write (interface, API, import) without moving `updated_at` or sending `deal.updated`; deals loaded before are filled on start. The deal card hides the built-in «Источник» when the field exists.
- Completed tasks in the deal feed show when they were completed and who completed them (`tasks.completed_by`), not the due date.
- Task types from amoCRM: «Оформить сделку», «Передать проект», «Поставить задачу», «Дубль», «Повторная заявка».
- «Почта» in the left menu with an unread badge: folders (inbox, unread, sent, without a deal, all), mailbox choice, search, the letter with its thread, «Ответить», «Ответить всем», «Непрочитанное», «Прочитать все». Employees see letters of the deals they can open, admins see all.
- «Написать» sends a new letter from a connected mailbox; in the deal card «Письмо» now sends for real (recipients from the deal contacts) and the letter lands in the feed. «Записать без отправки» keeps the manual record. API: `GET /api/mail/summary`, `GET /api/mail/emails`, `GET /api/mail/emails/:id`, `POST /api/mail/send`, `POST /api/mail/emails/:id/reply`, read marks.
- «Сообщения» at the bottom of the menu: overdue tasks and tasks due within the hour, unread letters of my deals, new requests in «Неразобранное», with a badge for what appeared since the panel was last opened.
- Board: every open deal of the pipeline is loaded (before, only the 1000 most recently changed deals, so open deals could be missing); the header counts open deals; won and lost stages are drop zones at the bottom while a card is dragged; an empty imported «Неразобранное» stage is hidden next to the requests column; the card shows the «Источник» custom field when the built-in source is empty and hides a zero budget.
- Deal feed: HTML entities in notes moved from amoCRM are shown decoded, long notes fold with «Показать полностью», three or more system events in a row fold into one line.

## Unreleased — mail in deals

- Connected mailboxes (Settings → Mail, admins): IMAP/SMTP with an app password, or Google Workspace through a service account with domain-wide delegation (XOAUTH2). The connection is checked before saving; passwords and keys are encrypted with `OPENCRM_SECRET_KEY` or a key file outside the backups.
- Sync every two minutes by UID (Gmail: All Mail; others: INBOX and Sent), 60 days of history on connect, duplicates merged by Message-ID, drafts skipped. Text (HTML converted), headers and the list of attachments are kept.
- Letters link to deals by thread (In-Reply-To/References), by the address of a contact or company (open deal first), or by the same subject with the same correspondent when only one deal fits. Inside a deal a letter is incoming when it comes from the client's address or domain, otherwise outgoing. Unlinked letters are kept, checked again on every sync and can be linked by hand.
- The deal feed shows letters with notes; «Ответить» and «Ответить всем» send over SMTP of the same mailbox with In-Reply-To, References and the unchanged «Re:» subject, and the sent letter appears in the feed at once.
- API: `GET /api/v1/deals/:id/emails`, `GET /api/v1/emails`, new key scope `emails:read`. See docs/MAIL.md.
- `scripts/mail-add.mjs` connects a mailbox from the server with the key or password read from a file, never printed.

## Unreleased — data for reports and the amoCRM move

- The amoCRM import brings the card history: all events of deals, contacts and companies (field changes, tags, responsible, links, stages) become history rows worded like OpenCRM's own; `history` adds it to a CRM loaded earlier without touching anything else, and with `AMO_BASE_URL` and `AMO_ACCESS_TOKEN` in `.env` the server does this by itself once after start, straight from amoCRM. Deal, contact and company history is ordered by time and shows up to 500 rows; the deal feed also shows the history of its contacts and company, as amoCRM does.
- Notes have `note_type` (`common` for notes written here, the amoCRM type for loaded ones) in the API, the `note_type` filter and the `note.created` webhook. The amoCRM import downloads files directly when the proxy refuses a host.
- `scripts/amocrm-import.mjs`: one-time move from amoCRM. `export` downloads the account through the amoCRM API v4 (proxy, rate limit, retries, resumable), `load` writes it in one transaction keeping amoCRM IDs, with per-pipeline won/lost stages, stage history, tasks, notes, files and custom fields; an existing account with an amoCRM e-mail takes the amoCRM user ID; `--dry-run` rolls back after the checks, `--replace` loads again. See docs/AMOCRM_IMPORT.md.
- Tasks have a `description` (up to 5000 characters) next to the 500-character title, in the task window, the deal timeline, the task board and the API.
- Custom field values may be up to 5000 characters (was 1000).
- docs/AMOCRM_IMPORT.md: amoCRM field type mapping, the «Неразобранное» stage, 142/143 and deleted stages in the stage history.
- Stage history as data: every deal creation and stage change is a row in `deal_stage_changes` with the stage and pipeline before and after, who made it (employee or API key) and when; `GET /api/v1/stage-changes` lists it for all deals.
- Deals have `closed_at`, set on entering a won or lost stage and cleared on return to work; `closed_since`/`closed_before` filters.
- Lists can include records in the trash (`include_deleted=1`) or only recently trashed ones (`deleted_since`); every record has `deleted_at`, and moving to the trash updates `updated_at`.
- `GET /api/v1/notes` lists notes of all deals, contacts or companies; notes have `updated_at`.
- Contacts have a Telegram field (in the card and the API) with lookup that ignores `@`, `t.me/` and case; lists filter by custom field values with `custom_field[<id>]=`.
- `GET /api/v1/task-types`; preset task types are shared between the interface and the API.
- Deal webhooks carry `changed_by`.
- `node scripts/admin.mjs sync-ids` (also run on every start) moves ID sequences past rows loaded with explicit IDs; docs/AMOCRM_IMPORT.md describes a load from amoCRM that keeps the original IDs.

## Unreleased — full API v1

- API v1 covers deals, contacts, companies, tasks, notes, calls, employees, custom fields and pipelines: list with filters, cursor pagination and `updated_since` sync, read, create (with `Idempotency-Key`), update, and move to the trash. New key scopes: `contacts:*`, `companies:*`, `tasks:*`, `users:read`, `pipelines:write`, `fields:write`; `deals:write` now covers creating, updating and deleting deals, not only changing the stage. See docs/INTEGRATIONS.md.
- Stage transition rules per pipeline: free movement, or only listed from → to stages, and an option to keep deals in their pipeline. Set in the pipeline settings (**Правила переходов**) or through the API; they apply to employees and API keys, administrators are exempt in the interface.
- New webhook events: `deal.updated`, `deal.deleted`, `contact.*`, `company.*`, `task.*`, `note.created`. Deal payloads include contact and company IDs. Events are stored only while an endpoint subscribes to them.
- Contacts, companies and tasks have `updated_at`.

## Unreleased — PostgreSQL

- `BACKUP_KEEP=0` keeps no copies on the host: each copy is deleted once S3 confirms it, failed uploads are retried. `backup.mjs restore-s3` restores the newest (or a named) copy straight from S3; every copy is a single opencrm-<time>.tar.gz with the full dump, attachments, checksums and RESTORE.txt.
- Backups run every day at a fixed time (`BACKUP_AT`, default 00:00 Moscow time); `backup.mjs now` runs one full cycle on demand.
- The backup service can upload every copy to S3-compatible storage with rclone, check it after upload, optionally encrypt it, and delete remote copies older than `BACKUP_S3_KEEP_DAYS`.
- Data is stored in PostgreSQL instead of SQLite. Docker Compose now starts the app, PostgreSQL 17 and a backup service with daily `pg_dump` and attachment copies. Without `DATABASE_URL` the app runs on embedded PGlite (tests, demo, local development). There is no automatic migration from SQLite: a new installation starts empty.
- Backups are `pg_dump` archives with checksums; restore goes into an empty database.
- Malformed numeric input now returns 400 instead of a server error.

## Unreleased — security hardening

- Admins can disable employees, set a new password, end all of an employee's sessions and reset their two-factor sign-in; disabling or resetting ends sessions immediately. A server-side `npm run admin` command recovers a locked-out administrator.
- Everyone can change their password, end sessions on other devices, and turn on TOTP two-factor sign-in.
- Permissions are now denied unless granted. New members can create and edit but not delete or export by default; existing members keep their previous effective rights.
- Security log for sign-ins, failed attempts, user and permission changes, CSV import/export, file downloads, API keys, webhooks and permanent deletions.
- Login throttling per IP, per IP and account, and per account; constant-time response for unknown emails; malformed cookies no longer cause server errors.
- Content-Security-Policy, X-Frame-Options and related headers, HSTS with `COOKIE_SECURE=1`, and real client IPs behind a local or private-network reverse proxy without extra configuration.
- Rejecting or restoring inbox leads requires the right to create deals; admins can delete leads permanently.
- Attachment storage quotas, and permanent deletion from the trash including history and files.
- Updated `body-parser` and `qs` to fix known denial-of-service advisories.
- Second audit fixes: contact-list presets no longer run a quadratic query that could block the server; CSV imports are capped at `IMPORT_MAX_ROWS` (5000) with indexed name lookups; cross-site checks cover every state-changing request and API routes are case-sensitive (`/API/...` bypassed the check); accepting an inbox lead only matches contacts and companies the employee can see; a browser that signed in before is not locked out when someone fails logins for that account from many addresses.

## 0.2.1 — 2026-10-13

Added a read-only public demo mode with fictional data, a Polza Agency link, and support for hosting the frontend under a path prefix. Local development can proxy API requests to a separately running demo via `OPENCRM_DEV_API_TARGET`.

## 0.2.0 — 2026-10-13

Added scoped API keys, a versioned server-to-server API for leads, pipelines, and deals, idempotent lead creation, and signed outgoing webhooks for new leads and deal changes. Webhook delivery uses a persistent retry queue with an admin-facing log and test action. Added integration settings and documentation.

## 0.1.0 — 2026-10-13

Initial public MVP: deals and customizable pipelines, contacts and companies, tasks, manual activity, inbox and public forms, search, CSV import/export, role and owner visibility controls, attachments, trash, basic analytics, and verified local backups. Includes a fictional demo, npm and Docker Compose setup, and MIT licensing.
