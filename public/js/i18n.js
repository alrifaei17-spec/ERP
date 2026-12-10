// Arabic / English strings. t('key') returns the current language's text.
const D = {
  app: ['نظام إدارة الشركة', 'Company ERP'],
  login: ['تسجيل الدخول', 'Sign in'], email: ['البريد الإلكتروني', 'Email'], password: ['كلمة المرور', 'Password'],
  login_intro: ['المشاريع، الآليات، الحسابات، الرواتب وتقارير المواقع في مكان واحد.', 'Projects, fleet, accounts, payroll and site reports in one place.'],
  logout: ['تسجيل الخروج', 'Sign out'], profile: ['حسابي', 'My account'], lang_switch: ['English', 'العربية'],
  // nav
  sec_main: ['الرئيسية', 'Main'], sec_ops: ['العمليات', 'Operations'], sec_fin: ['المالية', 'Finance'], sec_admin: ['الإدارة', 'Administration'],
  dashboard: ['لوحة التحكم', 'Dashboard'], projects: ['المشاريع', 'Projects'], equipment: ['الآليات', 'Equipment'],
  daily: ['التقارير اليومية', 'Daily reports'], consolidated: ['التقرير الموحد', 'Consolidated report'], notices: ['التبليغات', 'Notices'],
  accounting: ['الحسابات', 'Accounting'], pnl: ['الأرباح والخسائر', 'Profit & loss'], payroll: ['الموظفين والرواتب', 'Staff & payroll'],
  users: ['المستخدمين والصلاحيات', 'Users & roles'], settings: ['الإعدادات والقوالب', 'Settings & templates'], notifications: ['الإشعارات', 'Notifications'],
  // common
  add: ['إضافة', 'Add'], save: ['حفظ', 'Save'], cancel: ['إلغاء', 'Cancel'], edit: ['تعديل', 'Edit'], del: ['حذف', 'Delete'], close: ['إغلاق', 'Close'],
  search: ['بحث…', 'Search…'], all: ['الكل', 'All'], none: ['—', '—'], print: ['طباعة / PDF', 'Print / PDF'], confirm_del: ['هل أنت متأكد من الحذف؟ لا يمكن التراجع.', 'Delete this? This cannot be undone.'],
  yes_del: ['نعم، احذف', 'Yes, delete'], saved: ['تم الحفظ', 'Saved'], deleted: ['تم الحذف', 'Deleted'], loading: ['جارٍ التحميل…', 'Loading…'], nothing: ['لا توجد بيانات بعد', 'Nothing here yet'],
  from: ['من', 'From'], to: ['إلى', 'To'], date: ['التاريخ', 'Date'], year: ['السنة', 'Year'], name: ['الاسم', 'Name'], status: ['الحالة', 'Status'], type: ['النوع', 'Type'],
  notes: ['ملاحظات', 'Notes'], description: ['الوصف', 'Description'], amount: ['المبلغ', 'Amount'], category: ['التصنيف', 'Category'], total: ['المجموع', 'Total'],
  phone: ['الهاتف', 'Phone'], role: ['الدور', 'Role'], actions: ['', ''], open: ['فتح', 'Open'], back: ['رجوع', 'Back'], mark_read: ['تعليم الكل كمقروء', 'Mark all read'],
  // dashboard
  year_income: ['إيرادات السنة', 'Revenue this year'], year_expense: ['مصاريف السنة', 'Expenses this year'], year_profit: ['صافي ربح السنة', 'Net profit this year'],
  active_projects: ['مشاريع قيد التنفيذ', 'Active projects'], fleet_working: ['آليات عاملة', 'Machines working'], reports_pending: ['تقارير بانتظار المراجعة', 'Reports awaiting review'],
  month: ['هذا الشهر', 'This month'], of_total: ['من أصل', 'of'], alerts: ['التنبيهات', 'Alerts'], no_alerts: ['لا توجد تنبيهات. كل شيء ضمن الخطة.', 'No alerts. Everything is on plan.'],
  monthly_fin: ['الإيرادات والمصاريف الشهرية', 'Monthly revenue and expenses'], expense_mix: ['توزيع المصاريف', 'Expense breakdown'], fleet_status: ['حالة الآليات', 'Fleet status'],
  projects_progress: ['إنجاز المشاريع', 'Project progress'], latest_notices: ['آخر التبليغات', 'Latest notices'],
  al_late: ['متأخر عن الخطة', 'behind plan'], al_overdue: ['تجاوز تاريخ الانتهاء', 'past end date'], al_service: ['صيانة قريبة', 'service due soon'], al_service_overdue: ['صيانة متأخرة', 'service overdue'], al_broken: ['آلية عاطلة', 'machine broken'], al_issue: ['مشكلة من الموقع', 'site issue'],
  income: ['إيراد', 'Income'], expense: ['مصروف', 'Expense'], incomes: ['الإيرادات', 'Revenue'], expenses: ['المصاريف', 'Expenses'], profit: ['الربح', 'Profit'], margin: ['الهامش', 'Margin'], cum_profit: ['الربح التراكمي', 'Cumulative profit'],
  // projects
  new_project: ['مشروع جديد', 'New project'], p_code: ['رقم العقد', 'Contract no.'], p_name: ['اسم المشروع', 'Project name'], p_type: ['نوع المشروع', 'Project type'],
  contracting: ['مقاولات', 'Contracting'], supply: ['تجهيز', 'Supply'], client: ['صاحب العمل', 'Client'], location: ['الموقع', 'Location'], manager: ['مدير المشروع', 'Project manager'],
  contract_value: ['قيمة العقد', 'Contract value'], start: ['البداية', 'Start'], end: ['النهاية', 'End'], template: ['نموذج التجزئة', 'Breakdown template'],
  tpl_building: ['مبنى', 'Building'], tpl_road: ['طرق وبنى تحتية', 'Roads & infrastructure'], tpl_supply: ['مشروع تجهيز', 'Supply project'], tpl_none: ['بدون (أبنيها بنفسي)', 'None (build my own)'],
  planning: ['تخطيط', 'Planning'], active: ['قيد التنفيذ', 'Active'], on_hold: ['متوقف', 'On hold'], completed: ['منجز', 'Completed'],
  planned: ['المخطط', 'Planned'], actual: ['الفعلي', 'Actual'], progress: ['الإنجاز', 'Progress'], deviation: ['الانحراف', 'Variance'],
  overview: ['نظرة عامة', 'Overview'], scope: ['نطاق العمل', 'Scope of work'], wbs: ['تجزئة العمل والمهام', 'Breakdown & tasks'], gantt: ['الجدول الزمني', 'Schedule'],
  finance: ['المالية', 'Finance'], log: ['سجل التحديثات', 'Change log'], team: ['فريق المشروع', 'Project team'],
  budget: ['الميزانية', 'Budget'], cost: ['المصروف الفعلي', 'Actual cost'], weight: ['الوزن', 'Weight'], assignee: ['المسؤول', 'Owner'],
  add_phase: ['مرحلة رئيسية', 'Main phase'], add_child: ['فرعي', 'Sub-item'], wbs_help: ['قسّم المشروع إلى مراحل وبنود ومهام بلا حد للمستويات. البند بدون فروع هو مهمة له ميزانية وتواريخ ونسبة إنجاز، والبنود الأعلى تُحسب تلقائيًا حسب الوزن. المخطط يُحسب من التواريخ حتى اليوم.', 'Split the project into phases, items and tasks, as deep as you need. An item with no children is a task with its own budget, dates and progress; parents roll up by weight. Planned % comes from the dates up to today.'],
  spi: ['مؤشر الجدول SPI', 'Schedule index SPI'], cpi: ['مؤشر الكلفة CPI', 'Cost index CPI'], on_schedule: ['ضمن الجدول', 'on schedule'], behind: ['متأخر', 'behind'], within_budget: ['ضمن الميزانية', 'within budget'], over_budget: ['تجاوز الكلفة', 'over budget'],
  expected_profit: ['الربح المتوقع', 'Expected profit'], current_profit: ['الربح الحالي', 'Current profit'], collected: ['المقبوض', 'Collected'], budget_total: ['ميزانية الكلفة', 'Cost budget'],
  phases: ['الإنجاز حسب المراحل', 'Progress by phase'], late_items: ['بنود متأخرة', 'Late items'], no_late: ['لا يوجد بند متأخر أكثر من 10%.', 'No item is more than 10% behind.'],
  on_site: ['الآليات في الموقع', 'Equipment on site'], scope_ph: ['اكتب الأعمال المشمولة وغير المشمولة، المواصفات، المخرجات والشروط المهمة…', 'Describe what is included and excluded, specs, deliverables, key terms…'],
  add_note: ['إضافة ملاحظة', 'Add note'], members: ['أعضاء الفريق', 'Team members'], project_report: ['تقرير المشروع', 'Project report'],
  // equipment
  new_equipment: ['آلية جديدة', 'New machine'], eq_code: ['رقم الآلية', 'Machine no.'], eq_name: ['اسم الآلية', 'Machine name'], eq_cat: ['الصنف', 'Category'],
  make: ['الشركة المصنعة', 'Make'], model: ['الموديل', 'Model'], mfg_year: ['سنة الصنع', 'Year'], plate: ['رقم اللوحة', 'Plate'], serial: ['الرقم التسلسلي', 'Serial no.'],
  ownership: ['الملكية', 'Ownership'], owned: ['ملك الشركة', 'Owned'], rented: ['مستأجرة', 'Rented'], current_site: ['مكان العمل الحالي', 'Current site'], operator: ['المشغل', 'Operator'],
  purchase_date: ['تاريخ الشراء', 'Purchase date'], purchase_cost: ['كلفة الشراء', 'Purchase cost'], daily_rate: ['أجرة يومية', 'Daily rate'], meter_hours: ['ساعات التشغيل', 'Meter hours'],
  next_service: ['الصيانة القادمة', 'Next service'], next_service_hours: ['الصيانة القادمة (ساعات)', 'Next service (hours)'],
  working: ['تعمل', 'Working'], idle: ['متوقفة', 'Idle'], maintenance: ['صيانة', 'Maintenance'], broken: ['عاطلة', 'Broken'], sold: ['مباعة', 'Sold'],
  move: ['نقل لموقع', 'Move'], moves: ['سجل التنقلات', 'Moves history'], maint_history: ['سجل الصيانة', 'Maintenance history'], add_maint: ['تسجيل صيانة', 'Log maintenance'],
  preventive: ['وقائية', 'Preventive'], corrective: ['تصليح', 'Corrective'], breakdown: ['عطل', 'Breakdown'], inspection: ['فحص', 'Inspection'],
  parts: ['القطع المستبدلة', 'Parts'], performed_by: ['نُفذت بواسطة', 'Performed by'], downtime: ['أيام التوقف', 'Downtime days'], next_date: ['موعد الصيانة القادمة', 'Next service date'],
  ledger: ['الحركات المالية', 'Transactions'], fleet_report: ['تقرير جميع الآليات', 'Fleet report'], eq_report: ['تقرير الآلية', 'Machine report'], fuel: ['وقود', 'Fuel'],
  yard: ['ساحة الآليات', 'Yard'], loss: ['خسارة', 'Loss'],
  // accounting
  new_tx: ['قيد جديد', 'New entry'], kind: ['نوع القيد', 'Entry type'], party: ['الجهة', 'Party'], reference: ['رقم المستند', 'Reference'], linked_to: ['مرتبط بـ', 'Linked to'],
  general: ['عام للشركة', 'Company general'], wbs_item: ['بند التجزئة', 'Breakdown item'], scope_f: ['النطاق', 'Scope'],
  seg_projects: ['المشاريع', 'Projects'], seg_equipment: ['الآليات', 'Equipment'], seg_general: ['مصاريف الشركة العامة', 'Company overheads'],
  by_project: ['حسب المشروع', 'By project'], by_equipment: ['حسب الآلية', 'By machine'], by_category: ['حسب التصنيف', 'By category'],
  // payroll
  employees: ['الموظفين', 'Employees'], payroll_runs: ['مسيرات الرواتب', 'Payroll runs'], new_employee: ['موظف جديد', 'New employee'], job_title: ['المسمى الوظيفي', 'Job title'],
  department: ['القسم', 'Department'], base_salary: ['الراتب الأساسي', 'Base salary'], allowances: ['المخصصات', 'Allowances'], hire_date: ['تاريخ التعيين', 'Hire date'],
  national_id: ['رقم الهوية', 'ID no.'], new_run: ['مسير رواتب جديد', 'New payroll run'], period: ['الشهر', 'Month'], overtime: ['إضافي', 'Overtime'], deductions: ['استقطاعات', 'Deductions'], net: ['الصافي', 'Net'],
  draft: ['مسودة', 'Draft'], posted: ['مُرحّل', 'Posted'], post: ['ترحيل للحسابات', 'Post to ledger'], reopen: ['إعادة فتح', 'Reopen'], inactive: ['غير فعّال', 'Inactive'], staff_count: ['عدد الموظفين', 'Staff'],
  monthly_payroll: ['الرواتب الشهرية', 'Monthly payroll'], site: ['الموقع / المشروع', 'Site / project'],
  // daily reports
  new_report: ['تقرير يومي جديد', 'New daily report'], project: ['المشروع', 'Project'], weather: ['الطقس', 'Weather'], manpower: ['عدد العمال', 'Manpower'],
  equipment_used: ['الآليات المستخدمة', 'Equipment used'], work_done: ['الأعمال المنفذة اليوم', 'Work done today'], plan_tomorrow: ['خطة الغد', 'Plan for tomorrow'],
  issues: ['المشاكل والمعوقات', 'Issues & blockers'], safety: ['السلامة', 'Safety'], photos: ['الصور', 'Photos'], add_photos: ['إضافة صور (أو تصوير)', 'Add photos (or take)'],
  submitted: ['بانتظار المراجعة', 'Awaiting review'], approved: ['معتمد', 'Approved'], returned: ['معاد للتعديل', 'Returned'], approve: ['اعتماد', 'Approve'], return: ['إعادة للتعديل', 'Return'],
  review_note: ['ملاحظة المراجعة', 'Review note'], by: ['بواسطة', 'By'], daily_cons: ['يومي موحد', 'Daily'], weekly_cons: ['أسبوعي', 'Weekly'], missing_reports: ['مشاريع بدون تقرير', 'Projects without a report'],
  reports_count: ['عدد التقارير', 'Reports'], site_issues: ['مشاكل المواقع', 'Site issues'],
  // notices
  new_notice: ['تبليغ جديد', 'New notice'], title: ['العنوان', 'Title'], body: ['النص', 'Message'], priority: ['الأهمية', 'Priority'], normal: ['عادي', 'Normal'], high: ['مهم', 'High'], urgent: ['عاجل', 'Urgent'],
  all_staff: ['كل الموظفين', 'All staff'], notice_help: ['يصل التبليغ لكل أعضاء المشروع المختار (أو للجميع) داخل النظام وبالإيميل إذا كان الإيميل مفعّلًا.', 'Notices reach the members of the chosen project (or everyone) in the app, and by email when email is set up.'],
  // users
  new_user: ['مستخدم جديد', 'New user'], roles_perms: ['الأدوار والصلاحيات', 'Roles & permissions'], audit: ['سجل النشاط', 'Activity log'], assigned_projects: ['المشاريع المسندة', 'Assigned projects'],
  r_admin: ['مدير النظام', 'Administrator'], r_manager: ['مدير مشاريع', 'Project manager'], r_accountant: ['محاسب', 'Accountant'], r_engineer: ['مهندس موقع', 'Site engineer'], r_fleet: ['مسؤول آليات', 'Fleet officer'], r_viewer: ['مشاهد', 'Viewer'],
  perm_none: ['لا شيء', 'None'], perm_r: ['عرض', 'View'], perm_w: ['عرض وتعديل', 'Edit'], add_role: ['دور جديد', 'New role'], engineer_note: ['مهندس الموقع يرى فقط المشاريع المسندة إليه.', 'Site engineers only see projects assigned to them.'],
  mod_dashboard: ['لوحة التحكم', 'Dashboard'], mod_projects: ['المشاريع', 'Projects'], mod_equipment: ['الآليات', 'Equipment'], mod_accounting: ['الحسابات', 'Accounting'], mod_payroll: ['الرواتب', 'Payroll'], mod_reports: ['تقارير الموقع', 'Site reports'], mod_notices: ['التبليغات', 'Notices'], mod_users: ['المستخدمين', 'Users'], mod_settings: ['الإعدادات', 'Settings'],
  new_password: ['كلمة مرور جديدة', 'New password'], current_password: ['كلمة المرور الحالية', 'Current password'], leave_blank: ['اتركها فارغة إذا لا تريد تغييرها', 'Leave blank to keep'], language: ['اللغة', 'Language'],
  // settings
  company: ['بيانات الشركة', 'Company profile'], company_name: ['اسم الشركة', 'Company name'], company_name_en: ['الاسم بالإنجليزي', 'Name in English'], address: ['العنوان', 'Address'],
  currency: ['العملة', 'Currency'], brand_color: ['لون التقارير', 'Report colour'], logo: ['الشعار', 'Logo'], upload_logo: ['رفع الشعار', 'Upload logo'],
  report_tpl: ['قالب التقارير', 'Report template'], header_note: ['سطر تحت العنوان', 'Header line'], footer_note: ['تذييل الصفحة', 'Page footer'], signatures: ['التواقيع أسفل التقرير', 'Signature boxes'],
  show_logo: ['إظهار الشعار', 'Show logo'], preview: ['معاينة', 'Preview'], email_status: ['البريد الإلكتروني', 'Email'], email_on: ['مفعّل: الإشعارات تُرسل بالإيميل أيضًا.', 'On: notifications are also emailed.'],
  email_off: ['غير مفعّل. أضف إعدادات SMTP في ملف ‎.env‎ لتفعيل إرسال الإيميلات (راجع README).', 'Off. Add SMTP settings to .env to send emails (see README).'],
  printed: ['تاريخ الإصدار', 'Issued'], page_of: ['صفحة', 'Page'],
};
let lang = localStorage.getItem('lang') || 'ar';
export const getLang = () => lang;
export function setLang(l) { lang = l; localStorage.setItem('lang', l); applyDir(); }
export function applyDir() { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }
export const t = (k) => (D[k] ? D[k][lang === 'ar' ? 0 : 1] : k);
applyDir();
