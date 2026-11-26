# Migration exceptions

Produced on 2026-11-25 by validating migrations 016–017 and the cycle seeding (`beginSetup`) against a **copy** of the production database (`pg_dump stap` → throwaway `stap_migcheck`, dropped afterwards). Production itself was only read.

## Result

- Migrations applied: 016-planning-cycle.sql, 017-forecast-cells.sql.
- Legacy tables with any changed row after migrating: **0** (20 tables compared by row count and content hash). Existing audit rows unchanged: **True**.
- After `down` 017 → 016: legacy tables changed: **0**; both migrations re-applied cleanly.
- 2027 cycle seeded from the organisation in force on 2026-12-11 (seats of 2026-12): 2 directors, 3 managers, 20 teams, 30 employees. Effective data cutoff: 2026-11-30 (provisional, D-09).

Nothing was unmappable in a way that blocks the cycle. The records below are mapped with a documented default and should be reviewed by the directors during workforce planning.

## No hire date — employment start inferred (D-18) (24)

- Abd Nasser Khair: no hire date; employment start inferred as 2025-01-01 (D-18).
- Abdelraheam Benkhayal: no hire date; employment start inferred as 2025-01-01 (D-18).
- Abdeslam Omar: no hire date; employment start inferred as 2025-01-01 (D-18).
- Abdurrahman Laayrij: no hire date; employment start inferred as 2025-01-01 (D-18).
- Ahmed Alarfy: no hire date; employment start inferred as 2025-01-01 (D-18).
- Balqeis khaled: no hire date; employment start inferred as 2025-04-01 (D-18).
- Faraj Ali: no hire date; employment start inferred as 2025-08-01 (D-18).
- Faraj Ben Arous: no hire date; employment start inferred as 2025-08-01 (D-18).
- Habib Sager: no hire date; employment start inferred as 2025-01-01 (D-18).
- Hesham Abhor: no hire date; employment start inferred as 2025-01-01 (D-18).
- Hussain.elkhateb: no hire date; employment start inferred as 2025-03-01 (D-18).
- Hussian Makey: no hire date; employment start inferred as 2025-01-01 (D-18).
- Ibrahim Garguom: no hire date; employment start inferred as 2025-01-01 (D-18).
- Islam Katch: no hire date; employment start inferred as 2025-01-01 (D-18).
- Marwan Alabbar: no hire date; employment start inferred as 2025-01-01 (D-18).
- Moftah Nohee: no hire date; employment start inferred as 2025-01-01 (D-18).
- Mohamed Abdulhady: no hire date; employment start inferred as 2026-01-01 (D-18).
- Mohammad Al-Araibi: no hire date; employment start inferred as 2025-01-01 (D-18).
- Muhaned Eljahawi: no hire date; employment start inferred as 2025-01-01 (D-18).
- Nada Benswayed: no hire date; employment start inferred as 2025-07-01 (D-18).
- Randa: no hire date; employment start inferred as 2025-01-01 (D-18).
- Samar Elarebi: no hire date; employment start inferred as 2025-01-01 (D-18).
- Yousef Salim: no hire date; employment start inferred as 2026-01-01 (D-18).
- abdulmuhaymin: no hire date; employment start inferred as 2025-01-01 (D-18).

## Employee not active but still seated (1)

- Hussain.elkhateb is Left but seated in MJ-BEN-BC-04; included, review in workforce planning.

## Vacant seats (1)

- 3 seats were vacant in 2026-12; create planned hires for them in workforce planning if they are still planned.

## Resolution

- Enter hire dates (Admin setup → Organisation / workbook import) to replace inferred employment starts; categories A/B follow automatically on the next forecast run.
- Directors decide in workforce planning whether employees marked Left/Inactive stay in the 2027 workforce, and create planned hires for vacant seats that remain planned.
