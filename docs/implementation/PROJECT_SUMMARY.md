# STAP — Project summary / ملخص المشروع

Bin Mousa Holding · Annual Sales Target Planning (STAP) · status on 29 Nov 2026 · branch `feature/stap-2027`

---

## English

### 1. What the system does
STAP is where Bin Mousa Holding plans next year's sales targets for **Tika** and **Majaal**, in both the B2B and B2C channels.
- It reads **past sales** per salesperson and shows what each person, team and company really sold.
- It **forecasts 2027** for every salesperson from that history, and gives every planned new hire a share based on start date and grade.
- Management sets **reference targets** per company and channel. Directors plan their **workforce**. Each manager then **splits the target** down the organisation to every salesperson, and the system checks that every level adds up to the cent.
- The plan goes up for **approval**: Admin check, then CCO, then CFO, then CEO. Any approver can send it back with a comment.
- The approved annual targets are **spread over the 12 months** by seasonality, and each salesperson sees their own targets.
- Every action is recorded in an **audit trail** (who, what, before/after, when). The whole system works in Arabic and English.

### 2. Where the plan is now
- **Clean start (29 Nov 2026):** earlier test plans, versions and the old audit history were removed at management's request (D-68). The sales history, the organisation, the logins and the 2025/2026 targets were kept. A backup was taken before.
- **The real 2027 cycle** was created on 29 Nov 2026. It is at **Admin setup, version 1**, with **29 salespeople** (the people in the sales history) in their current teams.
- **What it still needs before launch:** reference targets and ASPs for the 4 company-channel cells, **CFO and CEO logins** (only the CCO exists), and the cutoff date set to 11 Dec 2026 (it is 1 Nov 2026 now), then acceptance of provisional data.
- **The Admin's checklist:** the Planning cycle page shows every setup step with its status, why it is blocked, and an Open button.

### 3. Finished and verified
- The complete cycle works end to end: setup, workforce planning, forecasting, allocation, reviews and approvals, monthly targets, dashboards, reports and exports, and the audit trail.
- New on 29 Nov:
  - the setup checklist;
  - the dashboard shows the sales history before any forecast is run, and says why any figure is still empty;
  - the company names are corrected to Tika and Majaal everywhere (English labels, export, test plan);
  - the old cascade screens moved out of the sidebar.
- **Automated tests: 182 of 182 pass** (29 Nov 2026). They cover every worked example in the specification, the full end-to-end scenario, the security rules, the new checklist and dashboard behaviour, and an HTTP check of every page for every role. Code check and build pass too.

### 4. Data loaded
- Daily sales from **1 Jan 2024 to 1 Nov 2026** for **29 salespeople**.
- Reconciled to the cent: 2024 = 62,529,527.05 · 2025 = 92,509,134.58 · 2026 to 1 Nov = 116,418,988.07 · **total 271,457,649.70 LYD**. The dashboard and the checklist show these same figures.
- By company, Closed 2026 is estimated at Tika 71.4 M and Majaal 73.1 M. By channel it is B2B 99.3 M and B2C 45.1 M. This is an estimate until December sales are in.

### 5. How to use it
| | |
|---|---|
| Main system | **http://127.0.0.1:4310** |
| Start / stop | `Start STAP.cmd` / `Stop STAP.cmd` in the STAP-APP folder |
| Test system for testers | Not running at the moment (removed in the clean start). Recreate it with `npm run uat:copy`, `npm run test-accounts:create` and `npm run uat:start` → http://127.0.0.1:4315 |
| Test plan | `docs/implementation/TEST_PLAN.xlsx` (Excel, EN + AR sheets; make it again with `npm run test-plan`) and `TEST_PLAN.md` |
| Test accounts | `docs/implementation/TEST_ACCOUNTS.md`: they exist only in the test system. The password is given separately. |
| Lost Admin password | `Reset Admin Access.cmd` |

### 6. Decisions
**Already taken:**
- Company names are Tika and Majaal (D-70).
- All volumes count as UNIT for both companies (D-59).
- No growth cap for 2027. Very high growth is flagged for review, not changed (D-67).
- Clean start for the real plan (D-68).
- The daily history replaced the older monthly history for the 29 salespeople (D-53).

**Waiting for sign-off** (⚑ in `DECISIONS.md`):
- D-01: a new hire's target starts on the 1st of the first full month after probation and runs to December.
- D-09: sales are loaded only to 1 Nov, so "Closed 2026" is an estimate until December data is loaded or management accepts it as provisional.
- D-15: the 60/90-day averages use real daily sales.
- D-17: the existing rank "Lead" is weighted like Senior.
- D-18: when no hire date is recorded, a person's start date is their first sale, and it is flagged for review.
- D-41: forecast volume assumes the 2026 average selling price stays the same in 2027.
- D-43: a team without a Team Leader is approved together with its manager's submission.
- D-44: a plan sent back by CCO, CFO or CEO becomes a new plan version.
- D-51 to D-58: data-import rules and the defaults the Admin is offered.

### 7. What is left
**Before go-live:**
| Item | Estimate |
|---|---|
| Sign-offs above | management, 1 meeting |
| CFO and CEO logins; directors and managers set their passwords | ½ day |
| Admin setup of the 2027 cycle (checklist), then launch | ½ day |
| Testers run the test plan (48 cases) on a fresh test system | 2–3 days |
| Fix what testers find | 1–5 days, depending on findings |
| Load December data after 11 Dec, or accept provisional data | ½ day |
| E-mail notifications when something waits for approval (recommended) | 1–2 days |
| Deploy to the server: merge, back up, migrate, build, restart | ½ day |

**Can wait until after go-live:**
| Item | Estimate |
|---|---|
| Filling a planned hire with the real person once they join | 1–2 days |
| Arabic for the older screens and for server messages | 2–3 days |
| Growth cap and advanced switches on screen | ½ day |
| Seasonality page and a history view of the organisation | 2–3 days |
| Changes after final approval (needs a business decision first) | 3–5 days |

### 8. Go-live checklist
1. ☐ Management signs off D-01, D-09 and the other ⚑ decisions.
2. ☐ Create the CFO and CEO logins (Admin setup → Accounts).
3. ☐ Testers run `TEST_PLAN.xlsx` on a fresh test system and record Pass/Fail; fix the findings and run all tests again.
4. ☐ Complete the Admin setup checklist: cutoff 11 Dec 2026, reference targets, approvers.
5. ☐ Load December sales after 11 Dec 2026, or accept provisional data in the app.
6. ☐ Admin launches the 2027 cycle.
7. ☐ `npm run test-accounts:disable` to switch off every test account.
8. ☐ Merge `feature/stap-2027` into `main` and deploy to the server.

---

## العربية

### 1. ما الذي يفعله النظام
STAP هو المكان الذي تخطّط فيه مجموعة بن موسى القابضة أهداف مبيعات العام القادم لشركتي **تيكا** و**مجال**، في قناتي B2B وB2C.
- يقرأ **المبيعات السابقة** لكل مندوب، ويعرض ما باعه فعلاً كل شخص وكل فريق وكل شركة.
- **يتوقّع مبيعات 2027** لكل مندوب من هذا التاريخ، ويعطي كل تعيين جديد مخطّط حصة حسب تاريخ البدء والدرجة.
- تحدّد الإدارة **أهدافاً مرجعية** لكل شركة وقناة، ويخطّط المديرون **القوى العاملة**. ثم **يوزّع** كل مدير الهدف نزولاً في الهيكل حتى كل مندوب، ويتحقّق النظام من تطابق كل مستوى حتى آخر قرش.
- ترتفع الخطة **للاعتماد**: مراجعة المسؤول، ثم CCO، ثم CFO، ثم CEO. يستطيع أي معتمِد إعادتها مع تعليق.
- **توزَّع** الأهداف السنوية المعتمدة **على 12 شهراً** حسب الموسمية، ويرى كل مندوب أهدافه.
- يُسجَّل كل إجراء في **سجل تدقيق** (من، ماذا، قبل/بعد، متى). يعمل النظام بالكامل بالعربية والإنجليزية.

### 2. أين وصلت الخطة الآن
- **بداية نظيفة (29 نوفمبر 2026):** حُذفت الخطط التجريبية السابقة وإصداراتها وسجل التدقيق القديم بطلب من الإدارة (D-68). بقي سجل المبيعات والهيكل التنظيمي والحسابات وأهداف 2025/2026. أُخذت نسخة احتياطية قبل ذلك.
- **دورة 2027 الفعلية** أُنشئت في 29 نوفمبر 2026. هي في مرحلة **إعداد المسؤول، الإصدار 1**، وفيها **29 مندوباً** (الأشخاص الموجودون في سجل المبيعات) في فرقهم الحالية.
- **ما تحتاجه قبل الإطلاق:** أهداف مرجعية ومتوسط سعر للخلايا الأربع (شركة × قناة)، و**حسابا CFO وCEO** (يوجد CCO فقط)، وجعل تاريخ الإقفال 11 ديسمبر 2026 (هو الآن 1 نوفمبر 2026)، ثم قبول البيانات المؤقتة.
- **قائمة المسؤول:** صفحة دورة التخطيط تعرض كل خطوة إعداد مع حالتها، وسبب حجبها، وزر فتح.

### 3. ما اكتمل وتم التحقق منه
- دورة كاملة تعمل من البداية إلى النهاية: الإعداد، تخطيط القوى العاملة، التوقعات، التوزيع، المراجعات والاعتمادات، الأهداف الشهرية، اللوحات والتقارير والتصدير، وسجل التدقيق.
- الجديد في 29 نوفمبر:
  - قائمة خطوات الإعداد؛
  - لوحة المؤشرات تعرض سجل المبيعات قبل أي تشغيل للتوقعات، وتوضّح سبب بقاء أي رقم فارغاً؛
  - تصحيح اسمي الشركتين إلى Tika وMajaal في كل مكان (تسميات الإنجليزية، التصدير، خطة الاختبار)؛
  - نقل شاشات التتالي القديمة خارج القائمة الجانبية.
- **الاختبارات الآلية: 182 من 182 ناجحة** (29 نوفمبر 2026). تغطي كل الأمثلة المحسوبة في المواصفات، والسيناريو الكامل، وقواعد الأمان، وسلوك القائمة ولوحة المؤشرات الجديد، وفحص كل صفحة لكل دور عبر HTTP. فحص الشيفرة والبناء ناجحان أيضاً.

### 4. البيانات المحمّلة
- مبيعات يومية من **1 يناير 2024 إلى 1 نوفمبر 2026** لـ **29 مندوباً**.
- مطابقة حتى القرش: 2024 = 62,529,527.05 · 2025 = 92,509,134.58 · 2026 حتى 1 نوفمبر = 116,418,988.07 · **الإجمالي 271,457,649.70 دينار**. تعرض لوحة المؤشرات والقائمة الأرقام نفسها.
- تقدير إقفال 2026 حسب الشركة: تيكا 71.4 م ومجال 73.1 م. وحسب القناة: B2B 99.3 م وB2C 45.1 م. هذا تقدير حتى تدخل مبيعات ديسمبر.

### 5. طريقة الاستخدام
| | |
|---|---|
| النظام الرئيسي | **http://127.0.0.1:4310** |
| تشغيل / إيقاف | `Start STAP.cmd` / `Stop STAP.cmd` في مجلد STAP-APP |
| نظام الاختبار للمختبِرين | غير مشغّل حالياً (حُذف في البداية النظيفة). يُعاد إنشاؤه بـ `npm run uat:copy` ثم `npm run test-accounts:create` ثم `npm run uat:start` ← http://127.0.0.1:4315 |
| خطة الاختبار | `docs/implementation/TEST_PLAN.xlsx` (إكسل بورقتين عربية وإنجليزية؛ تُنشأ من جديد بـ `npm run test-plan`) و`TEST_PLAN.md` |
| حسابات الاختبار | `docs/implementation/TEST_ACCOUNTS.md`: موجودة في نظام الاختبار فقط. كلمة المرور تُسلَّم على حدة. |
| نسيان كلمة مرور المسؤول | `Reset Admin Access.cmd` |

### 6. القرارات
**قرارات متّخذة:**
- اسما الشركتين تيكا (Tika) ومجال (Majaal) (D-70).
- كل الكميات تُحسب بوحدة UNIT للشركتين (D-59).
- لا سقف للنمو في 2027. يُعلَّم النمو المرتفع جداً للمراجعة ولا يُعدَّل (D-67).
- بداية نظيفة للخطة الفعلية (D-68).
- حلّت المبيعات اليومية محل التاريخ الشهري القديم للمندوبين الـ29 (D-53).

**بانتظار الاعتماد** (⚑ في `DECISIONS.md`):
- D-01: يبدأ هدف الموظف الجديد من أول شهر كامل بعد فترة التجربة حتى ديسمبر.
- D-09: المبيعات محمّلة حتى 1 نوفمبر فقط، لذا "إقفال 2026" تقدير حتى تُحمَّل بيانات ديسمبر أو تقبلها الإدارة كبيانات مؤقتة.
- D-15: متوسطات 60/90 يوماً تستخدم المبيعات اليومية الفعلية.
- D-17: الدرجة الحالية "Lead" تُوزن مثل Senior.
- D-18: إذا لم يُسجَّل تاريخ تعيين، يكون تاريخ البدء هو أول بيع، ويُعلَّم للمراجعة.
- D-41: الكمية المتوقعة تفترض أن متوسط سعر البيع في 2026 يبقى كما هو في 2027.
- D-43: الفريق الذي لا قائد له يُعتمَد مع تقديم مديره.
- D-44: الخطة المعادة من CCO أو CFO أو CEO تصبح إصداراً جديداً من الخطة.
- D-51 إلى D-58: قواعد استيراد البيانات والقيم المقترحة على المسؤول.

### 7. ما تبقّى
**قبل الإطلاق:**
| البند | التقدير |
|---|---|
| الاعتمادات أعلاه | الإدارة، اجتماع واحد |
| حسابا CFO وCEO؛ وتعيين المديرين كلمات مرورهم | نصف يوم |
| إعداد دورة 2027 (القائمة) ثم الإطلاق | نصف يوم |
| تنفيذ خطة الاختبار (48 حالة) على نظام اختبار جديد | 2–3 أيام |
| إصلاح ما يجده المختبِرون | 1–5 أيام حسب النتائج |
| تحميل بيانات ديسمبر بعد 11 ديسمبر، أو قبول البيانات المؤقتة | نصف يوم |
| إشعارات بريد عند وجود ما ينتظر الاعتماد (موصى به) | 1–2 يوم |
| النشر على الخادم: دمج، نسخ احتياطي، ترحيل، بناء، إعادة تشغيل | نصف يوم |

**يمكن تأجيله إلى ما بعد الإطلاق:**
| البند | التقدير |
|---|---|
| ربط التعيين المخطّط بالشخص الحقيقي عند التحاقه | 1–2 يوم |
| تعريب الشاشات القديمة ورسائل الخادم | 2–3 أيام |
| سقف النمو والإعدادات المتقدمة على الشاشة | نصف يوم |
| صفحة الموسمية وعرض تاريخي للهيكل التنظيمي | 2–3 أيام |
| التعديل بعد الاعتماد النهائي (يحتاج قراراً من الإدارة أولاً) | 3–5 أيام |

### 8. قائمة الإطلاق
1. ☐ تعتمد الإدارة D-01 وD-09 وباقي القرارات المعلَّمة بـ ⚑.
2. ☐ إنشاء حسابي CFO وCEO (إعداد المسؤول ← الحسابات).
3. ☐ ينفّذ المختبِرون `TEST_PLAN.xlsx` على نظام اختبار جديد ويسجّلون نجاح/فشل؛ ثم إصلاح الملاحظات وتشغيل كل الاختبارات مجدداً.
4. ☐ إكمال قائمة إعداد المسؤول: تاريخ الإقفال 11 ديسمبر 2026، الأهداف المرجعية، المعتمِدون.
5. ☐ تحميل مبيعات ديسمبر بعد 11 ديسمبر 2026، أو قبول البيانات المؤقتة في النظام.
6. ☐ يطلق المسؤول دورة 2027.
7. ☐ تشغيل `npm run test-accounts:disable` لإيقاف كل حسابات الاختبار.
8. ☐ دمج `feature/stap-2027` في `main` والنشر على الخادم.
