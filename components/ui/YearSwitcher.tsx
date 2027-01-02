import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Takvimlerde yıllar arası geçiş (‹ 2026 ›). */
export const YearSwitcher: React.FC<{
  year: number;
  min: number;
  max: number;
  onChange: (year: number) => void;
}> = ({ year, min, max, onChange }) => {
  const btn =
    'w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors';
  return (
    <div className="inline-flex items-center rounded-lg border border-white/10 bg-slate-900/60 shrink-0">
      <button type="button" className={btn} onClick={() => onChange(year - 1)} disabled={year <= min} aria-label="Önceki yıl">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="min-w-[3rem] text-center text-sm font-bold text-white tabular-nums" aria-live="polite">{year}</span>
      <button type="button" className={btn} onClick={() => onChange(year + 1)} disabled={year >= max} aria-label="Sonraki yıl">
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
};
