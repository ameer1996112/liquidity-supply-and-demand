# Decisions

## 2026-12-21 — The adverse cost case changes commission evidence only

The comparison raises the commission on entry and exit fills and the exit estimate on open-position marks, then replays through the same join and ledger. Planned costs stay as accepted. Only a usable commission is raised, so a negative one cannot become zero. This applies to synthetic replay only.

## 2026-12-20 — Unusable and missing replay values differ

An explicitly stated price or fill size that cannot be one refuses the event, so the ledger does not change and headroom becomes unknown. An absent (`null`) value is missing evidence and is recorded as incomplete. This applies to synthetic replay only.
