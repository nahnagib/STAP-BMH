# STAP — Closing 2026, Prognosis 2027, ASP and Volume rules (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md`, `docs/implementation/DECISIONS.md`. Open only the parts of `docs/specs/target-planning-2027.md` you need (§8, §10–§13, §21).

The business has agreed **new rules** for Closed 2026, the 2027 prognosis (the "System Forecast 2027" column), and 2027 ASP / Volume. They **replace** spec §11 (Closed 2026) and §12 (Category A/B/C forecasting) for the 2027 cycle. Everything else in the spec stays (workflow, approvals, free split, monthly distribution, audit).

Reference data and expected results: **`STAP_Sales_Data_and_2027_Prognosis.xlsx`** (put it in `docs/specs/fixtures/`). Sheets: `README`, `Assumptions`, `Sales_Monthly` (import data), `People` (31 people in scope), `Cells` and `Persons` (the rules as live Excel formulas), `Summary`, `Expected_Results` (golden values). Every number STAP shows for Closed 2026, Prognosis 2027, ASP 2027 and Volume 2027 must match `Expected_Results` **exactly** (tolerance 0.01 before display rounding). The workbook's own formulas already reproduce `Expected_Results` with a difference of 0.00 — use them to check your engine line by line. Do not report done until an automated test proves STAP matches.

Work and test on the test instance (port 4315). Never change live data yourself.

---

## Part 1 — Record the decisions

Add to `DECISIONS.md` (next free IDs, shown here as D-15…D-21) and mark the old rules as superseded:

| ID | Decision |
|---|---|
| D-15 | **Scope = B2B and B2C only.** Sales of teams that are not B2B or B2C (Inter Company / BMH, Backoffice, unmapped/export) are excluded from every number: actuals, Closed 2026, prognosis, totals. Segment of a sale = segment of the sales team on the order (Org/OdooTeams mapping), not of the salesperson. |
| D-16 | **Closed 2026 = Sales Jan–Nov 2026 + average(Dec 2024, Dec 2025)**, per company-segment. Replaces §11 (90-day run-rate × Dec index). No lookback window, no Dec index. |
| D-17 | **Prognosis 2027 is top-down per company-segment** using the trend rule in Part 3. Replaces §12 Category A (CAGR) and Category B (CMGR) and the D-05/D-07 flags. Grades, grade weights, strength scores and categories are **not used** for the prognosis. |
| D-18 | **Person prognosis = (own Closed 2026 + equal share of unassigned) × (1 + segment growth)** (Part 4). Σ people = segment prognosis exactly. |
| D-19 | **Data source:** Odoo Sales Analysis (`sale.report`), Sales filter (state = sale), untaxed total in company currency (LYD), grouped by order date in Africa/Tripoli time. Not `sale.order.line.price_subtotal` — that is in the order currency and understates foreign-currency orders. |
| D-20 | **Cutoff:** actuals through 30 Nov 2026 (configurable on the cycle). December 2026 is always the projected average while the cycle is open. When real December 2026 is loaded, the Admin may switch Closed 2026 to actuals; that is a new plan version and invalidates approvals per D-14. |
| D-21 | **ASP 2027 = person ASP 2026 × (1 + 10%)** for every person (uplift configurable on the cycle, default 10%). Person ASP 2026 = own value Jan–Nov 2026 ÷ own volume Jan–Nov 2026. **Volume 2027 = Prognosis 2027 ÷ ASP 2027** (calculated, never typed). Parent volume = Σ child volume (same unit only); parent ASP = Σ value ÷ Σ volume (spec §8.2). |

Keep grade weights in config (business values Junior 0.25 / Mid 1.00 / Senior 1.35 — update the config, list it in the report for confirmation) but they do not feed the prognosis anymore.

---

## Part 2 — Closed 2026 (per company-segment)

For each cell c ∈ {Majaal-B2B, Majaal-B2C, Tika-B2B, Tika-B2C}:

```
S24(c)      = Σ sales 2024 (Jan–Dec)
S25(c)      = Σ sales 2025 (Jan–Dec)
YTD26(c)    = Σ sales 1 Jan 2026 – cutoff (30 Nov)
Dec26(c)    = ( Dec2024(c) + Dec2025(c) ) ÷ 2
Closed26(c) = YTD26(c) + Dec26(c)
```

Example Majaal B2C: Dec 2024 = 4,744,394; Dec 2025 = 4,902,432 → Dec26 = 4,823,413; YTD = 45,813,862 → **Closed 2026 = 50,637,275**.

Company / segment / group Closed 2026 = sums of the cells (invariants 1–3).

---

## Part 3 — Prognosis 2027 (per company-segment)

```
Δ25 = S25 − S24
Δ26 = Closed26 − S25

Healthy trend (Δ25 > 0 AND Δ26 > 0):
    P27 = Closed26 + Δ26 + (Δ26 − Δ25)          ← growth + acceleration
Not healthy (any other case):
    P27 = Closed26 + Δ26 + (Δ26 + Δ25)          ← growth + 2-year net change

Segment growth g(c) = P27(c) ÷ Closed26(c) − 1
```

- Show the trend ("Healthy" / "Not healthy") and the formula used in the "View calculation" panel.
- If P27 < 0, store 0 and flag the cell (doesn't happen with current data).
- If Closed26 = 0, growth = N/A and every person in the cell gets 0 (flag it).
- Company, segment and group prognosis = sums of cells. Never compute a growth formula on a company or segment total.

Worked example Majaal B2B (not healthy): S24 34,159,574; S25 23,750,322; Closed26 35,898,220.5 → Δ25 −10,409,252; Δ26 12,147,898.5 → P27 = 35,898,220.5 + 12,147,898.5 + 1,738,646.5 = **49,784,765.5** (g = 38.6831%).

---

## Part 4 — Person Closed 2026 and prognosis (top-down)

People in scope = current salespeople (Active, Seller = Yes) whose current team is in a B2B or B2C cell. Each person belongs to exactly one cell (their current team). Joining date = first confirmed sale in Odoo (until HR dates exist; make it overridable per person).

**Own sales** = all the person's confirmed sales (any team), same source and cutoff.

**Dec 2026 per person:**
```
Joined on/before 1 Dec 2024 ("2024 or earlier"): Dec26 = ( own Dec 2024 + own Dec 2025 ) ÷ 2
Joined 2 Dec 2024 – 1 Dec 2025 ("Joined 2025"):   Dec26 = own Dec 2025
Joined after 1 Dec 2025 ("Joined 2026"):          Dec26 = AVERAGE of Dec26 of the other people in the same
                                                  cell who are NOT "Joined 2026" (December is the promotion month)
```
Missing December = no December in employment, not zero sales. A person employed in December with no sales has own Dec = 0 and that 0 counts.

**Closed 2026 and prognosis:**
```
OwnClosed26(p)   = own sales Jan–Nov 2026 + Dec26(p)
Unassigned(c)    = Closed26(c) − Σ OwnClosed26(p in c)          (can be negative)
Share(c)         = Unassigned(c) ÷ number of people in c        (EQUAL split)
Closed26(p)      = OwnClosed26(p) + Share(c)
P27(p)           = Closed26(p) × (1 + g(c))
```
Invariant (test it): Σ Closed26(p in c) = Closed26(c) and Σ P27(p in c) = P27(c), exactly (rounding residual per D-11 goes to the largest person in the cell).

Example Abdelraheam Benkhayal (Majaal B2B): own Jan–Nov 16,167,351; Dec = (428,073 + 779,262) ÷ 2 = 603,667.5 → own Closed 16,771,018.5; cell unassigned = 35,898,220.5 − (19,130,361 + 16,771,018.5) = −3,159 → share = −3,159 ÷ 2 = −1,579.5 → Closed 16,769,439 × 1.386831 = **23,256,378.08**.

**Planned hires (old Category C):** no prognosis share (0). Directors/managers give them a target through the free split (PLAN_DELETE_AND_FREE_SPLIT_PROMPT Part 3). Flag for business confirmation.

Changes during the cycle: adding/removing a person or moving them to another cell recalculates the shares and person prognosis of the affected cell only (new plan version, audit).

---

## Part 5 — ASP and Volume 2027 (D-21)

The prognosis is a **Value** rule. ASP and Volume follow from it:

```
ASP26(p)   = own value Jan–Nov 2026 ÷ own volume Jan–Nov 2026          (person, any team)
ASP27(p)   = ASP26(p) × (1 + uplift)                                     (uplift = 10%, cycle setting)
Vol27(p)   = P27(p) ÷ ASP27(p)                                           (calculated, read-only)

Vol27(cell / company) = Σ Vol27(p)                                       (same unit only)
ASP27(cell / company) = Σ P27 ÷ Σ Vol27                                  (weighted, never an average of ASPs)
Group volume / ASP    = N/A — Majaal and Tika volumes are in different units
```

- The +10% applies to every person. Cell and company ASP 2027 come out of the weighted sum, so they are close to, but not exactly, the cell's own 2026 ASP × 1.10, because the 2027 mix differs from 2026 (example Majaal B2B: Σ-based ASP 2027 = 195.71 vs cell ASP 2026 × 1.10 = 196.36). Show both on the cell panel; Σ-based is authoritative (spec §8.2, invariant 9).
- A person with own volume Jan–Nov 2026 = 0 has ASP26 = N/A: use the cell's ASP 2026 (Σ value ÷ Σ volume of the cell, Jan–Nov 2026) and flag. (Doesn't happen with current data.)
- Planned hires (no history): ASP 2027 = cell ASP 2026 × 1.10.
- When a manager types a plan Value in column 6, Volume = Value ÷ the person's ASP 2027 (unchanged spec behaviour with the new ASP).

---

## Part 6 — Where it shows

- Six-column table (§13): column 4 **Closed 2026** = Part 2/4 values (label "Projected — Dec = avg Dec 2024/2025"); column 5 **System Forecast 2027** = Part 3/4/5 values (Value, Volume, ASP). Column 6 (Manager Plan) unchanged.
- "View calculation" panel per person: own Jan–Nov, Dec rule used (and the numbers), own Closed, cell unassigned ÷ n = share, segment growth with trend and formula, P27, ASP 2026 → ASP 2027 (+10%), Volume 2027.
- Per cell: S24, S25, YTD, Dec 2024, Dec 2025, Dec26, Closed26, Δ25, Δ26, trend, P27, growth, ASP 2026, ASP 2027 (Σ), Volume 2027.
- Monthly distribution (§21) unchanged: it splits the **approved** annual target; monthly Volume = monthly Value ÷ the person's ASP 2027.

---

## Part 7 — Data import

- Accept the `Sales_Monthly` sheet layout as an import format (one row per Year × Month × Company × Odoo team × Odoo user): Year, Month, Company, Segment, Odoo Team ID, Team, Odoo User ID, Odoo User, Salesperson Key, Salesperson, Value (LYD), Volume. Segment comes from the team; validate against Org/OdooTeams and report unmapped teams. Rows of non-B2B/B2C teams are imported but excluded from calculations (D-15).
- Import `People` (key, name, company, segment, team key, Odoo user IDs, joining date) to set each person's cell and joining group.
- If the existing importer works on daily rows, keep it; monthly rows are enough for these rules (Dec and Jan–Nov totals only).
- Preferably add an Odoo sync that reads `sale.report` with the D-19 filter so the Admin can refresh actuals. Imports never overwrite approved figures; they create a new data version and mark Closed 2026 / prognosis for recalculation.

---

## Part 8 — Remove / switch off

- Category A/B/C classification, CAGR/CMGR, Dec index, 90-day lookback and the growth-review flags (D-05, D-07) no longer feed column 5. Keep the code behind a cycle setting `forecastMethod = TOP_DOWN_TREND_2027` (default for this cycle) so older cycles still reproduce their stored snapshots. Don't delete stored snapshots.
- Remove grade/strength wording from forecast screens; keep grade on the person record.

---

## Tests (must pass)

1. **Golden test:** load `Sales_Monthly` + `People` from the fixture workbook, run the engine, compare every cell and every person with `Expected_Results` (0.01 tolerance) for Closed 2026, Prognosis 2027, ASP 2027 and Volume 2027. Totals: Closed 2026 = **156,892,959**, Prognosis 2027 = **221,185,043**.
2. Healthy vs not-healthy branch (Majaal B2C / Tika B2B healthy; Majaal B2B / Tika B2C not healthy).
3. Non-B2B/B2C teams excluded (add an Inter Company row → nothing changes).
4. Dec rules: 2024-or-earlier, joined 2025, joined 2026 (segment average excludes other 2026 joiners); person with Dec = 0 kept as 0.
5. Equal split with negative unassigned (Majaal B2B) and positive.
6. Σ people = cell exactly after D-11 rounding; company/segment/group = Σ cells.
7. ASP: person ASP27 = ASP26 × 1.10; Volume27 = P27 ÷ ASP27; cell volume = Σ persons; cell ASP = Σ value ÷ Σ volume; no volume sum across Majaal and Tika; changing the uplift setting to 15% recalculates ASP and volume only.
8. Removing a person recalculates only their cell.
9. Closed26 = 0 → N/A growth, zero prognosis, flag.

## Expected results (also in the workbook)

**Per cell**

| Company | Segment | Actual 2024 | Actual 2025 | Closed 2026 | Trend | Prognosis 2027 | Growth | ASP 2026 | ASP 2027 (Σ) | Volume 2027 |
|---|---|---|---|---|---|---|---|---|---|---|
| Majaal | B2B | 34,159,574 | 23,750,322 | 35,898,220.5 | Not healthy | 49,784,765.5 | 38.68% | 178.51 | 195.71 | 254,380.44 |
| Majaal | B2C | 35,647,480 | 41,111,623 | 50,637,275 | Healthy | 64,224,436 | 26.83% | 161.06 | 174.41 | 368,241.85 |
| Tika | B2B | 13,927,903 | 34,658,767 | 61,006,903.5 | Healthy | 92,972,312.5 | 52.40% | 48.53 | 54.09 | 1,718,877.25 |
| Tika | B2C | 4,216,328 | 9,631,823 | 9,350,560 | Not healthy | 14,203,529 | 51.90% | 64.32 | 68.53 | 207,253.06 |
| **Group** | | 87,951,285 | 109,152,535 | 156,892,959 | | **221,185,043** | 40.98% | N/A | N/A | N/A |

By company: Majaal 86,535,495.5 → **114,009,201.5** (Volume 622,622.29, ASP 183.11); Tika 70,357,463.5 → **107,175,841.5** (Volume 1,926,130.31, ASP 55.64).
By segment: B2B 96,905,124 → **142,757,078**; B2C 59,987,835 → **78,427,965** (volume N/A across companies).

**Per person**

| Salesperson | Company | Segment | Closed 2026 | Prognosis 2027 | ASP 2026 | ASP 2027 | Volume 2027 |
|---|---|---|---|---|---|---|---|
| Muhaned Eljahawi | Majaal | B2B | 19,128,781.50 | 26,528,387.42 | 185.71 | 204.29 | 129,859.25 |
| Abdelraheam Benkhayal | Majaal | B2B | 16,769,439.00 | 23,256,378.08 | 169.79 | 186.77 | 124,521.19 |
| Faraj Ali | Majaal | B2C | 9,441,264.94 | 11,974,576.36 | 180.10 | 198.11 | 60,444.69 |
| Mohamed Eljhawi | Majaal | B2C | 9,329,768.44 | 11,833,162.75 | 262.00 | 288.20 | 41,058.47 |
| Samar Elarebi | Majaal | B2C | 6,753,298.94 | 8,565,366.44 | 207.88 | 228.67 | 37,457.85 |
| Balqeis khaled | Majaal | B2C | 6,440,463.94 | 8,168,590.51 | 173.65 | 191.01 | 42,765.04 |
| Mohammad Al-Araibi | Majaal | B2C | 5,300,354.44 | 6,722,563.06 | 172.90 | 190.19 | 35,346.61 |
| Randa | Majaal | B2C | 4,018,839.94 | 5,097,188.36 | 165.36 | 181.90 | 28,021.84 |
| Ahmed Belgasim | Majaal | B2C | 1,990,478.73 | 2,524,570.57 | 107.61 | 118.38 | 21,326.80 |
| Nada Benswayed | Majaal | B2C | 1,457,099.94 | 1,848,073.81 | 154.57 | 170.02 | 10,869.62 |
| Hesham Abhor | Majaal | B2C | 1,306,083.94 | 1,656,536.70 | 104.55 | 115.01 | 14,403.41 |
| Ahmed Mandi | Majaal | B2C | 1,000,530.73 | 1,268,996.45 | 80.57 | 88.63 | 14,318.60 |
| Saleh Alabeedi | Majaal | B2C | 987,391.73 | 1,252,331.95 | 67.65 | 74.41 | 16,829.67 |
| Islam Katch | Majaal | B2C | 931,279.94 | 1,181,164.05 | 49.55 | 54.50 | 21,671.50 |
| Habib Sager | Majaal | B2C | 810,710.44 | 1,028,242.95 | 102.92 | 113.21 | 9,082.78 |
| Faraj Ben Arous | Majaal | B2C | 691,764.94 | 877,381.60 | 61.04 | 67.14 | 13,067.11 |
| Hussain.elkhateb | Majaal | B2C | 177,943.94 | 225,690.45 | 130.03 | 143.04 | 1,577.85 |
| Marwan Alabbar | Tika | B2B | 38,081,617.73 | 58,035,006.87 | 49.34 | 54.27 | 1,069,385.73 |
| Ibrahim Garguom | Tika | B2B | 12,338,835.22 | 18,803,938.22 | 44.46 | 48.90 | 384,508.67 |
| abdulmuhaymin | Tika | B2B | 4,664,094.22 | 7,107,910.76 | 53.66 | 59.03 | 120,411.25 |
| Hussian Makey | Tika | B2B | 3,663,962.23 | 5,583,745.80 | 57.50 | 63.25 | 88,287.16 |
| Mohamed Abdulhady | Tika | B2B | 2,258,394.10 | 3,441,710.86 | 55.59 | 61.15 | 56,284.45 |
| Moftah Nohee | Tika | B2C | 2,991,147.02 | 4,543,561.40 | 76.25 | 83.88 | 54,168.27 |
| Abdurrahman Laayrij | Tika | B2C | 1,635,669.02 | 2,484,586.21 | 57.54 | 63.30 | 39,252.09 |
| Ahmed Alarfy | Tika | B2C | 1,349,067.02 | 2,049,236.90 | 55.35 | 60.89 | 33,655.54 |
| Abdeslam Omar | Tika | B2C | 801,473.52 | 1,217,440.71 | 55.33 | 60.86 | 20,003.45 |
| kaled Alwani | Tika | B2C | 781,930.22 | 1,187,754.38 | 67.52 | 74.27 | 15,993.11 |
| Abd Nasser Khair | Tika | B2C | 759,553.52 | 1,153,764.10 | 58.47 | 64.32 | 17,937.93 |
| Mohamed Ramadan | Tika | B2C | 386,599.22 | 587,245.39 | 54.94 | 60.43 | 9,717.92 |
| Mohammed Alabed | Tika | B2C | 323,545.22 | 491,466.17 | 53.30 | 58.63 | 8,382.30 |
| Yousef Salim | Tika | B2C | 321,575.22 | 488,473.74 | 54.54 | 59.99 | 8,142.45 |

## How to work
- One commit: `feat(stap): top-down closing 2026, prognosis 2027, ASP +10% and volume` after the golden test passes. Full suite + lint + typecheck + build before committing. Update PROGRESS.md (5 lines).
- Test instance only (port 4315).

## When done
Report in 12 lines max: decisions added, golden test result (4 cells + 31 people, value / ASP / volume), what was switched off, items to confirm (grade weights 0.25/1.00/1.35, planned hires get 0, ASP 2027 = person ASP 2026 × 1.10 with Σ-weighted parent ASP, joining date = first sale, Hussain.elkhateb has no sales since Jan 2026 but receives an equal share), and the Admin steps to load the data and see the new columns.
