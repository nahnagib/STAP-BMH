// The 2027 cycle test plan (test readiness, task 7): one list of test cases in English and Arabic, written as
// docs/implementation/TEST_PLAN.md and docs/implementation/TEST_PLAN.xlsx (testers tick Pass / Fail / Notes).
//   npm run test-plan
// Order = the workflow of spec §29 (steps 1–30), then the cross-cutting checks. Accounts: TEST_ACCOUNTS.md.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
const out=path.resolve(import.meta.dirname,'..','docs','implementation');
const ACC={A:'test.admin@stap.test',DB:'test@stap.ly',DC:'mohamed@stap.ly',MJ:'muhaned@stap.ly',TE:'mar@stap.ly',TW:'ibra@stap.ly',TL:'samar.elarebi@stap.test',
 CCO:'bilal@stap.ly',CFO:'test.cfo@stap.test',CEO:'test.ceo@stap.test',S1:'abdelraheam.benkhayal@stap.test',S2:'balqeis.khaled@stap.test',S3:'abdurrahman.laayrij@stap.test'};
const ROLE={A:['Admin','المسؤول'],DB:['B2B Director','مدير قناة B2B'],DC:['B2C Director','مدير قناة B2C'],MJ:['Sales Manager (Majaal B2B)','مدير مبيعات (مجال B2B)'],TE:['Sales Manager (Tika B2B East)','مدير مبيعات (تيكا B2B شرق)'],
 TW:['Sales Manager (Tika B2B Central/West)','مدير مبيعات (تيكا B2B وسط/غرب)'],TL:['Team Leader','قائد فريق'],CCO:['CCO','الرئيس التجاري'],CFO:['CFO','المدير المالي'],CEO:['CEO','الرئيس التنفيذي'],
 S1:['Salesperson (B2B)','مندوب مبيعات (B2B)'],S2:['Salesperson (TL team)','مندوب مبيعات (فريق بقائد)'],S3:['Salesperson (TL-less team)','مندوب مبيعات (فريق بلا قائد)']};
// [id, §29 step, account key, steps EN, expected EN, steps AR, expected AR]
const C=[
 ['T-01','1','A','Sign in. Planning cycle → Cycle setup. Read every configuration field and its "Suggested" label.','Cutoff 11 Dec 2026, lookback 90, probation 3, policy "Date-based full months", weights 0.75/1.00/1.25, tolerance 0.01, LYD, reference years 2024, 2025, justification 15, growth 10 — each marked "Suggested"; header chip "Matches the suggestion". Effective cutoff 1 Nov 2026 · Provisional.',
  'سجّل الدخول. دورة التخطيط ← إعداد الدورة. اقرأ كل حقل في الإعداد ووسم "مقترح".','قطع البيانات 11 ديسمبر 2026، فترة المراجعة 90، التجربة 3، سياسة "أشهر كاملة حسب التاريخ"، الأوزان 0.75/1.00/1.25، التسامح 0.01، LYD، سنوات المرجع 2024، 2025، التبرير 15، النمو 10 — كلها "مقترح"؛ تاريخ القطع الفعلي 1 نوفمبر 2026 · مؤقت.'],
 ['T-02','1','A','Change lookback to 60 and Save. Then "Reset to suggested" and "Accept suggested configuration". Open Audit trail.','After the change the chip shows 1 field differs; after reset+accept it matches again. Audit trail: two CONFIG_CHANGED records; the first lists lookbackDays as changed, the second lists it as accepted.',
  'غيّر فترة المراجعة إلى 60 واحفظ. ثم "إعادة إلى المقترح" و"اعتماد الإعداد المقترح". افتح سجل التدقيق.','بعد التغيير يظهر أن حقلاً واحداً يختلف؛ بعد الإعادة والاعتماد يتطابق. سجل التدقيق: سجلان CONFIG_CHANGED؛ الأول يذكر lookbackDays كمتغير والثاني كمعتمد.'],
 ['T-03','2','A','Company/channel matrix: set growth % to 10 and click "Reset to suggested". Check one cell: Value = Closed 2026 × 1.10, ASP = Closed ASP. Then "Clear", then "Reset to suggested" again.','Every cell shows "Suggested", its Closed 2026 and ASP; volume = value ÷ ASP after save; "Clear" empties the inputs (nothing saved); "Unsaved changes" chip while not saved.',
  'مصفوفة الشركة/القناة: اجعل النمو 10 واضغط "إعادة إلى المقترح". تحقق من خلية: القيمة = مبيعات 2026 المقفلة × 1.10، متوسط السعر = متوسط 2026. ثم "مسح" ثم "إعادة إلى المقترح".','كل خلية "مقترح" مع مبيعاتها المقفلة ومتوسط سعرها؛ الكمية = القيمة ÷ السعر بعد الحفظ؛ "مسح" يفرغ الحقول دون حفظ؛ وسم "تغييرات غير محفوظة".'],
 ['T-04','2–3','A','Change one cell (e.g. Tika B2C +100,000), Save → Confirm. Read the totals.','Company, channel and group totals are the sums of the cells; chip "Reconciled". Audit: REFERENCE_TARGETS_CHANGED with that cell accepted=false and the others accepted=true.',
  'غيّر خلية واحدة (مثلاً تيكا B2C +100,000)، احفظ ← تأكيد. اقرأ الإجماليات.','إجماليات الشركات والقنوات والمجموعة = مجموع الخلايا؛ وسم "متوازن". التدقيق: تلك الخلية غير مقبولة كمقترح والبقية مقبولة.'],
 ['T-05','3','A','Type an independent Group total that differs from the cells and Save.','Matrix "Not reconciled", the difference shown; readiness check MATRIX_RECONCILIATION fails and Launch is disabled. Remove the independent total to continue.',
  'أدخل إجمالي مجموعة مستقل يختلف عن الخلايا واحفظ.','"غير متوازن" مع الفرق؛ فحص المصفوفة يفشل وزر الإطلاق معطّل. احذف الإجمالي المستقل للمتابعة.'],
 ['T-06','4','A','Cycle setup → Launch readiness. Accept provisional data with a reason. Launch.','Before: HISTORICAL_DATA blocked (data through 1 Nov 2026). After accepting, all checks green; Launch moves the stepper to Workforce planning.',
  'إعداد الدورة ← جاهزية الإطلاق. اقبل البيانات المؤقتة مع سبب. أطلق.','قبل القبول: فحص البيانات التاريخية محجوب (حتى 1 نوفمبر 2026). بعده كل الفحوص خضراء؛ الإطلاق ينقل المؤشر إلى تخطيط القوى العاملة.'],
 ['T-07','5','DB','Workforce planning. Edit Hussian Makey: grade Mid → Senior, Save.','Grade shows Senior; strength score 1.2500; Audit trail: WORKFORCE_MEMBER_CHANGED by the Director.',
  'تخطيط القوى العاملة. عدّل Hussian Makey: الدرجة متوسط ← أول، احفظ.','الدرجة أول؛ مؤشر القوة 1.2500؛ التدقيق: WORKFORCE_MEMBER_CHANGED من المدير.'],
 ['T-08','5','DB','Edit any person with an "inferred" start: set the real employment date.','Chip "inferred" disappears; category (A/B) recalculates from the new date.',
  'عدّل شخصاً بتاريخ "مستنتج": أدخل تاريخ التعيين الفعلي.','يختفي وسم "مستنتج"؛ تُحسب الفئة (A/B) من التاريخ الجديد.'],
 ['T-09','5','DC','Remove Hussain.elkhateb (has left) with reason "Left". Then Restore him, then remove him again.','Removed: he leaves the table and appears under "Removed from the cycle" with date and reason; restore puts him back; audit shows REMOVED / RESTORED. History is not deleted.',
  'أزل Hussain.elkhateb (ترك العمل) بسبب "ترك". ثم استعده ثم أزله مجدداً.','يختفي من الجدول ويظهر في "المُزالون" مع التاريخ والسبب؛ الاستعادة تعيده؛ التدقيق يظهر الإزالة والاستعادة. السجل لا يُحذف.'],
 ['T-10','5','DC','Try to remove Samar Elarebi (Team Leader).','Refused: "Remove the Team Leader assignment first."','حاول إزالة Samar Elarebi (قائدة فريق).','مرفوض: يجب إلغاء تعيين قائد الفريق أولاً.'],
 ['T-11','5','DC','"Add an existing employee": choose someone not in the cycle, place them in a B2C team.','Added once; the employee no longer appears in the list of candidates; adding again is refused.',
  '"إضافة موظف حالي": اختر شخصاً غير موجود في الدورة وضعه في فريق B2C.','يُضاف مرة واحدة؛ يختفي من قائمة المرشحين؛ الإضافة مرة ثانية مرفوضة.'],
 ['T-12','6','DC','Add a planned hire: "Showroom seller", Senior, joining 15 Mar 2027, in Samar\'s team.','Listed under Planned recruitment, category C, target start 1 Jul 2027, effective months 6, strength 0.6250.',
  'أضف تعييناً مخططاً: "بائع معرض"، أول، الانضمام 15 مارس 2027، في فريق سمر.','يظهر في التوظيف المخطط، فئة C، بداية الهدف 1 يوليو 2027، 6 أشهر فعلية، مؤشر القوة 0.6250.'],
 ['T-13','5–6','A','As Admin, open Workforce planning: edit a B2B person, move one B2C person to the B2B channel (Edit → Channel + Reports to), then move them back.','The Admin can edit both channels; the channel move works for the Admin only (a Director sees no Channel field). All audited with role Admin.',
  'بصفة المسؤول افتح تخطيط القوى العاملة: عدّل شخصاً في B2B وانقل شخصاً من B2C إلى B2B (تعديل ← القناة + يتبع لـ) ثم أعده.','المسؤول يعدّل القناتين؛ النقل بين القنوات للمسؤول فقط (لا يرى المدير حقل القناة). كل ذلك موثّق بدور المسؤول.'],
 ['T-14','7','DC','Teams list: set a Team Leader for a B2C team that has none (an existing member of that team). Then set it back to "None".','TL shown on the team; only members of the team are offered; the person is still counted once (no new employee).',
  'قائمة الفرق: عيّن قائداً لفريق B2C بلا قائد (عضو حالي فيه). ثم أعده إلى "لا أحد".','يظهر القائد على الفريق؛ يُعرض أعضاء الفريق فقط؛ الشخص يُحسب مرة واحدة.'],
 ['T-15','5–8','DC + DB','Each Director: "Complete workforce planning" → Confirm.','After the second Director: stepper → Target allocation; forecasts fixed; Closed 2026 is shown in the planning table (flag Provisional).',
  'كل مدير: "إكمال تخطيط القوى العاملة" ← تأكيد.','بعد المدير الثاني: المؤشر ← توزيع الأهداف؛ التوقعات مثبتة؛ مبيعات 2026 المقفلة ظاهرة (مؤقت).'],
 ['T-16','8–9','DB','Target allocation → open a person row → "View calculation" for one Category A and one Category C person.','Shows category, method, lookback window (4 Aug – 1 Nov 2026, grain DAILY), daily average, Dec index, remaining 60 days, Closed 2026, CAGR or new-hire share, warnings.',
  'توزيع الأهداف ← "عرض الحساب" لشخص من الفئة A وآخر من C.','يظهر الفئة والطريقة وفترة المراجعة (4 أغسطس – 1 نوفمبر 2026، يومي) والمتوسط اليومي ومؤشر ديسمبر و60 يوماً متبقياً ومبيعات 2026 المقفلة والنمو أو حصة التعيين الجديد والتحذيرات.'],
 ['T-17','10','DB','Allocate Majaal B2B to Muhaned below the assigned target. Save.','Balance Bar "Under-allocated", remaining > 0, completion < 100 %; submission blocked.','وزّع مجال B2B على مهند بأقل من الهدف المسند. احفظ.','شريط التوازن "توزيع ناقص"، المتبقي > 0، الاكتمال < 100%؛ الإرسال محجوب.'],
 ['T-18','10','DB','Raise the allocation above the assigned target. Save.','Balance Bar "Over-allocated", remaining negative, shown in red.','ارفع التوزيع فوق الهدف المسند. احفظ.','شريط التوازن "توزيع زائد"، المتبقي سالب بالأحمر.'],
 ['T-19','10','DB','Make it exactly equal (or use "Proportional to forecasts" → Confirm). Save.','Balance Bar "Fully allocated", remaining 0.00, completion 100 %; planned ASP shown (weighted).','اجعله مساوياً تماماً (أو "تناسبي مع التوقعات" ← تأكيد). احفظ.','"توزيع كامل"، المتبقي 0.00، الاكتمال 100%؛ متوسط السعر المخطط موزون.'],
 ['T-20','11','MJ','Allocate Majaal B2B to your teams and to your own personal row; then to the people of each team (no TL in B2B teams).','Every team and person row fully allocated; variance vs forecast above 15 % asks for a justification.',
  'وزّع مجال B2B على فرقك وعلى صفك الشخصي؛ ثم على أفراد كل فريق.','كل صف موزع بالكامل؛ الفرق عن التوقع فوق 15% يطلب تبريراً.'],
 ['T-21','12','TL','Allocate the team MJ-BEN-BC-01 target to its members (incl. your own personal target and the planned hire).','Fully allocated; members only, no other team visible.','وزّعي هدف فريق MJ-BEN-BC-01 على أعضائه (بما فيهم هدفك الشخصي والتعيين المخطط).','موزع بالكامل؛ أعضاء الفريق فقط ولا يظهر فريق آخر.'],
 ['T-22','13','DC','TL-less team (e.g. TK-TRI-BC-01, Abdurrahman\'s team): allocate its target directly to its members.','The Director (owner above) allocates it; the team is approved together with the Director\'s submission (D-43, "AUTO_APPROVE" in the timeline).',
  'فريق بلا قائد (مثل TK-TRI-BC-01): وزّع هدفه مباشرة على أعضائه.','المدير يوزعه؛ يُعتمد الفريق مع إرسال المدير (D-43 "اعتماد تلقائي" في السجل).'],
 ['T-23','14','all owners','Every scope owner: Target allocation shows every cell Fully allocated.','Scope status "Ready to submit" in Reviews & approvals.','كل صاحب نطاق: كل الخلايا "توزيع كامل".','الحالة "جاهز للإرسال".'],
 ['T-24','15','TL, MJ, TE, TW','Reviews & approvals → Submit → Confirm.','Status Submitted; the scope is locked for the owner; the next approver sees it under "Waiting for me".','المراجعات والاعتمادات ← إرسال ← تأكيد.','الحالة "مُرسل"؛ مقفل لصاحبه؛ يظهر عند المعتمد التالي في "بانتظاري".'],
 ['T-25','16','DC','Samar’s team scope waits for you (Reviews & approvals → Waiting for me): Approve → Confirm. (B2B: each Sales Manager’s scope waits for the B2B Director.)','The team scope is Approved; only the next authority above a scope can approve it.','نطاق فريق سمر بانتظارك (المراجعات ← بانتظاري): اعتماد ← تأكيد.','يُعتمد نطاق الفريق؛ يعتمد كل نطاق السلطة التي فوقه مباشرة فقط.'],
 ['T-26','17','DB + DC','Directors approve their managers / teams (Approve → Confirm), then submit their own channel.','Channel scopes Submitted; stepper reaches Admin review once both are in.','المديرون يعتمدون (اعتماد ← تأكيد) ثم يرسلون قناتهم.','نطاق القناة مُرسل؛ المؤشر يصل إلى مراجعة المسؤول.'],
 ['T-27','18','A','Reviews & approvals → technical gate: read every check, "Pass the Admin gate" → Confirm.','All checks green (channel plans, approvals, reconciliation per cell, workforce, integrity); stepper → Pending CCO.','المراجعات ← البوابة الفنية: اقرأ كل فحص، "اجتياز البوابة" ← تأكيد.','كل الفحوص خضراء؛ المؤشر ← بانتظار الرئيس التجاري.'],
 ['T-28','19','CCO','Approve (dialog) → Confirm.','Stepper → Pending CFO; CCO approval in the executive bar and the timeline.','اعتماد ← تأكيد.','المؤشر ← بانتظار المدير المالي.'],
 ['T-29','20','CFO','Return ONE scope (e.g. Marwan\'s Tika B2B East) with the comment "Reduce by 2 %" → Confirm.','Plan version 2 created; that scope Returned for revision; approvals above it Invalidated; sibling approvals kept; revision request listed with the comment.',
  'أعد نطاقاً واحداً (مثل نطاق مروان تيكا B2B شرق) بتعليق "خفّض 2%" ← تأكيد.','إصدار خطة 2؛ النطاق "أُعيد للمراجعة"؛ الاعتمادات فوقه ملغاة؛ اعتمادات النطاقات الشقيقة باقية؛ طلب المراجعة مع التعليق.'],
 ['T-30','21','TE','Revise the allocation (−2 %), keep it fully allocated, Submit → Confirm.','Scope Submitted again; revision request Resolved after re-approval.','عدّل التوزيع (−2%) وأبقه كاملاً، أرسل ← تأكيد.','النطاق مُرسل مجدداً؛ طلب المراجعة "تمت المعالجة" بعد إعادة الاعتماد.'],
 ['T-31','22–23','DB, A','DB re-approves; DB resubmits B2B; Admin passes the gate again.','Only the invalidated approvals are redone; B2C approvals untouched.','المدير يعيد الاعتماد والإرسال؛ المسؤول يجتاز البوابة مجدداً.','تُعاد الاعتمادات الملغاة فقط؛ اعتمادات B2C دون تغيير.'],
 ['T-32','24–25','CCO, CFO','CCO approves the revision; CFO approves.','Stepper → Pending CEO.','الرئيس التجاري يعتمد المراجعة؛ المدير المالي يعتمد.','المؤشر ← بانتظار الرئيس التنفيذي.'],
 ['T-33','26–29','CEO','Approve (final) → Confirm.','Stepper → Finalised; plan locked; Monthly targets generated.','اعتماد نهائي ← تأكيد.','المؤشر ← نهائي؛ الخطة مقفلة؛ الأهداف الشهرية مولدة.'],
 ['T-34','27–28','A','Monthly targets: level Employee, then Team, Director, Company, Group; Export Excel.','For every row the 12 months add up exactly to the annual target (to the cent); group total = sum of the reference targets; export opens in Excel.',
  'الأهداف الشهرية: مستوى الموظف ثم الفريق والمدير والشركة والمجموعة؛ تصدير Excel.','لكل صف مجموع الأشهر الـ12 = الهدف السنوي تماماً؛ إجمالي المجموعة = مجموع الأهداف المرجعية؛ الملف يفتح في Excel.'],
 ['T-35','29','DB','After finalisation try to change any allocation or workforce entry.','Refused (locked); no button offers it.','بعد الاعتماد النهائي حاول تغيير أي توزيع أو قوى عاملة.','مرفوض (مقفل).'],
 ['T-36','—','S2','Sign in as Balqeis Khaled. Open My targets.','Only her own 2027 monthly targets (and history); no other person, team or forecast (D-37 off).','سجّلي الدخول كـ Balqeis Khaled. افتحي أهدافي.','أهدافها الشهرية فقط مع سجلها؛ لا أحد غيرها ولا التوقع.'],
 ['T-37','—','S3','Sign in as Abdurrahman Laayrij (TL-less team). Open My targets.','His own targets only.','سجّل الدخول كـ Abdurrahman Laayrij. افتح أهدافي.','أهدافه فقط.'],
 ['T-38','30','A','Audit trail: filter by action, user, date; open a record.','Every step above is there in order with user, role, scope, plan version, before/after JSON and correlation id; nothing can be edited.','سجل التدقيق: صفِّ حسب الإجراء والمستخدم والتاريخ؛ افتح سجلاً.','كل خطوة موجودة بالترتيب مع المستخدم والدور والنطاق والإصدار وما قبل/بعد؛ لا يمكن التعديل.'],
 ['T-39','—','any','Switch the language (العربية / English) on every tab used above.','Arabic is right-to-left, every label translated, numbers/dates in the right format, numbers and dates inside inputs left-to-right; no layout breaks.','بدّل اللغة في كل تبويب.','العربية من اليمين لليسار، كل التسميات مترجمة، الأرقام والتواريخ بالتنسيق الصحيح؛ لا تكسّر في التخطيط.'],
 ['N-01','—','DB','Negative: as B2B Director open the B2C workforce/allocation (e.g. via a B2C node link) or try to edit a B2C person.','Not visible; any direct call is refused (403).','سلبي: بصفة مدير B2B حاول فتح أو تعديل بيانات B2C.','غير ظاهر؛ أي طلب مباشر مرفوض (403).'],
 ['N-02','—','MJ','Negative: try to approve your own submitted scope.','No approve button for it; a direct call is refused (D-12).','سلبي: حاول اعتماد نطاقك المُرسل بنفسك.','لا زر اعتماد؛ الطلب المباشر مرفوض (D-12).'],
 ['N-03','—','TE','Negative: after your scope is approved, try to edit its allocation.','Inputs locked; save refused (approved / locked).','سلبي: بعد اعتماد نطاقك حاول تعديل توزيعه.','الحقول مقفلة؛ الحفظ مرفوض.'],
 ['N-04','—','S1','Negative: as a Salesperson open another person\'s targets or the Workforce tab.','Only "My targets" is available; other data refused.','سلبي: بصفة مندوب افتح أهداف شخص آخر أو تبويب القوى العاملة.','"أهدافي" فقط؛ أي بيانات أخرى مرفوضة.'],
 ['N-05','—','CCO, CFO','Negative: CFO tries to approve before the CCO; CEO before the CFO.','Refused: executives approve strictly CCO → CFO → CEO.','سلبي: المدير المالي يحاول الاعتماد قبل الرئيس التجاري.','مرفوض: الترتيب الإلزامي CCO ← CFO ← CEO.'],
 ['H-01','8','DC','History spot check: Target allocation → Samar Elarebi\'s row → Actual 2024.','7,703,983.50 (Summary sheet value 2024).','فحص السجل: صف Samar Elarebi ← فعلي 2024.','7,703,983.50.'],
 ['H-02','8','DB','History spot check: Marwan Alabbar\'s row: Actual 2024 + Actual 2025 + Actual 2026 YTD.','10,293,452.26 + 21,839,673.00 + 31,229,122.60 = 63,362,247.86 (Summary total value).','فحص السجل: صف Marwan Alabbar: فعلي 2024 + 2025 + 2026 حتى تاريخه.','= 63,362,247.86.'],
 ['H-03','8','DB','History spot check: Muhaned Eljahawi Actual 2025; Abdelraheam Benkhayal Actual 2026 YTD.','11,125,259.48; 15,137,021.37.','فحص السجل: مهند الجحاوي فعلي 2025؛ عبد الرحيم بن خيال 2026 حتى تاريخه.','11,125,259.48؛ 15,137,021.37.'],
 ['H-04','8','DC','Abd Nasser Khair: View calculation → Closed 2026 ASP.','Closed ASP leaves out the 3 days that have a value but no volume (16,450 LYD in May/June 2026); his volume is not 0 and his ASP is not inflated.','عبد الناصر خير: عرض الحساب ← متوسط سعر 2026.','المتوسط لا يشمل الأيام الثلاثة بلا كمية؛ الكمية ليست صفراً.'],
];
const en=C.map(c=>({id:c[0],step:c[1],role:ROLE[c[2]]?.[0]||c[2],account:ACC[c[2]]||c[2],steps:c[3],expected:c[4]}));
const ar=C.map(c=>({id:c[0],step:c[1],role:ROLE[c[2]]?.[1]||c[2],account:ACC[c[2]]||c[2],steps:c[5],expected:c[6]}));
const esc=s=>String(s).replace(/\|/g,'\\|');
const md=[`# Test plan — STAP 2027 planning cycle / خطة الاختبار`,'',
 'Environment: **test instance http://127.0.0.1:4315** (database `stap_uat`, a copy of the main data). Never use the main instance (4310). Accounts and the shared test password: `TEST_ACCOUNTS.md` (the password is given to you separately; it is not written anywhere). Start/stop: see "Test instance" below. Order: spec §29 steps 1–30, then negative checks (N-) and history spot checks (H-). Tick results in `TEST_PLAN.xlsx` (same IDs).','',
 '## Test instance','','| | Command (in `stap-local`) |','|---|---|','| Fresh copy of the main data (backs up an existing copy first) | `npm run uat:copy -- --replace` |','| Start / stop / status | `npm run uat:start` · `npm run uat:stop` · `npm run uat:status` |','| Create / refresh test accounts | `npm run test-accounts:create` |','| Disable all test accounts (before go-live) | `npm run test-accounts:disable` |','',
 '## English','','| ID | §29 | Role | Account | Steps | Expected result | Pass/Fail | Notes |','|---|---|---|---|---|---|---|---|',
 ...en.map(r=>`| ${r.id} | ${r.step} | ${esc(r.role)} | ${r.account} | ${esc(r.steps)} | ${esc(r.expected)} | | |`),'',
 '## العربية','','<div dir="rtl">','','| الرقم | §29 | الدور | الحساب | الخطوات | النتيجة المتوقعة | نجح/فشل | ملاحظات |','|---|---|---|---|---|---|---|---|',
 ...ar.map(r=>`| ${r.id} | ${r.step} | ${esc(r.role)} | ${r.account} | ${esc(r.steps)} | ${esc(r.expected)} | | |`),'','</div>',''].join('\n');
fs.writeFileSync(path.join(out,'TEST_PLAN.md'),md);
const wb=new ExcelJS.Workbook();wb.creator='STAP';
for(const [name,rows,rtl,h] of [['Test plan (EN)',en,false,['ID','§29 step','Role','Account','Steps','Expected result','Pass / Fail','Tester','Date','Notes']],['خطة الاختبار (AR)',ar,true,['الرقم','خطوة §29','الدور','الحساب','الخطوات','النتيجة المتوقعة','نجح / فشل','المختبر','التاريخ','ملاحظات']]]){
 const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:1,rightToLeft:rtl}]});
 ws.columns=[8,8,22,30,60,60,12,14,12,40].map((w,i)=>({header:h[i],width:w}));
 for(const r of rows)ws.addRow([r.id,r.step,r.role,r.account,r.steps,r.expected,'','','','']);
 ws.getRow(1).font={bold:true};ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8EEF5'}};
 ws.eachRow((row,i)=>{if(i>1)row.alignment={wrapText:true,vertical:'top'};});
 ws.dataValidations.add(`G2:G${rows.length+1}`,{type:'list',allowBlank:true,formulae:[rtl?'"نجح,فشل,محجوب"':'"Pass,Fail,Blocked"']});
 ws.autoFilter={from:'A1',to:'J1'};
}
const s=wb.addWorksheet(en.length?'Summary':'Summary');
s.addRows([['Result','Count (EN sheet)'],['Pass',{formula:`COUNTIF('Test plan (EN)'!G:G,"Pass")`}],['Fail',{formula:`COUNTIF('Test plan (EN)'!G:G,"Fail")`}],['Blocked',{formula:`COUNTIF('Test plan (EN)'!G:G,"Blocked")`}],['Not run',{formula:`${en.length}-B2-B3-B4`}]]);
s.getRow(1).font={bold:true};s.getColumn(1).width=14;s.getColumn(2).width=18;
await wb.xlsx.writeFile(path.join(out,'TEST_PLAN.xlsx'));
console.log(`Test plan: ${C.length} cases → docs/implementation/TEST_PLAN.md and TEST_PLAN.xlsx`);
