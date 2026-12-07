# AGENTS.md

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Bilingual docs

Rule and tracker docs (every `CLAUDE.md`, `TECH_DEBT.md`, and the specs and research notes under `.scratch/<feature>/`) are written in English, with a Vietnamese translation beside each as `<name>.vi.md`. A change to either file updates the other in the same commit. Text quoted from the product (UI messages, Vietnamese sample data) stays verbatim in both.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created lazily. See `docs/agents/domain.md`.
