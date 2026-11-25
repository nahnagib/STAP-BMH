# Claude Code — Kickoff prompt (paste into Claude Code at the repo root)

> Setup before pasting: copy `CLAUDE.md` to the repo root and `docs/specs/target-planning-2027.md` into the repo. Start Claude Code on a new git branch (e.g. `feature/stap-2027`).

---

You are acting as a senior enterprise architect and full-stack engineer on this repository. Your job is to restructure the existing app into the Bin Mousa Holding Annual Sales Target Planning & Approval System for FY 2027 (TEKA and MAJAL, B2B and B2C), and to actually build it, not just recommend.

**Read first:** `CLAUDE.md` (standing rules) and `docs/specs/target-planning-2027.md` (the business specification and source of truth). Section 2 of the spec lists resolved decisions D-01…D-14; apply them as written.

## How to work

1. **Phase 0 — Understand before changing anything.**
   - Explore the repo in parallel with subagents: (a) stack, build, test and migration tooling; (b) DB schema and models; (c) auth, roles and permissions; (d) existing sales, employee, target, forecast, team and approval logic; (e) UI structure, design system and i18n.
   - Fill in the **Commands** section of `CLAUDE.md` with the real commands and confirm they run.
   - Write `docs/implementation/00-gap-analysis.md`: current architecture, target architecture mapped onto this stack, gap table (keep / refactor / replace / remove), affected dependencies, migration risks, and the phase plan.
   - Create `docs/implementation/DECISIONS.md` (pre-filled with D-01…D-14 plus anything new you find) and `docs/implementation/PROGRESS.md` (checklist of phases A–F from spec §32).
   - Then carry on into Phase A without waiting for me, unless you hit a stop condition below.

2. **Phases A → F (spec §32), in order.** For each phase:
   - Write tests for the phase's rules first where practical; use the worked examples in the spec as fixtures (they are pre-verified numbers).
   - Implement through the central calculation and workflow engines; nothing duplicated in the UI.
   - Run lint, typecheck, unit/integration tests and the build. Fix failures properly.
   - Update `PROGRESS.md` (done, verified, open items, next step) and commit: `feat(stap): phase X — <summary>`.

3. **Stop and ask me only when:**
   - a migration would drop, overwrite or irreversibly transform existing data;
   - credentials, services or infrastructure you need are missing;
   - a business rule conflict would change financial results and neither the spec nor DECISIONS.md gives a default.
   For anything else, choose the documented default, log it in DECISIONS.md, and continue.

4. **Long sessions.** If your context is getting long or a session ends mid-phase, make sure `PROGRESS.md` says exactly where you stopped and what comes next, and commit work that builds.

## Quality bar
- Decimal arithmetic only for money and quantities; missing data is `N/A`, never 0; weighted ASP only; no cross-unit volume sums.
- Backend enforces role + organizational scope on every protected call; workflow transitions validated server-side with plan versions and optimistic concurrency.
- Finalization (CEO approval → snapshot → lock → monthly targets) is one transaction and idempotent.
- No mock data, placeholder services, dead buttons or simulated approvals in production paths.
- Do not weaken or special-case tests to get green. If something cannot be made to work, say so.

## When you finish
Write `docs/implementation/FINAL_REPORT.md` as specified in spec §34 and give me a short summary: what works (verified), what doesn't, test/build results, and the list of ⚑ decisions I need to sign off (at minimum D-01 effective-months policy and D-09 provisional-data handling).

Start with Phase 0 now.

---

## Resume prompt (for later sessions)

Read `CLAUDE.md`, `docs/implementation/PROGRESS.md` and `docs/implementation/DECISIONS.md`. Continue from the next unchecked item in PROGRESS.md, following the same per-phase loop (tests → implement → verify → update PROGRESS → commit). Re-run the full test suite first to confirm the starting state.

## Review prompt (optional, after Phase F)

Use a fresh subagent that has not seen the implementation to review the code against `docs/specs/target-planning-2027.md` §30 (business invariants) and §27 (security). For each invariant, point to the code that enforces it and the test that proves it, or report it as a gap. Fix confirmed gaps, then update FINAL_REPORT.md.
