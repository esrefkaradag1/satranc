import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../../AppContext';
import { AiCoachInsightPanel, SkillSnapshot } from './AiInsightCards';

const SKILL_LABELS: Record<'endgame' | 'tactics' | 'opening' | 'strategy', string> = {
  endgame: 'Oyun Sonu',
  tactics: 'Taktik',
  opening: 'Açılış',
  strategy: 'Strateji',
};

/** Öğrenciye/veliye gönderilen AI antrenör raporlarını antrenör ve kulüp tarafında da gösterir. */
export const StudentCoachAiReports: React.FC<{ studentId: string }> = ({ studentId }) => {
  const { coachAiReports, deleteCoachAiReport, confirmDialog } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const reports = useMemo(
    () => coachAiReports.filter((r) => r.studentId === studentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [coachAiReports, studentId],
  );

  return (
    <div className="rounded-2xl bg-slate-800/40 backdrop-blur-xl border border-white/[0.06] shadow-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-700/60 flex items-center gap-2">
        <Sparkles className="w-5 h-5 text-violet-400" />
        <span className="text-sm font-black text-white">AI Antrenör Raporları</span>
        <span className="ml-auto text-[10px] font-bold text-slate-500">{reports.length} rapor</span>
      </div>
      <div className="p-4 sm:p-5 space-y-3">
        {reports.length === 0 ? (
          <p className="text-sm text-slate-500">Bu öğrenci için henüz AI raporu oluşturulmamış.</p>
        ) : reports.map((r) => {
          const open = openId === r.id;
          const snap = r.skillSnapshot;
          const entries = snap
            ? (Object.keys(SKILL_LABELS) as Array<keyof typeof SKILL_LABELS>).map((k) => [k, Math.round(Number(snap[k] ?? 0))] as const)
            : [];
          const weakest = entries.slice().sort((a, b) => a[1] - b[1])[0];
          return (
            <div key={r.id} className="rounded-xl border border-white/[0.06] bg-slate-900/40">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : r.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate">{r.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                    {new Date(r.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}
                    {r.publishedToStudent ? <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold">Öğrenciye gönderildi</span> : null}
                    {r.publishedToParent ? <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 font-semibold">Veliye gönderildi</span> : null}
                  </p>
                </div>
                {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
              {open && (
                <div className="px-4 pb-4 space-y-4 border-t border-white/5 pt-4">
                  <p className="text-sm text-slate-200 leading-relaxed">{r.summary}</p>
                  {snap && weakest ? (
                    <SkillSnapshot
                      skills={Object.fromEntries(entries)}
                      labels={SKILL_LABELS}
                      focusLabel={SKILL_LABELS[weakest[0]]}
                      focusPercent={weakest[1]}
                    />
                  ) : null}
                  <AiCoachInsightPanel eksiklikler={r.eksiklikler} hamleler={r.hamleler} />
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirmDialog({ title: 'Raporu sil', message: 'Bu AI raporu silinsin mi? Öğrenci/veli panelinden de kalkar.', confirmLabel: 'Sil', variant: 'danger' })) {
                        deleteCoachAiReport(r.id);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Raporu sil
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
