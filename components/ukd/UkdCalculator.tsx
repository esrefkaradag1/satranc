import React, { useId, useMemo, useState } from 'react';
import { Download, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { UKD_MIN, newUkd, parseChessResultsLink, samePerson, ukdChange, ukdK, type UkdScore } from '../../lib/ukdCalc';

type Row = { id: string; opponent: string; name: string; score: UkdScore | null; skipped?: string };
type ListedPlayer = { no: number; name: string; rating: number; club?: string };
type Card = {
  name: string; national: number; international: number; rating: number;
  rounds: { round: string; opponent: string; rating: number; score: UkdScore | null; raw: string }[];
};

/** Panel koyu zeminde, ana site (`intro` verilince) açık zeminde çizer. */
const PANEL = {
  field: 'min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0d1b2e] px-3.5 text-base text-white outline-none placeholder:text-slate-500 focus:border-amber-300',
  label: 'mb-1.5 block text-sm font-semibold text-slate-200',
  ghost: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-50',
  submit: 'bg-amber-300 text-slate-900 hover:bg-amber-200 disabled:opacity-50',
  box: 'border border-white/10 bg-[#0d1b2e]', track: 'bg-[#0d1b2e]', line: 'border-white/10', divide: 'divide-white/10',
  text: 'text-slate-300', faint: 'text-slate-400', strong: 'text-white', warn: 'text-amber-200', error: 'text-rose-300',
  on: 'bg-amber-300 text-slate-900', off: 'text-slate-300 hover:bg-white/10', row: 'hover:bg-white/10', rowOn: 'bg-amber-300/20', trash: 'hover:text-rose-300',
  up: 'text-emerald-300', down: 'text-rose-300', even: 'text-slate-200',
};
const SITE: typeof PANEL = {
  field: 'min-h-[48px] w-full rounded-lg border border-[#8a9c91] bg-white px-3.5 text-base text-[#10231a] placeholder:text-[#5d7066] focus:border-[#0e3d2b]',
  label: 'mb-1.5 block text-base font-semibold text-[#10231a]',
  ghost: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#8a9c91] px-4 text-sm font-bold text-[#10231a] hover:bg-[#eef3ee] disabled:opacity-50',
  submit: 'bg-[#0e3d2b] text-white hover:bg-[#14553c] disabled:bg-[#dbe8df] disabled:text-[#4c6056]',
  box: 'bg-[#eef3ee]', track: 'bg-[#eef3ee]', line: 'border-[#10231a]/15', divide: 'divide-[#10231a]/10',
  text: 'text-[#3d5147]', faint: 'text-[#4c6056]', strong: 'text-[#10231a]', warn: 'text-[#8a4508]', error: 'text-[#a3200f]',
  on: 'bg-[#f2a65a] text-[#10231a]', off: 'text-[#3d5147] hover:bg-white', row: 'hover:bg-white', rowOn: 'bg-[#f2a65a]/35', trash: 'hover:text-[#a3200f]',
  up: 'text-[#17694a]', down: 'text-[#a3200f]', even: 'text-[#4c6056]',
};
const SCORES: [UkdScore, string][] = [[1, 'Kazandı'], [0.5, 'Berabere'], [0, 'Kaybetti']];

const newRow = (): Row => ({ id: crypto.randomUUID(), opponent: '', name: '', score: null });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`;

/** Dijital saat rakamları: a b c d e f g dilimleri. */
const SEGMENTS = ['8,0 42,0 36,8 14,8', '44,2 50,8 50,40 44,45 38,39 38,10', '44,47 50,52 50,84 44,90 38,82 38,53', '8,92 42,92 36,84 14,84', '6,47 12,53 12,82 6,90 0,84 0,52', '6,2 12,10 12,39 6,45 0,40 0,8', '8,46 14,42 36,42 42,46 36,50 14,50'];
const LIT: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
const SegmentDigits: React.FC<{ value: number | null }> = ({ value }) => (
  <svg className="uk-seg" viewBox="0 0 242 92" fill="currentColor" aria-hidden>
    {(value === null ? '    ' : String(value).padStart(4)).slice(-4).split('').map((d, i) => (
      <g key={i} transform={`translate(${i * 64} 0)`}>
        {SEGMENTS.map((points, k) => <polygon key={k} points={points} className={LIT[d]?.includes('abcdefg'[k]!) ? undefined : 'off'} />)}
      </g>
    ))}
  </svg>
);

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
  /** Ana sitedeki başlık; verilince sonuç satranç saatinde gösterilir */
  intro?: React.ReactNode;
}> = ({ initialUkd, studentName, intro }) => {
  const t = intro ? SITE : PANEL;
  const tone = (n: number) => (n > 0 ? t.up : n < 0 ? t.down : t.even);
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

  const form = (
    <>
      <form onSubmit={(e) => { e.preventDefault(); void loadTournament(); }}>
        <label htmlFor={`${listId}-link`} className={t.label}>Chess-results.com'dan aktar</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id={`${listId}-link`} className={t.field} inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Turnuva bağlantısını yapıştırın" />
          <button type="submit" disabled={busy !== null || !link.trim()} className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold ${t.submit}`}>
            {busy === 'list' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Sporcuları getir
          </button>
        </div>
      </form>
      {error ? <p role="alert" className={`mt-2 text-sm ${t.error}`}>{error}</p> : null}

      {players.length > 0 ? (
        <div className={`mt-4 rounded-xl p-3 ${t.box}`}>
          <p className="text-sm font-bold">{tournament}</p>
          <input type="search" className={`${t.field} mt-2`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${players.length} sporcu içinde ara`} aria-label="Sporcu ara" />
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {shownPlayers.map((p) => {
              const active = loaded?.no === String(p.no);
              return (
                <li key={p.no}>
                  <button type="button" aria-pressed={active} disabled={busy !== null} onClick={() => void loadPlayer(tnr, String(p.no))}
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${active ? t.rowOn : t.row}`}>
                    <span className={`w-7 shrink-0 text-right tabular-nums ${t.faint}`}>{p.no}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                    <span className={`shrink-0 tabular-nums ${t.text}`}>{p.rating || 'Puansız'}</span>
                  </button>
                </li>
              );
            })}
            {shownPlayers.length === 0 ? <li className={`p-3 text-sm ${t.faint}`}>Bu adla sporcu yok.</li> : null}
          </ul>
        </div>
      ) : null}
      {busy === 'player' ? <p className={`mt-3 flex items-center gap-2 text-sm ${t.text}`}><Loader2 className="h-4 w-4 animate-spin" />Turlar getiriliyor…</p> : null}

      <div className={`mt-6 border-t pt-5 ${t.line}`}>
        {loaded ? <p className="mb-3 text-base font-bold">{loaded.name}<span className={`block text-sm font-normal ${t.faint}`}>{tournament}</span></p> : null}
        <div className="flex items-end gap-4">
          <label className="w-full max-w-[13rem]"><span className={t.label}>Sporcunun UKD puanı</span>
            <input className={`${t.field} text-lg font-bold`} inputMode="numeric" value={own} maxLength={4} onChange={(e) => setOwn(e.target.value.replace(/\D/g, ''))} placeholder="Ör. 1250" />
          </label>
          {ownValid ? <p className={`pb-3 text-sm ${t.text}`}>K katsayısı: <strong className={t.strong}>{ukdK(ownUkd)}</strong></p> : null}
        </div>
        {own && !ownValid ? <p className={`mt-1.5 text-sm ${t.warn}`}>UKD puanı {UKD_MIN} ile 3000 arasında olmalı.</p> : null}
        {notice ? <p className={`mt-2 text-sm ${t.warn}`}>{notice}</p> : null}
        {loaded ? (
          <p className={`mt-2 text-sm ${t.text}`}>
            Puanlar chess-results'taki turnuva listesinden geldi. TSF hesabı kendi kayıtlarındaki UKD ile yapar; puanlar farklıysa{' '}
            <a href="https://ukd.tsf.org.tr" target="_blank" rel="noopener noreferrer" className={`font-semibold underline underline-offset-2 ${t.warn}`}>TSF'deki UKD'leri</a>{' '}
            yazın, sonuç kendiliğinden güncellenir.
          </p>
        ) : null}

        <ul className={`mt-4 divide-y ${t.divide}`}>
          {rows.map((r, i) => (
            <li key={r.id} className={`grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 ${intro ? '' : 'sm:grid-cols-[1.75rem_minmax(0,1fr)_7rem_auto_4.5rem_auto]'} ${r.skipped ? 'opacity-70' : ''}`}>
              <span className={`text-sm font-bold tabular-nums ${t.faint}`}>{i + 1}.</span>
              <span className="min-w-0 truncate text-sm font-semibold">{r.name || (r.skipped ? 'Rakip yok' : `${i + 1}. tur rakibi`)}</span>
              <span className={`text-right text-base font-bold tabular-nums ${intro ? '' : 'sm:order-5'} ${tone(results[i] ?? 0)}`}>{results[i] === null ? '–' : signed(results[i]!)}</span>
              <input
                className={`${t.field} col-start-2 !min-h-[40px] ${intro ? '' : 'sm:order-3 sm:col-start-auto'}`} inputMode="numeric" maxLength={4} value={r.opponent}
                onChange={(e) => patch(r.id, { opponent: e.target.value.replace(/\D/g, '') })} placeholder="Rakip UKD" aria-label={`${i + 1}. tur rakip UKD (yoksa 0)`}
              />
              <button type="button" onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((x) => x.id !== r.id) : [newRow()]))} aria-label={`${i + 1}. turu sil`} className={`p-3 ${intro ? '' : 'sm:order-6'} ${t.faint} ${t.trash}`}><Trash2 className="h-4 w-4" /></button>
              <div className={intro ? 'col-span-2 col-start-2' : 'col-span-3 sm:order-4 sm:col-span-1'}>
                {r.skipped ? <span className={`block text-sm ${t.text}`}>{r.skipped}, hesaba katılmaz</span> : (
                  <div className={`grid grid-cols-3 gap-1 rounded-xl p-1 ${t.track}`} role="group" aria-label={`${i + 1}. tur sonucu`}>
                    {SCORES.map(([value, label]) => (
                      <button key={value} type="button" aria-pressed={r.score === value} onClick={() => patch(r.id, { score: value })}
                        className={`min-h-[38px] rounded-lg px-2.5 text-xs font-bold ${r.score === value ? t.on : t.off}`}>{label}</button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setRows((prev) => [...prev, newRow()])} disabled={rows.length >= 30} className={t.ghost}><Plus className="h-4 w-4" />Tur ekle</button>
          <button type="button" onClick={reset} className={t.ghost}><RotateCcw className="h-4 w-4" />Temizle</button>
        </div>
      </div>
    </>
  );
  const note = "Rakibin UKD'si yoksa 0 yazın. Sonuç, TSF kurallarına göre yapılan bir tahmindir; resmi puanı TSF açıklar.";
  const next = counted.length ? newUkd(ownUkd, total) : null;

  if (intro) {
    return (
      <div className="uk-grid">
        <div className="uk-intro">{intro}</div>
        <div className="uk-form">{form}</div>
        <div className="uk-result">
          <div className="uk-clock" aria-hidden>
            <div className="uk-body">
              <i className={`uk-lever ${next === null ? '' : 'is-down'}`} />
              <i className={`uk-lever ${next === null ? 'is-down' : ''}`} />
              <div className="uk-faces">
                <div className="uk-face"><p>Şimdiki UKD</p><SegmentDigits value={ownValid ? ownUkd : null} /></div>
                <div className="uk-face is-new"><p>Tahmini yeni UKD</p><SegmentDigits value={next} /></div>
              </div>
              <p className="uk-sum"><span>Değişim<strong>{counted.length ? signed(total) : '–'}</strong></span><span>Hesaba katılan tur<strong>{counted.length}</strong></span></p>
            </div>
          </div>
          <p className="sr-only" aria-live="polite">{next === null ? '' : `Toplam değişim ${signed(total)}, tahmini yeni UKD ${next}`}</p>
          <p className="uk-note">{note}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-[#14253d] p-4 text-left text-white shadow-xl sm:p-6">
      {form}
      <div aria-live="polite" className="mt-5 grid grid-cols-2 gap-4 rounded-xl bg-[#0d1b2e] p-4">
        <div><p className="text-sm text-slate-300">Toplam değişim</p><p className={`mt-1 text-3xl font-bold tabular-nums ${tone(total)}`}>{counted.length ? signed(total) : '–'}</p></div>
        <div><p className="text-sm text-slate-300">Tahmini yeni UKD</p><p className="mt-1 text-3xl font-bold tabular-nums">{next ?? '–'}</p></div>
      </div>
      <p className="mt-3 text-sm text-slate-400">{note}</p>
    </div>
  );
};

export default UkdCalculator;
