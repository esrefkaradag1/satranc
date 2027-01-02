// lib/api-handlers/dues-reminder.ts
import { createClient } from "@supabase/supabase-js";

// lib/clubScope.ts
function normalizeClubKey(name) {
  return (name || "Merkez").trim().toLocaleLowerCase("tr-TR");
}

// lib/trainingGroupUtils.ts
function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}
function branchOfficeMatches(recordOffice, selectedOffice) {
  const selected = selectedOffice?.trim();
  const record = recordOffice?.trim();
  if (!selected) return true;
  if (!record) return false;
  return normalizeClubKey(record) === normalizeClubKey(selected);
}
function disciplineMatches(recordDiscipline, selectedDiscipline) {
  const selected = selectedDiscipline?.trim();
  const record = recordDiscipline?.trim();
  if (!selected) return true;
  if (!record) return false;
  return record.localeCompare(selected, "tr", { sensitivity: "accent" }) === 0;
}
function findTrainingGroupByName(groups, name, scope) {
  const trimmed = name.trim();
  if (!trimmed) return void 0;
  const matches = groups.filter((g) => g.name === trimmed);
  if (!matches.length) return void 0;
  if (scope?.branchOffice || scope?.discipline) {
    const scoped = matches.find(
      (g) => branchOfficeMatches(g.branchOffice, scope.branchOffice) && disciplineMatches(g.discipline, scope.discipline)
    );
    if (scoped) return scoped;
  }
  return matches[0];
}
function findTrainingGroupById(groups, id) {
  if (!id) return void 0;
  return groups.find((g) => g.id === id);
}
function findDisciplineBranch(branches, name, branchOffice) {
  const trimmed = name.trim();
  if (!trimmed) return void 0;
  if (branchOffice) {
    const match = branches.find((b) => b.name === trimmed && b.branchOffice === branchOffice);
    if (match) return match;
  }
  return branches.find((b) => b.name === trimmed);
}
function getGroupMonthlyFee(group, branches) {
  if (group.monthlyFee != null && group.monthlyFee > 0) return group.monthlyFee;
  const branch = findDisciplineBranch(branches, group.discipline, group.branchOffice);
  return branch?.monthlyFee ?? 0;
}
function applySiblingDiscount(baseFee, student) {
  const fee = Math.max(0, baseFee);
  if (student.isScholarshipStudent) {
    return { finalFee: 0, discountAmount: fee, discountPercent: fee > 0 ? 100 : 0, isScholarship: true };
  }
  if (!student.hasSiblingDiscount) {
    return { finalFee: fee, discountAmount: 0, discountPercent: 0, isScholarship: false };
  }
  const type = student.siblingDiscountType ?? "percent";
  if (type === "amount") {
    const amt = Math.max(0, student.siblingDiscountAmount ?? 0);
    const discountAmount2 = Math.min(fee, Math.round(amt));
    const discountPercent = fee > 0 ? Math.round(discountAmount2 / fee * 100) : 0;
    return {
      finalFee: Math.max(0, fee - discountAmount2),
      discountAmount: discountAmount2,
      discountPercent,
      isScholarship: false
    };
  }
  const pct = Math.min(100, Math.max(0, student.siblingDiscountPercent ?? 0));
  const discountAmount = Math.round(fee * pct / 100);
  return { finalFee: Math.max(0, fee - discountAmount), discountAmount, discountPercent: pct, isScholarship: false };
}
function getBaseMonthlyFeeForStudent(student, trainingGroups, disciplineBranches) {
  if (student.monthlyFee != null && student.monthlyFee > 0) return student.monthlyFee;
  const group = findTrainingGroupForStudent(student, trainingGroups);
  if (group) return getGroupMonthlyFee(group, disciplineBranches);
  const branch = findDisciplineBranch(disciplineBranches, student.branch ?? "", student.branchOffice);
  return branch?.monthlyFee ?? 0;
}
function isMonthBeforeRegistration(student, year, month) {
  const rd = student.registrationDate?.trim();
  if (!rd || rd.length < 7) return false;
  const regYear = parseInt(rd.slice(0, 4), 10);
  const regMonth = parseInt(rd.slice(5, 7), 10);
  if (!Number.isFinite(regYear) || !Number.isFinite(regMonth) || regMonth < 1 || regMonth > 12) {
    return false;
  }
  if (year < regYear) return true;
  if (year === regYear && month < regMonth) return true;
  return false;
}
function isMonthDuesWaived(student, year, month, trainingGroups, disciplineBranches) {
  if (student.registrationType === "package" || student.isScholarshipStudent) return false;
  if (isMonthBeforeRegistration(student, year, month)) return false;
  const due = getExpectedDueForMonth(student, year, month, trainingGroups, disciplineBranches);
  return due.isOverride && due.expected === 0;
}
function getExpectedDueForMonth(student, year, month, trainingGroups, disciplineBranches) {
  if (student.isScholarshipStudent) {
    return { expected: 0, baseFee: 0, discountAmount: 0, discountPercent: 0, isOverride: false, isScholarship: true };
  }
  const key = monthKey(year, month);
  const override = student.duesOverrides?.[key];
  if (override != null && override >= 0) {
    return { expected: override, baseFee: override, discountAmount: 0, discountPercent: 0, isOverride: true, isScholarship: false };
  }
  const baseFee = getBaseMonthlyFeeForStudent(student, trainingGroups, disciplineBranches);
  const { finalFee, discountAmount, discountPercent, isScholarship } = applySiblingDiscount(baseFee, student);
  return { expected: finalFee, baseFee, discountAmount, discountPercent, isOverride: false, isScholarship };
}
function findTrainingGroupForStudent(student, trainingGroups) {
  if (student.trainingGroupId) {
    const byId = findTrainingGroupById(trainingGroups, student.trainingGroupId);
    if (byId) return byId;
  }
  const groupName = (student.group ?? "").trim();
  if (!groupName) return void 0;
  return findTrainingGroupByName(trainingGroups, groupName, {
    branchOffice: student.branchOffice,
    discipline: student.branch
  });
}

// lib/salePaymentUtils.ts
function isPackageSaleCategory(category) {
  return category === "Paket" || category === "\xD6zel Ders";
}

// lib/transactionUtils.ts
function isDuesPaymentTransaction(t) {
  if (t.type !== "income") return false;
  if (isPackageSaleCategory(t.category)) return false;
  const cat = (t.category || "").trim().toLowerCase();
  return cat.includes("aidat");
}
function filterDuesTransactions(transactions, studentId) {
  return transactions.filter((t) => {
    if (studentId != null && String(t.studentId) !== String(studentId)) return false;
    return isDuesPaymentTransaction(t);
  });
}

// lib/duesCalendarUtils.ts
var MONTHS_TR = [
  "Ocak",
  "\u015Eubat",
  "Mart",
  "Nisan",
  "May\u0131s",
  "Haziran",
  "Temmuz",
  "A\u011Fustos",
  "Eyl\xFCl",
  "Ekim",
  "Kas\u0131m",
  "Aral\u0131k"
];
var MONTHS_TR_LOWER = MONTHS_TR.map((m) => m.toLocaleLowerCase("tr-TR"));
function parseDuesPeriodFromTransaction(t) {
  const desc = String(t.description || "").toLocaleLowerCase("tr-TR");
  for (let i = 0; i < MONTHS_TR_LOWER.length; i++) {
    const name = MONTHS_TR_LOWER[i];
    if (!name || !desc.includes(name)) continue;
    const yearMatch = desc.match(/\b(20\d{2})\b/);
    if (yearMatch) return { year: Number(yearMatch[1]), month: i + 1 };
  }
  const d = String(t.date || "").slice(0, 10);
  const m = /^(\d{4})-(\d{2})/.exec(d);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(m[1]), month };
}
function getDuesMonthCell(student, calendarYear, monthNum, paid, trainingGroups, disciplineBranches) {
  const beforeRegistration = isMonthBeforeRegistration(student, calendarYear, monthNum);
  const waivedMonth = isMonthDuesWaived(student, calendarYear, monthNum, trainingGroups, disciplineBranches);
  const studentPassive = student.status === "inactive";
  const dueInfo = getExpectedDueForMonth(student, calendarYear, monthNum, trainingGroups, disciplineBranches);
  const nowMonth = (/* @__PURE__ */ new Date()).getMonth() + 1;
  const nowYear = (/* @__PURE__ */ new Date()).getFullYear();
  const isFuture = calendarYear > nowYear || calendarYear === nowYear && monthNum > nowMonth;
  const frozenUnpaid = studentPassive && !beforeRegistration && student.registrationType !== "package" && !dueInfo.isScholarship && !waivedMonth && paid < dueInfo.expected;
  const noFeeConfigured = !beforeRegistration && !waivedMonth && !dueInfo.isScholarship && student.registrationType !== "package" && dueInfo.expected <= 0 && paid <= 0;
  const inactiveMonth = beforeRegistration || waivedMonth || frozenUnpaid || noFeeConfigured;
  const expected = inactiveMonth && !frozenUnpaid ? 0 : student.registrationType === "package" ? 0 : dueInfo.expected;
  const state = beforeRegistration ? "Kay\u0131t \xF6ncesi" : waivedMonth ? "Muaf" : frozenUnpaid ? "Dondu" : student.registrationType === "package" ? paid > 0 ? "\xD6dendi" : "Paket" : dueInfo.isScholarship ? "Burslu" : noFeeConfigured ? "\xDCcret yok" : isFuture && paid <= 0 ? "Bekliyor" : paid >= expected && expected > 0 ? "\xD6dendi" : paid > 0 ? "K\u0131smi" : "\xD6denmedi";
  const tone = beforeRegistration || waivedMonth || noFeeConfigured ? "bg-slate-900/50 border-slate-700/40 opacity-60" : frozenUnpaid ? "bg-slate-800/60 border-slate-500/50 opacity-80" : student.registrationType === "package" ? paid > 0 ? "bg-emerald-500/30 border-emerald-400/55 shadow-sm shadow-emerald-500/15" : "bg-slate-800/70 border-slate-600/70" : dueInfo.isScholarship ? "bg-emerald-500/20 border-emerald-400/40" : isFuture && paid <= 0 ? "bg-slate-800/70 border-slate-600/70" : paid >= expected && expected > 0 ? "bg-emerald-500/30 border-emerald-400/55 shadow-sm shadow-emerald-500/15" : paid > 0 ? "bg-amber-500/30 border-amber-400/55 shadow-sm shadow-amber-500/15" : "bg-rose-500/30 border-rose-400/55 shadow-sm shadow-rose-500/15";
  const stateColor = state === "Kay\u0131t \xF6ncesi" || state === "Muaf" || state === "Dondu" || state === "\xDCcret yok" ? "text-slate-500" : state === "\xD6dendi" ? "text-emerald-200" : state === "Burslu" ? "text-emerald-300" : state === "K\u0131smi" ? "text-amber-200" : state === "\xD6denmedi" ? "text-rose-200" : state === "Bekliyor" ? "text-slate-400" : state === "Paket" ? "text-indigo-300" : "text-slate-400";
  let amountLabel = "\u2014";
  if (frozenUnpaid) {
    amountLabel = `\u20BA${Number(dueInfo.expected).toLocaleString("tr-TR")}`;
  } else if (!inactiveMonth) {
    if (student.registrationType !== "package" && dueInfo.isScholarship) {
      amountLabel = "Burslu";
    } else if (student.registrationType === "package") {
      amountLabel = paid > 0 ? `\u20BA${Number(paid).toLocaleString("tr-TR")}` : "\u2014";
    } else {
      amountLabel = `\u20BA${Number(expected).toLocaleString("tr-TR")}`;
    }
  }
  const paidLabel = paid > 0 && student.registrationType !== "package" ? `Tahsil: \u20BA${Number(paid).toLocaleString("tr-TR")}` : null;
  const remainingLabel = !inactiveMonth && student.registrationType !== "package" && !dueInfo.isScholarship && expected > 0 && paid < expected && !isFuture ? `Kalan: \u20BA${Number(expected - paid).toLocaleString("tr-TR")}` : frozenUnpaid ? "Pasif \u2014 donduruldu" : null;
  return {
    monthLabel: MONTHS_TR[monthNum - 1] ?? String(monthNum),
    state,
    tone,
    stateColor,
    amountLabel,
    paidLabel,
    remainingLabel,
    note: student.duesOverrideNotes?.[monthKey(calendarYear, monthNum)]?.trim() || null,
    inactive: inactiveMonth
  };
}
function duesPaidByMonthForYear(transactions, studentId, calendarYear) {
  const map = {};
  for (let m = 1; m <= 12; m++) map[m] = 0;
  filterDuesTransactions(transactions, studentId).forEach((t) => {
    const period = parseDuesPeriodFromTransaction(t);
    if (!period || period.year !== calendarYear) return;
    map[period.month] = (map[period.month] || 0) + (t.amount || 0);
  });
  return map;
}

// lib/orgStructureDb.ts
function dbToDisciplineBranch(row) {
  const r = row;
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    branchOffice: String(r.branch_office ?? r.branchOffice ?? ""),
    monthlyFee: Number(r.monthly_fee ?? r.monthlyFee ?? 0) || 0,
    clubId: r.club_id != null ? String(r.club_id) : r.clubId != null ? String(r.clubId) : void 0
  };
}
function dbToTrainingGroup(row) {
  const r = row;
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    branchOffice: String(r.branch_office ?? r.branchOffice ?? ""),
    discipline: String(r.discipline ?? ""),
    monthlyFee: r.monthly_fee != null ? Number(r.monthly_fee) : r.monthlyFee != null ? Number(r.monthlyFee) : void 0,
    capacity: Number(r.capacity ?? 0) || 0,
    lessonSlots: Array.isArray(r.lesson_slots) ? r.lesson_slots : Array.isArray(r.lessonSlots) ? r.lessonSlots : [],
    coachIds: Array.isArray(r.coach_ids) ? r.coach_ids : Array.isArray(r.coachIds) ? r.coachIds : [],
    clubId: r.club_id != null ? String(r.club_id) : r.clubId != null ? String(r.clubId) : void 0
  };
}

// lib/homeworkDayUtils.ts
function istanbulDayKey(ref = /* @__PURE__ */ new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(ref);
}

// lib/whatsappTemplates.ts
var DEFAULT_WHATSAPP_TEMPLATES = [
  {
    id: "tpl-parent-login",
    key: "parent_login",
    name: "Veli Giri\u015F Bilgileri",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} i\xE7in {{kulup_adi}} \xF6\u011Frenci paneli giri\u015F bilgileri:

Kullan\u0131c\u0131 ad\u0131: {{kullanici_adi}}
\u015Eifre: {{sifre}}
Veli PIN: {{veli_pin}}

Giri\u015F: {{giris_linki}}

\u0130yi dersler.`
  },
  {
    id: "tpl-parent-consent",
    key: "parent_consent",
    name: "Veli Form Daveti",
    enabled: true,
    body: `Merhaba,

{{ogrenci_adi}} i\xE7in kul\xFCp kay\u0131t formunu onaylaman\u0131z ve dijital imzan\u0131z\u0131 eklemeniz gerekmektedir.

Form linki:
{{form_linki}}

Te\u015Fekk\xFCrler.`
  },
  {
    id: "tpl-lesson-present",
    key: "lesson_present",
    name: "Derse Kat\u0131ld\u0131",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} {{tarih}} tarihli derse kat\u0131ld\u0131: {{ders_adi}}

{{kulup_adi}}`
  },
  {
    id: "tpl-lesson-absent",
    key: "lesson_absent",
    name: "Derse Kat\u0131lmad\u0131",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} {{tarih}} tarihli derse kat\u0131lmad\u0131: {{ders_adi}}

{{kulup_adi}}`
  },
  {
    id: "tpl-lesson-start",
    key: "lesson_start",
    name: "Ders Ba\u015Flang\u0131c\u0131",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} i\xE7in canl\u0131 ders ba\u015Flad\u0131: {{ders_adi}}

Kat\u0131l\u0131m linki:
{{ders_linki}}

{{kulup_adi}}`
  },
  {
    id: "tpl-attendance",
    key: "attendance_reminder",
    name: "Yoklama Hat\u0131rlatma",
    enabled: false,
    body: `Merhaba {{veli_adi}},

{{tarih}} tarihli {{grup}} dersi i\xE7in yoklama al\u0131nm\u0131\u015Ft\u0131r.

{{kulup_adi}}`
  },
  {
    id: "tpl-training-done",
    key: "training_completed",
    name: "Antrenman Tamamland\u0131",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} bug\xFCnk\xFC antrenman\u0131n\u0131 tamamlad\u0131 ({{tarih}} {{saat}}).

Hedef: {{bulmaca_hedef}} bulmaca, {{mac_hedef}} ma\xE7
Yap\u0131lan: {{bulmaca_sayisi}} bulmaca, {{mac_sayisi}} ma\xE7

{{kulup_adi}}`
  },
  {
    id: "tpl-training-partial",
    key: "training_partial",
    name: "Antrenman K\u0131smi (23:00)",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} bug\xFCnk\xFC antrenman\u0131n\u0131 k\u0131smen yapt\u0131 ({{tarih}}).

Hedef: {{bulmaca_hedef}} bulmaca, {{mac_hedef}} ma\xE7
Yap\u0131lan: {{bulmaca_sayisi}} bulmaca, {{mac_sayisi}} ma\xE7

Eksik kalan k\u0131sm\u0131 tamamlamas\u0131n\u0131 hat\u0131rlatabilirsiniz.

{{kulup_adi}}`
  },
  {
    id: "tpl-training-missed",
    key: "training_incomplete",
    name: "Antrenman Yap\u0131lmad\u0131 (23:00)",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} bug\xFCnk\xFC antrenman\u0131n\u0131 yapmad\u0131 ({{tarih}}).

Hedef: {{bulmaca_hedef}} bulmaca, {{mac_hedef}} ma\xE7
Yap\u0131lan: {{bulmaca_sayisi}} bulmaca, {{mac_sayisi}} ma\xE7

L\xFCtfen platformda antrenman\u0131n\u0131 tamamlamas\u0131n\u0131 hat\u0131rlat\u0131n.

{{kulup_adi}}`
  },
  {
    id: "tpl-dues-reminder",
    key: "dues_reminder",
    name: "Aidat Hat\u0131rlatma",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} i\xE7in {{aidat_ayi}} aidat\u0131 ({{aidat_tutari}}) hen\xFCz g\xF6r\xFCnm\xFCyor. \xD6deme yapt\u0131ysan\u0131z bu mesaj\u0131 dikkate almay\u0131n.

{{kulup_adi}}`
  },
  {
    id: "tpl-dues-overdue",
    key: "dues_overdue",
    name: "Aidat Gecikti",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} i\xE7in {{aidat_ayi}} aidat\u0131n\u0131n ({{aidat_tutari}}) \xF6deme g\xFCn\xFC ge\xE7ti. Bilginize sunar\u0131z.

{{kulup_adi}}`
  },
  {
    id: "tpl-tournament-invite",
    key: "tournament_invite",
    name: "Yeni Turnuva",
    enabled: true,
    body: `Merhaba {{veli_adi}},

{{ogrenci_adi}} "{{turnuva_adi}}" turnuvas\u0131na davetli.
Ba\u015Flang\u0131\xE7: {{turnuva_tarihi}}

Kat\u0131lmak i\xE7in \xF6\u011Frenci panelinde Turnuvalar sayfas\u0131n\u0131 a\xE7\u0131n.

{{kulup_adi}}`
  }
];
var SYSTEM_TEMPLATE_KEYS = new Set(
  DEFAULT_WHATSAPP_TEMPLATES.map((t) => t.key)
);

// lib/api-handlers/dues-reminder.ts
import { loadDeliveryChannel, loadWhatsAppConfig, sendStudentNotification } from "../../lib/trainingWhatsAppNotify.mjs";
var camelRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
function reminderDayNumber(value) {
  const n = parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n >= 1 && n <= 31 ? n : 1;
}
function duesNoticesForDay(student, todayIso) {
  const [y, m, d] = todayIso.split("-").map(Number);
  const dueDay = reminderDayNumber(student.paymentReminderDay);
  const lateDays = reminderDayNumber(student.latePaymentReminderDay);
  const today = Date.UTC(y, m - 1, d);
  const out = [];
  for (const offset of [0, -1]) {
    const first = new Date(Date.UTC(y, m - 1 + offset, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth() + 1;
    const due = Date.UTC(year, month - 1, Math.min(dueDay, new Date(Date.UTC(year, month, 0)).getUTCDate()));
    if (due === today) out.push({ event: "dues_reminder", year, month });
    if (due + lateDays * 864e5 === today) out.push({ event: "dues_overdue", year, month });
  }
  return out;
}
async function runDuesReminders(env = process.env, opts) {
  const url = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || "").trim();
  const key = String(env.VITE_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) return { ok: false, notified: 0, error: "no_supabase" };
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const channels = {
    dues_reminder: await loadDeliveryChannel(sb, "dues_reminder"),
    dues_overdue: await loadDeliveryChannel(sb, "dues_overdue")
  };
  if (channels.dues_reminder === "off" && channels.dues_overdue === "off") return { ok: true, notified: 0, skipped: "off" };
  const today = opts?.day?.slice(0, 10) || istanbulDayKey();
  const [studentsRes, groupsRes, branchesRes] = await Promise.all([
    sb.from("students").select("*"),
    sb.from("training_groups").select("*"),
    sb.from("discipline_branches").select("*")
  ]);
  const loadError = studentsRes.error ?? groupsRes.error ?? branchesRes.error;
  if (loadError) return { ok: false, notified: 0, error: loadError.message };
  const groups = groupsRes.data.map(dbToTrainingGroup);
  const branches = branchesRes.data.map(dbToDisciplineBranch);
  const waConfig = await loadWhatsAppConfig(sb, env);
  let notified = 0;
  for (const row of studentsRes.data) {
    const student = { ...camelRow(row), group: row.group_name ?? row.group ?? "" };
    if (student.status === "inactive" || student.registrationType === "package" || student.isScholarshipStudent) continue;
    const notices = duesNoticesForDay(student, today).filter((n) => channels[n.event] !== "off");
    if (notices.length === 0) continue;
    const { data: txRows, error } = await sb.from("transactions").select("*").eq("student_id", student.id);
    if (error) continue;
    const txs = (txRows ?? []).map((t) => ({ ...camelRow(t), amount: Number(t.amount ?? 0) }));
    for (const { event, year, month } of notices) {
      const paid = duesPaidByMonthForYear(txs, student.id, year)[month] ?? 0;
      const cell = getDuesMonthCell(student, year, month, paid, groups, branches);
      if (cell.state !== "\xD6denmedi" && cell.state !== "K\u0131smi") continue;
      const monthLabel = `${MONTHS_TR[month - 1]} ${year}`;
      const amount = `\u20BA${Math.max(0, getExpectedDueForMonth(student, year, month, groups, branches).expected - paid).toLocaleString("tr-TR")}`;
      const res = await sendStudentNotification({
        sb,
        waConfig,
        student,
        dayIso: `${year}-${String(month).padStart(2, "0")}-01`,
        kind: event,
        templateKey: event,
        fallbackTemplate: DEFAULT_WHATSAPP_TEMPLATES.find((t) => t.key === event)?.body ?? "",
        vars: {
          ogrenci_adi: student.name ?? "",
          veli_adi: student.parentName || student.fatherName || student.motherName || "Veli",
          kulup_adi: student.branchOffice || student.branch || "Kul\xFCp",
          grup: student.group ?? "",
          tarih: (/* @__PURE__ */ new Date(`${today}T12:00:00`)).toLocaleDateString("tr-TR"),
          aidat_ayi: monthLabel,
          aidat_tutari: amount
        },
        panelContent: event === "dues_reminder" ? { title: "Aidat hat\u0131rlatmas\u0131", body: `${student.name} i\xE7in ${monthLabel} aidat\u0131 (${amount}) hen\xFCz g\xF6r\xFCnm\xFCyor.` } : { title: "Aidat gecikti", body: `${student.name} i\xE7in ${monthLabel} aidat\u0131n\u0131n (${amount}) \xF6deme g\xFCn\xFC ge\xE7ti.` }
      });
      if (res.sent > 0 || res.panel) notified += 1;
    }
  }
  return { ok: true, day: today, notified };
}
export {
  duesNoticesForDay,
  reminderDayNumber,
  runDuesReminders
};
