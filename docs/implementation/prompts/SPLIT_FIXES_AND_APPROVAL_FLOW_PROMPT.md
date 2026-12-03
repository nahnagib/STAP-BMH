# STAP — Fix the volume/value mix-up on the Split screen, rounding tolerance, "split the rest equally", Justification, Reviews-first approval, new button names (paste at the repo root)

Read first: `CLAUDE.md`, `docs/implementation/PROGRESS.md`, `docs/implementation/DECISIONS.md` (latest: D-130). This follows `VOLUME_PLAN_AND_SETUP_PROMPT.md` (commits 2fb1667 … e7d9993). Work and test on UAT (port 4315). Never change live data yourself.

What we saw on plan **2027 - TEST1**, logged in as **Muhaned Eljahawi (Majaal B2B, acting Manager of his 3 teams)**:
- Home: "Majaal · B2B **49.8M LYD**".
- Split screen bar: "⚠ Majaal B2B: **278,084.86 LYD** to split · 278,085.69 split · **0.83 over**". Send is blocked by 0.83.
- Another try: "Majaal B2B: 278,084.86 LYD to split · 277.12 split · 277,807.74 left".
- The row "مبيعات الشركات" has Target value **278,085.69** with "vol 1,553.31 · ASP 179.03", and vs forecast **−99.4%** (278,085.69 vs Forecast 2027 49,996,257).
- Forecast 2027 still shows **49,996,257** (the old run, not the golden 49,784,765.5).
- Chart: no bars, Plan 2027 line flat at 0, and two rows of month labels that don't line up (Jan Feb Mar… under the chart and again shifted underneath).
- Home "Waiting on others" says "Nobody is late: everyone below you has sent their plan", while all 3 teams show "Not received".

---

## Part 1 — BUG: volume and value are mixed up on the Split screen

**278,084.86 is a volume (UNIT), not LYD.** It is 49.8M LYD ÷ ASP ≈ 179. The bar shows it as LYD, while the table still asks for a **Value** and compares that value with the assigned **volume**. That is why the user typed 278,085.69 LYD (= 1,553 UNIT) and got "balanced", and why vs forecast says −99.4%.

Find out why this screen (Senior Manager / acting Manager level, and any other level) still plans in Value after commit 2fb1667, and fix it everywhere:
- **The input is Target Volume (UNIT).** Column header "2027 plan · Target volume · UNIT". Under each input, calculated and read-only: "worth 49,784,765 LYD · ASP 179.03".
- **The progress bar is in UNIT, with the LYD worth next to it:** "Majaal B2B: 278,084.86 UNIT to split · 278,084.86 split · 0 left · worth 49.8M LYD of 49.8M given". Never write "LYD" next to a volume.
- **vs forecast %** compares the row's **value worth** with the row's **prognosis value** (or volume with prognosis volume, if the Volume toggle is on). Never volume vs value.
- **Home page** shows the same assigned target as the Split screen: "Majaal · B2B · **278,085 UNIT** · worth **49.8M LYD**". Both read from the same server field.
- Add a test that renders every level's Split screen and fails if any number labelled LYD is a volume or the other way round (check the unit of each figure in the API response, not just the label).

## Part 2 — BUG: "to split" must be what the level above gave you, not the prognosis

The amount a person has to split is **exactly the target the level above gave them** (their row on the parent's Split screen), for each segment:
- Admin matrix → Director (segment volume = Admin Value ÷ Admin ASP).
- Director's row for Muhaned → Muhaned's "to split".
- Muhaned's row for a team → that team's "to split" (and Muhaned's acting-Manager screen for that team).

Never the prognosis, never the Admin cell when there is a level in between, never recalculated from a different ASP. The prognosis is only a reference column and the "Accept prognosis" helper.

- Check where the 278,084.86 comes from: Shaddad's row for Muhaned, or the Admin cell recomputed with a different ASP? Muhaned is all of Majaal B2B, so it must equal **exactly** what Shaddad gave him, to the decimal.
- If the parent changes the number and re-submits (re-send warning, D-102), the child's "to split" updates to the new number.
- Test: Admin → Director → Senior Manager → acting Manager → team. At each level "to split" = the parent's row for that person, in volume and in value worth.

Also:
- **Forecast 2027 still shows the old run (49,996,257).** If the prognosis was recalculated on this plan, find why this screen still reads the old run. If it wasn't, the Split screen must show a clear note to the Admin in the Control Tower ("Prognosis is from an old run, recalculate") instead of silently using it.
- **"Waiting on others"** on Home must count teams that have no owner or were never sent. "Nobody is late" may only show when every row has actually submitted. For acting roles say: "Your 3 teams have no Manager: you split them yourself (acting Manager)".

## Part 3 — Don't block the plan on 0.83

A difference of 0.83 must never stop anyone. Rounding leftovers are not a planning problem.
- **Tolerance:** a segment is **balanced** when |left| ≤ the cycle's volume tolerance. Default: **1 UNIT** (configurable in Cycle settings, next to the value tolerance). Within tolerance the bar is green: "Balanced (0.83 rounding)".
- **On Submit, the server puts the leftover on the largest row** (D-11), so the saved numbers add up exactly to the assigned target. The user never has to fix decimals by hand.
- Inputs accept at most 2 decimals; prefer whole units in the display (full value on hover).
- Test: 0.83 over → green, Submit works, saved Σ = assigned exactly; 1.5 over → blocked with the gap.

## Part 4 — "Split the rest equally" next to the progress bar

Next to each progress bar (each segment), add a small button **"Split the rest equally"** (Arabic: "وزّع الباقي بالتساوي"):
- Takes what is **left** (or **over**) for that segment and spreads it **equally over the rows** of the table (all direct rows in that segment, including rows at 0).
- If the amount is over and taking an equal share would make a row negative, take from the other rows only, and say so in the preview.
- Shows a preview first: each row's old → new number and the new balance (0 left). Then **Apply** / Cancel.
- Leftover after rounding goes to the largest row (D-11), so the result is exactly balanced.
- Disabled when the segment is already balanced, with the reason as a tooltip.
- Works on volume, like everything else.

## Part 5 — Rename "Reason" to "Justification"

- The column "Reason (optional)" becomes **"Justification (optional)"** (Arabic: "التبرير (اختياري)"). Same in Reviews, Admin segment view, executive pages, Excel export, PDF, the far-from-forecast tooltip, notifications and the audit display.
- Labels only: keep the field name in the database and API unless renaming is trivial and safe.

## Part 6 — Directors and managers go to **Reviews**, not the Submit page

Shaddad (Director) is waiting for his team. Today his next step opens the **Submit** page (a checklist: "Muhaned has not sent their plan yet", "Ibrahim sent their plan: approve it in Reviews", …). The Reviews page shows the same thing better. Change the flow for **everyone who has people below them** (Director, Senior Manager, Manager acting or not):

1. After they submit their split to the team, their next step is **Reviews**: Home button, stepper and menu all take them to Reviews.
2. **Reviews** shows one row per direct report and segment: name, segment, amount given, their total, status (Not received · Working · Sent for approval · Approved · Returned), waiting since, problem count. Rows that wait for **me** come first. Open one → the review page (SPLIT_SCREEN_V3 Part 6) with **Approve** / **Send back**.
3. Under the list, the **"Request approval"** box (this replaces the Submit page for these users): one checkbox per segment I own (D-105+ per-segment rule), each with its state in plain words ("Majaal B2B: 1 of 1 approved · ready", "Tika B2B: waiting for Marwan"). The **Request approval** button is enabled for the ticked segments that are ready; disabled ones show why.
4. The old Submit page URL redirects to Reviews for these users. Users with nobody below them (salespeople don't submit; a Team Leader with only salespeople under them) keep a simple Request approval page.
5. Rename the stepper step: "4. Submit" → **"4. Review & request approval"**.

## Part 7 — New button names

| Today | New label (EN) | Arabic | What it does |
|---|---|---|---|
| Send it to the team | **Submit** | إرسال | Sends my split down to my team (unchanged behaviour) |
| Submit my plan / Submit | **Request approval** | طلب الاعتماد | Sends my plan up for approval |

- Change it everywhere: buttons, stepper, Home sentences ("Next: submit your split to your team", "Next: request approval"), the re-send warning (D-102: "…overwrite the numbers and **submit** again?"), confirmations, notifications, emails, audit display, Control Tower step names, help text, tests.
- Labels only: internal state names, API routes and workflow transitions stay the same.
- Add a test that fails if "Send it to the team" or "Submit my plan" appears anywhere in EN or AR.
- Record the renames (and Justification) as one decision.

## Part 8 — Chart, still not as agreed (from commit bcafd1c)

On the Split screen the chart still shows: no bars, the Plan 2027 line flat at 0, and the month axis twice, the second row shifted. Fix it to match `VOLUME_PLAN_AND_SETUP_PROMPT.md` Part 8: **bars = actual 2026** (Dec styled as projected), **line = Plan 2027** (rows' targets × seasonality, so with the plan above it must not be 0), one month axis lined up with the month table under it, Annual / Monthly and Volume / Value toggles, "Consolidated". Check it with real numbers in the browser, not only in tests.

---

## Tests
- Muhaned end to end in the browser on UAT: Home and Split show the same target (UNIT + LYD worth) = exactly what Shaddad gave him; he types volumes; the bar is in UNIT; vs forecast compares value with value.
- "To split" at each level = the parent's row (Admin → Director → Senior Manager → acting Manager → team).
- 0.83 over → balanced, Submit works, Σ saved = assigned exactly.
- Split the rest equally: left and over cases, no negative row, preview, exact balance after Apply.
- Justification label everywhere, EN + AR.
- Shaddad: after Submit he lands on Reviews; approves Muhaned and Ibrahim; Request approval for Majaal B2B only while Tika B2B waits for Marwan; the old Submit URL redirects.
- No "Send it to the team" / "Submit my plan" text left.
- Chart shows actual bars, the plan line and one month axis.
- Full suite + lint + typecheck + build + prognosis golden test.

## How to work
- Commits: `fix(stap): split screen plans in volume, bar in UNIT with value worth` · `fix(stap): to-split equals the parent's target` · `feat(stap): rounding tolerance and split the rest equally` · `feat(stap): reviews-first approval flow, Submit / Request approval / Justification labels` · `fix(stap): trend chart as agreed`.
- Area tests while working; full suite + lint + typecheck + build before each commit. PROGRESS.md (5 lines + "Resume here") after each commit.
- UAT only (4315); disable test logins afterwards.

## When done
Report in 12 lines max: why the Split screen still planned in value; where 278,084.86 came from and whether it now equals Shaddad's number for Muhaned; why Forecast 2027 still showed the old run; commits; test results; decisions added; and the Admin steps for live (Stop STAP → Start STAP, check the build number, Recalculate prognosis, then log in as Shaddad and Muhaned to check).
