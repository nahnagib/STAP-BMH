# Why the prognosis showed 194M instead of 221.19M (SPLIT_CLEANUP Part 5, 2026-12-04)

Checked read-only on 4310 (`stap`) and UAT (`stap_uat`), and with the engine on the golden workbook
`STAP_Sales_Data_and_2027_Prognosis.xlsx` (Desktop copy; same numbers as the repo fixture).

## Answer
**The engine is right; 4310 runs it on different data.** On the golden workbook the engine gives exactly the golden
cells (49,784,765.5 · 64,224,436 · 92,972,312.5 · 14,203,529 = **221,185,043**). UAT has that workbook loaded as
its sales source (batch `sales_monthly_source`, 03/12/2026) and its stored run equals golden in every cell.
**4310 has no sales source loaded**, so its run falls back to the daily-import actuals
(`Salesperson_Daily_Sales_2024-01-01_to_2026-11-01.xlsx`), which:

| | Golden (in scope) | 4310 history | Difference |
|---|---:|---:|---:|
| Nov 2026 | 18,788,779 | 747,124 (data ends **01/11/2026**) | **−18,041,655** |
| Jan–Oct 2026 | 127,737,576 | 127,775,660 | +38,084 (each month within 0.25%) |
| 2025 | 109,152,535 | 105,438,194 | −3,714,341 |
| 2024 | 87,951,285 | 62,529,527 (152 person-months only) | **−25,421,758** |

Result on 4310 (latest run, plan "test 2027", 04/12/2026 19:44 Libya time):

| Cell | Golden | 4310 | Difference |
|---|---:|---:|---:|
| Majaal B2B | 49,784,765.5 | 49,996,256.7 | +211,491 |
| Majaal B2C | 64,224,436 | 53,207,467.3 | −11,016,969 |
| Tika B2B | 92,972,312.5 | 79,742,233.6 | −13,230,079 |
| Tika B2C | 14,203,529 | 12,001,310.4 | −2,202,219 |
| **Group** | **221,185,043** | **194,947,268** | **−26,237,775** |

"2026 Forecast" (Closed) on 4310 = 137,775,463 vs golden 156,892,959 (−19.1M, mostly the missing November; the
daily path projects the rest of November from 1 day, so the run is marked provisional). The weaker 2024 changes the
year-on-year trend (Δ25 = S25 − S24) that the prognosis adds.

In plain words: **history on 4310 ends 01/11/2026 — November is missing 18.0M and 2024 is missing 25.4M → the
2026 Forecast is 19.1M lower and the 2027 prognosis 26.2M lower (194.9M instead of 221.2M).**

## The other questions
- **Cutoff month:** the cycle configuration has no cutoff-month setting. The top-down method always takes Jan–Nov of
  the closed year as actual and projects December (D-105/D-20), which matches the golden Assumptions (month 11).
  The plan's historical cutoff date only decides how far the *daily actuals* count when no source is loaded
  (4310: 01/11/2026; UAT: 30/10/2026).
- **People in scope:** the golden file has 31 salespeople. 4310's run has 29: the two missing are B2C people
  (Mohamed Eljhawi, Hussain Elkhateb), because only B2B's workforce planning is completed in the new plan. Tika B2B
  has the same 5 people as golden; the Split screen shows Ibrahim and Marwan because they are the Managers above them.
- **First number that differs:** the monthly history (Nov 2026 and 2024), before any calculation.

## Fix
No code change is needed for the calculation. Load the golden workbook as the sales source and Recalculate
(Part 6: Data → "Upload sales history (Excel)"); on UAT this is already the case. Not done on 4310 (not touched).
The DB golden test now also checks every cell and the group total 221,185,043 within 0.01 LYD.
