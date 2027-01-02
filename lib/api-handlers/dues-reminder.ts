/**
 * Aidat hatırlatma (sabah 10:00 TR).
 * - Hatırlatma günü: ayın N. günü (kısa aylarda son gün), o ayın aidatı ödenmemişse `dues_reminder`.
 * - Gecikme: hatırlatma gününden N gün sonra hâlâ ödenmemişse `dues_overdue`.
 * İki olay da varsayılan kapalıdır; WhatsApp Yönetimi → Bildirim Kanalları'ndan açılır.
 */
import { createClient } from '@supabase/supabase-js';
import type { Student, Transaction } from '../../types';
import { MONTHS_TR, duesPaidByMonthForYear, getDuesMonthCell } from '../duesCalendarUtils';
import { getExpectedDueForMonth } from '../trainingGroupUtils';
import { dbToDisciplineBranch, dbToTrainingGroup } from '../orgStructureDb';
import { istanbulDayKey } from '../homeworkDayUtils';
import { DEFAULT_WHATSAPP_TEMPLATES } from '../whatsappTemplates';
import { loadDeliveryChannel, loadWhatsAppConfig, sendStudentNotification } from '../trainingWhatsAppNotify.mjs';

type Env = Record<string, string | undefined>;
type Row = Record<string, unknown>;
export type DuesNotice = { event: 'dues_reminder' | 'dues_overdue'; year: number; month: number };

const camelRow = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v]));

/** "5. Gün" → 5; boşsa 1 */
export function reminderDayNumber(value: unknown): number {
  const n = parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n >= 1 && n <= 31 ? n : 1;
}

/** Bugün bu öğrenci için hangi ayın hangi bildirimi günü? */
export function duesNoticesForDay(
  student: Pick<Student, 'paymentReminderDay' | 'latePaymentReminderDay'>,
  todayIso: string,
): DuesNotice[] {
  const [y, m, d] = todayIso.split('-').map(Number) as [number, number, number];
  const dueDay = reminderDayNumber(student.paymentReminderDay);
  const lateDays = reminderDayNumber(student.latePaymentReminderDay);
  const today = Date.UTC(y, m - 1, d);
  const out: DuesNotice[] = [];
  // Gecikme günü bir sonraki aya taşabilir; önceki ay da kontrol edilir.
  for (const offset of [0, -1]) {
    const first = new Date(Date.UTC(y, m - 1 + offset, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth() + 1;
    const due = Date.UTC(year, month - 1, Math.min(dueDay, new Date(Date.UTC(year, month, 0)).getUTCDate()));
    if (due === today) out.push({ event: 'dues_reminder', year, month });
    if (due + lateDays * 86_400_000 === today) out.push({ event: 'dues_overdue', year, month });
  }
  return out;
}

export async function runDuesReminders(env: Env = process.env, opts?: { day?: string }) {
  const url = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').trim();
  const key = String(env.VITE_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return { ok: false, notified: 0, error: 'no_supabase' };
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const channels = {
    dues_reminder: await loadDeliveryChannel(sb, 'dues_reminder'),
    dues_overdue: await loadDeliveryChannel(sb, 'dues_overdue'),
  };
  if (channels.dues_reminder === 'off' && channels.dues_overdue === 'off') return { ok: true, notified: 0, skipped: 'off' };

  const today = opts?.day?.slice(0, 10) || istanbulDayKey();
  const [studentsRes, groupsRes, branchesRes] = await Promise.all([
    sb.from('students').select('*'),
    sb.from('training_groups').select('*'),
    sb.from('discipline_branches').select('*'),
  ]);
  const loadError = studentsRes.error ?? groupsRes.error ?? branchesRes.error;
  if (loadError) return { ok: false, notified: 0, error: loadError.message };
  const groups = (groupsRes.data as Row[]).map(dbToTrainingGroup);
  const branches = (branchesRes.data as Row[]).map(dbToDisciplineBranch);
  const waConfig = await loadWhatsAppConfig(sb, env);

  let notified = 0;
  for (const row of studentsRes.data as Row[]) {
    const student = { ...camelRow(row), group: row.group_name ?? row.group ?? '' } as unknown as Student;
    if (student.status === 'inactive' || student.registrationType === 'package' || student.isScholarshipStudent) continue;
    const notices = duesNoticesForDay(student, today).filter((n) => channels[n.event] !== 'off');
    if (notices.length === 0) continue;

    const { data: txRows, error } = await sb.from('transactions').select('*').eq('student_id', student.id);
    if (error) continue; // ödeme bilinmeden hatırlatma gönderme
    const txs = ((txRows ?? []) as Row[]).map((t) => ({ ...camelRow(t), amount: Number(t.amount ?? 0) })) as unknown as Transaction[];

    for (const { event, year, month } of notices) {
      const paid = duesPaidByMonthForYear(txs, student.id, year)[month] ?? 0;
      const cell = getDuesMonthCell(student, year, month, paid, groups, branches);
      if (cell.state !== 'Ödenmedi' && cell.state !== 'Kısmi') continue;
      const monthLabel = `${MONTHS_TR[month - 1]} ${year}`;
      const amount = `₺${Math.max(0, getExpectedDueForMonth(student, year, month, groups, branches).expected - paid).toLocaleString('tr-TR')}`;
      const res = await sendStudentNotification({
        sb,
        waConfig,
        student,
        dayIso: `${year}-${String(month).padStart(2, '0')}-01`,
        kind: event,
        templateKey: event,
        fallbackTemplate: DEFAULT_WHATSAPP_TEMPLATES.find((t) => t.key === event)?.body ?? '',
        vars: {
          ogrenci_adi: student.name ?? '',
          veli_adi: student.parentName || student.fatherName || student.motherName || 'Veli',
          kulup_adi: student.branchOffice || student.branch || 'Kulüp',
          grup: student.group ?? '',
          tarih: new Date(`${today}T12:00:00`).toLocaleDateString('tr-TR'),
          aidat_ayi: monthLabel,
          aidat_tutari: amount,
        },
        panelContent: event === 'dues_reminder'
          ? { title: 'Aidat hatırlatması', body: `${student.name} için ${monthLabel} aidatı (${amount}) henüz görünmüyor.` }
          : { title: 'Aidat gecikti', body: `${student.name} için ${monthLabel} aidatının (${amount}) ödeme günü geçti.` },
      });
      if (res.sent > 0 || res.panel) notified += 1;
    }
  }
  return { ok: true, day: today, notified };
}
