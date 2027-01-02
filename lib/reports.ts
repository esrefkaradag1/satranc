import type {
  AttendanceRecord, CoachAiReport, DisciplineBranch, HomeworkPuzzleAttempt, HomeworkSubmission,
  Student, TrainingGroup, Transaction,
} from '../types';
import { duesPaidByMonthForYear, getDuesMonthCell, MONTHS_TR, transactionDisplayDate } from './duesCalendarUtils';
import { getExpectedDueForMonth } from './trainingGroupUtils';
import { countsTowardGeneralCash } from './transactionUtils';
import { stripMarkdownBold } from './parseAiInsightText';
import type { ReportBlock, ReportDoc } from './reportPdf';

/** Ay aralığı: 'YYYY-MM' (iki uç dahil) */
export type MonthRange = { from: string; to: string };

export const tl = (n: number) => `${Math.round(n).toLocaleString('tr-TR')} ₺`;

export function monthsOf({ from, to }: MonthRange): { year: number; month: number; key: string }[] {
  const out: { year: number; month: number; key: string }[] = [];
  let [y, m] = from.split('-').map(Number);
  // Uzun yanlış aralık sayfayı kilitlemesin
  while (out.length < 36) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (!y || !m || key > to) break;
    out.push({ year: y, month: m, key });
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export function rangeLabel(range: MonthRange): string {
  const name = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    return `${MONTHS_TR[m - 1] ?? m} ${y}`;
  };
  return range.from === range.to ? name(range.from) : `${name(range.from)} - ${name(range.to)}`;
}

/** Kayıt tarihi ISO gün ya da zaman damgası olabilir; damga yerel güne göre değerlendirilir. */
function monthKeyOf(raw: string | undefined): string {
  const text = String(raw ?? '');
  const tr = text.match(/^\d{1,2}\.(\d{1,2})\.(\d{4})/);
  if (tr) return `${tr[2]}-${tr[1].padStart(2, '0')}`;
  if (!text.includes('T')) return text.slice(0, 7);
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? text.slice(0, 7) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const inRange = (raw: string | undefined, r: MonthRange) => {
  const key = monthKeyOf(raw);
  return key >= r.from && key <= r.to;
};

export type AttendanceRow = {
  student: Student; total: number; present: number; late: number; absent: number; excused: number;
  /** Katılım yüzdesi (geldi + geç); ders yoksa null */
  rate: number | null;
};

export function attendanceReport(students: Student[], records: AttendanceRecord[], range: MonthRange): AttendanceRow[] {
  const rows = new Map<string, AttendanceRow>(
    students.map((student) => [student.id, { student, total: 0, present: 0, late: 0, absent: 0, excused: 0, rate: null }]),
  );
  for (const r of records) {
    const row = rows.get(r.studentId);
    if (!row || !inRange(r.date, range)) continue;
    row.total += 1;
    row[r.status] += 1;
  }
  return [...rows.values()]
    .map((r) => ({ ...r, rate: r.total ? Math.round(((r.present + r.late) / r.total) * 100) : null }))
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'tr'));
}

export type PaymentRow = { student: Student; expected: number; paid: number; remaining: number; unpaidMonths: string[] };
export type PaymentReport = {
  rows: PaymentRow[];
  expected: number; paid: number; remaining: number;
  /** Dönemde kasaya giren para, kategoriye göre (çoktan aza) */
  income: { category: string; amount: number }[];
  incomeTotal: number;
};

/** Beklenen/kalan tutarlar öğrenci aidat takvimiyle aynı kurallarla hesaplanır. */
export function paymentReport(
  students: Student[], transactions: Transaction[], groups: TrainingGroup[], branches: DisciplineBranch[], range: MonthRange,
  studentFilterActive = false,
): PaymentReport {
  const months = monthsOf(range);
  const byStudent = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (!t.studentId) continue;
    const list = byStudent.get(t.studentId);
    if (list) list.push(t); else byStudent.set(t.studentId, [t]);
  }
  const rows = students.map((student): PaymentRow => {
    const row: PaymentRow = { student, expected: 0, paid: 0, remaining: 0, unpaidMonths: [] };
    const paidByYear = new Map<number, Record<number, number>>();
    for (const { year, month } of months) {
      let paidMap = paidByYear.get(year);
      if (!paidMap) {
        paidMap = duesPaidByMonthForYear(byStudent.get(student.id) ?? [], student.id, year);
        paidByYear.set(year, paidMap);
      }
      const paid = paidMap[month] ?? 0;
      row.paid += paid;
      const cell = getDuesMonthCell(student, year, month, paid, groups, branches);
      if (cell.state !== 'Ödendi' && cell.state !== 'Kısmi' && cell.state !== 'Ödenmedi') continue;
      if (student.registrationType === 'package') continue;
      const { expected } = getExpectedDueForMonth(student, year, month, groups, branches);
      row.expected += expected;
      if (cell.state !== 'Ödendi') {
        row.remaining += Math.max(0, expected - paid);
        row.unpaidMonths.push(`${MONTHS_TR[month - 1]} ${year}`);
      }
    }
    return row;
  }).sort((a, b) => b.remaining - a.remaining || a.student.name.localeCompare(b.student.name, 'tr'));

  const ids = new Set(students.map((s) => s.id));
  const income = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== 'income' || !countsTowardGeneralCash(t) || !inRange(transactionDisplayDate(t), range)) continue;
    if (studentFilterActive && !(t.studentId && ids.has(t.studentId))) continue;
    const category = t.category || 'Diğer';
    income.set(category, (income.get(category) ?? 0) + (t.amount || 0));
  }
  const list = [...income].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  const sum = (pick: (r: PaymentRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  return {
    rows, expected: sum((r) => r.expected), paid: sum((r) => r.paid), remaining: sum((r) => r.remaining),
    income: list, incomeTotal: list.reduce((n, i) => n + i.amount, 0),
  };
}

/** Yapay zekâ raporu: bölümleri boş olmayanlar. Hem Analiz hem Gelişim raporu kullanır. */
export function aiReportBlocks(r: Pick<CoachAiReport, 'summary' | 'eksiklikler' | 'hamleler'>): ReportBlock[] {
  return ([['Genel değerlendirme', r.summary], ['Geliştirilecek alanlar', r.eksiklikler], ['Çalışma planı', r.hamleler]] as const)
    .filter(([, text]) => text?.trim())
    .flatMap(([title, text]): ReportBlock[] => [
      { type: 'heading', text: title },
      { type: 'text', text: stripMarkdownBold(text).replace(/^#+\s*/gm, '') },
    ]);
}

export function studentProgressDoc(args: {
  student: Student; range: MonthRange; records: AttendanceRecord[]; attempts: HomeworkPuzzleAttempt[];
  submissions: HomeworkSubmission[]; lessons: { date: string; topic: string; info: string }[];
  aiReport?: CoachAiReport; comment?: string; academy?: string;
}): ReportDoc {
  const { student, range } = args;
  const att = attendanceReport([student], args.records, range)[0];
  const attempts = args.attempts.filter((a) => a.studentId === student.id && inRange(a.timestamp, range));
  const correct = attempts.filter((a) => a.correct).length;
  const submitted = args.submissions.filter((s) => s.studentId === student.id && inRange(s.submittedAt, range)).length;
  const lessons = args.lessons.filter((l) => inRange(l.date, range));
  const blocks: ReportBlock[] = [
    { type: 'stats', items: [
      { label: 'Derse katılım', value: att.rate == null ? 'Kayıt yok' : `%${att.rate}` },
      { label: 'Teslim edilen ödev', value: String(submitted) },
      { label: 'Ödev bulmacası', value: String(attempts.length) },
      { label: 'Bulmaca doğruluğu', value: attempts.length ? `%${Math.round((correct / attempts.length) * 100)}` : 'Kayıt yok' },
      { label: 'Seviye', value: student.level || '-' },
      ...(student.ukd ? [{ label: 'UKD', value: String(student.ukd) }] : []),
      ...(student.elo ? [{ label: 'ELO', value: String(student.elo) }] : []),
    ] },
  ];
  if (att.total) {
    blocks.push(
      { type: 'heading', text: 'Yoklama' },
      { type: 'table', head: ['Toplam ders', 'Geldi', 'Geç geldi', 'Gelmedi', 'İzinli'],
        rows: [[att.total, att.present, att.late, att.absent, att.excused].map(String)] },
    );
  }
  if (lessons.length) {
    blocks.push(
      { type: 'heading', text: 'İşlenen konular' },
      { type: 'table', head: ['Tarih', 'Konu', 'Açıklama'], widths: [1, 2, 3],
        rows: lessons.map((l) => [l.date.includes('-') ? l.date.slice(0, 10).split('-').reverse().join('.') : l.date, l.topic || '-', l.info || '-']) },
    );
  }
  if (args.comment?.trim()) blocks.push({ type: 'heading', text: 'Antrenör görüşü' }, { type: 'text', text: args.comment.trim() });
  if (args.aiReport) blocks.push(...aiReportBlocks(args.aiReport));
  return {
    title: 'Öğrenci Gelişim Raporu',
    subtitle: [student.name, rangeLabel(range), student.group, args.academy].filter(Boolean).join(' · '),
    blocks,
  };
}
