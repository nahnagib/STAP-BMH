# Test plan — STAP 2027 planning cycle / خطة الاختبار

Environment: **test instance http://127.0.0.1:4315** (database `stap_uat`, a copy of the main data). Never use the main instance (4310). Accounts and the shared test password: `TEST_ACCOUNTS.md` (the password is given to you separately; it is not written anywhere). Start/stop: see "Test instance" below. Order: spec §29 steps 1–30, then negative checks (N-) and history spot checks (H-). Tick results in `TEST_PLAN.xlsx` (same IDs).

## Test instance

| | Command (in `stap-local`) |
|---|---|
| Fresh copy of the main data (backs up an existing copy first) | `npm run uat:copy -- --replace` |
| Start / stop / status | `npm run uat:start` · `npm run uat:stop` · `npm run uat:status` |
| Create / refresh test accounts | `npm run test-accounts:create` |
| Disable all test accounts (before go-live) | `npm run test-accounts:disable` |

## English

| ID | §29 | Role | Account | Steps | Expected result | Pass/Fail | Notes |
|---|---|---|---|---|---|---|---|
| T-01 | 1 | Admin | test.admin@stap.test | Sign in. Planning cycle → Cycle setup. Read every configuration field and its "Suggested" label. | Cutoff 11 Dec 2026, lookback 90, probation 3, policy "Date-based full months", weights 0.75/1.00/1.25, tolerance 0.01, LYD, reference years 2024, 2025, justification 15, growth 10 — each marked "Suggested"; header chip "Matches the suggestion". Effective cutoff 1 Nov 2026 · Provisional. | | |
| T-02 | 1 | Admin | test.admin@stap.test | Change lookback to 60 and Save. Then "Reset to suggested" and "Accept suggested configuration". Open Audit trail. | After the change the chip shows 1 field differs; after reset+accept it matches again. Audit trail: two CONFIG_CHANGED records; the first lists lookbackDays as changed, the second lists it as accepted. | | |
| T-03 | 2 | Admin | test.admin@stap.test | Company/channel matrix: set growth % to 10 and click "Reset to suggested". Check one cell: Value = Closed 2026 × 1.10, ASP = Closed ASP. Then "Clear", then "Reset to suggested" again. | Every cell shows "Suggested", its Closed 2026 and ASP; volume = value ÷ ASP after save; "Clear" empties the inputs (nothing saved); "Unsaved changes" chip while not saved. | | |
| T-04 | 2–3 | Admin | test.admin@stap.test | Change one cell (e.g. Tika B2C +100,000), Save → Confirm. Read the totals. | Company, channel and group totals are the sums of the cells; chip "Reconciled". Audit: REFERENCE_TARGETS_CHANGED with that cell accepted=false and the others accepted=true. | | |
| T-05 | 3 | Admin | test.admin@stap.test | Type an independent Group total that differs from the cells and Save. | Matrix "Not reconciled", the difference shown; readiness check MATRIX_RECONCILIATION fails and Launch is disabled. Remove the independent total to continue. | | |
| T-06 | 4 | Admin | test.admin@stap.test | Cycle setup → Launch readiness. Accept provisional data with a reason. Launch. | Before: HISTORICAL_DATA blocked (data through 1 Nov 2026). After accepting, all checks green; Launch moves the stepper to Workforce planning. | | |
| T-07 | 5 | B2B Director | test@stap.ly | Workforce planning. Edit Hussian Makey: grade Mid → Senior, Save. | Grade shows Senior; strength score 1.2500; Audit trail: WORKFORCE_MEMBER_CHANGED by the Director. | | |
| T-08 | 5 | B2B Director | test@stap.ly | Edit any person with an "inferred" start: set the real employment date. | Chip "inferred" disappears; category (A/B) recalculates from the new date. | | |
| T-09 | 5 | B2C Director | mohamed@stap.ly | Remove Hussain.elkhateb (has left) with reason "Left". Then Restore him, then remove him again. | Removed: he leaves the table and appears under "Removed from the cycle" with date and reason; restore puts him back; audit shows REMOVED / RESTORED. History is not deleted. | | |
| T-10 | 5 | B2C Director | mohamed@stap.ly | Try to remove Samar Elarebi (Team Leader). | Refused: "Remove the Team Leader assignment first." | | |
| T-11 | 5 | B2C Director | mohamed@stap.ly | "Add an existing employee": choose someone not in the cycle, place them in a B2C team. | Added once; the employee no longer appears in the list of candidates; adding again is refused. | | |
| T-12 | 6 | B2C Director | mohamed@stap.ly | Add a planned hire: "Showroom seller", Senior, joining 15 Mar 2027, in Samar's team. | Listed under Planned recruitment, category C, target start 1 Jul 2027, effective months 6, strength 0.6250. | | |
| T-13 | 5–6 | Admin | test.admin@stap.test | As Admin, open Workforce planning: edit a B2B person, move one B2C person to the B2B channel (Edit → Channel + Reports to), then move them back. | The Admin can edit both channels; the channel move works for the Admin only (a Director sees no Channel field). All audited with role Admin. | | |
| T-14 | 7 | B2C Director | mohamed@stap.ly | Teams list: set a Team Leader for a B2C team that has none (an existing member of that team). Then set it back to "None". | TL shown on the team; only members of the team are offered; the person is still counted once (no new employee). | | |
| T-15 | 5–8 | DC + DB | DC + DB | Each Director: "Complete workforce planning" → Confirm. | After the second Director: stepper → Target allocation; forecasts fixed; Closed 2026 is shown in the planning table (flag Provisional). | | |
| T-16 | 8–9 | B2B Director | test@stap.ly | Target allocation → open a person row → "View calculation" for one Category A and one Category C person. | Shows category, method, lookback window (4 Aug – 1 Nov 2026, grain DAILY), daily average, Dec index, remaining 60 days, Closed 2026, CAGR or new-hire share, warnings. | | |
| T-17 | 10 | B2B Director | test@stap.ly | Allocate Majaal B2B to Muhaned below the assigned target. Save. | Balance Bar "Under-allocated", remaining > 0, completion < 100 %; submission blocked. | | |
| T-18 | 10 | B2B Director | test@stap.ly | Raise the allocation above the assigned target. Save. | Balance Bar "Over-allocated", remaining negative, shown in red. | | |
| T-19 | 10 | B2B Director | test@stap.ly | Make it exactly equal (or use "Proportional to forecasts" → Confirm). Save. | Balance Bar "Fully allocated", remaining 0.00, completion 100 %; planned ASP shown (weighted). | | |
| T-20 | 11 | Sales Manager (Majaal B2B) | muhaned@stap.ly | Allocate Majaal B2B to your teams and to your own personal row; then to the people of each team (no TL in B2B teams). | Every team and person row fully allocated; variance vs forecast above 15 % asks for a justification. | | |
| T-21 | 12 | Team Leader | samar.elarebi@stap.test | Allocate the team MJ-BEN-BC-01 target to its members (incl. your own personal target and the planned hire). | Fully allocated; members only, no other team visible. | | |
| T-22 | 13 | B2C Director | mohamed@stap.ly | TL-less team (e.g. TK-TRI-BC-01, Abdurrahman's team): allocate its target directly to its members. | The Director (owner above) allocates it; the team is approved together with the Director's submission (D-43, "AUTO_APPROVE" in the timeline). | | |
| T-23 | 14 | all owners | all owners | Every scope owner: Target allocation shows every cell Fully allocated. | Scope status "Ready to submit" in Reviews & approvals. | | |
| T-24 | 15 | TL, MJ, TE, TW | TL, MJ, TE, TW | Reviews & approvals → Submit → Confirm. | Status Submitted; the scope is locked for the owner; the next approver sees it under "Waiting for me". | | |
| T-25 | 16 | B2C Director | mohamed@stap.ly | Samar’s team scope waits for you (Reviews & approvals → Waiting for me): Approve → Confirm. (B2B: each Sales Manager’s scope waits for the B2B Director.) | The team scope is Approved; only the next authority above a scope can approve it. | | |
| T-26 | 17 | DB + DC | DB + DC | Directors approve their managers / teams (Approve → Confirm), then submit their own channel. | Channel scopes Submitted; stepper reaches Admin review once both are in. | | |
| T-27 | 18 | Admin | test.admin@stap.test | Reviews & approvals → technical gate: read every check, "Pass the Admin gate" → Confirm. | All checks green (channel plans, approvals, reconciliation per cell, workforce, integrity); stepper → Pending CCO. | | |
| T-28 | 19 | CCO | bilal@stap.ly | Approve (dialog) → Confirm. | Stepper → Pending CFO; CCO approval in the executive bar and the timeline. | | |
| T-29 | 20 | CFO | test.cfo@stap.test | Return ONE scope (e.g. Marwan's Tika B2B East) with the comment "Reduce by 2 %" → Confirm. | Plan version 2 created; that scope Returned for revision; approvals above it Invalidated; sibling approvals kept; revision request listed with the comment. | | |
| T-30 | 21 | Sales Manager (Tika B2B East) | mar@stap.ly | Revise the allocation (−2 %), keep it fully allocated, Submit → Confirm. | Scope Submitted again; revision request Resolved after re-approval. | | |
| T-31 | 22–23 | DB, A | DB, A | DB re-approves; DB resubmits B2B; Admin passes the gate again. | Only the invalidated approvals are redone; B2C approvals untouched. | | |
| T-32 | 24–25 | CCO, CFO | CCO, CFO | CCO approves the revision; CFO approves. | Stepper → Pending CEO. | | |
| T-33 | 26–29 | CEO | test.ceo@stap.test | Approve (final) → Confirm. | Stepper → Finalised; plan locked; Monthly targets generated. | | |
| T-34 | 27–28 | Admin | test.admin@stap.test | Monthly targets: level Employee, then Team, Director, Company, Group; Export Excel. | For every row the 12 months add up exactly to the annual target (to the cent); group total = sum of the reference targets; export opens in Excel. | | |
| T-35 | 29 | B2B Director | test@stap.ly | After finalisation try to change any allocation or workforce entry. | Refused (locked); no button offers it. | | |
| T-36 | — | Salesperson (TL team) | balqeis.khaled@stap.test | Sign in as Balqeis Khaled. Open My targets. | Only her own 2027 monthly targets (and history); no other person, team or forecast (D-37 off). | | |
| T-37 | — | Salesperson (TL-less team) | abdurrahman.laayrij@stap.test | Sign in as Abdurrahman Laayrij (TL-less team). Open My targets. | His own targets only. | | |
| T-38 | 30 | Admin | test.admin@stap.test | Audit trail: filter by action, user, date; open a record. | Every step above is there in order with user, role, scope, plan version, before/after JSON and correlation id; nothing can be edited. | | |
| T-39 | — | any | any | Switch the language (العربية / English) on every tab used above. | Arabic is right-to-left, every label translated, numbers/dates in the right format, numbers and dates inside inputs left-to-right; no layout breaks. | | |
| N-01 | — | B2B Director | test@stap.ly | Negative: as B2B Director open the B2C workforce/allocation (e.g. via a B2C node link) or try to edit a B2C person. | Not visible; any direct call is refused (403). | | |
| N-02 | — | Sales Manager (Majaal B2B) | muhaned@stap.ly | Negative: try to approve your own submitted scope. | No approve button for it; a direct call is refused (D-12). | | |
| N-03 | — | Sales Manager (Tika B2B East) | mar@stap.ly | Negative: after your scope is approved, try to edit its allocation. | Inputs locked; save refused (approved / locked). | | |
| N-04 | — | Salesperson (B2B) | abdelraheam.benkhayal@stap.test | Negative: as a Salesperson open another person's targets or the Workforce tab. | Only "My targets" is available; other data refused. | | |
| N-05 | — | CCO, CFO | CCO, CFO | Negative: CFO tries to approve before the CCO; CEO before the CFO. | Refused: executives approve strictly CCO → CFO → CEO. | | |
| H-01 | 8 | B2C Director | mohamed@stap.ly | History spot check: Target allocation → Samar Elarebi's row → Actual 2024. | 7,703,983.50 (Summary sheet value 2024). | | |
| H-02 | 8 | B2B Director | test@stap.ly | History spot check: Marwan Alabbar's row: Actual 2024 + Actual 2025 + Actual 2026 YTD. | 10,293,452.26 + 21,839,673.00 + 31,229,122.60 = 63,362,247.86 (Summary total value). | | |
| H-03 | 8 | B2B Director | test@stap.ly | History spot check: Muhaned Eljahawi Actual 2025; Abdelraheam Benkhayal Actual 2026 YTD. | 11,125,259.48; 15,137,021.37. | | |
| H-04 | 8 | B2C Director | mohamed@stap.ly | Abd Nasser Khair: View calculation → Closed 2026 ASP. | Closed ASP leaves out the 3 days that have a value but no volume (16,450 LYD in May/June 2026); his volume is not 0 and his ASP is not inflated. | | |

## العربية

<div dir="rtl">

| الرقم | §29 | الدور | الحساب | الخطوات | النتيجة المتوقعة | نجح/فشل | ملاحظات |
|---|---|---|---|---|---|---|---|
| T-01 | 1 | المسؤول | test.admin@stap.test | سجّل الدخول. دورة التخطيط ← إعداد الدورة. اقرأ كل حقل في الإعداد ووسم "مقترح". | قطع البيانات 11 ديسمبر 2026، فترة المراجعة 90، التجربة 3، سياسة "أشهر كاملة حسب التاريخ"، الأوزان 0.75/1.00/1.25، التسامح 0.01، LYD، سنوات المرجع 2024، 2025، التبرير 15، النمو 10 — كلها "مقترح"؛ تاريخ القطع الفعلي 1 نوفمبر 2026 · مؤقت. | | |
| T-02 | 1 | المسؤول | test.admin@stap.test | غيّر فترة المراجعة إلى 60 واحفظ. ثم "إعادة إلى المقترح" و"اعتماد الإعداد المقترح". افتح سجل التدقيق. | بعد التغيير يظهر أن حقلاً واحداً يختلف؛ بعد الإعادة والاعتماد يتطابق. سجل التدقيق: سجلان CONFIG_CHANGED؛ الأول يذكر lookbackDays كمتغير والثاني كمعتمد. | | |
| T-03 | 2 | المسؤول | test.admin@stap.test | مصفوفة الشركة/القناة: اجعل النمو 10 واضغط "إعادة إلى المقترح". تحقق من خلية: القيمة = مبيعات 2026 المقفلة × 1.10، متوسط السعر = متوسط 2026. ثم "مسح" ثم "إعادة إلى المقترح". | كل خلية "مقترح" مع مبيعاتها المقفلة ومتوسط سعرها؛ الكمية = القيمة ÷ السعر بعد الحفظ؛ "مسح" يفرغ الحقول دون حفظ؛ وسم "تغييرات غير محفوظة". | | |
| T-04 | 2–3 | المسؤول | test.admin@stap.test | غيّر خلية واحدة (مثلاً تيكا B2C +100,000)، احفظ ← تأكيد. اقرأ الإجماليات. | إجماليات الشركات والقنوات والمجموعة = مجموع الخلايا؛ وسم "متوازن". التدقيق: تلك الخلية غير مقبولة كمقترح والبقية مقبولة. | | |
| T-05 | 3 | المسؤول | test.admin@stap.test | أدخل إجمالي مجموعة مستقل يختلف عن الخلايا واحفظ. | "غير متوازن" مع الفرق؛ فحص المصفوفة يفشل وزر الإطلاق معطّل. احذف الإجمالي المستقل للمتابعة. | | |
| T-06 | 4 | المسؤول | test.admin@stap.test | إعداد الدورة ← جاهزية الإطلاق. اقبل البيانات المؤقتة مع سبب. أطلق. | قبل القبول: فحص البيانات التاريخية محجوب (حتى 1 نوفمبر 2026). بعده كل الفحوص خضراء؛ الإطلاق ينقل المؤشر إلى تخطيط القوى العاملة. | | |
| T-07 | 5 | مدير قناة B2B | test@stap.ly | تخطيط القوى العاملة. عدّل Hussian Makey: الدرجة متوسط ← أول، احفظ. | الدرجة أول؛ مؤشر القوة 1.2500؛ التدقيق: WORKFORCE_MEMBER_CHANGED من المدير. | | |
| T-08 | 5 | مدير قناة B2B | test@stap.ly | عدّل شخصاً بتاريخ "مستنتج": أدخل تاريخ التعيين الفعلي. | يختفي وسم "مستنتج"؛ تُحسب الفئة (A/B) من التاريخ الجديد. | | |
| T-09 | 5 | مدير قناة B2C | mohamed@stap.ly | أزل Hussain.elkhateb (ترك العمل) بسبب "ترك". ثم استعده ثم أزله مجدداً. | يختفي من الجدول ويظهر في "المُزالون" مع التاريخ والسبب؛ الاستعادة تعيده؛ التدقيق يظهر الإزالة والاستعادة. السجل لا يُحذف. | | |
| T-10 | 5 | مدير قناة B2C | mohamed@stap.ly | حاول إزالة Samar Elarebi (قائدة فريق). | مرفوض: يجب إلغاء تعيين قائد الفريق أولاً. | | |
| T-11 | 5 | مدير قناة B2C | mohamed@stap.ly | "إضافة موظف حالي": اختر شخصاً غير موجود في الدورة وضعه في فريق B2C. | يُضاف مرة واحدة؛ يختفي من قائمة المرشحين؛ الإضافة مرة ثانية مرفوضة. | | |
| T-12 | 6 | مدير قناة B2C | mohamed@stap.ly | أضف تعييناً مخططاً: "بائع معرض"، أول، الانضمام 15 مارس 2027، في فريق سمر. | يظهر في التوظيف المخطط، فئة C، بداية الهدف 1 يوليو 2027، 6 أشهر فعلية، مؤشر القوة 0.6250. | | |
| T-13 | 5–6 | المسؤول | test.admin@stap.test | بصفة المسؤول افتح تخطيط القوى العاملة: عدّل شخصاً في B2B وانقل شخصاً من B2C إلى B2B (تعديل ← القناة + يتبع لـ) ثم أعده. | المسؤول يعدّل القناتين؛ النقل بين القنوات للمسؤول فقط (لا يرى المدير حقل القناة). كل ذلك موثّق بدور المسؤول. | | |
| T-14 | 7 | مدير قناة B2C | mohamed@stap.ly | قائمة الفرق: عيّن قائداً لفريق B2C بلا قائد (عضو حالي فيه). ثم أعده إلى "لا أحد". | يظهر القائد على الفريق؛ يُعرض أعضاء الفريق فقط؛ الشخص يُحسب مرة واحدة. | | |
| T-15 | 5–8 | DC + DB | DC + DB | كل مدير: "إكمال تخطيط القوى العاملة" ← تأكيد. | بعد المدير الثاني: المؤشر ← توزيع الأهداف؛ التوقعات مثبتة؛ مبيعات 2026 المقفلة ظاهرة (مؤقت). | | |
| T-16 | 8–9 | مدير قناة B2B | test@stap.ly | توزيع الأهداف ← "عرض الحساب" لشخص من الفئة A وآخر من C. | يظهر الفئة والطريقة وفترة المراجعة (4 أغسطس – 1 نوفمبر 2026، يومي) والمتوسط اليومي ومؤشر ديسمبر و60 يوماً متبقياً ومبيعات 2026 المقفلة والنمو أو حصة التعيين الجديد والتحذيرات. | | |
| T-17 | 10 | مدير قناة B2B | test@stap.ly | وزّع مجال B2B على مهند بأقل من الهدف المسند. احفظ. | شريط التوازن "توزيع ناقص"، المتبقي > 0، الاكتمال < 100%؛ الإرسال محجوب. | | |
| T-18 | 10 | مدير قناة B2B | test@stap.ly | ارفع التوزيع فوق الهدف المسند. احفظ. | شريط التوازن "توزيع زائد"، المتبقي سالب بالأحمر. | | |
| T-19 | 10 | مدير قناة B2B | test@stap.ly | اجعله مساوياً تماماً (أو "تناسبي مع التوقعات" ← تأكيد). احفظ. | "توزيع كامل"، المتبقي 0.00، الاكتمال 100%؛ متوسط السعر المخطط موزون. | | |
| T-20 | 11 | مدير مبيعات (مجال B2B) | muhaned@stap.ly | وزّع مجال B2B على فرقك وعلى صفك الشخصي؛ ثم على أفراد كل فريق. | كل صف موزع بالكامل؛ الفرق عن التوقع فوق 15% يطلب تبريراً. | | |
| T-21 | 12 | قائد فريق | samar.elarebi@stap.test | وزّعي هدف فريق MJ-BEN-BC-01 على أعضائه (بما فيهم هدفك الشخصي والتعيين المخطط). | موزع بالكامل؛ أعضاء الفريق فقط ولا يظهر فريق آخر. | | |
| T-22 | 13 | مدير قناة B2C | mohamed@stap.ly | فريق بلا قائد (مثل TK-TRI-BC-01): وزّع هدفه مباشرة على أعضائه. | المدير يوزعه؛ يُعتمد الفريق مع إرسال المدير (D-43 "اعتماد تلقائي" في السجل). | | |
| T-23 | 14 | all owners | all owners | كل صاحب نطاق: كل الخلايا "توزيع كامل". | الحالة "جاهز للإرسال". | | |
| T-24 | 15 | TL, MJ, TE, TW | TL, MJ, TE, TW | المراجعات والاعتمادات ← إرسال ← تأكيد. | الحالة "مُرسل"؛ مقفل لصاحبه؛ يظهر عند المعتمد التالي في "بانتظاري". | | |
| T-25 | 16 | مدير قناة B2C | mohamed@stap.ly | نطاق فريق سمر بانتظارك (المراجعات ← بانتظاري): اعتماد ← تأكيد. | يُعتمد نطاق الفريق؛ يعتمد كل نطاق السلطة التي فوقه مباشرة فقط. | | |
| T-26 | 17 | DB + DC | DB + DC | المديرون يعتمدون (اعتماد ← تأكيد) ثم يرسلون قناتهم. | نطاق القناة مُرسل؛ المؤشر يصل إلى مراجعة المسؤول. | | |
| T-27 | 18 | المسؤول | test.admin@stap.test | المراجعات ← البوابة الفنية: اقرأ كل فحص، "اجتياز البوابة" ← تأكيد. | كل الفحوص خضراء؛ المؤشر ← بانتظار الرئيس التجاري. | | |
| T-28 | 19 | الرئيس التجاري | bilal@stap.ly | اعتماد ← تأكيد. | المؤشر ← بانتظار المدير المالي. | | |
| T-29 | 20 | المدير المالي | test.cfo@stap.test | أعد نطاقاً واحداً (مثل نطاق مروان تيكا B2B شرق) بتعليق "خفّض 2%" ← تأكيد. | إصدار خطة 2؛ النطاق "أُعيد للمراجعة"؛ الاعتمادات فوقه ملغاة؛ اعتمادات النطاقات الشقيقة باقية؛ طلب المراجعة مع التعليق. | | |
| T-30 | 21 | مدير مبيعات (تيكا B2B شرق) | mar@stap.ly | عدّل التوزيع (−2%) وأبقه كاملاً، أرسل ← تأكيد. | النطاق مُرسل مجدداً؛ طلب المراجعة "تمت المعالجة" بعد إعادة الاعتماد. | | |
| T-31 | 22–23 | DB, A | DB, A | المدير يعيد الاعتماد والإرسال؛ المسؤول يجتاز البوابة مجدداً. | تُعاد الاعتمادات الملغاة فقط؛ اعتمادات B2C دون تغيير. | | |
| T-32 | 24–25 | CCO, CFO | CCO, CFO | الرئيس التجاري يعتمد المراجعة؛ المدير المالي يعتمد. | المؤشر ← بانتظار الرئيس التنفيذي. | | |
| T-33 | 26–29 | الرئيس التنفيذي | test.ceo@stap.test | اعتماد نهائي ← تأكيد. | المؤشر ← نهائي؛ الخطة مقفلة؛ الأهداف الشهرية مولدة. | | |
| T-34 | 27–28 | المسؤول | test.admin@stap.test | الأهداف الشهرية: مستوى الموظف ثم الفريق والمدير والشركة والمجموعة؛ تصدير Excel. | لكل صف مجموع الأشهر الـ12 = الهدف السنوي تماماً؛ إجمالي المجموعة = مجموع الأهداف المرجعية؛ الملف يفتح في Excel. | | |
| T-35 | 29 | مدير قناة B2B | test@stap.ly | بعد الاعتماد النهائي حاول تغيير أي توزيع أو قوى عاملة. | مرفوض (مقفل). | | |
| T-36 | — | مندوب مبيعات (فريق بقائد) | balqeis.khaled@stap.test | سجّلي الدخول كـ Balqeis Khaled. افتحي أهدافي. | أهدافها الشهرية فقط مع سجلها؛ لا أحد غيرها ولا التوقع. | | |
| T-37 | — | مندوب مبيعات (فريق بلا قائد) | abdurrahman.laayrij@stap.test | سجّل الدخول كـ Abdurrahman Laayrij. افتح أهدافي. | أهدافه فقط. | | |
| T-38 | 30 | المسؤول | test.admin@stap.test | سجل التدقيق: صفِّ حسب الإجراء والمستخدم والتاريخ؛ افتح سجلاً. | كل خطوة موجودة بالترتيب مع المستخدم والدور والنطاق والإصدار وما قبل/بعد؛ لا يمكن التعديل. | | |
| T-39 | — | any | any | بدّل اللغة في كل تبويب. | العربية من اليمين لليسار، كل التسميات مترجمة، الأرقام والتواريخ بالتنسيق الصحيح؛ لا تكسّر في التخطيط. | | |
| N-01 | — | مدير قناة B2B | test@stap.ly | سلبي: بصفة مدير B2B حاول فتح أو تعديل بيانات B2C. | غير ظاهر؛ أي طلب مباشر مرفوض (403). | | |
| N-02 | — | مدير مبيعات (مجال B2B) | muhaned@stap.ly | سلبي: حاول اعتماد نطاقك المُرسل بنفسك. | لا زر اعتماد؛ الطلب المباشر مرفوض (D-12). | | |
| N-03 | — | مدير مبيعات (تيكا B2B شرق) | mar@stap.ly | سلبي: بعد اعتماد نطاقك حاول تعديل توزيعه. | الحقول مقفلة؛ الحفظ مرفوض. | | |
| N-04 | — | مندوب مبيعات (B2B) | abdelraheam.benkhayal@stap.test | سلبي: بصفة مندوب افتح أهداف شخص آخر أو تبويب القوى العاملة. | "أهدافي" فقط؛ أي بيانات أخرى مرفوضة. | | |
| N-05 | — | CCO, CFO | CCO, CFO | سلبي: المدير المالي يحاول الاعتماد قبل الرئيس التجاري. | مرفوض: الترتيب الإلزامي CCO ← CFO ← CEO. | | |
| H-01 | 8 | مدير قناة B2C | mohamed@stap.ly | فحص السجل: صف Samar Elarebi ← فعلي 2024. | 7,703,983.50. | | |
| H-02 | 8 | مدير قناة B2B | test@stap.ly | فحص السجل: صف Marwan Alabbar: فعلي 2024 + 2025 + 2026 حتى تاريخه. | = 63,362,247.86. | | |
| H-03 | 8 | مدير قناة B2B | test@stap.ly | فحص السجل: مهند الجحاوي فعلي 2025؛ عبد الرحيم بن خيال 2026 حتى تاريخه. | 11,125,259.48؛ 15,137,021.37. | | |
| H-04 | 8 | مدير قناة B2C | mohamed@stap.ly | عبد الناصر خير: عرض الحساب ← متوسط سعر 2026. | المتوسط لا يشمل الأيام الثلاثة بلا كمية؛ الكمية ليست صفراً. | | |

</div>
