import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Search, Swords, X } from 'lucide-react';
import type { ChessDuelloAnalytics, ChessDuelloMember, ChessDuelloTraining } from '../../lib/chessduelloClient';
import { cachedDuelloAnalytics, cachedDuelloMembers, cachedDuelloTraining } from '../../lib/chessduelloMemberCache';
import { searchIncludesText } from '../../lib/searchText';
import ChessDuelloSummaryView from '../student/ChessDuelloSummaryView';

export type DuelloRosterItem = { memberId: string; name: string; sub?: string };

function lastActiveLabel(iso: string | null | undefined): string {
  if (!iso) return 'aktivite yok';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (!Number.isFinite(days)) return 'aktivite yok';
  if (days <= 0) return 'son 24 saatte';
  return `${days} gün önce`;
}

/** Tek pencerede öğrenciden öğrenciye geçerek ChessDuello kontrolü (liste + ayrıntı). */
export default function ChessDuelloRosterModal({
  items,
  initialMemberId,
  clubId,
  onClose,
}: {
  items: DuelloRosterItem[];
  initialMemberId: string;
  clubId?: string;
  onClose: () => void;
}) {
  const [memberId, setMemberId] = useState(initialMemberId);
  const [members, setMembers] = useState<Map<string, ChessDuelloMember>>(new Map());
  const [training, setTraining] = useState<ChessDuelloTraining | null>(null);
  const [analytics, setAnalytics] = useState<ChessDuelloAnalytics | null>(null);
  const [pending, setPending] = useState({ training: true, analytics: true });
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const reqRef = useRef(0);
  const activeRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    cachedDuelloMembers(clubId)
      .then((list) => { if (!cancelled) setMembers(new Map(list.map((m) => [m.id, m]))); })
      .catch(() => { /* liste özeti olmadan da ayrıntı açılır */ });
    return () => { cancelled = true; };
  }, [clubId]);

  // Müfredat ve analiz ayrı ayrı gelir; hazır olan beklemeden gösterilir.
  const load = useCallback((force = false) => {
    const req = ++reqRef.current;
    const live = () => reqRef.current === req;
    setTraining(null);
    setAnalytics(null);
    setFailed(false);
    setPending({ training: true, analytics: true });
    void cachedDuelloTraining(memberId, clubId, force)
      .then((d) => { if (live()) setTraining(d); })
      .catch(() => { if (live()) setFailed(true); })
      .finally(() => { if (live()) setPending((p) => ({ ...p, training: false })); });
    void cachedDuelloAnalytics(memberId, clubId, force)
      .then((d) => { if (live()) setAnalytics(d); })
      .catch(() => { if (live()) setFailed(true); })
      .finally(() => { if (live()) setPending((p) => ({ ...p, analytics: false })); });
  }, [memberId, clubId]);

  // Ok tuşlarıyla hızlı geçilen öğrenciler için boşuna istek atılmasın.
  useEffect(() => {
    const id = window.setTimeout(() => load(), 200);
    activeRowRef.current?.scrollIntoView({ block: 'nearest' });
    return () => { window.clearTimeout(id); reqRef.current += 1; };
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim();
    return q ? items.filter((i) => searchIncludesText(i.name, q)) : items;
  }, [items, search]);
  const index = visible.findIndex((i) => i.memberId === memberId);
  const current = items.find((i) => i.memberId === memberId);

  const step = useCallback((delta: number) => {
    if (visible.length === 0) return;
    const next = index < 0 ? 0 : (index + delta + visible.length) % visible.length;
    setMemberId(visible[next]!.memberId);
  }, [index, visible]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, step]);

  const busy = pending.training || pending.analytics;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-2 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ChessDuello öğrenci kontrolü"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-3 sm:px-4">
          <Swords className="hidden h-4 w-4 shrink-0 text-violet-400 sm:block" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-black text-white">{current?.name ?? 'ChessDuello'}</div>
            {current?.sub ? <div className="truncate text-xs text-slate-400">{current.sub}</div> : null}
          </div>
          <span className="hidden text-xs tabular-nums text-slate-400 sm:inline">
            {index >= 0 ? `${index + 1} / ${visible.length}` : `${visible.length} öğrenci`}
          </span>
          <button type="button" onClick={() => step(-1)} aria-label="Önceki öğrenci" className="grid h-10 w-10 place-items-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/10">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Sonraki öğrenci" className="grid h-10 w-10 place-items-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/10">
            <ChevronRight className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => load(true)} disabled={busy} aria-label="Yenile" className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 hover:bg-white/10 disabled:opacity-40">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button type="button" onClick={onClose} aria-label="Kapat" className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="flex max-h-[30dvh] shrink-0 flex-col border-b border-white/10 md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <label className="relative m-2 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Öğrenci ara"
                aria-label="Öğrenci ara"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-violet-500/40"
              />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {visible.map((item) => {
                const m = members.get(item.memberId);
                const active = item.memberId === memberId;
                const attempts = m?.attemptsLast30Days;
                return (
                  <button
                    key={item.memberId}
                    ref={active ? activeRowRef : undefined}
                    type="button"
                    onClick={() => setMemberId(item.memberId)}
                    aria-current={active}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left ${active ? 'bg-violet-500/20' : 'hover:bg-white/5'}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-bold ${active ? 'text-white' : 'text-slate-200'}`}>{item.name}</span>
                      <span className="block truncate text-xs text-slate-400">{m ? lastActiveLabel(m.lastActiveAt) : item.sub ?? ''}</span>
                    </span>
                    {m && attempts != null ? (
                      <span className={`shrink-0 text-right text-xs font-bold tabular-nums ${attempts > 0 ? 'text-emerald-300' : 'text-rose-300'}`} title="Son 30 gün deneme">
                        {attempts}
                        <span className="block text-[10px] font-medium text-slate-500">deneme</span>
                      </span>
                    ) : null}
                  </button>
                );
              })}
              {visible.length === 0 ? <p className="px-3 py-6 text-center text-sm text-slate-400">Eşleşen öğrenci yok.</p> : null}
            </div>
          </aside>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {failed ? (
              <div className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
                <span>Verinin bir kısmı alınamadı. ChessDuello dakikada 10 analiz isteğine izin veriyor; biraz bekleyip yeniden deneyin.</span>
                <button type="button" onClick={() => load()} className="font-bold underline">Yeniden dene</button>
              </div>
            ) : null}
            {busy ? (
              <div className="flex items-center gap-2 px-5 py-4 text-sm text-slate-400" role="status">
                <Loader2 className="h-4 w-4 animate-spin" /> {pending.training ? 'Yükleniyor…' : 'Son 30 gün analizi yükleniyor…'}
              </div>
            ) : null}
            {training || analytics ? (
              <ChessDuelloSummaryView member={members.get(memberId) ?? null} training={training} analytics={analytics} />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
