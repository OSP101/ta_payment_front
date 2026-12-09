# Help Center changelog

Help Center has its own application version in `manifest.json`. Update that
version for Help Center releases, including changes to its backend module.
TA Payment's version in the root `package.json` belongs to the host app.

## 0.3.0

- Added staff and developer reading views for problem reports, with a per-account session preference.
- Showed user descriptions and system messages before technical JSON; kept original report copying in developer view.
- Separated requester names, case subjects, message previews and status labels in light/dark and mobile layouts.

## 0.2.0

- Added paginated/searchable case queues, category/priority filters and agent transfer.
- Added case causes, public resolution summaries, requester ratings, activity and FAQ drafts.
- Added staff reports, shared incident notices and reviewed-source starter drafts.
- Added role-specific guided help using the existing tour engine.
- Added image crop, permanent redaction and arrows before secure upload.
- Added measured rendering for long chats and readiness/load/proxy/restore checks.
- Retained sent cases and messages indefinitely as requested.

## 0.1.0

- Added support requests, live chat, read receipts, typing indicators, and retry.
- Opened Help Center in a separate browser tab with its own full-screen inbox.
- Displayed the app version next to its title, without the host shell or footer.
- Added private image/PDF attachments, agent access, and internal notes.
- Added Messenger-style inbox, message replies, reactions, edits, unsending, search,
  emoji input, safe links, and full-screen image viewing.
- Added incremental message synchronization after reconnects, including older edits.
- Added upload cancellation/retry, WebP normalization, file quotas, antivirus
  fail-closed checks, PDF structural checks, and durable unused-file cleanup.
- Added live chat notification sound on host and Help Center pages, tab deduplication,
  automatic sound after interaction, short-lived presence, and privacy-preserving offline email notices.
- Reused the existing SMTP/templates with a durable retry/cooldown queue;
  background presence never extends login idle time and demo never sends email.
- Added searchable solution articles, private staff runbooks, draft/review/publish,
  archiving/restoring, content owners, review dates, and article revision checks.
- Added self-service suggestions before opening a request and approved advice
  cards with internal page/manual links. Chat preserves the approved version
  that was sent and never exposes private runbooks in requester messages.
- Added Thai/English interfaces and support for the host's themes.

Rollout status is tracked by the Git deployment workflow. Local verification
uses synthetic accounts and an isolated test database.
