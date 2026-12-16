// Fills an EMPTY database with sample data so you can try the system. Run: npm run seed
// Sample logins (password for all: demo1234): manager@demo.local, accountant@demo.local,
// eng1@demo.local, eng2@demo.local, fleet@demo.local
import bcrypt from 'bcryptjs';
import { all, get, run, tx, setSetting, getSetting } from '../server/db.js';
import { postRent } from '../server/routes/extras.js';
import { projectCalc } from '../server/calc.js';
import { fuelAnalysis } from '../server/routes/fleet.js';
const fuelFlags = (eid) => { for (const l of fuelAnalysis(eid).logs) run('UPDATE fuel_logs SET rate = ?, flag = ? WHERE id = ?', l.calc_rate, l.flag, l.id); };

if (get('SELECT id FROM projects LIMIT 1')) { console.log('Database already has projects; seed skipped.'); process.exit(0); }

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const between = (a, b) => Math.round(a + rnd() * (b - a));
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const Y = now.getFullYear();

tx(() => {
  setSetting('company', { ...getSetting('company', {}), name: 'شركة الرافدين للمقاولات العامة', name_en: 'Al-Rafidain General Contracting', currency: 'IQD', address: 'بغداد - المنصور', phone: '07700000000', email: 'info@company.local', color: '#f26b1d', footer: 'شركة الرافدين للمقاولات العامة - بغداد' });
  setSetting('template', { header_note: 'تقرير صادر من نظام إدارة الشركة', footer_note: 'سري - للاستخدام الداخلي', show_logo: true, signature_1: 'مهندس الموقع', signature_2: 'مدير المشروع', signature_3: 'المدير العام', paper: 'A4' });

  const hash = bcrypt.hashSync('demo1234', 10);
  const U = {};
  for (const [k, name, role] of [['manager', 'م. أحمد كريم', 'manager'], ['accountant', 'سارة علي', 'accountant'], ['eng1', 'م. علي حسين', 'engineer'], ['eng2', 'م. زينب محمد', 'engineer'], ['fleet', 'حيدر جاسم', 'fleet']])
    U[k] = Number(run('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)', name, `${k}@demo.local`, hash, role).lastInsertRowid);

  const projects = [
    { code: 'PRJ-2026-001', name: 'مجمع سكني - حي الجامعة', type: 'contracting', client: 'هيئة الاستثمار', location: 'بغداد - الجامعة', contract_value: 4_800_000_000, start: addDays(today, -260), end: addDays(today, 200), status: 'active', tpl: 'building', lag: 6, eng: 'eng1' },
    { code: 'PRJ-2026-002', name: 'تأهيل طريق الدورة - المرحلة الثانية', type: 'contracting', client: 'أمانة بغداد', location: 'بغداد - الدورة', contract_value: 2_350_000_000, start: addDays(today, -180), end: addDays(today, 120), status: 'active', tpl: 'road', lag: 14, eng: 'eng2' },
    { code: 'SUP-2026-003', name: 'تجهيز رافعات شوكية لمعمل الإسمنت', type: 'supply', client: 'الشركة العامة للإسمنت', location: 'كربلاء', contract_value: 960_000_000, start: addDays(today, -90), end: addDays(today, 60), status: 'active', tpl: 'supply', lag: -3, eng: 'eng1' },
    { code: 'PRJ-2025-014', name: 'بناية مدرسة 18 صف', type: 'contracting', client: 'مديرية تربية بغداد', location: 'بغداد - الكرخ', contract_value: 1_450_000_000, start: addDays(today, -520), end: addDays(today, -40), status: 'completed', tpl: 'building', lag: 0, eng: 'eng2', done: true },
    { code: 'PRJ-2027-001', name: 'مستشفى 100 سرير - تصاميم وتحضير', type: 'contracting', client: 'وزارة الصحة', location: 'بابل', contract_value: 12_000_000_000, start: addDays(today, 30), end: addDays(today, 900), status: 'planning', tpl: 'building', lag: 0, eng: 'eng2' },
  ];
  const TPL = {
    building: [['الأعمال التحضيرية وتهيئة الموقع', 5, [['تسوية الموقع', 1], ['السياج والكرفانات', 1]]], ['الحفريات والأسس', 15, [['الحفريات', 1], ['صب النظافة', 1], ['الأسس والقواعد', 3]]], ['الهيكل الخرساني', 30, [['أعمدة الطابق الأرضي', 1], ['سقف الطابق الأرضي', 1], ['الطابق الأول', 2], ['الطابق الثاني', 2]]], ['أعمال البناء والجدران', 12], ['الأعمال الكهربائية', 8], ['الأعمال الصحية والميكانيكية', 10], ['التشطيبات', 17, [['اللبخ', 1], ['الكاشي والسيراميك', 1], ['الصبغ', 1]]], ['الفحص والتسليم', 3]],
    road: [['المسح وتهيئة الموقع', 5], ['الأعمال الترابية', 20, [['الحفر', 1], ['الدفن والحدل', 1]]], ['طبقة السبيس', 15], ['شبكات تصريف الأمطار', 15], ['طبقات الإسفلت', 25, [['الطبقة الأساس', 1], ['الطبقة الرابطة', 1], ['الطبقة السطحية', 1]]], ['الأرصفة والمقرنص', 10], ['العلامات والإنارة', 7], ['الفحص والتسليم', 3]],
    supply: [['إعداد المواصفات والعروض', 10], ['التعاقد مع المورد', 10], ['التصنيع / التجهيز', 35], ['الشحن والتخليص', 20], ['التسليم والفحص', 15], ['التدريب والضمان', 10]],
  };
  const P = [];
  for (const p of projects) {
    const id = Number(run('INSERT INTO projects(code,name,type,client,location,manager_id,contract_value,start_date,end_date,status,scope) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      p.code, p.name, p.type, p.client, p.location, U.manager, p.contract_value, p.start, p.end, p.status,
      `نطاق العمل: ${p.name} لصالح ${p.client}.\n- تنفيذ الأعمال وفق المخططات والمواصفات المعتمدة.\n- توفير المواد والعمالة والآليات اللازمة.\n- الفحص والتسليم الأولي والنهائي.\nغير مشمول: الأثاث والتجهيزات الطبية/الخاصة ما لم يرد بأمر تغييري.`).lastInsertRowid);
    P.push({ ...p, id });
    run('INSERT INTO user_projects(user_id,project_id) VALUES(?,?)', U[p.eng], id);
    const span = (new Date(p.end) - new Date(p.start)) / 864e5;
    const tpl = TPL[p.tpl]; let acc = 0;
    const budgetTotal = p.contract_value * 0.82;
    tpl.forEach(([name, w, children], i) => {
      const s0 = i ? Math.round(span * acc / 100 * 0.85) : 0, e0 = i === tpl.length - 1 ? span : Math.max(Math.round(span * Math.min(100, acc + w * 1.6) / 100), s0 + 5);
      acc += w;
      const st = addDays(p.start, s0), en = addDays(p.start, e0);
      const prog = (s, e) => { if (p.done) return 100; const t = new Date(today), a = new Date(s), b = new Date(e); const pl = t >= b ? 100 : t < a ? 0 : 100 * (t - a) / (b - a); return Math.max(0, Math.min(100, Math.round(pl - p.lag + (rnd() * 8 - 4)))); };
      const pid = Number(run('INSERT INTO wbs_items(project_id,name,weight,budget,start_date,end_date,actual_progress,sort) VALUES(?,?,?,?,?,?,?,?)', id, name, w, children ? 0 : Math.round(budgetTotal * w / 100), st, en, children ? 0 : prog(st, en), i).lastInsertRowid);
      if (children) {
        const tw = children.reduce((a, c) => a + c[1], 0), cs = (new Date(en) - new Date(st)) / 864e5; let ca = 0;
        children.forEach(([cn, cw], j) => {
          const a = addDays(st, Math.round(cs * ca / tw)); ca += cw; const b = addDays(st, Math.round(cs * ca / tw));
          run('INSERT INTO wbs_items(project_id,parent_id,name,weight,budget,start_date,end_date,actual_progress,sort) VALUES(?,?,?,?,?,?,?,?,?)', id, pid, cn, cw, Math.round(budgetTotal * w / 100 * cw / tw), a, b, prog(a, b), j);
        });
      }
    });
    run('INSERT INTO project_log(project_id,user_id,text,created_at) VALUES(?,?,?,?)', id, U.manager, 'إنشاء المشروع وتجزئة العمل', p.start + ' 09:00:00');
  }

  // Equipment fleet
  const cats = [['رافعة برجية', 'Liebherr', 'Crane'], ['كرين متحرك', 'Tadano', 'Crane'], ['شفل', 'CAT', '950H'], ['حفارة', 'Komatsu', 'PC220'], ['قلاب', 'Mercedes', 'Actros'], ['حادلة', 'Dynapac', 'CA250'], ['كريدر', 'CAT', '140K'], ['خباطة كونكريت', 'Putzmeister', 'Mixer'], ['مولدة', 'Perkins', '250KVA'], ['رافعة شوكية', 'Toyota', '8FD']];
  const statuses = ['working', 'working', 'working', 'working', 'idle', 'maintenance', 'working', 'broken'];
  const active = P.filter(p => p.status === 'active');
  const E = [];
  for (let i = 0; i < 28; i++) {
    const [cat, make, model] = cats[i % cats.length];
    const st = statuses[i % statuses.length];
    const prj = st === 'working' ? active[i % active.length] : null;
    const ns = addDays(today, between(-10, 60));
    const id = Number(run(`INSERT INTO equipment(code,name,category,make,model,year,plate,status,current_project_id,current_location,operator,purchase_date,purchase_cost,daily_rate,meter_hours,next_service_date,next_service_hours) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      `EQ-${pad(i + 1).padStart(3, '0')}`, `${cat} ${make}`, cat, make, model, between(2012, 2024), `${between(10000, 99999)} بغداد`, st, prj?.id ?? null, prj ? prj.location : 'ساحة الآليات - المقر', ['عباس', 'كاظم', 'مصطفى', 'رعد', 'سجاد'][i % 5], `${between(2015, 2024)}-0${between(1, 9)}-15`,
      between(40, 600) * 1_000_000, between(15, 90) * 10_000, between(1500, 12000), ns, null).lastInsertRowid);
    E.push({ id, prj, cat });
    run('INSERT INTO equipment_moves(equipment_id,from_text,to_project_id,to_location,date,note,user_id) VALUES(?,?,?,?,?,?,?)', id, 'ساحة الآليات - المقر', prj?.id ?? null, prj ? prj.location : 'ساحة الآليات - المقر', addDays(today, -between(20, 200)), 'نقل للعمل', U.fleet);
    for (let k = 0; k < between(1, 4); k++) {
      const d = addDays(today, -between(5, 320)); const cost = between(2, 40) * 100_000;
      const type = ['preventive', 'corrective', 'breakdown', 'inspection'][between(0, 3)];
      const desc = { preventive: 'تبديل دهن وفلاتر', corrective: 'تصليح منظومة هيدروليك', breakdown: 'عطل محرك وتبديل قطع', inspection: 'فحص دوري' }[type];
      const tid = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,equipment_id,project_id,source,created_by) VALUES('expense',?,?,?,?,?,?,'maintenance',?)`, d, cost, 'صيانة', `EQ-${pad(i + 1).padStart(3, '0')} - ${desc}`, id, prj?.id ?? null, U.fleet).lastInsertRowid);
      run('INSERT INTO maintenance(equipment_id,date,type,description,parts,cost,performed_by,downtime_days,transaction_id,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)', id, d, type, desc, type === 'preventive' ? 'فلتر زيت، فلتر هواء، دهن محرك' : 'قطع غيار', cost, 'ورشة الشركة', between(0, 5), tid, U.fleet);
    }
    // monthly fuel + rental income for working machines
    // Fuel: monthly fills with hour-meter readings (litres / hours ~ the machine's normal rate); one machine shows an abnormal fill.
    const rate = between(8, 22), fills = [];
    for (let m = 1; m <= now.getMonth() + 1; m++) { const d = `${Y}-${pad(m)}-${pad(between(1, 27))}`; if (d <= today) fills.push(d); }
    const hrs = fills.map(() => between(90, 200));
    let meter = (get('SELECT meter_hours FROM equipment WHERE id = ?', id).meter_hours) - hrs.reduce((a, b) => a + b, 0);
    run('UPDATE equipment SET fuel_rate = ?, service_interval_hours = 250, service_interval_days = 90 WHERE id = ?', rate, id);
    fills.forEach((d, k) => {
      meter += hrs[k];
      const abnormal = i === 2 && k === fills.length - 1;
      const liters = Math.round(hrs[k] * rate * (abnormal ? 1.7 : 0.9 + rnd() * 0.2)), amount = liters * 750;
      const tid = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,equipment_id,project_id,party,source,created_by) VALUES('expense',?,?,?,?,?,?,?,'fuel',?)`, d, amount, 'وقود', `EQ-${pad(i + 1).padStart(3, '0')} - ${liters} لتر`, id, prj?.id ?? null, 'محطة وقود', U.fleet).lastInsertRowid);
      run('INSERT INTO fuel_logs(equipment_id,date,liters,price,amount,meter_hours,source,filled_by,project_id,transaction_id,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, d, liters, 750, amount, meter, 'محطة وقود', ['عباس', 'كاظم', 'مصطفى', 'رعد', 'سجاد'][i % 5], prj?.id ?? null, tid, U.fleet);
    });
    for (let m = 1; m <= now.getMonth() + 1; m++) {
      const d = `${Y}-${pad(m)}-${pad(between(1, 27))}`;
      if (d > today) continue;
      if (i % 3 === 0) run(`INSERT INTO transactions(kind,date,amount,category,description,equipment_id,party,created_by) VALUES('income',?,?,?,?,?,?,?)`, d, between(20, 70) * 100_000, 'إيجار آليات', 'تأجير الآلية لجهة خارجية', id, 'شركة النخيل', U.accountant);
    }
  }

  // Project ledger: materials, labour, subcontractors + client payments
  const ecats = [['مواد', 0.45], ['عمالة', 0.22], ['مقاولون ثانويون', 0.18], ['نقل', 0.05], ['مصاريف إدارية للمشروع', 0.04]];
  for (const p of P.filter(p => p.status !== 'planning')) {
    const c = calcEnd(p);
    const days = Math.max(1, (Math.min(new Date(today), new Date(p.end)) - new Date(p.start)) / 864e5);
    // The supply project spends faster than its progress, so the early-warning demo shows a cost warning.
    const spend = p.contract_value * (p.type === 'supply' ? 0.75 : 0.6) * (p.done ? 0.97 : projectCalc(p.id).total.actual / 100);
    for (const [cat, share] of ecats) {
      const n = between(5, 10);
      for (let k = 0; k < n; k++) {
        const d = addDays(p.start, Math.round(days * (k + rnd()) / n));
        const leaf = get('SELECT id FROM wbs_items w WHERE project_id = ? AND NOT EXISTS (SELECT 1 FROM wbs_items c WHERE c.parent_id = w.id) AND start_date <= ? ORDER BY start_date DESC LIMIT 1', p.id, d);
        run(`INSERT INTO transactions(kind,date,amount,category,description,project_id,wbs_id,party,created_by) VALUES('expense',?,?,?,?,?,?,?,?)`, d, Math.round(spend * share / n / 1000) * 1000, cat,
          { 'مواد': 'حديد وسمنت وحصو', 'عمالة': 'أجور عمال يومية', 'مقاولون ثانويون': 'مستخلص مقاول ثانوي', 'نقل': 'نقل مواد', 'مصاريف إدارية للمشروع': 'مصاريف موقع' }[cat], p.id, leaf?.id ?? null, cat === 'مواد' ? 'معمل حديد الشمال' : null, U.accountant);
      }
    }
    run(`INSERT INTO transactions(kind,date,amount,category,description,project_id,party,created_by) VALUES('income',?,?,?,?,?,?,?)`, addDays(p.start, 10), p.contract_value * 0.1, 'دفعة مقدمة', 'السلفة التشغيلية 10%', p.id, p.client, U.accountant);
    const certs = p.done ? 6 : Math.floor(days / 36);
    // Progress claims: 5% retention and 10% advance recovery; the latest claim of a running project is still unpaid.
    run('UPDATE projects SET retention_pct = 5, advance_pct = 10, payment_days = 30 WHERE id = ?', p.id);
    // Billed up to a little below the actual WBS progress, so a new claim at today's progress is positive.
    const share = p.done ? 0.9 / 6 : certs ? Math.max(0.02, (projectCalc(p.id).total.actual / 100 - 0.06) / certs) : 0;
    for (let k = 1; k <= certs; k++) {
      const date = addDays(p.start, Math.min(days, 36 * k)), gross = Math.round(p.contract_value * share / 1000) * 1000;
      const ret = Math.round(gross * 0.05), adv = Math.round(gross * 0.1), net = gross - ret - adv, unpaid = k === certs && !p.done;
      const cid = Number(run(`INSERT INTO claims(project_id,number,date,progress_pct,contract_total,gross_to_date,previous_gross,gross,retention_pct,retention,advance_pct,advance,net,approved_amount,status,submitted_date,due_date,approved_date,created_by)
        VALUES(?,?,?,?,?,?,?,?,5,?,10,?,?,?,?,?,?,?,?)`, p.id, k, date, Math.round(share * k * 1000) / 10, p.contract_value, gross * k, gross * (k - 1), gross, ret, adv, net, unpaid ? null : net,
        unpaid ? 'submitted' : 'paid', date, addDays(date, 30), unpaid ? null : addDays(date, 10), U.accountant).lastInsertRowid);
      if (!unpaid) {
        const pd = addDays(date, 20) > today ? today : addDays(date, 20);
        const tid = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,project_id,party,reference,source,created_by) VALUES('income',?,?,?,?,?,?,?,'claim',?)`, pd, net, 'مستخلص', `دفعة المستخلص رقم ${k} - ${p.name}`, p.id, p.client, `مستخلص ${k}`, U.accountant).lastInsertRowid);
        run('INSERT INTO claim_payments(claim_id,date,amount,method,reference,transaction_id,created_by) VALUES(?,?,?,?,?,?,?)', cid, pd, net, 'تحويل مصرفي', `TRF-${p.id}${k}`, tid, U.accountant);
      }
    }
  }
  function calcEnd() { return null; }

  // General company expenses
  for (let m = 1; m <= now.getMonth() + 1; m++) {
    for (const [cat, amt, desc] of [['إيجار ومكتب', 6_000_000, 'إيجار المقر'], ['مركبات', between(20, 40) * 100_000, 'سيارات الإدارة'], ['رسوم وضرائب', between(10, 30) * 100_000, 'رسوم حكومية'], ['خدمات', between(8, 15) * 100_000, 'كهرباء وإنترنت ومولدة']])
      run(`INSERT INTO transactions(kind,date,amount,category,description,created_by) VALUES('expense',?,?,?,?,?)`, `${Y}-${pad(m)}-05` > today ? today : `${Y}-${pad(m)}-05`, amt, cat, desc, U.accountant);
  }

  // Employees and payroll
  const jobs = [['مهندس مدني', 'الهندسة', 2_200_000], ['مهندس كهرباء', 'الهندسة', 2_000_000], ['محاسب', 'الحسابات', 1_500_000], ['مشرف موقع', 'المواقع', 1_300_000], ['سائق آلية', 'الآليات', 1_000_000], ['ميكانيكي', 'الآليات', 1_100_000], ['حارس', 'الخدمات', 700_000], ['مدير إداري', 'الإدارة', 3_000_000]];
  const names = ['علي حسين', 'زينب محمد', 'سارة علي', 'حيدر جاسم', 'عباس كريم', 'كاظم ناصر', 'مصطفى عادل', 'رعد سلمان', 'سجاد فلاح', 'نور الهدى', 'محمد جواد', 'ياسر عبد', 'حسن فاضل', 'مريم قاسم', 'أحمد كريم', 'عمار طالب'];
  names.forEach((n, i) => { const [job, dep, sal] = jobs[i % jobs.length]; run('INSERT INTO employees(name,job_title,department,phone,base_salary,allowances,hire_date,status,project_id) VALUES(?,?,?,?,?,?,?,?,?)', n, job, dep, `0770${between(1000000, 9999999)}`, sal, Math.round(sal * 0.15), `${between(2016, 2025)}-0${between(1, 9)}-01`, 'active', dep === 'المواقع' || dep === 'الهندسة' ? active[i % active.length].id : null); });
  const emps = all('SELECT * FROM employees');
  for (let m = 1; m <= now.getMonth(); m++) {
    const period = `${Y}-${pad(m)}`;
    const rid = Number(run('INSERT INTO payroll_runs(period,created_by) VALUES(?,?)', period, U.accountant).lastInsertRowid);
    let total = 0;
    for (const e of emps) { const ot = rnd() < 0.3 ? between(1, 3) * 50_000 : 0, ded = rnd() < 0.15 ? 50_000 : 0, net = e.base_salary + e.allowances + ot - ded; total += net; run('INSERT INTO payroll_lines(run_id,employee_id,employee_name,base,allowances,overtime,deductions,net) VALUES(?,?,?,?,?,?,?,?)', rid, e.id, e.name, e.base_salary, e.allowances, ot, ded, net); }
    const last = new Date(Date.UTC(Y, m, 0)).toISOString().slice(0, 10);
    const tid = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,source,created_by) VALUES('expense',?,?,?,?,'payroll',?)`, last, total, 'رواتب', `رواتب شهر ${period}`, U.accountant).lastInsertRowid);
    run("UPDATE payroll_runs SET total = ?, status = 'posted', transaction_id = ? WHERE id = ?", total, tid, rid);
  }

  // Daily reports for the last 10 days
  const weather = ['مشمس', 'غائم جزئيًا', 'مغبر', 'ممطر خفيف'];
  const work = ['صب سقف الطابق الثاني بمساحة 450 م²', 'استمرار أعمال البناء بالطابق الأول', 'حدل طبقة السبيس للمقطع 2+300 إلى 2+800', 'نصب أنابيب تصريف قطر 600 ملم بطول 120 م', 'استلام 3 رافعات شوكية في ميناء أم قصر', 'تسليح أعمدة الطابق الثالث'];
  const issues = ['', '', 'تأخر وصول الحديد من المورد يومين', '', 'عطل في الخباطة EQ-008 أوقف الصب ساعتين', ''];
  for (let d = 10; d >= 0; d--) {
    const date = addDays(today, -d);
    for (const p of active) {
      if (d === 0 && p.eng === 'eng2') continue; // one report still missing today
      const k = between(0, 5);
      run(`INSERT INTO daily_reports(project_id,user_id,date,weather,manpower,equipment_used,work_done,plan_tomorrow,issues,safety,status,reviewed_by,reviewed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        p.id, U[p.eng], date, weather[between(0, 3)], between(18, 65), 'شفل 1، قلاب 3، خباطة 1', work[k], 'استمرار العمل حسب الجدول', issues[k] || null, 'لا توجد حوادث', d > 2 ? 'approved' : 'submitted', d > 2 ? U.manager : null, d > 2 ? date + ' 20:00:00' : null);
    }
  }

  // Change orders on the first project: one approved by the client, one waiting.
  run("INSERT INTO change_orders(project_id,number,title,description,reason,amount,cost,days,status,client_ref,submitted_date,decision_date,created_by) VALUES(?,1,?,?,?,?,?,?,'approved',?,?,?,?)",
    P[0].id, 'إضافة طابق خدمات للبلوك C', 'إنشاء طابق خدمات إضافي بمساحة 450 م2 حسب طلب العميل', 'طلب العميل', 180_000_000, 138_000_000, 30, 'كتاب الهيئة 1123', addDays(today, -35), addDays(today, -20), U.manager);
  run("INSERT INTO change_orders(project_id,number,title,description,reason,amount,cost,days,status,submitted_date,created_by) VALUES(?,2,?,?,?,?,?,?,'submitted',?,?)",
    P[0].id, 'تغيير نوع الكاشي للممرات', 'استبدال الكاشي المحلي بسيراميك مستورد للممرات العامة', 'تعديل مواصفات', 42_000_000, 31_000_000, 0, addDays(today, -6), U.manager);
  setSetting('approval', { threshold: 25_000_000 });
  run("INSERT INTO expense_requests(date,amount,category,description,party,project_id,requested_by) VALUES(?,?,?,?,?,?,?)", today, 38_500_000, 'مواد', 'شراء حديد تسليح 40 طن', 'معمل حديد الشمال', P[0].id, U.eng1);

  // Procurement: catalog, suppliers, orders already received into the stores, open requests; subcontractors.
  const IT = {};
  for (const [k, code, name, unit, cat, min] of [['reb', 'M-001', 'حديد تسليح 16 ملم', 'طن', 'حديد', 10], ['reb12', 'M-002', 'حديد تسليح 12 ملم', 'طن', 'حديد', 8], ['cem', 'M-010', 'سمنت مقاوم', 'كيس', 'سمنت', 400],
    ['sand', 'M-020', 'رمل', 'م3', 'ركام', 40], ['grav', 'M-021', 'حصو', 'م3', 'ركام', 40], ['brick', 'M-030', 'طابوق جمهوري', 'ألف طابوقة', 'بناء', 20], ['cab', 'E-001', 'كيبل 4×16 ملم', 'متر', 'كهرباء', 200], ['dsl', 'F-001', 'زيت محركات 15W40', 'لتر', 'زيوت', 100]])
    IT[k] = Number(run('INSERT INTO items(code,name,unit,category,min_qty) VALUES(?,?,?,?,?)', code, name, unit, cat, min).lastInsertRowid);
  const SP = {};
  for (const [k, name, cat, phone] of [['iron', 'معمل حديد الشمال', 'حديد', '07701112233'], ['cem', 'معمل سمنت الكوفة', 'سمنت', '07802223344'], ['agg', 'مقالع الرمادي للركام', 'ركام', '07503334455'], ['elec', 'شركة الضياء للمواد الكهربائية', 'كهرباء', '07714445566']])
    SP[k] = Number(run('INSERT INTO suppliers(name,category,phone) VALUES(?,?,?)', name, cat, phone).lastInsertRowid);
  const site = (p) => ['project', String(p.id), p.name];
  let poN = 0;
  const po = (sup, p, date, lines, recv) => {
    const [st, sr, sn] = p ? site(p) : ['location', 'المخزن', 'المخزن'];
    const id = Number(run('INSERT INTO purchase_orders(number,supplier_id,project_id,site_type,site_ref,site_name,date,status,created_by) VALUES(?,?,?,?,?,?,?,?,?)', ++poN, sup, p?.id ?? null, st, sr, sn, date, recv ? 'received' : 'sent', U.accountant).lastInsertRowid);
    for (const [it, qty, price] of lines) {
      const item = get('SELECT name, unit FROM items WHERE id = ?', it);
      run('INSERT INTO po_lines(po_id,item_id,description,qty,unit,price,received_qty) VALUES(?,?,?,?,?,?,?)', id, it, item.name, qty, item.unit, price, recv ? qty : 0);
      if (recv) run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,ref_type,ref_id,project_id,note,created_by) VALUES(?,?,?,?,?,?,'receipt',?,'po',?,?,?,?)", it, st, sr, sn, date, qty, price, id, p?.id ?? null, `استلام أمر الشراء ${poN}`, U.accountant);
    }
    return id;
  };
  const issue = (it, p, date, qty, note) => run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,project_id,note,created_by) VALUES(?,?,?,?,?,?,'issue',?,?,?)", it, 'project', String(p.id), p.name, date, -qty, p.id, note, U[p.eng]);
  const A = active;
  po(SP.iron, A[0], addDays(today, -40), [[IT.reb, 60, 1_050_000], [IT.reb12, 40, 1_030_000]], true);
  po(SP.cem, A[0], addDays(today, -25), [[IT.cem, 3000, 9_500]], true);
  po(SP.agg, A[0], addDays(today, -20), [[IT.sand, 200, 18_000], [IT.grav, 220, 22_000]], true);
  po(SP.cem, A[1], addDays(today, -15), [[IT.cem, 1200, 9_500]], true);
  po(SP.elec, null, addDays(today, -30), [[IT.cab, 1500, 14_000], [IT.dsl, 600, 4_500]], true);
  issue(IT.reb, A[0], addDays(today, -30), 48, 'صب سقف الطابق الثالث'); issue(IT.reb12, A[0], addDays(today, -28), 25, 'أعمدة الطابق الرابع');
  issue(IT.cem, A[0], addDays(today, -10), 2750, 'صب ولبخ'); issue(IT.sand, A[0], addDays(today, -8), 120, 'خرسانة'); issue(IT.cem, A[1], addDays(today, -5), 650, 'أرصفة');
  po(SP.iron, A[0], addDays(today, -2), [[IT.reb, 30, 1_060_000]], false);
  const pr = (p, by, status, lines, note, daysAgo) => {
    const n = (get('SELECT MAX(number) n FROM purchase_requests').n || 0) + 1;
    const id = Number(run('INSERT INTO purchase_requests(number,project_id,site_type,site_ref,site_name,date,needed_by,priority,status,notes,requested_by,decided_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      n, p.id, 'project', String(p.id), p.name, addDays(today, -daysAgo), addDays(today, 5), status === 'pending' ? 'high' : 'normal', status, note, by, status === 'pending' ? null : U.manager).lastInsertRowid);
    for (const [it, qty, price] of lines) { const item = get('SELECT name, unit FROM items WHERE id = ?', it); run('INSERT INTO pr_lines(pr_id,item_id,description,qty,unit,est_price) VALUES(?,?,?,?,?,?)', id, it, item.name, qty, item.unit, price); }
  };
  pr(A[0], U.eng1, 'ordered', [[IT.reb, 30, 1_050_000]], 'لسقف الطابق الخامس', 4);
  pr(A[0], U.eng1, 'pending', [[IT.cem, 1500, 9_500], [IT.brick, 40, 210_000]], 'السمنت قارب على النفاد بالموقع', 1);
  pr(A[1], U.eng2, 'approved', [[IT.grav, 300, 22_000]], 'طبقة السبيس', 2);

  const SC = {};
  for (const [k, name, trade, phone] of [['el', 'شركة النور للمقاولات الكهربائية', 'كهرباء', '07709998877'], ['pl', 'مؤسسة الفرات للتأسيسات الصحية', 'صحيات', '07807776655'], ['as', 'شركة الجسر للإسفلت', 'إسفلت', '07505554433']])
    SC[k] = Number(run('INSERT INTO subcontractors(name,trade,phone) VALUES(?,?,?)', name, trade, phone).lastInsertRowid);
  const sub = (sc, p, title, value, pcts) => {
    const cid = Number(run('INSERT INTO subcontracts(subcontractor_id,project_id,title,scope,value,retention_pct,start_date,end_date,status,created_by) VALUES(?,?,?,?,?,5,?,?,?,?)', sc, p.id, title, title, value, p.start, p.end, 'active', U.manager).lastInsertRowid);
    let prev = 0;
    pcts.forEach((pc, i) => {
      const gross = Math.round(value * pc / 100 - prev); prev += gross;
      const ret = Math.round(gross * 0.05), paid = i < pcts.length - 1;
      run('INSERT INTO sub_claims(subcontract_id,number,date,progress_pct,gross,retention,net,status,paid_date,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)', cid, i + 1, addDays(today, -15 * (pcts.length - i)), pc, gross, ret, gross - ret, paid ? 'paid' : 'pending', paid ? addDays(today, -15 * (pcts.length - i) + 5) : null, U.accountant);
    });
    return cid;
  };
  const c1 = sub(SC.el, A[0], 'التأسيسات الكهربائية للبلوكات A و B', 420_000_000, [10, 25, 35]);
  const c2 = sub(SC.pl, A[0], 'التأسيسات الصحية والمجاري', 310_000_000, [15, 30]);
  const c3 = sub(SC.as, A[1], 'فرش طبقة الإسفلت السطحية', 650_000_000, [20, 40]);
  for (const [sc, c, q, ti, sa, cm] of [[SC.el, c1, 4, 3, 5, 'شغل نظيف بس متأخر أسبوع'], [SC.el, c1, 5, 4, 4, ''], [SC.pl, c2, 3, 3, 4, 'يحتاج متابعة بالفحص'], [SC.as, c3, 5, 5, 4, 'ممتاز']])
    run('INSERT INTO sub_ratings(subcontractor_id,subcontract_id,date,quality,time,safety,comment,created_by) VALUES(?,?,?,?,?,?,?,?)', sc, c, addDays(today, -between(3, 40)), q, ti, sa, cm || null, U.manager);

  // Fuel flags, documents with expiry dates, GPS positions.
  for (const e of E) fuelFlags(e.id);
  E.forEach((e, i) => {
    const code = `EQ-${pad(i + 1).padStart(3, '0')}`;
    run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,issue_date,expiry_date,created_by) VALUES('equipment',?,?,?,?,?,?,?,?)", String(e.id), 'registration', 'سنوية الآلية', `${between(100000, 999999)}`, 'مديرية المرور', addDays(today, -300 + i), addDays(today, i === 1 ? 12 : i === 4 ? -3 : between(40, 330)), U.fleet);
    if (i % 2 === 0) run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,issue_date,expiry_date,created_by) VALUES('equipment',?,?,?,?,?,?,?,?)", String(e.id), 'insurance', 'تأمين الآلية', `INS-${code}`, 'شركة التأمين الوطنية', addDays(today, -200), addDays(today, i === 6 ? 20 : between(60, 300)), U.fleet);
    if (e.prj) { const base = [[33.2797, 44.3786], [33.3406, 44.4009], [32.6160, 44.0249]][active.indexOf(e.prj) % 3]; run('UPDATE equipment SET gps_device = ?, gps_lat = ?, gps_lng = ?, gps_speed = ?, gps_at = ? WHERE id = ?', `86${between(1000000000000, 9999999999999)}`, base[0] + (rnd() - 0.5) * 0.004, base[1] + (rnd() - 0.5) * 0.004, i % 4 ? 0 : between(5, 30), `${today} 0${between(7, 9)}:${pad(between(10, 59))}:00`, e.id); }
  });
  for (const emp of all("SELECT id, name, job_title FROM employees WHERE job_title LIKE '%سائق%' OR job_title LIKE '%مشغل%' LIMIT 6"))
    run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issue_date,expiry_date,created_by) VALUES('employee',?,?,?,?,?,?,?)", String(emp.id), 'operator_license', 'إجازة سوق / تشغيل', `DL-${between(10000, 99999)}`, addDays(today, -700), addDays(today, between(-5, 400)), U.accountant);
  run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,amount,issue_date,expiry_date,created_by) VALUES('project',?,?,?,?,?,?,?,?,?)", String(P[0].id), 'guarantee', 'خطاب ضمان حسن التنفيذ 5%', 'LG-2026-118', 'مصرف الرافدين', P[0].contract_value * 0.05, addDays(today, -260), addDays(today, 25), U.accountant);
  run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,amount,issue_date,expiry_date,created_by) VALUES('project',?,?,?,?,?,?,?,?,?)", String(P[0].id), 'guarantee', 'خطاب ضمان السلفة التشغيلية', 'LG-2026-119', 'مصرف الرافدين', P[0].contract_value * 0.1, addDays(today, -260), addDays(today, 140), U.accountant);
  run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,issue_date,created_by) VALUES('project',?,?,?,?,?,?,?)", String(P[0].id), 'contract', 'عقد المقاولة الأصلي', 'C-2026-044', 'هيئة الاستثمار', P[0].start, U.manager);
  run("INSERT INTO documents(owner_type,owner_id,kind,title,number,issuer,issue_date,expiry_date,created_by) VALUES('company',NULL,?,?,?,?,?,?,?)", 'registration', 'هوية تصنيف المقاولين', 'CL-1-2219', 'وزارة التخطيط', addDays(today, -340), addDays(today, 26), 1);
  setSetting('fleet', { fuel_tolerance: 30, gps_key: 'demo-gps-key-change-me' });

  // Attendance: work-site circles for the active projects and the HQ, and the engineers' employee records linked to their accounts.
  const geo = [[33.2797, 44.3786], [33.3406, 44.4009], [32.6160, 44.0249], [33.3000, 44.3500], [33.2500, 44.4000]];
  P.forEach((p, i) => { if (p.status !== 'completed') run('UPDATE projects SET geo_lat = ?, geo_lng = ?, geo_radius = ? WHERE id = ?', geo[i % geo.length][0], geo[i % geo.length][1], 300, p.id); });
  setSetting('site_geo', { 'مقر الشركة': { lat: 33.3128, lng: 44.3615, radius: 150 } });
  for (const [k, name, job] of [['eng1', 'م. علي حسين', 'مهندس موقع'], ['eng2', 'م. زينب محمد', 'مهندس موقع']]) {
    const pid = P.find((p) => p.eng === k && p.status === 'active')?.id;
    run("INSERT INTO employees(name,job_title,department,base_salary,allowances,status,project_id,user_id) VALUES(?,?,?,?,?,'active',?,?)", name, job, 'الهندسة', 1_500_000, 225_000, pid, U[k]);
  }
  const accEmp = Number(run("INSERT INTO employees(name,job_title,department,base_salary,allowances,status,work_location,user_id) VALUES(?,?,?,?,?,'active',?,?)", 'سارة علي', 'محاسبة', 'الحسابات', 1_200_000, 180_000, 'مقر الشركة', U.accountant).lastInsertRowid);
  for (let d = 6; d >= 1; d--) {
    const date = addDays(today, -d);
    run("INSERT INTO attendance(user_id,employee_id,site_type,site_ref,site_name,date,check_in,in_lat,in_lng,in_dist,in_acc,check_out,out_lat,out_lng,out_dist,out_acc) VALUES(?,?,'location','مقر الشركة','مقر الشركة',?,?,33.3129,44.3616,14,12,?,33.3128,44.3615,6,10)", U.accountant, accEmp, date, `${date} 08:0${d}:00`, `${date} 16:1${d}:00`);
  }

  run('INSERT INTO notices(title,body,priority,created_by) VALUES(?,?,?,?)', 'اجتماع شهري لمدراء المشاريع', 'يوم الأحد الساعة 10 صباحًا في المقر. يرجى تجهيز تقرير الإنجاز.', 'normal', 1);
  run('INSERT INTO notices(title,body,project_id,priority,created_by) VALUES(?,?,?,?,?)', 'تعليمات السلامة', 'الالتزام بلبس الخوذة والحزام في كل الأوقات. أي مخالفة تُسجّل.', P[0].id, 'high', U.manager);
  // Spare parts store, parts used in maintenance, a hired machine, a shared machine, and some dollar entries.
  {
    const sup = Number(run('INSERT INTO suppliers(name,category,phone) VALUES(?,?,?)', 'شركة الرافد لقطع الغيار', 'قطع غيار', '07709998877').lastInsertRowid);
    const parts = [['SP-001', 'فلتر زيت محرك', 'قطعة', 10, 40, 35_000], ['SP-002', 'فلتر هواء', 'قطعة', 6, 24, 60_000], ['SP-003', 'فلتر ديزل', 'قطعة', 10, 40, 28_000],
      ['SP-004', 'فلتر هيدروليك', 'قطعة', 4, 16, 95_000], ['SP-005', 'بطارية 200 أمبير', 'قطعة', 2, 6, 310_000], ['SP-006', 'سير مروحة', 'قطعة', 4, 12, 45_000], ['SP-007', 'شحم', 'كغم', 20, 120, 6_000]];
    const ids = {};
    const poId = Number(run("INSERT INTO purchase_orders(number,supplier_id,site_type,site_ref,site_name,date,status,created_by) VALUES((SELECT COALESCE(MAX(number),0)+1 FROM purchase_orders),?,?,?,?,?,'received',?)", sup, 'location', 'المخزن', 'المخزن', addDays(today, -50), U.accountant).lastInsertRowid);
    let poTotal = 0;
    for (const [code, name, unit, min, qty, price] of parts) {
      ids[code] = Number(run('INSERT INTO items(code,name,unit,category,min_qty) VALUES(?,?,?,?,?)', code, name, unit, 'قطع غيار', min).lastInsertRowid);
      run('INSERT INTO po_lines(po_id,item_id,description,qty,unit,price,received_qty) VALUES(?,?,?,?,?,?,?)', poId, ids[code], name, qty, unit, price, qty);
      run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,ref_type,ref_id,note,created_by) VALUES(?,?,?,?,?,?,'receipt',?,'po',?,?,?)", ids[code], 'location', 'المخزن', 'المخزن', addDays(today, -50), qty, price, poId, 'استلام قطع غيار', U.accountant);
      poTotal += qty * price;
    }
    run("INSERT INTO transactions(kind,date,amount,category,description,party,source,created_by) VALUES('expense',?,?,?,?,?,'po',?)", addDays(today, -50), poTotal, 'قطع غيار', 'شراء قطع غيار للمخزن', 'شركة الرافد لقطع الغيار', U.accountant);
    // Preventive services of the last 40 days take filters and grease from the store.
    for (const m of all("SELECT m.id, m.date, e.code, e.current_project_id FROM maintenance m JOIN equipment e ON e.id = m.equipment_id WHERE m.type = 'preventive' AND m.date >= ? ORDER BY m.date", addDays(today, -40))) {
      const used = [['SP-001', 1], ['SP-003', 1], ['SP-007', 2]];
      let cost = 0; const names = [];
      for (const [code, q] of used) {
        const price = parts.find((x) => x[0] === code)[5];
        run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,ref_type,ref_id,project_id,note,created_by) VALUES(?,?,?,?,?,?,'maintenance',?,'maintenance',?,?,?,?)", ids[code], 'location', 'المخزن', 'المخزن', m.date, -q, price, m.id, m.current_project_id, `صيانة ${m.code}`, U.fleet);
        cost += q * price; names.push(`${parts.find((x) => x[0] === code)[1]} × ${q}`);
      }
      run('UPDATE maintenance SET parts_cost = ?, parts = ? WHERE id = ?', cost, names.join('، '), m.id);
    }
    // A hired machine (rent posted monthly) and a machine shared with partners.
    const eqs = all("SELECT id, code FROM equipment WHERE status != 'sold' ORDER BY id");
    run("UPDATE equipment SET ownership = 'rented', rent_amount = 4500000, rent_period = 'month', rent_party = 'شركة البصرة لتأجير المعدات', rent_start = ? WHERE id = ?", addDays(today, -120), eqs[5].id);
    run("UPDATE equipment SET ownership = 'partnership' WHERE id = ?", eqs[3].id);
    run('INSERT INTO equipment_partners(equipment_id,name,share_pct,phone) VALUES(?,?,?,?)', eqs[3].id, 'حسين عبد الأمير', 30, '07701234567');
    run('INSERT INTO equipment_partners(equipment_id,name,share_pct,phone) VALUES(?,?,?,?)', eqs[3].id, 'مؤسسة الفرات', 20, '07807654321');
    postRent(today);
    // Dollar entries: machine hire to a foreign company and an imported part.
    const usd = 1310;
    for (const [kind, daysAgo, amt, cat, desc, party, eq] of [['income', 70, 6000, 'إيجار آليات', 'تأجير رافعة لشركة أجنبية - شهر', 'Gulf Energy Services', eqs[0].id], ['income', 38, 6000, 'إيجار آليات', 'تأجير رافعة لشركة أجنبية - شهر', 'Gulf Energy Services', eqs[0].id],
      ['income', 8, 6000, 'إيجار آليات', 'تأجير رافعة لشركة أجنبية - شهر', 'Gulf Energy Services', eqs[0].id], ['expense', 45, 2400, 'قطع غيار', 'مضخة هيدروليك مستوردة', 'Dubai Heavy Parts', eqs[2].id], ['expense', 15, 850, 'مصاريف إدارية', 'اشتراك برنامج تتبع GPS', 'Traccar Cloud', null]])
      run(`INSERT INTO transactions(kind,date,amount,currency,orig_amount,fx_rate,category,description,party,equipment_id,source,created_by) VALUES(?,?,?,'USD',?,?,?,?,?,?,'manual',?)`, kind, addDays(today, -daysAgo), amt * usd, amt, usd, cat, desc, party, eq, U.accountant);
  }
});
// Progress snapshots a week ago, so the weekly report shows this week's progress.
for (const p of all("SELECT id FROM projects WHERE status = 'active'")) {
  const c = projectCalc(p.id).total;
  run('INSERT OR REPLACE INTO progress_snapshots(project_id, date, planned, actual, cost) VALUES(?,?,?,?,?)', p.id, addDays(today, -7), Math.max(0, c.planned - 1.5), Math.max(0, c.actual - (0.8 + (p.id % 3) * 0.6)), c.cost * 0.97);
}
console.log('Sample data added. Sample logins (password demo1234): manager@demo.local, accountant@demo.local, eng1@demo.local, eng2@demo.local, fleet@demo.local');
