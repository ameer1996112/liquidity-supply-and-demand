# Decisions

## 2026-12-20 — Unusable and missing replay values differ

An explicitly stated price or fill size that cannot be one refuses the event, so the ledger does not change and headroom becomes unknown. An absent (`null`) value is missing evidence and is recorded as incomplete. This applies to synthetic replay only.
