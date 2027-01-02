import React, { useMemo, useState } from 'react';
import { CalendarCheck, FileDown, FileSpreadsheet, GraduationCap, Loader2, Send, Wallet } from 'lucide-react';
import { useApp } from '../../AppContext';
import { attendanceReport, paymentReport, rangeLabel, studentProgressDoc, tl, type MonthRange } from '../../lib/reports';
import { sortLessonLogEntries } from '../../lib/lessonLogUtils';
import { downloadCsv, type ReportDoc } from '../../lib/reportPdf';
import { useReportPdf } from './useReportPdf';

type Tab = 'attendance' | 'payments' | 'progress';

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const field = 'mt-1 block w-full min-h-[42px] rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400';
const action = 'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-colors';
const th = 'px-3 py-2.5 text-xs font-semibold text-slate-400 whitespace-nowrap';
const td = 'px-3 py-2.5 text-sm text-slate-200 tabular-nums';

const Stat: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-white' }) => (
  <div className="rounded-2xl border border-white/[0.06] bg-[#1e293b]/70 px-4 py-3">
    <p className={`text-xl font-black tabular-nums ${tone}`}>{value}</p>
    <p className="text-xs text-slate-400 mt-0.5">{label}</p>
  </div>
);

const ReportsPage: React.FC = () => {
  const {
    auth, scopedStudents, scopedAttendanceRecords, scopedTransactions, scopedTrainingGroups, scopedDisciplineBranches,
    homeworkAttempts, homeworkSubmissions, groupLessonLogs, coachAiReports, hasAuthPermission,
    clubs, adminViewClub, setAdminViewClubId,
  } = useApp();
  const { busy, download, sendToParent } = useReportPdf();

  const tabs = ([
    { key: 'attendance', label: 'Yoklama', icon: CalendarCheck, show: hasAuthPermission('attendance') },
    { key: 'payments', label: 'Ödemeler', icon: Wallet, show: hasAuthPermission('finance') },
    { key: 'progress', label: 'Öğrenci gelişimi', icon: GraduationCap, show: true },
  ] as const).filter((t) => t.show);
  const [picked, setPicked] = useState<Tab>('attendance');
  const tab: Tab = tabs.some((t) => t.key === picked) ? picked : tabs[0].key;

  const [range, setRange] = useState<MonthRange>(() => ({ from: thisMonth(), to: thisMonth() }));
  const [group, setGroup] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [comment, setComment] = useState('');
  const [withAi, setWithAi] = useState(true);

  const groups = useMemo(
    () => [...new Set(scopedStudents.map((s) => s.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')),
    [scopedStudents],
  );
  const students = useMemo(
    () => scopedStudents
      .filter((s) => (showInactive || s.status !== 'inactive') && (!group || s.group === group))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [scopedStudents, group, showInactive],
  );

  const attendance = useMemo(
    () => (tab === 'attendance' ? attendanceReport(students, scopedAttendanceRecords, range) : []),
    [tab, students, scopedAttendanceRecords, range],
  );
  const payments = useMemo(
    () => (tab === 'payments'
      ? paymentReport(students, scopedTransactions, scopedTrainingGroups, scopedDisciplineBranches, range, !!group)
      : null),
    [tab, students, scopedTransactions, scopedTrainingGroups, scopedDisciplineBranches, range, group],
  );

  const student = students.find((s) => s.id === studentId);
  const aiReport = useMemo(
    () => (student ? coachAiReports.filter((r) => r.studentId === student.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] : undefined),
    [coachAiReports, student],
  );
  const progressDoc = useMemo((): ReportDoc | null => {
    if (tab !== 'progress' || !student) return null;
    const seen = new Set<string>();
    const lessons = sortLessonLogEntries([...(groupLessonLogs[student.group] ?? []), ...(student.lessonLog ?? [])])
      .filter((l) => {
        const key = `${l.date}|${l.topic}|${l.info}`;
        return !seen.has(key) && !!seen.add(key);
      });
    return studentProgressDoc({
      student, range, records: scopedAttendanceRecords, attempts: homeworkAttempts, submissions: homeworkSubmissions,
      lessons, comment, aiReport: withAi ? aiReport : undefined, academy: student.branchOffice,
    });
  }, [tab, student, range, scopedAttendanceRecords, homeworkAttempts, homeworkSubmissions, groupLessonLogs, comment, withAi, aiReport]);

  const totals = attendance.reduce(
    (n, r) => ({ total: n.total + r.total, came: n.came + r.present + r.late, absent: n.absent + r.absent, excused: n.excused + r.excused }),
    { total: 0, came: 0, absent: 0, excused: 0 },
  );
  const subtitle = [rangeLabel(range), group || 'Tüm gruplar', adminViewClub?.name].filter(Boolean).join(' · ');
  const fileName = (kind: string) => `${kind} ${rangeLabel(range)}`;

  const attHead = ['Öğrenci', 'Grup', 'Ders', 'Geldi', 'Geç', 'Gelmedi', 'İzinli', 'Katılım'];
  const attRows = attendance.map((r) => [
    r.student.name, r.student.group || '-', ...[r.total, r.present, r.late, r.absent, r.excused].map(String), r.rate == null ? '-' : `%${r.rate}`,
  ]);
  const payHead = ['Öğrenci', 'Grup', 'Beklenen', 'Ödenen', 'Kalan', 'Ödenmeyen aylar'];
  const payRows = (payments?.rows ?? []).map((r) => [
    r.student.name, r.student.group || '-', tl(r.expected), tl(r.paid), tl(r.remaining), r.unpaidMonths.join(', ') || '-',
  ]);

  const exportPdf = () => {
    if (tab === 'attendance') {
      void download({
        title: 'Yoklama Raporu', subtitle,
        blocks: [
          { type: 'stats', items: [
            { label: 'Yoklama kaydı', value: String(totals.total) },
            { label: 'Katılım', value: totals.total ? `%${Math.round((totals.came / totals.total) * 100)}` : '-' },
            { label: 'Gelmedi', value: String(totals.absent) },
            { label: 'İzinli', value: String(totals.excused) },
          ] },
          { type: 'table', head: attHead, rows: attRows, widths: [3, 2.2, 0.8, 0.9, 0.8, 1.1, 0.9, 1.1], right: [2, 3, 4, 5, 6, 7] },
        ],
      }, fileName('Yoklama Raporu'));
    } else if (payments) {
      void download({
        title: 'Ödeme Raporu', subtitle,
        blocks: [
          { type: 'stats', items: [
            { label: 'Beklenen aidat', value: tl(payments.expected) },
            { label: 'Ödenen aidat', value: tl(payments.paid) },
            { label: 'Kalan aidat', value: tl(payments.remaining) },
            { label: 'Kasaya giren toplam', value: tl(payments.incomeTotal) },
          ] },
          ...(payments.income.length ? [
            { type: 'heading' as const, text: 'Kasaya girenler' },
            { type: 'table' as const, head: ['Kategori', 'Tutar'], rows: payments.income.map((i) => [i.category, tl(i.amount)]), widths: [3, 1], right: [1] },
          ] : []),
          { type: 'heading', text: 'Öğrenci aidatları' },
          { type: 'table', head: payHead, rows: payRows, widths: [2.6, 1.9, 1.2, 1.2, 1.2, 2.6], right: [2, 3, 4] },
        ],
      }, fileName('Ödeme Raporu'));
    }
  };
  const exportCsv = () => {
    if (tab === 'attendance') downloadCsv(attHead, attRows, `${fileName('Yoklama Raporu')}.csv`);
    else if (payments) {
      // Excel'de toplanabilsin diye tutarlar sembolsüz yazılır
      downloadCsv(payHead, payments.rows.map((r) => [
        r.student.name, r.student.group || '-', ...[r.expected, r.paid, r.remaining].map((n) => String(Math.round(n))), r.unpaidMonths.join(', '),
      ]), `${fileName('Ödeme Raporu')}.csv`);
    }
  };

  const spinner = (kind: 'download' | 'whatsapp', Icon: typeof FileDown) =>
    busy === kind ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />;

  return (
    <div className="space-y-4 pb-20 lg:pb-0 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Raporlar</h1>
          <p className="text-sm text-slate-400">Dönem seçin, tabloyu inceleyin, PDF veya Excel olarak alın.</p>
        </div>
        {auth?.role === 'admin' && (
          <label className="text-xs font-semibold text-slate-400 w-full sm:w-60">
            Kulüp
            <select className={field} value={adminViewClub?.id ?? ''} onChange={(e) => setAdminViewClubId(e.target.value || null)}>
              <option value="">Kulüp seçin</option>
              {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-white/[0.06] bg-slate-900/60 p-1" role="tablist" aria-label="Rapor türü">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setPicked(key)}
            className={`flex-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl text-sm font-bold whitespace-nowrap transition-colors ${tab === key ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-white/5'}`}
          >
            <Icon className="w-4 h-4" />{label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl border border-white/[0.06] bg-[#1e293b]/70 p-4">
        <label className="text-xs font-semibold text-slate-400">Başlangıç ayı
          <input type="month" className={field} value={range.from} onChange={(e) => e.target.value && setRange((r) => ({ from: e.target.value, to: r.to < e.target.value ? e.target.value : r.to }))} />
        </label>
        <label className="text-xs font-semibold text-slate-400">Bitiş ayı
          <input type="month" className={field} value={range.to} onChange={(e) => e.target.value && setRange((r) => ({ from: r.from > e.target.value ? e.target.value : r.from, to: e.target.value }))} />
        </label>
        <label className="text-xs font-semibold text-slate-400 col-span-2 sm:col-span-1">Grup
          <select className={field} value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Tüm gruplar</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label className="col-span-2 sm:col-span-1 flex items-center gap-2 self-end min-h-[42px] text-sm text-slate-300">
          <input type="checkbox" className="w-4 h-4 accent-indigo-500" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Pasif öğrenciler de görünsün
        </label>
      </div>

      {auth?.role === 'admin' && !adminViewClub ? (
        <p className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-sm text-slate-400">Raporu görmek için yukarıdan kulüp seçin.</p>
      ) : tab === 'progress' ? (
        <div className="grid gap-4 lg:grid-cols-[20rem_1fr] items-start">
          <div className="space-y-3 rounded-2xl border border-white/[0.06] bg-[#1e293b]/70 p-4">
            <label className="block text-xs font-semibold text-slate-400">Öğrenci
              <select className={field} value={student ? studentId : ''} onChange={(e) => { setStudentId(e.target.value); setComment(''); }}>
                <option value="">Öğrenci seçin</option>
                {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-400">Antrenör görüşü (isteğe bağlı)
              <textarea className={`${field} min-h-[120px]`} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Velinin okuyacağı kısa değerlendirme" disabled={!student} />
            </label>
            {aiReport ? (
              <label className="flex items-start gap-2 text-sm text-slate-300">
                <input type="checkbox" className="mt-0.5 w-4 h-4 accent-indigo-500" checked={withAi} onChange={(e) => setWithAi(e.target.checked)} />
                Son yapay zeka analizini ekle ({new Date(aiReport.createdAt).toLocaleDateString('tr-TR')})
              </label>
            ) : null}
            <button type="button" disabled={!progressDoc || !!busy} onClick={() => progressDoc && student && void download(progressDoc, `${student.name} Gelişim Raporu`)} className={`${action} w-full bg-indigo-600 hover:bg-indigo-500 text-white`}>
              {spinner('download', FileDown)} PDF indir
            </button>
            <button type="button" disabled={!progressDoc || !!busy} onClick={() => progressDoc && student && void sendToParent(student, progressDoc, `${student.name} Gelişim Raporu`)} className={`${action} w-full bg-emerald-700 hover:bg-emerald-600 text-white`}>
              {spinner('whatsapp', Send)} Veliye WhatsApp'tan gönder
            </button>
          </div>
          {progressDoc ? (
            <article className="min-w-0 rounded-2xl border border-white/[0.06] bg-[#1e293b]/70 p-4 sm:p-6 space-y-4">
              <header>
                <h2 className="text-xl font-bold text-white">{student?.name}</h2>
                <p className="text-sm text-slate-400">{progressDoc.subtitle}</p>
              </header>
              {progressDoc.blocks.map((b, i) => {
                if (b.type === 'heading') return <h3 key={i} className="pt-2 text-base font-bold text-indigo-200">{b.text}</h3>;
                if (b.type === 'text') return <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200 max-w-[75ch]">{b.text}</p>;
                if (b.type === 'stats') return <div key={i} className="grid grid-cols-2 sm:grid-cols-4 gap-2">{b.items.map((s) => <Stat key={s.label} {...s} />)}</div>;
                return (
                  <div key={i} className="overflow-x-auto">
                    <table className="w-full text-left"><thead><tr className="border-b border-white/10">{b.head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-white/[0.05]">{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className={td}>{c}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                );
              })}
            </article>
          ) : (
            <p className="rounded-2xl border border-dashed border-white/10 py-16 px-4 text-center text-sm text-slate-400">Öğrenci seçtiğinizde katılım, ödev, işlenen konular ve değerlendirme burada görünür.</p>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {tab === 'attendance' ? (
              <>
                <Stat label="Yoklama kaydı" value={String(totals.total)} />
                <Stat label="Katılım" value={totals.total ? `%${Math.round((totals.came / totals.total) * 100)}` : '-'} tone="text-emerald-300" />
                <Stat label="Gelmedi" value={String(totals.absent)} tone="text-rose-300" />
                <Stat label="İzinli" value={String(totals.excused)} tone="text-amber-200" />
              </>
            ) : payments ? (
              <>
                <Stat label="Beklenen aidat" value={tl(payments.expected)} />
                <Stat label="Ödenen aidat" value={tl(payments.paid)} tone="text-emerald-300" />
                <Stat label="Kalan aidat" value={tl(payments.remaining)} tone="text-rose-300" />
                <Stat label="Kasaya giren toplam" value={tl(payments.incomeTotal)} />
              </>
            ) : null}
          </div>
          {payments && payments.income.length > 0 ? (
            <p className="text-sm text-slate-300">
              <span className="text-slate-400">Kasaya girenler: </span>
              {payments.income.map((i) => `${i.category} ${tl(i.amount)}`).join(' · ')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!students.length || !!busy} onClick={exportPdf} className={`${action} bg-indigo-600 hover:bg-indigo-500 text-white`}>{spinner('download', FileDown)} PDF indir</button>
            <button type="button" disabled={!students.length} onClick={exportCsv} className={`${action} bg-white/[0.06] hover:bg-white/10 text-slate-100`}><FileSpreadsheet className="w-4 h-4" /> Excel'e aktar</button>
          </div>
          {students.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-sm text-slate-400">Bu seçime uyan öğrenci yok.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/[0.06] bg-[#1e293b]/70">
              <table className="w-full min-w-[720px] text-left">
                <thead><tr className="border-b border-white/10">{(tab === 'attendance' ? attHead : payHead).map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {(tab === 'attendance' ? attRows : payRows).map((r, i) => (
                    <tr key={(tab === 'attendance' ? attendance[i] : payments!.rows[i]).student.id} className="hover:bg-white/[0.02]">
                      {r.map((c, j) => <td key={j} className={`${td} ${j === 0 ? 'font-semibold text-white' : ''}`}>{c}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ReportsPage;
