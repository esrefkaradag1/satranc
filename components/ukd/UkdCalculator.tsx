import React, { useId, useMemo, useState } from 'react';
import { Download, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { UKD_MIN, newUkd, parseChessResultsLink, samePerson, ukdChange, ukdK, type UkdScore } from '../../lib/ukdCalc';

type Row = { id: string; opponent: string; name: string; score: UkdScore | null; skipped?: string };
type ListedPlayer = { no: number; name: string; rating: number; club?: string };
type Card = {
  name: string; national: number; international: number; rating: number;
  rounds: { round: string; opponent: string; rating: number; score: UkdScore | null; raw: string }[];
};

const FIELD = 'min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0d1b2e] px-3.5 text-base text-white outline-none placeholder:text-slate-500 focus:border-amber-300';
const LABEL = 'mb-1.5 block text-sm font-semibold text-slate-200';
const GHOST = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-50';
const SCORES: [UkdScore, string][] = [[1, 'Kazandı'], [0.5, 'Berabere'], [0, 'Kaybetti']];

const newRow = (): Row => ({ id: crypto.randomUUID(), opponent: '', name: '', score: null });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`;
const tone = (n: number) => (n > 0 ? 'text-emerald-300' : n < 0 ? 'text-rose-300' : 'text-slate-200');

async function getJson<T>(query: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/chess-results?${query}`);
  } catch {
    throw new Error('Bağlantı kurulamadı. İnternetinizi kontrol edin.');
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok || body.error) throw new Error(body.error || 'Bilgiler alınamadı.');
  return body;
}

/** UKD hesaplama: elle giriş + chess-results.com'dan aktarma. Ana sayfa ve öğrenci/veli paneli ortak kullanır. */
export const UkdCalculator: React.FC<{
  /** Panelde öğrencinin kayıtlı UKD'si ve adı (listede otomatik bulunur) */
  initialUkd?: number;
  studentName?: string;
}> = ({ initialUkd, studentName }) => {
  const listId = useId();
  const [own, setOwn] = useState(initialUkd ? String(initialUkd) : '');
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [link, setLink] = useState('');
  const [tnr, setTnr] = useState('');
  const [tournament, setTournament] = useState('');
  const [players, setPlayers] = useState<ListedPlayer[]>([]);
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState<{ no: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'list' | 'player' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ownUkd = Number(own) || 0;
  const ownValid = ownUkd >= UKD_MIN && ownUkd <= 3000;
  const results = rows.map((r) => {
    const filled = r.score !== null && !r.skipped && (r.opponent.trim() !== '');
    return ownValid && filled ? ukdChange(ownUkd, Number(r.opponent) || 0, r.score!) : null;
  });
  const counted = results.filter((x): x is number => x !== null);
  const total = Math.round(counted.reduce((a, b) => a + b, 0) * 100) / 100;

  const shownPlayers = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return q ? players.filter((p) => p.name.toLocaleLowerCase('tr').includes(q)) : players;
  }, [players, search]);

  const patch = (id: string, fields: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...fields } : r)));

  const loadPlayer = async (tournamentNo: string, no: string) => {
    setBusy('player');
    setError(null);
    try {
      const { tournament: title, player } = await getJson<{ tournament: string; player: Card }>(`tnr=${tournamentNo}&snr=${no}`);
      setTournament(title);
      setLoaded({ no, name: player.name });
      setRows(player.rounds.map((r) => ({
        id: crypto.randomUUID(),
        opponent: String(r.rating),
        name: r.opponent,
        score: r.score,
        skipped: r.score !== null ? undefined : !r.opponent ? 'Tur atladı' : r.raw ? 'Oynanmadan bitti' : 'Sonuç yok',
      })));
      const saved = studentName && samePerson(player.name, studentName) ? initialUkd ?? 0 : 0;
      const listed = player.national || player.rating || saved;
      setOwn(listed >= UKD_MIN ? String(listed) : '');
      setNotice(
        listed < UKD_MIN
          ? 'Sporcunun turnuva listesinde puanı yok. UKD puanını aşağıya siz yazın; hiç UKD\'si yoksa ilk puanı bu hesapla bulunamaz.'
          : !player.national && player.international
            ? 'Bu turnuvada ulusal puan yayınlanmamış; gelen puanlar FIDE (ELO) puanı olabilir. UKD puanlarını kontrol edin.'
            : null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bilgiler alınamadı.');
    } finally {
      setBusy(null);
    }
  };

  const loadTournament = async () => {
    const parsed = parseChessResultsLink(link);
    if (!parsed) {
      setError('Geçerli bir chess-results.com turnuva bağlantısı yapıştırın.');
      return;
    }
    setBusy('list');
    setError(null);
    setNotice(null);
    setPlayers([]);
    setLoaded(null);
    setSearch('');
    try {
      const { tournament: title, players: list } = await getJson<{ tournament: string; players: ListedPlayer[] }>(`tnr=${parsed.tnr}`);
      setTnr(parsed.tnr);
      setTournament(title);
      setPlayers(list);
      const mine = studentName ? list.filter((p) => samePerson(p.name, studentName)) : [];
      const pick = parsed.snr ?? (mine.length === 1 ? String(mine[0]!.no) : null);
      if (pick) await loadPlayer(parsed.tnr, pick);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bilgiler alınamadı.');
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    setOwn(initialUkd ? String(initialUkd) : '');
    setRows([newRow()]);
    setPlayers([]);
    setLoaded(null);
    setTournament('');
    setLink('');
    setError(null);
    setNotice(null);
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#14253d] p-4 text-left text-white shadow-xl sm:p-6">
      <form onSubmit={(e) => { e.preventDefault(); void loadTournament(); }}>
        <label htmlFor={`${listId}-link`} className={LABEL}>Chess-results.com'dan aktar</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id={`${listId}-link`} className={FIELD} inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Turnuva bağlantısını yapıştırın" />
          <button type="submit" disabled={busy !== null || !link.trim()} className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-300 px-5 text-sm font-bold text-slate-900 hover:bg-amber-200 disabled:opacity-50">
            {busy === 'list' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Sporcuları getir
          </button>
        </div>
      </form>
      {error ? <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p> : null}

      {players.length > 0 ? (
        <div className="mt-4 rounded-xl border border-white/10 bg-[#0d1b2e] p-3">
          <p className="text-sm font-bold">{tournament}</p>
          <input type="search" className={`${FIELD} mt-2`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${players.length} sporcu içinde ara`} aria-label="Sporcu ara" />
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {shownPlayers.map((p) => {
              const active = loaded?.no === String(p.no);
              return (
                <li key={p.no}>
                  <button type="button" aria-pressed={active} disabled={busy !== null} onClick={() => void loadPlayer(tnr, String(p.no))}
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${active ? 'bg-amber-300/20' : 'hover:bg-white/10'}`}>
                    <span className="w-7 shrink-0 text-right tabular-nums text-slate-400">{p.no}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-300">{p.rating || 'Puansız'}</span>
                  </button>
                </li>
              );
            })}
            {shownPlayers.length === 0 ? <li className="p-3 text-sm text-slate-400">Bu adla sporcu yok.</li> : null}
          </ul>
        </div>
      ) : null}
      {busy === 'player' ? <p className="mt-3 flex items-center gap-2 text-sm text-slate-300"><Loader2 className="h-4 w-4 animate-spin" />Turlar getiriliyor…</p> : null}

      <div className="mt-6 border-t border-white/10 pt-5">
        {loaded ? <p className="mb-3 text-base font-bold">{loaded.name}<span className="block text-sm font-normal text-slate-400">{tournament}</span></p> : null}
        <div className="flex items-end gap-4">
          <label className="w-full max-w-[13rem]"><span className={LABEL}>Sporcunun UKD puanı</span>
            <input className={`${FIELD} text-lg font-bold`} inputMode="numeric" value={own} maxLength={4} onChange={(e) => setOwn(e.target.value.replace(/\D/g, ''))} placeholder="Ör. 1250" />
          </label>
          {ownValid ? <p className="pb-3 text-sm text-slate-300">K katsayısı: <strong className="text-white">{ukdK(ownUkd)}</strong></p> : null}
        </div>
        {own && !ownValid ? <p className="mt-1.5 text-sm text-amber-200">UKD puanı {UKD_MIN} ile 3000 arasında olmalı.</p> : null}
        {notice ? <p className="mt-2 text-sm text-amber-200">{notice}</p> : null}

        <ul className="mt-4 divide-y divide-white/10">
          {rows.map((r, i) => (
            <li key={r.id} className={`grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[1.75rem_minmax(0,1fr)_7rem_auto_4.5rem_auto] ${r.skipped ? 'opacity-70' : ''}`}>
              <span className="text-sm font-bold tabular-nums text-slate-400">{i + 1}.</span>
              <span className="min-w-0 truncate text-sm font-semibold">{r.name || (r.skipped ? 'Rakip yok' : `${i + 1}. tur rakibi`)}</span>
              <span className={`text-right text-base font-bold tabular-nums sm:order-5 ${tone(results[i] ?? 0)}`}>{results[i] === null ? '–' : signed(results[i]!)}</span>
              <input
                className={`${FIELD} col-start-2 !min-h-[40px] sm:order-3 sm:col-start-auto`} inputMode="numeric" maxLength={4} value={r.opponent}
                onChange={(e) => patch(r.id, { opponent: e.target.value.replace(/\D/g, '') })} placeholder="Rakip UKD" aria-label={`${i + 1}. tur rakip UKD (yoksa 0)`}
              />
              <button type="button" onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((x) => x.id !== r.id) : [newRow()]))} aria-label={`${i + 1}. turu sil`} className="p-2.5 text-slate-400 hover:text-rose-300 sm:order-6"><Trash2 className="h-4 w-4" /></button>
              <div className="col-span-3 sm:order-4 sm:col-span-1">
                {r.skipped ? <span className="block text-sm text-slate-300">{r.skipped}, hesaba katılmaz</span> : (
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0d1b2e] p-1" role="group" aria-label={`${i + 1}. tur sonucu`}>
                    {SCORES.map(([value, label]) => (
                      <button key={value} type="button" aria-pressed={r.score === value} onClick={() => patch(r.id, { score: value })}
                        className={`min-h-[38px] rounded-lg px-2.5 text-xs font-bold ${r.score === value ? 'bg-amber-300 text-slate-900' : 'text-slate-300 hover:bg-white/10'}`}>{label}</button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setRows((prev) => [...prev, newRow()])} disabled={rows.length >= 30} className={GHOST}><Plus className="h-4 w-4" />Tur ekle</button>
          <button type="button" onClick={reset} className={GHOST}><RotateCcw className="h-4 w-4" />Temizle</button>
        </div>
      </div>

      <div aria-live="polite" className="mt-5 grid grid-cols-2 gap-4 rounded-xl bg-[#0d1b2e] p-4">
        <div><p className="text-sm text-slate-300">Toplam değişim</p><p className={`mt-1 text-3xl font-bold tabular-nums ${tone(total)}`}>{counted.length ? signed(total) : '–'}</p></div>
        <div><p className="text-sm text-slate-300">Tahmini yeni UKD</p><p className="mt-1 text-3xl font-bold tabular-nums">{counted.length ? newUkd(ownUkd, total) : '–'}</p></div>
      </div>
      <p className="mt-3 text-sm text-slate-400">
        Rakibin UKD'si yoksa 0 yazın. Sonuç, TSF kurallarına göre yapılan bir tahmindir; resmi puanı TSF açıklar.
      </p>
    </div>
  );
};

export default UkdCalculator;
