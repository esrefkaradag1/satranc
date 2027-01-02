import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, Search, X } from 'lucide-react';
import {
  fetchChessComPlayer,
  fetchChessComRecentGames,
  fetchChessComStats,
  fetchLichessRecentGames,
  fetchLichessUser,
} from '../../services/chessPlatformService';
import { searchIncludesText } from '../../lib/searchText';

export type PlatformRosterItem = { studentId: string; account: string; name: string; sub?: string };
type Platform = 'lichess' | 'chesscom';
type GameRow = { id: string; kind: string; detail: string; date: string; href?: string };
type Profile = { username: string; stats: { label: string; value: string | number }[] };

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

/** Aynı öğrenciye dönünce tekrar istek atma; boş/hatalı yanıtı saklama. */
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  const drop = () => { if (cache.get(key)?.value === value) cache.delete(key); };
  value.then((v) => { if (v == null || (Array.isArray(v) && v.length === 0)) drop(); }, drop);
  return value;
}

const dateTR = (ms?: number | null) => (ms ? new Date(ms).toLocaleDateString('tr-TR') : '');

async function loadLichess(account: string): Promise<{ profile: Profile | null; games: Promise<GameRow[]> }> {
  const games = cached(`lg:${account}`, () => fetchLichessRecentGames(account, 10)).catch(() => []);
  const p = await cached(`lp:${account}`, () => fetchLichessUser(account));
  const all = p?.count?.all;
  return {
    profile: p && {
      username: p.username,
      stats: [
        { label: 'Bullet', value: p.perfs?.bullet?.rating ?? '-' },
        { label: 'Blitz', value: p.perfs?.blitz?.rating ?? '-' },
        { label: 'Rapid', value: p.perfs?.rapid?.rating ?? '-' },
        { label: 'Bulmaca', value: p.perfs?.puzzle?.rating ?? '-' },
        { label: 'Toplam oyun', value: all ?? '-' },
        { label: 'Kazanma', value: all && p.count?.win != null ? `%${Math.round((p.count.win / all) * 100)}` : '-' },
      ],
    },
    games: games.then((list) => (list ?? []).map((g) => ({
      id: g.id,
      kind: g.perf || g.speed || 'oyun',
      detail: g.opening?.name || 'Açılış bilgisi yok',
      date: dateTR(g.createdAt),
      href: `https://lichess.org/${g.id}`,
    }))),
  };
}

async function loadChessCom(account: string): Promise<{ profile: Profile | null; games: Promise<GameRow[]> }> {
  const statsPromise = cached(`cs:${account}`, () => fetchChessComStats(account)).catch(() => null);
  const games = cached(`cg:${account}`, () => fetchChessComRecentGames(account, 10)).catch(() => []);
  const p = await cached(`cp:${account}`, () => fetchChessComPlayer(account));
  const s = await statsPromise;
  return {
    profile: p && {
      username: p.username,
      stats: [
        { label: 'Rapid', value: s?.chess_rapid?.last?.rating ?? '-' },
        { label: 'Blitz', value: s?.chess_blitz?.last?.rating ?? '-' },
        { label: 'Bullet', value: s?.chess_bullet?.last?.rating ?? '-' },
        { label: 'Taktik (en yüksek)', value: s?.tactics?.highest?.rating ?? '-' },
      ],
    },
    games: games.then((list) => (list ?? []).map((g, i) => ({
      id: g.uuid || g.url || String(i),
      kind: g.time_class || g.time_control || 'oyun',
      detail: `${g.white?.username || '?'} - ${g.black?.username || '?'}`,
      date: dateTR(g.end_time ? g.end_time * 1000 : null),
      href: g.url,
    }))),
  };
}

/** Lichess / Chess.com kontrolü: listeden veya oklarla öğrenciden öğrenciye geçilir (ChessDuello penceresiyle aynı düzen). */
export default function PlatformRosterModal({ platform, items, initialStudentId, onClose }: {
  platform: Platform;
  items: PlatformRosterItem[];
  initialStudentId: string;
  onClose: () => void;
}) {
  const title = platform === 'lichess' ? 'Lichess' : 'Chess.com';
  const [studentId, setStudentId] = useState(initialStudentId);
  const [search, setSearch] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const activeRowRef = useRef<HTMLButtonElement | null>(null);

  const current = items.find((i) => i.studentId === studentId);
  const account = current?.account ?? '';

  useEffect(() => {
    let live = true;
    setProfile(null);
    setGames(null);
    setError('');
    setLoading(true);
    activeRowRef.current?.scrollIntoView({ block: 'nearest' });
    // Oklarla hızlı geçilen öğrenciler için boşuna istek atılmasın
    const timer = window.setTimeout(async () => {
      try {
        const res = await (platform === 'lichess' ? loadLichess(account) : loadChessCom(account));
        if (!live) return;
        setLoading(false);
        if (!res.profile) { setError(`${title} hesabı bulunamadı: ${account}`); return; }
        setProfile(res.profile);
        const list = await res.games;
        if (live) setGames(list);
      } catch {
        if (live) { setLoading(false); setError('Veriler alınamadı.'); }
      }
    }, 200);
    return () => { live = false; window.clearTimeout(timer); };
  }, [platform, account, attempt, title]);

  const visible = useMemo(() => {
    const q = search.trim();
    return q ? items.filter((i) => searchIncludesText(i.name, q)) : items;
  }, [items, search]);
  const index = visible.findIndex((i) => i.studentId === studentId);

  const step = useCallback((delta: number) => {
    if (visible.length === 0) return;
    const next = index < 0 ? 0 : (index + delta + visible.length) % visible.length;
    setStudentId(visible[next]!.studentId);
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

  const iconBtn = 'grid h-10 w-10 place-items-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/10';
  const profileUrl = platform === 'lichess'
    ? `https://lichess.org/@/${encodeURIComponent(account)}`
    : `https://www.chess.com/member/${encodeURIComponent(account)}`;

  // Panel içeriği ayrı bir katmanda; menünün altında kalmaması için gövdeye çizilir.
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-2 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${title} öğrenci kontrolü`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-3 sm:px-4">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-black text-white">{current?.name ?? title}</div>
            <div className="truncate text-xs text-slate-400">{title}{current?.sub ? ` · ${current.sub}` : ''}</div>
          </div>
          <span className="hidden text-xs tabular-nums text-slate-400 sm:inline">
            {index >= 0 ? `${index + 1} / ${visible.length}` : `${visible.length} öğrenci`}
          </span>
          <button type="button" onClick={() => step(-1)} aria-label="Önceki öğrenci" className={iconBtn}><ChevronLeft className="h-5 w-5" /></button>
          <button type="button" onClick={() => step(1)} aria-label="Sonraki öğrenci" className={iconBtn}><ChevronRight className="h-5 w-5" /></button>
          <button type="button" onClick={onClose} aria-label="Kapat" className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 hover:bg-white/10"><X className="h-5 w-5" /></button>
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
                className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/40"
              />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {visible.map((item) => {
                const active = item.studentId === studentId;
                return (
                  <button
                    key={item.studentId}
                    ref={active ? activeRowRef : undefined}
                    type="button"
                    onClick={() => setStudentId(item.studentId)}
                    aria-current={active}
                    className={`block w-full px-3 py-2 text-left ${active ? 'bg-indigo-500/20' : 'hover:bg-white/5'}`}
                  >
                    <span className={`block truncate text-sm font-bold ${active ? 'text-white' : 'text-slate-200'}`}>{item.name}</span>
                    <span className="block truncate text-xs text-slate-400">@{item.account}</span>
                  </button>
                );
              })}
              {visible.length === 0 ? <p className="px-3 py-6 text-center text-sm text-slate-400">Eşleşen öğrenci yok.</p> : null}
            </div>
          </aside>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-slate-400" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…</div>
            ) : error ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
                <span>{error}</span>
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-bold underline">Yeniden dene</button>
              </div>
            ) : profile ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-300">@{profile.username}</p>
                  <a href={profileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-300 hover:text-white">
                    {title} profilini aç <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {profile.stats.map((s) => (
                    <div key={s.label} className="rounded-xl bg-slate-900 px-3 py-3">
                      <dt className="text-xs text-slate-400">{s.label}</dt>
                      <dd className="mt-1 text-xl font-black tabular-nums text-white">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                <section>
                  <h3 className="mb-2 text-sm font-bold text-white">Son oyunlar</h3>
                  {games == null ? (
                    <p className="text-sm text-slate-400">Maçlar yükleniyor…</p>
                  ) : games.length === 0 ? (
                    <p className="text-sm text-slate-400">Oyun bulunamadı.</p>
                  ) : (
                    <ul className="divide-y divide-white/5 rounded-xl bg-slate-900">
                      {games.map((g) => (
                        <li key={g.id}>
                          <a href={g.href} target="_blank" rel="noopener noreferrer" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm hover:bg-white/5">
                            <span className="w-16 font-semibold text-slate-200">{g.kind}</span>
                            <span className="min-w-0 flex-1 truncate text-slate-400">{g.detail}</span>
                            <span className="text-xs tabular-nums text-slate-500">{g.date}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
