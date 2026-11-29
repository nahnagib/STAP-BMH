# Specification — Annual Sales Target Planning & Approval System (FY 2027)
**Bin Mousa Holding · TEKA · MAJAL · B2B / B2C**

> **How to use this document.** This is the business and functional source of truth. When sections seem to conflict, the order of precedence is: §2 Resolved Decisions → §30 Business Invariants → formulas (§7–§11, §20) → workflow (§14–§19) → UI (§12, §22–§24). Interpretations not covered here go into `docs/implementation/DECISIONS.md`. Example figures (e.g. a 120M B2C target) are illustrative only; never hardcode them.

---

## 1. Objective and scope

Refactor the existing application into a production-ready system for annual sales target **planning, forecasting, allocation, workforce planning and multi-level approval** for:

- Bin Mousa Holding Group — مجموعة بن موسى القابضة
- TEKA — شركة تيكا لصناعة كيماويات البناء
- MAJAL — شركة مجال لاستيراد السيراميك والبورسلين
- Sales channels: B2B and B2C

It covers fiscal year 2027 planning, historical analysis of 2024, 2025 and 2026, automated forecasting, workforce and recruitment planning, dynamic hierarchies, top-down allocation, bottom-up approval, sequential executive approval, automated monthly distribution, and an audit trail.

This is a structural transformation into one integrated system with a central calculation engine, consistent data models, strict authorization and a controlled workflow. It is not a cosmetic redesign, a dashboard or a CRUD app.

---

## 2. Resolved decisions (apply these; copy them into DECISIONS.md)

The original brief left several points open. These are the defaults to implement. Each one is configurable and must be shown in the UI where it affects a number. Items marked **⚑ business sign-off** should be listed in the final report for confirmation.

| ID | Topic | Decision |
|---|---|---|
| D-01 | Effective target months for new hires ⚑ | Default policy `DATE_BASED_FULL_MONTHS`: probation end = joining date + probation months − 1 day; target start = first day of the first calendar month that begins after probation end; effective months = count of months from target start through December inclusive (min 0). This equals the brief's formula `MAX(0, 12 − JoiningMonth − 3)` for every joining date except the 1st of a month, where it gives one more month. Alternative policy `SPEC_FORMULA` implements the brief's formula exactly. The same policy is used everywhere: forecasting, workforce planning, allocation, monthly distribution. |
| D-02 | Day-count basis | Calendar days everywhere (seasonality, lookback, remaining-days forecast). Never mix working days with calendar-day durations. |
| D-03 | Seasonality index type | Monthly indices are **daily-rate** indices (month avg daily sales ÷ overall avg daily sales). Monthly weights = index × eligible calendar days in that month, then normalized. |
| D-04 | Category C remaining target scope | Computed per **company-channel** (e.g. TEKA-B2C), then consolidated to the channel director. Never pooled across companies. |
| D-05 | Category A without a valid annual baseline | If an employee has ≥ 12 months of history but neither 2024 nor 2025 is a complete year in their employment, use the Category B (CMGR) method and flag `FALLBACK_CMGR`. |
| D-06 | Complete annual baseline | A year is a valid baseline only if the employee was employed and attributable for the whole calendar year and the year has no data-quality blocking issues. |
| D-07 | Growth caps | None by default. Configurable floor/cap per cycle; forecasts with |CAGR| or |CMGR| above a configurable review threshold (default 50% annual / 10% monthly) are flagged, not altered. |
| D-08 | Team Leader grade weight | Team Leader is a management designation; the employee's own sales grade (Junior/Mid/Senior) drives the weight. A separate TL weight exists only if an Admin enables and confirms it. |
| D-09 | Data cutoff vs today | The cycle cutoff is 11 Dec 2026. Until data through the cutoff is loaded, calculations use the latest loaded transaction date as the effective cutoff, increase the remaining-days count to match, and mark all Closed 2026 values `PROVISIONAL` with the effective cutoff shown. Launch is blocked until the Admin explicitly accepts provisional data or the full data is loaded. |
| D-10 | Reconciliation tolerance | Value must reconcile to 0.01 (currency minor unit) for submission. Tolerance is configurable; Volume reconciles per unit of measure. |
| D-11 | Rounding | Store with ≥ 6 decimal places; display money at 2 decimals; monthly residuals use the largest-remainder method, residual assigned to the eligible month with the largest weight (ties → latest month). |
| D-12 | Separation of duties | A user cannot approve a scope they submitted. The same person may hold two executive roles only if the Admin configuration allows it, and they still approve each step separately. |
| D-13 | Currency | Configurable; default LYD if the existing data uses it. |
| D-14 | Return routing | A return goes straight to the owner of the affected scope; every approval above that scope in the same plan version becomes `INVALIDATED` and must be repeated in order. Unaffected sibling scopes keep their approvals only if their data hash is unchanged. |

---

## 3. Mandatory pre-implementation analysis (Phase 0)

Before changing code:
1. Inspect the whole repository: frameworks, DB schema and migrations, auth, authorization, APIs, services, routes, components, state management.
2. Find existing logic for employees, sales, targets, forecasting, teams, branches, companies and approvals.
3. Identify reusable parts and obsolete, duplicated, hardcoded or conflicting code; map every dependency affected.
4. Write `docs/implementation/00-gap-analysis.md` (current architecture, target architecture, gap table, migration risks, phase plan) and pre-fill `DECISIONS.md` with §2.
5. Continue into implementation after the analysis.

Constraints: keep the stack, preserve compatible working features, never delete historical production data, use reversible migrations, no mock data in production workflows, no hardcoded org structures/users/targets/approvers/company logic.

---

## 4. Target architecture (conceptual — map onto the real stack)

```
src/
  core/        authentication/ authorization/ configuration/ validation/ errors/
  domains/     organization/ companies/ sales-channels/ workforce/ historical-sales/
               seasonality/ forecasting/ planning-cycles/ target-allocation/
               approvals/ monthly-targets/ audit/ reporting/
  services/    calculation-engine/ forecasting-engine/ allocation-engine/
               reconciliation-engine/ workflow-engine/ approval-engine/
               monthly-distribution-engine/
  features/    admin/ sales-director/ sales-manager/ team-leader/ sales-person/
               executive/ dashboards/
  shared/      components/ hooks/ utilities/ types/ constants/
  tests/       unit/ integration/ end-to-end/
```

The backend calculation engine is authoritative. The frontend may preview but must reconcile with the server before save or submit.

---

## 5. Organizational model

### 5.1 Dimensions
Holding group · Company · Sales channel · Reporting hierarchy · Team · Salesperson · Planned recruitment position.

- TEKA and MAJAL both sell through B2B and B2C.
- A channel director manages their channel across both companies (B2C Director → TEKA-B2C + MAJAL-B2C).
- Company ownership and reporting line are separate dimensions.
- The canonical target unit is the **company-channel** cell. Company totals and channel totals are aggregations of it, never separately stored sales records.

### 5.2 Dynamic self-referencing hierarchy
Management levels are optional. All of these must work:

```
Director → Manager → Team (TL + salespeople)
Director → Team (TL + salespeople)
Director → Manager → Team without TL → salespeople
Director → Salesperson
Director → Manager → Salesperson
```

Support optional Manager and TL levels, direct reports to director or manager, many teams per manager, many managers per director, and future restructuring (effective-dated).

Reusable hierarchy utilities: direct children, all descendants, all ancestors, nearest responsible manager, next approval authority, current allocation authority, access scope, employee-level aggregation.

Prevent: cycles, invalid parent types, orphans, cross-scope assignments (e.g. a B2C employee under a B2B node).

### 5.3 Team Leader
Selected from existing workforce; no duplicate employee record. Keep separate: employee identity, sales grade, organizational assignment, management responsibility, system permissions. A TL may carry a personal target, counted exactly once in the team total. Management responsibility adds no sales value.

---

## 6. Roles and permissions

Role-based access combined with organizational-scope checks, enforced on the backend.

| Capability | Admin | Director | Manager | Team Leader | Salesperson | CCO/CFO/CEO |
|---|---|---|---|---|---|---|
| Create/configure planning cycle, settings, historical data | ✔ | | | | | |
| Reference targets & ASP, matrix reconciliation, launch | ✔ | | | | | |
| View scope | all | own channel, both companies | own subtree | own team | self | all (read) |
| Workforce planning, planned hires, teams, assign TL | monitor | ✔ | | | | view |
| Allocate to direct subordinates | | ✔ | ✔ | ✔ (team members + own target) | | |
| Allocate to members of TL-less teams | | ✔ if nearest | ✔ if nearest | | | |
| Review/approve/return subordinate plans | ✔ (technical gate) | ✔ | ✔ | | | |
| Submit upward | ✔ to executives | ✔ to Admin | ✔ | ✔ | | |
| Approve consolidated plan | | | | | | ✔ in order |
| View own history, forecast (if permitted), approved annual & monthly targets | | | | ✔ | ✔ | |
| Audit log | ✔ | own scope | own scope | | | ✔ |

Rules: Admin cannot bypass executive approval. Salespeople cannot edit official targets unless granted a separate explicit permission. Executive order is **CCO → CFO → CEO**; CFO cannot act before CCO, CEO not before CFO. Executives can drill down to companies, channels, teams and employees; approve the current version; or return with a mandatory comment.

---

## 7. Data model

Conceptual entities (adapt names to repo conventions):
HoldingGroup, Company, SalesChannel, CompanyChannel, User, Role, Permission, Employee, EmployeeAssignment, OrganizationNode, Team, TeamLeaderAssignment, WorkforcePlan, PlannedHire, HistoricalSales, SalesDataImport, SeasonalityProfile, PlanningCycle, CalculationConfiguration, TargetReference, TargetAllocation, ForecastSnapshot, PlanVersion, ApprovalRequest, ApprovalAction, RevisionRequest, MonthlyTarget, AuditLog, UnitOfMeasure.

**OrganizationNode**: id, parent_id, node_type (DIRECTOR, MANAGER, TEAM, EMPLOYEE_ASSIGNMENT), name, company scope, channel_id, responsible_user_id, effective_from, effective_to, is_active.

**PlanningCycle**: id, planning_year, historical_cutoff_date, effective_data_cutoff_date (D-09), forecast_start_date, forecast_end_date, status, current_version, created_by, launched_at, approved_at, locked_at, calculation_configuration_id.

Initial 2027 configuration (stored, never hardcoded): year 2027; cutoff 2026-12-11; remaining forecast 2026-12-12 → 2026-12-31 (20 days); probation 3 months; lookback 60 or 90 calendar days (default 90); effective-months policy D-01; tolerances D-10; currency D-13; grade weights Junior 0.75 / Mid 1.00 / Senior 1.25.

**Workforce record**: employee id or planned-hire id, name or vacancy title, company, channel, team, reporting manager, sales grade, TL flag, existing vs planned, employment start date, expected joining date, probation end, target start date, effective target months, forecast category, workforce status. When a planned hire is filled, link it to the real employee and keep its approved target and audit history.

**TargetAllocation**: cycle, plan version, org entity, company, channel, parent allocation, allocated value, allocated volume, unit, planned ASP, forecast value/volume/ASP (reference), status, responsible user, calculation method, row version, timestamps.

Reference targets, forecasts, manager plans and approved targets are stored separately. Money/quantity columns use fixed-precision decimals.

---

## 8. Calculation engine

Deterministic, pure where possible, reproducible from stored inputs + configuration version.

### 8.1 Value, Volume, ASP
```
Volume = Value / ASP        Value = Volume × ASP        ASP = Value / Volume
```
Track which field is user input, which is calculated, which is a reference assumption and which is approved. Prevent circular recalculation and conflicting inputs. Reject negative targets and ASP ≤ 0. Missing denominators → `N/A`.

### 8.2 Aggregation
```
Parent Value  = Σ Child Value
Parent Volume = Σ Child Volume        (same unit only)
Parent ASP    = Parent Value / Parent Volume
```
Aggregate from canonical employee-level records so nobody is counted twice.

### 8.3 Units of measure
TEKA and MAJAL may use different units. Store and validate units; sum volumes only within a unit or through an approved conversion; otherwise show per-unit volumes and mark consolidated ASP `N/A`.

**Worked examples (use as unit-test fixtures):**
- Value 1,200,000, ASP 40 → Volume 30,000.
- Child A: 100,000 / 2,000 (ASP 50); child B: 300,000 / 10,000 (ASP 30) → parent ASP = 400,000 / 12,000 = **33.3333**, not 40.

---

## 9. Historical sales

Periods: full 2024, full 2025, 2026 YTD to the effective cutoff. Each record carries salesperson, company, channel, transaction date, value, volume, unit, and the org assignment at transaction time.

Use existing import mechanisms where present. Validate duplicates, unmapped employees, invalid company-channel, invalid dates, missing quantity or value, unsupported units, incomplete periods; produce an import report.

Historical ownership never moves when an employee changes team. Distinguish *sales attributed to the org at transaction time* from *employee performance used for planning*. Missing history displays `N/A`, never 0.

---

## 10. Seasonality engine

Profiles configurable by company, channel, month, reference period, method and version. Initial reference years: 2024 and 2025.

### 10.1 December index
```
Dec Index = Avg daily sales (Dec 2024 + Dec 2025)
          / Avg daily sales (Sep–Nov 2024 + Sep–Nov 2025)
```
Calendar days (D-02). *Example:* Dec totals 6,510,000 over 62 days = 105,000/day; Sep–Nov totals 15,470,000 over 182 days = 85,000/day → **1.2353**.

### 10.2 Monthly indices
```
Month Index = Historical avg daily sales in month / Historical overall avg daily sales
```
Used to deseasonalize history, forecast short-history employees, and distribute annual targets (D-03).

### 10.3 Fallback
Company-channel → channel → company → group → neutral 1.0. Record which level was used; flag low confidence; never invent seasonality.

---

## 11. Closed 2026 (projected full year)

```
Daily Average      = Sales in eligible lookback window / Eligible calendar days
Remaining Dec      = Daily Average × Dec Index × Remaining Days      (20 with full data)
Closed 2026        = Actual 2026 YTD + Remaining Dec
```
- Lookback 60 or 90 days; for recent hires, the window starts at the employment date. Store the window actually used.
- Compute Value and Volume; derive ASP.
- Store Actual YTD, Remaining Dec and Closed 2026 separately; never overwrite actuals. Label it "Projected" (and `PROVISIONAL` under D-09) until year-end actuals arrive.

*Example:* YTD 1,000,000; 90-day window sales 270,000 → 3,000/day; Dec Index 1.2; 20 days → 72,000; **Closed 2026 = 1,072,000**.

---

## 12. 2027 forecasting engine

Classify by employment dates, reliable sales coverage and valid comparison periods, never by "has at least one sale".

### 12.1 Category A — established (≥ 12 months history)
```
Valid full 2024:            CAGR = (Closed 2026 / Actual 2024)^(1/2) − 1
Else valid full 2025:       CAGR = (Closed 2026 / Actual 2025) − 1
Forecast 2027 = Closed 2026 × (1 + CAGR)
```
No valid baseline → D-05. Handle zero baselines, missing or partial years, negative net sales, extreme growth (D-07) and long inactivity with explicit flags.

*Examples:* Closed 1,072,000 & 2024 = 800,000 → CAGR 15.7584% → **1,240,929.72**. Closed 1,072,000 & 2025 only = 900,000 → CAGR 19.1111% → **1,276,871.11**.

### 12.2 Category B — under 12 months history (joined in 2026)
1. Monthly series from first valid employment month through Dec 2026, with Dec including the projected remainder.
2. Normalize partial months (scale by employed days / calendar days; document it).
3. Deseasonalize: `Monthly ÷ Month Index`.
4. `CMGR = (Last deseasonalized ÷ First deseasonalized)^(1 / intervals) − 1`, intervals = month difference between first and last valid months.
5. `Forecast month m = Dec-2026 deseasonalized baseline × (1 + CMGR)^m × Index(m)`, m = 1 (Jan) … 12 (Dec).
6. `Forecast 2027 = Σ months`.
Fewer than 3 valid months or a non-positive start value → documented fallback and review flag.

*Example:* Jun = 50,000, Dec = 80,000 deseasonalized, 6 intervals → CMGR 8.1484%; Jan Index 0.85 → Jan forecast **73,540.89**.

### 12.3 Category C — planned 2027 hires
```
Effective Months      = per D-01 policy (never negative)
Strength Score        = Grade Weight × (Effective Months / 12)
Remaining Target (cc) = Company-channel reference target − Σ Cat A − Σ Cat B   (per D-04)
New-hire Forecast     = Remaining Target × Score / Σ eligible Scores
```
- Remaining ≤ 0: new-hire forecasts = 0, show the surplus, flag the scope, keep A/B forecasts unchanged.
- Remaining > 0 and no eligible hires: show an unresolved gap; no division by zero; do not inflate existing forecasts.
- Zero effective months → zero forecast.

*Examples (D-01 default):* join 2027-03-15 → probation end 2027-06-14 → target start 2027-07-01 → **6 months** (brief's formula: 6). Join 2027-03-01 → probation end 2027-05-31 → start 2027-06-01 → **7 months** (brief's formula: 6 — this is the ⚑ difference).
Remaining 3,000,000; Senior 9 months (0.9375), Junior 6 months (0.375), Mid 0 months (0) → **2,142,857.14 / 857,142.86 / 0**.

### 12.4 Explainability
Every forecast stores and shows: category, method, data used, daily average, lookback window, Dec index, Closed 2026, CAGR/CMGR, grade weight, effective months, strength score, remaining target, seasonality profile + fallback level, warnings, timestamp, configuration version. "View calculation" opens this panel. Snapshots are immutable per plan version; changes in workforce or reference targets recalculate only the affected scopes.

---

## 13. Six-column planning table (one reusable component)

| # | Column | Arabic | Editable |
|---|---|---|---|
| 1 | Actual 2024 | مبيعات 2024 كاملة | no |
| 2 | Actual 2025 | مبيعات 2025 كاملة | no |
| 3 | Actual 2026 YTD | مبيعات 2026 حتى 11 ديسمبر | no |
| 4 | Closed 2026 | مبيعات 2026 المقفلة | no |
| 5 | System Forecast 2027 | التارقت المتوقع | no |
| 6 | Manager Plan 2027 | خطة المدير | only by the allocation owner in an editable state |

Each column shows Value, Volume and ASP. After approval, column 6 is read-only until formally returned. Column 3's header shows the effective cutoff date (D-09).

Optional supporting columns: entity, company, channel, grade, category, joining date, target start, effective months, growth %, variance vs forecast, status, actions. They never replace the six.

Behavior: expandable hierarchy rows, parent totals, employee detail, sticky header and name column, sort, search, filters (company, channel, team, category), Value/Volume/ASP modes, export, inline edit with validation, unsaved-changes indicator, distinct styling for actuals / projections / forecasts / editable plans.

---

## 14. Phase 1 — Admin setup

Configure group, TEKA, MAJAL, and the four company-channel targets and reference ASPs; Volume computed where units allow.

**Canonical matrix**

| Company | B2B | B2C | Total |
|---|---|---|---|
| TEKA | input | input | Σ |
| MAJAL | input | input | Σ |
| Channel total | Σ | Σ | Group |

Checks: TEKA = TEKA-B2B + TEKA-B2C; MAJAL likewise; B2B = TEKA-B2B + MAJAL-B2B; B2C likewise; Group = TEKA + MAJAL = B2B + B2C. If independent totals were entered, show differences. Launch is blocked while Value totals differ beyond tolerance; Volume/ASP checked per unit and reference-ASP policy.

**Launch validation:** historical data readiness (D-09), cycle config, reference targets, ASPs, matrix reconciliation, seasonality profiles, director assignments, executive approver assignments.
**On launch:** freeze reference version v1, create B2B and B2C workspaces, assign directors, open workforce planning, audit it.

---

## 15. Phase 2 — Workforce planning (directors)

Must finish before allocation.

- **Existing workforce** view: company, channel, team, manager, grade, employment date, history, category, status. Planning-cycle reassignment allowed without moving historical transactions.
- **Planned recruitment**: title, company, channel, team/reporting entity, grade, expected joining date, probation, target start, effective months (auto), strength score (auto).
- **Teams**: create/configure, assign to managers or directly to director, assign a TL from workforce or leave none, assign employees directly to managers/directors.
- **Complete Workforce Planning** gate validates: every employee assigned, planned hires complete, TLs eligible, no duplicates in scope, no invalid reporting lines, categories resolved or flagged, valid target dates. Then: workforce snapshot → compute forecasts → unlock allocation.
- Later workforce changes create an audited revision and invalidate affected allocations/approvals.

---

## 16. Phase 3 — Top-down allocation

The owner of a scope allocates to direct subordinate entities; the next level is resolved from the hierarchy.
- Director → managers, directly-reporting teams, directly-reporting employees.
- Manager → teams, directly-reporting employees.
- TL → team members, including their own personal target.
- TL-less team → allocated by nearest responsible superior.

**Balance Bar** (always visible): Assigned − Distributed = Remaining for Value (and Volume per unit), completion %, reference ASP, derived planned ASP, status (Under / Fully / Over-allocated). Drafts may be unbalanced; submission requires reconciliation (D-10).

**Assist actions** (preview, then confirm; never silently overwrite): use forecasts, proportional to forecasts, proportional to history, equal split, reset unsaved, clear.

**Variance**: `Plan − Forecast`, `(Plan − Forecast) / Forecast × 100`, and growth vs Closed 2026; zero denominators → `N/A`. ~~Configurable thresholds require a written justification.~~ **Changed 2026-11-29 (DECISIONS D-72):** a difference from the forecast or history never blocks Save or Submit; rows beyond the configured warning thresholds (+50 % / −30 %) are flagged for the approvers, and a comment is optional. The only hard allocation rule is that each scope reconciles to its assigned target (Remaining = 0 within the tolerance).

---

## 17. Phase 4 — Bottom-up approval

Driven by the workflow engine: explicit states, approval records, plan versions, authorization checks.

**Routing** follows the actual hierarchy and skips missing levels (TL → Manager → Director → Admin; TL → Director → Admin; Manager → Director → Admin; Director → Admin). TL-less teams create no fictional approval step.

**Submit requires:** workforce complete, all mandatory allocations present, balances reconciled, no blocking errors (justifications are optional since D-72), submitter has authority, version is current. Submitted scope locks.

**Manager review:** see all subordinate plans, drill to employees, compare to history and forecasts, approve or return each, submit consolidated scope once all are complete.

**Director review:** all subordinate scopes complete, company and channel reconciliation, workforce complete, variances and comments reviewed → submit channel plan to Admin.

**Admin technical gate:** both channel plans received; group, TEKA, MAJAL, B2B, B2C and matrix reconciliation; workforce and allocation completeness; data integrity; approvals complete; no open revisions; no blocking warnings. No partial plans go to executives.

---

## 18. Executive approval (CCO → CFO → CEO)

- **CCO — commercial:** historical performance, forecast and target growth, channel and company performance, workforce expansion, productivity, target distribution.
- **CFO — financial:** reconciliation at all levels, Value/Volume, ASP assumptions, revenue growth, forecast vs plan, productivity assumptions, allocation consistency.
- **CEO — final:** consolidated dashboard incl. CCO/CFO approvals and outstanding warnings.

**On CEO approval (single transaction, idempotent):** validate current version and prior approvals → snapshot approved plan → lock → generate monthly targets → verify monthly reconciliation → mark cycle `FINALIZED` → audit. Any failure rolls everything back; repeating the request creates no duplicates.

---

## 19. Workflow states

- **Cycle:** DRAFT → ADMIN_SETUP → WORKFORCE_PLANNING → TARGET_ALLOCATION → ORGANIZATIONAL_REVIEW → ADMIN_REVIEW → PENDING_CCO → PENDING_CFO → PENDING_CEO → FINALIZING → FINALIZED.
- **Scope:** NOT_STARTED, IN_PROGRESS, READY_FOR_SUBMISSION, SUBMITTED, UNDER_REVIEW, APPROVED, RETURNED_FOR_REVISION, LOCKED.
- **Approval:** PENDING, APPROVED, RETURNED, SUPERSEDED, INVALIDATED.

Define the allowed-transition table in code and test it. The backend rejects skipped steps, duplicate approvals, stale-version approvals and unauthorized status changes. A returned scope does not reset unrelated scopes.

---

## 20. Return for revision and invalidation

Any approver (Manager, Director, Admin, CCO, CFO, CEO) can return. Required: comment, affected scope, company/channel where relevant, optional employee/allocation reference; recorded with user, timestamp, version.

Routing per D-14: target the exact affected scope's owner instead of reopening the whole plan. When approved data changes: new plan revision, previous snapshot preserved, affected and dependent higher approvals invalidated, unaffected approvals kept only if their data hash is unchanged, executive approvals never survive a material change. Finalized plans are immutable; changes after finalization need a separate authorized amendment process (out of scope beyond blocking edits).

---

## 21. Monthly target distribution

After CEO approval, for every employee and planned hire, from the **approved** annual target.

- Eligible months: existing employees Jan–Dec 2027; planned hires from target start (D-01) to Dec 31. Other months = 0.
- `Weight(m) = Index(m) × eligible days(m)`; `Normalized(m) = Weight(m) / Σ eligible weights` (D-03).
- `Monthly Value = Annual Value × Normalized(m)`; `Monthly Volume = Monthly Value / Approved ASP` (or reconciled monthly ASPs if supported — never distribute Value and Volume independently).
- Σ months = annual exactly for Value and Volume via D-11 rounding; never negative.
- A positive annual target with zero eligible months blocks final approval.
- Reports at employee, team, manager, director, company, channel and group level, all aggregated from employee rows.

*Example:* annual 1,200,000, eligible Jul–Dec, indices 0.9/0.8/1.0/1.1/1.1/1.3 → weights 27.9/24.8/30/34.1/33/40.3 (Σ 190.1) → **176,117.83 / 156,549.18 / 189,374.01 / 215,255.13 / 208,311.42 / 254,392.43**, sum exactly 1,200,000.00.

---

## 22. Audit and governance

Append-only. Log: cycle creation, reference target and ASP changes, imports, seasonality changes, workforce additions/changes, team and TL assignments, forecast recalculations, allocations, submissions, approvals, returns, invalidations, finalization, monthly generation.

Fields: audit id, user id, role, action, entity type/id, cycle id, plan version, timestamp, previous value (JSON), new value (JSON), comment, org scope, correlation id. Not editable through the app. Filters: user, company, channel, entity, action, date range, version.

---

## 23. Navigation by role

- **Admin:** Executive Overview · Planning Cycles · Reference Targets · Company-Channel Matrix · Historical Sales · Seasonality · Forecast Configuration · Organization · Users & Roles · Workforce Overview · Allocation Monitoring · Technical Review · Executive Approval Tracking · Approved Plan · Monthly Targets · Audit Trail
- **Director:** Channel Overview · Workforce Planning · Organization & Teams · Planned Recruitment · Forecast Analysis · Target Allocation · Subordinate Reviews · Channel Plan Review · Revision Requests · Monthly Targets
- **Manager:** Assigned Target · Team Allocation · Direct Employee Allocation · Team Submissions · Forecast Analysis · Approval Queue · Revision Requests
- **Team Leader:** Team Overview · Employee History · Employee Forecasts · Allocation (with Balance Bar) · Submit Team Plan · Revision Requests
- **Executive:** Group Overview · Company Comparison · Channel Comparison · Workforce · Annual Target Analysis · Approval Queue · Approval History · Consolidated Plan Review · Final Approved Plan
- **Salesperson:** My Performance · My Forecast (if permitted) · My Annual & Monthly Targets

Navigation is filtered by role and scope; the backend enforces the same.

---

## 24. Dashboards

**KPI cards:** reference target, Actual 2024, Actual 2025, 2026 YTD, Closed 2026, Forecast 2027, Manager Plan 2027, planned growth %, forecast variance, allocation completion, existing headcount, planned hires, effective capacity (Σ strength scores), approval progress.

**Charts:** history vs forecast vs plan; company comparison; B2B vs B2C; monthly seasonality; workforce composition; recruitment timeline; allocation progress; forecast contribution by category; approval progress; approved monthly distribution. Real data only.

**Drill-down:** Group → Company *or* Channel → scope → team → employee. Company and channel views are two aggregations of the same rows.

---

## 25. UI/UX and localization

Professional, dense, responsive, accessible; reuse the existing design system. Reusable components: planning table, metric cell, Balance Bar, org tree, workforce table, forecast explanation panel, approval timeline, approval dialog, revision dialog, reconciliation warnings, status chips, KPI cards, monthly table, audit panel.

Arabic RTL / English LTR, all strings in translation files; locale-aware currency, decimals, percentages, dates and units; configurable currency (D-13). Meaningful empty, loading, error, confirmation and success states.

---

## 26. API and backend

Capabilities: cycles, reference targets, history (read/import), seasonality, workforce, hierarchy, forecasts, allocation, reconciliation, submission, approval, return, executive approval, finalization, monthly targets, audit, dashboard aggregates.

Consistent response envelope; input validation on every endpoint; authn + scope authz on every protected call; DB transactions for workflow operations; optimistic concurrency (row/plan version) to reject stale writes; idempotency keys for submit/approve/finalize; server ignores client-computed totals.

---

## 27. Security

A user cannot: access other companies/channels/employees outside scope; edit another owner's allocation; approve outside their responsibility or their own submission (D-12); skip stages; modify approved versions; inject calculated values via the API; alter audit records; create duplicate finalized plans; bypass the workforce gate. Test these at API and service level. Apply input validation, parameterized queries, secure sessions and standard OWASP protections.

---

## 28. Performance

No N+1 queries, no full-tree recalculation on every edit, no full history in the browser. Use indexes, server-side pagination, aggregate queries, stored forecast snapshots, scoped recalculation, transactional writes, background jobs for big imports; invalidate caches when inputs change.

---

## 29. Testing

**Calculation unit tests** — every worked example in this document plus: lookback 60/90, Dec index, Closed 2026, CAGR (2024 and 2025 bases), CMGR and deseasonalization, effective months under both D-01 policies, grade weights, strength scores, remaining-target split, negative remaining, zero denominators, missing data, incompatible units, monthly normalization, rounding reconciliation.

**Hierarchy tests** — all five shapes in §5.2, TL-less team, TL with personal target, director over two companies, cycle prevention, cross-channel rejection, double-count prevention.

**Workflow tests** — launch, workforce gate, allocation, under/over-allocation rejection, bottom-up approval, level skipping, Admin gate, CCO/CFO/CEO order, return, invalidation, stale-version rejection, finalized lock, idempotent monthly generation, rollback on finalization failure.

**Authorization tests** — every rule in §27.

**E2E acceptance scenario:**
1. Admin configures the 2027 cycle. 2. Enters TEKA/MAJAL company-channel targets. 3. System reconciles the group. 4. Launch. 5. B2B and B2C directors complete workforce planning. 6. Create planned hires. 7. Assign TLs. 8. Closed 2026 computed. 9. Categories A/B/C forecast. 10. Directors allocate. 11. Managers allocate to teams. 12. TLs allocate to employees. 13. Managers allocate TL-less teams. 14. Balances validated. 15. Submissions. 16. Managers approve. 17. Directors approve. 18. Admin reviews. 19. CCO approves. 20. CFO returns one scope. 21. Responsible manager revises. 22. Affected approvals invalidated and redone. 23. Admin resubmits. 24. CCO approves revision. 25. CFO approves. 26. CEO approves. 27. Monthly targets generated. 28. Monthly totals = annual. 29. Plan locked. 30. Whole flow visible in audit trail.

---

## 30. Business invariants (never violate)

1. Group = Σ companies. 2. Company = Σ its company-channels. 3. Channel = Σ its company-channels. 4. Allocations = assigned targets. 5. No employee counted twice. 6. TL assignment adds no sales. 7. Workforce complete before allocation. 8. Forecasts separate from plans. 9. Weighted ASP, never averaged. 10. No cross-unit volume sums. 11. No negative targets. 12. Missing ≠ zero. 13. Optional levels resolved dynamically. 14. Approval authority follows scope. 15. Executive order CCO → CFO → CEO. 16. Returns require comments. 17. Material changes invalidate dependent approvals. 18. Finalized plans immutable. 19. Monthly = approved annual. 20. Every material action audited.

---

## 31. Migration and compatibility

Preserve users, employees, historical sales, valid company/channel mappings, historical approvals. Migrate org structures into the hierarchy; map old roles to new permissions; document replaced legacy fields; no destructive migrations without explicit authorization; unmappable records → `docs/implementation/migration-exceptions.md`. Provide migration and rollback instructions.

---

## 32. Implementation order

- **A — Foundation:** analysis, domain layout, schema, safe migrations, shared types, authz model, hierarchy.
- **B — Calculations:** history, seasonality, Value/Volume/ASP, Closed 2026, classification, CAGR, CMGR, new-hire forecasts.
- **C — Planning & allocation:** Admin setup, matrix, workforce, org config, six-column table, allocation engine, Balance Bar, reconciliation.
- **D — Workflow & governance:** bottom-up approval, Admin gate, executive sequence, returns, versioning, invalidation, audit.
- **E — Finalization & reporting:** monthly distribution, locking, dashboards, monthly reports, export.
- **F — QA:** unit, integration, E2E, authz, migration validation, performance, build/lint, docs.

Keep the project buildable after every phase.

---

## 33. Definition of done

Schema operational; data migrated safely; hierarchy, roles and scopes enforced; history, seasonality, Closed 2026 and all three forecast categories working; workforce planning complete; Admin matrix reconciles; reusable six-column table; top-down allocation over variable hierarchies; authoritative Balance Bars; bottom-up, Admin and CCO→CFO→CEO approvals; returns, versioning and invalidation; correct monthly targets; locked final plans; full audit; Arabic and English; all critical tests passing; clean build with no critical type, lint, runtime or migration errors.

---

## 34. Final implementation report

Write `docs/implementation/FINAL_REPORT.md` with: original architecture; new architecture; files created / modified / removed or deprecated; schema changes; migration steps; API endpoints; formulas as implemented; workflow transitions; role/permission changes; decisions and assumptions (list every ⚑ item for sign-off); test results (with counts); build and lint results; known limitations; deployment; rollback; remaining risks or incomplete work. Do not claim anything works that was not implemented and verified; for any blocker, state the blocker, the affected functionality and the recommended resolution.
