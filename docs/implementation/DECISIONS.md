# Decisions log

Format: ID · question · choice · reason · reversible? ⚑ = needs business sign-off (listed in FINAL_REPORT).
D-01…D-14 come from spec §2 and are applied as written. D-15 onwards were made during implementation.

## From the specification (§2)

| ID | Topic | Decision | Reversible |
|---|---|---|---|
| D-01 ⚑ | Effective target months for new hires | Policy `DATE_BASED_FULL_MONTHS` (default): probation end = joining + probation months − 1 day; target start = 1st of the first calendar month beginning after probation end; effective months = months from target start through December inclusive (min 0). Alternative `SPEC_FORMULA` = `MAX(0, 12 − JoiningMonth − 3)`. One policy used everywhere (forecast, workforce, allocation, monthly). | Yes — cycle config `effectiveMonthsPolicy` |
| D-02 | Day-count basis | Calendar days everywhere. | Yes (code) |
| D-03 | Seasonality index type | Daily-rate indices; monthly weight = index × eligible calendar days, normalized. | Yes (code) |
| D-04 | Category C remaining target scope | Per company-channel, then consolidated to the channel director; never pooled across companies. | Yes (code) |
| D-05 | Category A without a valid baseline | ≥ 12 months history but no complete 2024/2025 → Category B (CMGR) method, flag `FALLBACK_CMGR`. | Yes (code) |
| D-06 | Complete annual baseline | Valid only if employed and attributable the whole calendar year and no blocking data-quality issue. | Yes (code) |
| D-07 | Growth caps | None by default; configurable floor/cap; |CAGR| > 50 % or |CMGR| > 10 % flagged `EXTREME_GROWTH`, not altered. | Yes — config `growth` |
| D-08 | Team Leader grade weight | TL weight = own sales grade; separate TL weight only if Admin enables it. | Yes — config `teamLeaderWeight` |
| D-09 ⚑ | Data cutoff vs today | Cutoff 2026-12-11. Until data reaches it, effective cutoff = latest loaded date, remaining days extended, Closed 2026 marked `PROVISIONAL`; launch blocked until Admin accepts provisional data or full data is loaded. | Yes — cycle field `provisionalAcceptedAt` |
| D-10 | Reconciliation tolerance | Value reconciles to 0.01; configurable; Volume reconciles per unit. | Yes — config `tolerance` |
| D-11 | Rounding | Store ≥ 6 dp; display money 2 dp; monthly residuals by largest remainder (see D-16). | Yes (code) |
| D-12 | Separation of duties | Cannot approve a scope you submitted; one person holding two executive roles only if config allows, and still approves each step separately. | Yes — config `allowDualExecutiveRoles` |
| D-13 | Currency | Configurable; default **LYD** (existing data is LYD). | Yes — config `currency` |
| D-14 | Return routing | Return goes to the affected scope owner; approvals above it in the same version → `INVALIDATED`; sibling approvals kept only if their data hash is unchanged. | Yes (code) |

## Implementation decisions

| ID | Question | Choice | Reason | Reversible |
|---|---|---|---|---|
| D-15 | History is monthly-grain (no transaction dates). How to compute lookback windows, daily averages and the remaining-days projection? | A month's sales are spread evenly over its calendar days; a window takes `month sales × days of the month inside the window ÷ days in month`. Explanation shows the months and day counts used, flag `MONTHLY_GRAIN_PRORATED`. | Only data available; keeps D-02 calendar days. | Yes — replaced automatically if a daily table is added |
| D-16 | Exact D-11 algorithm | Monthly Value: exact share = annual × normalized weight; floor to the currency minor unit (0.01); distribute remaining minor units one by one to the largest fractional remainders; ties → larger weight → later month. Volume uses the same weights at the configured volume precision. | Matches spec example (sum exactly 1,200,000.00); deterministic. | Yes (code) |
| D-17 | Existing rank `Lead` is not a spec grade | `Lead` uses the Senior weight (1.25) unless a `Lead` weight is configured. Planned hires choose Junior/Mid/Senior only. | 5 employees are `Lead`; Lead ≈ senior seller. | Yes — config `gradeWeights.Lead` |
| D-18 | 36 of 42 employees have no hire date | Employment start = hire date, else earliest of first seat occupancy month and first sales month; flag `HIRE_DATE_INFERRED`. | Classification must not use "has one sale" alone, but there is no other source; flag makes it reviewable. | Yes — entering hire dates fixes it |
| D-19 | Company naming TEKA/MAJAL vs stored codes TIKA/MAJAAL | Stored codes stay (they are immutable by trigger); display names come from translation files (TEKA/تيكا, MAJAL/مجال). | No destructive rename. | Yes |
| D-20 | Sales channel entity | The existing `segment` table (B2B, B2C) is the channel; `company_channel` is the canonical cell. | Avoids duplicating the dimension. | Yes |
| D-21 | Legacy 2027 cascade (`lib/plan.mjs`, live plan in `building`) | Deprecated, not deleted. The new planning cycle is a separate set of tables; 2027 targets come from `monthly_target`, not `target_line`. Legacy screens stay reachable for the Admin. | Never delete production records; spec supersedes. | Yes |
| D-22 | No 2024 history in the data | Actual 2024 = `N/A`; Category A uses the 2025 base; Dec index and monthly indices use the reference years available and flag `PARTIAL_REFERENCE_YEARS`. | Missing ≠ zero. | Yes |
| D-23 | Effective cutoff with monthly data | Effective cutoff = cycle setting `dataLoadedThrough` (default: last day of the latest loaded month, today 2026-11-30). Remaining days = effective cutoff + 1 → 31 Dec (31 with today's data). | D-09 with monthly grain. | Yes |
| D-24 | "≥ 12 months history" (Category A vs B) | Category A if employment start ≤ effective cutoff − 12 months (inclusive) and the person has at least one valid month of sales; B if employment start is later; planned hires are C. | Spec §12 classifies by employment dates. | Yes |
| D-25 | Category A with zero / negative baseline | Baseline ≤ 0 → CAGR `N/A`; use D-05 CMGR path if ≥ 3 valid months, else forecast = Closed 2026 (growth 0), flag `NON_POSITIVE_BASELINE`. Closed 2026 ≤ 0 → forecast 0, flag `NON_POSITIVE_CLOSED`. | Explicit flags, never invent growth. | Yes |
| D-26 | Category B fallback (< 3 valid months or non-positive start) | Forecast = Dec-2026 deseasonalized baseline × Index(m) for each 2027 month (CMGR 0), flag `CMGR_FALLBACK_FLAT`. | Documented fallback (spec §12.2). | Yes |
| D-27 | Category B partial months | A month in which the employee worked only part of the month is scaled by calendar days ÷ employed days. | Spec §12.2 step 2. | Yes |
| D-28 | Decimal arithmetic | `lib/engine/decimal.mjs`: BigInt fixed-point (18 fractional digits internally), half-up rounding, integer roots by Newton's method. No new dependency. DB columns `numeric(24,6)`. | CLAUDE.md "keep the stack"; BigInt is built in. | Yes |
| D-29 | Allocation granularity (legacy CRs used monthly % splits) | Allocations are **annual** Value/Volume/ASP per org node and company-channel cell; monthly targets only come from the distribution engine. | Spec §16, §21 win over CR-01…CR-04. | No (model) |
| D-30 | Tolerance (legacy ±1,000 LYD) | Spec D-10 (0.01 Value; Volume per unit) replaces it for the cycle. | Spec wins. | Yes — config |
| D-31 | Value vs Volume binding (legacy CR-04: volume reference only) | Value must reconcile; Volume reconciles per unit when volumes are given; ASP derived. | Spec D-10. | Yes |
| D-32 | Admin → executives: partial plans (legacy per-segment packages) | Only the whole consolidated plan version (both channels) goes to the executives. | Spec §17 "No partial plans". | No |
| D-33 | Return routing (legacy: one level back / full restart) | Spec D-14 applies. | Spec wins. | Yes |
| D-34 | ASP source (legacy: unweighted mean of person ASPs) | Weighted ASP only (Σ Value / Σ Volume). | Spec §8.2, invariant 9. | No |
| D-35 | Forecast categories (legacy: same-month-prior-year; Senior/Junior ×1.5/×0.5 "prognosis") | Replaced by Categories A/B/C. Legacy Prognosis remains only in legacy reports. | Spec §12. | Yes |
| D-36 | Org structure per cycle | On cycle creation the hierarchy is copied from the existing date-effective rules (director scope, manager rules, team leaders, seats in December of the prior year) into `org_node` rows; later changes are audited workforce revisions. | Spec §5.2, §31 (migrate org structures into the hierarchy). | Yes |
| D-37 | Salesperson sees own forecast? | Config `salespersonCanViewForecast` (default false). | Spec §6 "if permitted". | Yes |
| D-38 | i18n of legacy screens | New business screens are fully bilingual (AR/EN, RTL/LTR); legacy screens stay English for now. | Scope; listed as known limitation. | Yes |
| D-39 | Lint / typecheck tooling | No linter in the stack and the code is plain JS: `npm run lint` = syntax check of every module (`node --check`) + Next build compile. No new dependency. | Keep the stack. | Yes |
| D-40 | Local test DB was corrupt | Dropped and rebuilt `stap_test` (test-only DB, emptied by every test run). Production DB untouched. | Baseline could not run. | n/a |
| D-41 | Forecast volume (spec computes Value and Volume for Closed 2026 but gives no volume growth rule) | Forecast Volume = Forecast Value ÷ Closed 2026 ASP (ASP held constant); Category C volume = value ÷ the cell's reference ASP. N/A when no ASP exists. | One growth rate; never distribute Value and Volume independently (§21 spirit). | Yes |
| D-42 | Whose history drives an employee's forecast after a team / channel change | The person's own monthly sales across all teams (employee performance, §9), while sales stay attributed to the team at transaction time for history reports. | Spec §9 distinguishes the two; forecasting is about the person. | Yes |
| D-43 | How a TL-less team is approved without a "fictional step" (§17) | The nearest superior who allocated it submits it together with their own scope; it is approved with that submission (`AUTO_APPROVE`, recorded and audited). This is structural, not a person approving their own submission (D-12 unaffected). | Spec §17 routing; one person, one decision. | Yes |
| D-44 | When a return creates a new plan version (§20) | Returns at an executive stage (after the Admin gate approved the consolidated plan) create version N+1: allocations, scope states and still-valid approvals are copied; version N is SUPERSEDED with its snapshot and hash. Returns before the Admin gate stay inside the version (every change is audited). | "When approved data changes: new plan revision, previous snapshot preserved." | Yes |
| D-45 | Returning a scope whose approval was already given | Its approval becomes `INVALIDATED` (an approved approval cannot become `RETURNED` in the transition table); a pending one becomes `RETURNED`. | Transition table §19. | Yes |
| D-46 | Finalization in Phase D or E | Implemented with the CEO approval in Phase D (one transaction), so CEO approval is never a placeholder; Phase E adds reports, dashboards and exports on top. | No placeholders in shipped paths. | n/a |
| D-47 | Mandatory allocations for empty structural nodes (teams with no workforce) | Not required; only children with workforce in the company-channel must have an allocation. | Empty teams are valid placeholders for future hires. | Yes |
| D-48 | Precision of stored allocations | Rounded to the currency minor unit (config `moneyDecimals`, default 2) on save; volume derived from it. | Exact reconciliation to 0.01 (D-10) and exact monthly sums. | Yes |
| D-49 | Executive "return" target | An executive must name the affected scope (spec §20 "affected scope"); it goes to that scope's owner. | Spec §20, D-14. | Yes |
