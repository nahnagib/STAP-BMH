# STAP — Project summary / ملخص المشروع

Bin Mousa Holding · Annual Sales Target Planning (STAP) · status on 29 Nov 2026 · branch `feature/stap-2027`

---

## English

### 1. What the system does
STAP is where Bin Mousa Holding plans next year's sales targets for TEKA and MAJAL, in both the B2B and B2C channels.
- It reads **past sales** per salesperson and shows what each person, team and company really sold.
- It **forecasts 2027** for every salesperson from that history, and gives every planned new hire a share based on start date and grade.
- Management sets **reference targets** per company and channel. Directors plan their **workforce**. Each manager then **splits the target** down the organisation to every salesperson, and the system checks that every level adds up to the cent.
- The plan goes up for **approval**: Admin check, then CCO, then CFO, then CEO. Any approver can send it back with a comment.
- The approved annual targets are **spread over the 12 months** by seasonality, and each salesperson sees their own targets.
- Every action is recorded in an **audit trail** (who, what, before/after, when). The whole system works in Arabic and English.

### 2. Finished and verified
- The complete 2027 cycle works end to end: setup, workforce planning, forecasting, allocation, reviews and approvals, monthly targets, dashboards, reports and exports, and the audit trail.
- Test readiness is done: daily sales history import, workforce editing, suggested defaults, Salesperson logins, a separate test instance with test accounts, and a written test plan.
- **Automated tests: 178 of 178 pass** (29 Nov 2026). They cover every worked example in the specification, the full end-to-end scenario, the security rules, and an HTTP check of every page for every role (all answers under 1 second). Code check and build pass too.
- Verified today: both instances run the newest build on database schema 018. Sign-in works for all 8 roles (Admin, Director, Sales Manager, Team Leader, CCO, CFO, CEO, Salesperson). The Planning cycle page loads in English and Arabic.

### 3. Data loaded
- Daily sales from **1 Jan 2024 to 1 Nov 2026** for **29 salespeople**: 11,026 rows, about 271.5 M LYD in total.
- Reconciled to the cent against the source file: 2024 = 62,529,527.05 · 2025 = 92,509,134.58 · 2026 to 1 Nov = 116,418,988.07 · **total 271,457,649.70 LYD**. It also matches per person and per year.
- The 2027 cycle is at **Admin setup**. It has 29 active salespeople (one person who left was removed) and reference targets of 200 M LYD (MAJAL B2B 60 M, MAJAL B2C 50 M, TEKA B2B 50 M, TEKA B2C 40 M).

### 4. How to use it
| | |
|---|---|
| Main system | **http://127.0.0.1:4310** (real data; no test accounts) |
| Test system for testers | **http://127.0.0.1:4315** (a copy of the main data) |
| Start / stop main | `Start STAP.cmd` / `Stop STAP.cmd` in the STAP-APP folder |
| Start / stop test | `npm run uat:start` / `npm run uat:stop` (in `stap-local`); fresh copy: `npm run uat:copy -- --replace` |
| Test plan | `docs/implementation/TEST_PLAN.xlsx` (Excel, EN + AR sheets; make it again with `npm run test-plan`) and `TEST_PLAN.md` |
| Test accounts | `docs/implementation/TEST_ACCOUNTS.md`: 13 accounts, one or more per role. The password is given separately, not in any file. |
| Lost Admin password | `Reset Admin Access.cmd` |

### 5. Decisions
**Already taken:**
- Units: all volumes count as UNIT for both companies (D-59).
- The existing 2027 cycle is kept. The person who left was removed, and names and inferred start dates were refreshed from the records (D-65).
- Testers start from Admin setup (D-66).
- No growth cap for 2027. Very high growth is flagged for review, not changed (D-67).
- The daily history replaced the older monthly history for the 29 salespeople, and November 2026 holds 1 Nov only (D-53).

**Waiting for sign-off** (⚑ in `DECISIONS.md`):
- D-01: a new hire's target starts on the 1st of the first full month after probation and runs to December.
- D-09: sales are loaded only to 1 Nov, so "Closed 2026" is an estimate until December data is loaded or management accepts it as provisional.
- D-15: the 60/90-day averages use real daily sales.
- D-17: the existing rank "Lead" is weighted like Senior.
- D-18: when no hire date is recorded, a person's start date is their first sale, and it is flagged for review.
- D-41: forecast volume assumes the 2026 average selling price stays the same in 2027.
- D-43: a team without a Team Leader is approved together with its manager's submission.
- D-44: a plan sent back by CCO, CFO or CEO becomes a new plan version.
- D-51 to D-58: data-import rules (value without volume, team of a sale, what the daily file replaces) and the defaults the Admin is offered.

### 6. What is left
**Before go-live:**
| Item | Estimate |
|---|---|
| Sign-offs above | management, 1 meeting |
| Testers run the test plan (48 cases) on the test system | 2–3 days |
| Fix what testers find | 1–5 days, depending on findings |
| Load December data after 11 Dec, or accept provisional data | ½ day |
| E-mail notifications when something waits for approval (recommended) | 1–2 days |
| Deploy to the server: merge, back up, migrate, build, restart | ½ day |

**Can wait until after go-live:**
| Item | Estimate |
|---|---|
| Filling a planned hire with the real person once they join | 1–2 days |
| Arabic for the older screens and for server messages | 2–3 days |
| Growth cap and advanced switches on screen (today they are set by API) | ½ day |
| Seasonality page and a history view of the organisation | 2–3 days |
| Changes after final approval (needs a business decision first) | 3–5 days |

### 7. Go-live checklist
1. ☐ Management signs off D-01, D-09 and the other ⚑ decisions.
2. ☐ Testers run `TEST_PLAN.xlsx` on http://127.0.0.1:4315 and record Pass/Fail.
3. ☐ Fix the findings, then run all tests again.
4. ☐ Load December sales after 11 Dec 2026, or accept provisional data in the app.
5. ☐ Admin launches the 2027 cycle.
6. ☐ `npm run test-accounts:disable` to switch off every test account.
7. ☐ Merge `feature/stap-2027` into `main` and deploy to the server.

---

## العربية

### 1. ما الذي يفعله النظام
STAP هو المكان الذي تخطّط فيه مجموعة بن موسى القابضة أهداف مبيعات العام القادم لشركتي تيكا ومجال، في قناتي B2B وB2C.
- يقرأ **المبيعات السابقة** لكل مندوب، ويعرض ما باعه فعلاً كل شخص وكل فريق وكل شركة.
- **يتوقّع مبيعات 2027** لكل مندوب من هذا التاريخ، ويعطي كل تعيين جديد مخطّط حصة حسب تاريخ البدء والدرجة.
- تحدّد الإدارة **أهدافاً مرجعية** لكل شركة وقناة، ويخطّط المديرون **القوى العاملة**. ثم **يوزّع** كل مدير الهدف نزولاً في الهيكل حتى كل مندوب، ويتحقّق النظام من تطابق كل مستوى حتى آخر قرش.
- ترتفع الخطة **للاعتماد**: مراجعة المسؤول، ثم CCO، ثم CFO، ثم CEO. يستطيع أي معتمِد إعادتها مع تعليق.
- **توزَّع** الأهداف السنوية المعتمدة **على 12 شهراً** حسب الموسمية، ويرى كل مندوب أهدافه.
- يُسجَّل كل إجراء في **سجل تدقيق** (من، ماذا، قبل/بعد، متى). يعمل النظام بالكامل بالعربية والإنجليزية.

### 2. ما اكتمل وتم التحقق منه
- دورة 2027 كاملة تعمل من البداية إلى النهاية: الإعداد، تخطيط القوى العاملة، التوقعات، التوزيع، المراجعات والاعتمادات، الأهداف الشهرية، اللوحات والتقارير والتصدير، وسجل التدقيق.
- اكتملت جاهزية الاختبار: استيراد المبيعات اليومية، تعديل القوى العاملة، القيم المقترحة، حسابات المندوبين، نسخة اختبار منفصلة بحسابات اختبار، وخطة اختبار مكتوبة.
- **الاختبارات الآلية: 178 من 178 ناجحة** (29 نوفمبر 2026). تغطي كل الأمثلة المحسوبة في المواصفات، والسيناريو الكامل من البداية إلى النهاية، وقواعد الأمان، وفحص كل صفحة لكل دور عبر HTTP (كل الردود أقل من ثانية). فحص الشيفرة والبناء ناجحان أيضاً.
- تم التحقق اليوم: النسختان تعملان بأحدث بناء على قاعدة بيانات بالإصدار 018. تسجيل الدخول يعمل للأدوار الثمانية كلها (المسؤول، المدير، مدير المبيعات، قائد الفريق، CCO، CFO، CEO، المندوب). وصفحة دورة التخطيط تفتح بالإنجليزية والعربية.

### 3. البيانات المحمّلة
- مبيعات يومية من **1 يناير 2024 إلى 1 نوفمبر 2026** لـ **29 مندوباً**: 11,026 سطراً، نحو 271.5 مليون دينار ليبي إجمالاً.
- مطابقة حتى القرش مع الملف المصدر: 2024 = 62,529,527.05 · 2025 = 92,509,134.58 · 2026 حتى 1 نوفمبر = 116,418,988.07 · **الإجمالي 271,457,649.70 دينار**. وهي مطابقة أيضاً لكل شخص ولكل سنة.
- دورة 2027 في مرحلة **إعداد المسؤول**. فيها 29 مندوباً نشطاً (أُزيل شخص واحد ترك الشركة)، وأهداف مرجعية قدرها 200 مليون دينار (مجال B2B 60 م، مجال B2C 50 م، تيكا B2B 50 م، تيكا B2C 40 م).

### 4. طريقة الاستخدام
| | |
|---|---|
| النظام الرئيسي | **http://127.0.0.1:4310** (بيانات حقيقية، بدون حسابات اختبار) |
| نظام الاختبار للمختبِرين | **http://127.0.0.1:4315** (نسخة من البيانات الرئيسية) |
| تشغيل / إيقاف الرئيسي | `Start STAP.cmd` / `Stop STAP.cmd` في مجلد STAP-APP |
| تشغيل / إيقاف الاختبار | `npm run uat:start` / `npm run uat:stop` (داخل `stap-local`)؛ نسخة جديدة: `npm run uat:copy -- --replace` |
| خطة الاختبار | `docs/implementation/TEST_PLAN.xlsx` (إكسل بورقتين عربية وإنجليزية؛ تُنشأ من جديد بـ `npm run test-plan`) و`TEST_PLAN.md` |
| حسابات الاختبار | `docs/implementation/TEST_ACCOUNTS.md`: 13 حساباً، حساب أو أكثر لكل دور. كلمة المرور تُسلَّم على حدة وليست في أي ملف. |
| نسيان كلمة مرور المسؤول | `Reset Admin Access.cmd` |

### 5. القرارات
**قرارات متّخذة:**
- الوحدات: كل الكميات تُحسب بوحدة UNIT للشركتين (D-59).
- الإبقاء على دورة 2027 الحالية. أُزيل الشخص الذي ترك الشركة، وحُدّثت الأسماء وتواريخ البدء المستنتجة من السجلات (D-65).
- يبدأ المختبِرون من مرحلة إعداد المسؤول (D-66).
- لا سقف للنمو في 2027. يُعلَّم النمو المرتفع جداً للمراجعة ولا يُعدَّل (D-67).
- حلّت المبيعات اليومية محل التاريخ الشهري القديم للمندوبين الـ29، ونوفمبر 2026 يحتوي يوم 1 نوفمبر فقط (D-53).

**بانتظار الاعتماد** (⚑ في `DECISIONS.md`):
- D-01: يبدأ هدف الموظف الجديد من أول شهر كامل بعد فترة التجربة حتى ديسمبر.
- D-09: المبيعات محمّلة حتى 1 نوفمبر فقط، لذا "إقفال 2026" تقدير حتى تُحمَّل بيانات ديسمبر أو تقبلها الإدارة كبيانات مؤقتة.
- D-15: متوسطات 60/90 يوماً تستخدم المبيعات اليومية الفعلية.
- D-17: الدرجة الحالية "Lead" تُوزن مثل Senior.
- D-18: إذا لم يُسجَّل تاريخ تعيين، يكون تاريخ البدء هو أول بيع، ويُعلَّم للمراجعة.
- D-41: الكمية المتوقعة تفترض أن متوسط سعر البيع في 2026 يبقى كما هو في 2027.
- D-43: الفريق الذي لا قائد له يُعتمَد مع تقديم مديره.
- D-44: الخطة المعادة من CCO أو CFO أو CEO تصبح إصداراً جديداً من الخطة.
- D-51 إلى D-58: قواعد استيراد البيانات (قيمة بلا كمية، فريق البيع، ما يستبدله الملف اليومي) والقيم المقترحة على المسؤول.

### 6. ما تبقّى
**قبل الإطلاق:**
| البند | التقدير |
|---|---|
| الاعتمادات أعلاه | الإدارة، اجتماع واحد |
| تنفيذ خطة الاختبار (48 حالة) على نظام الاختبار | 2–3 أيام |
| إصلاح ما يجده المختبِرون | 1–5 أيام حسب النتائج |
| تحميل بيانات ديسمبر بعد 11 ديسمبر، أو قبول البيانات المؤقتة | نصف يوم |
| إشعارات بريد عند وجود ما ينتظر الاعتماد (موصى به) | 1–2 يوم |
| النشر على الخادم: دمج، نسخ احتياطي، ترحيل، بناء، إعادة تشغيل | نصف يوم |

**يمكن تأجيله إلى ما بعد الإطلاق:**
| البند | التقدير |
|---|---|
| ربط التعيين المخطّط بالشخص الحقيقي عند التحاقه | 1–2 يوم |
| تعريب الشاشات القديمة ورسائل الخادم | 2–3 أيام |
| سقف النمو والإعدادات المتقدمة على الشاشة (تُضبط اليوم عبر API) | نصف يوم |
| صفحة الموسمية وعرض تاريخي للهيكل التنظيمي | 2–3 أيام |
| التعديل بعد الاعتماد النهائي (يحتاج قراراً من الإدارة أولاً) | 3–5 أيام |

### 7. قائمة الإطلاق
1. ☐ تعتمد الإدارة D-01 وD-09 وباقي القرارات المعلَّمة بـ ⚑.
2. ☐ ينفّذ المختبِرون `TEST_PLAN.xlsx` على http://127.0.0.1:4315 ويسجّلون نجاح/فشل.
3. ☐ إصلاح الملاحظات ثم تشغيل كل الاختبارات مجدداً.
4. ☐ تحميل مبيعات ديسمبر بعد 11 ديسمبر 2026، أو قبول البيانات المؤقتة في النظام.
5. ☐ يطلق المسؤول دورة 2027.
6. ☐ تشغيل `npm run test-accounts:disable` لإيقاف كل حسابات الاختبار.
7. ☐ دمج `feature/stap-2027` في `main` والنشر على الخادم.
