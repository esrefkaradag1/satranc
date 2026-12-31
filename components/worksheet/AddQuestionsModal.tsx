import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileUp, X } from 'lucide-react';
import type { Puzzle } from '../../types';
import { newQuestion, parseQuestionsText, questionFromPuzzle, type Worksheet, type WorksheetQuestion } from '../../lib/worksheet';
import { DiagramBoard } from './WorksheetSheets';

const PAGE = 24;
const INPUT = 'w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-400';
type Item = { key: string; label: string; sub: string; question: WorksheetQuestion };
export type AddSource = 'archive' | 'sheets' | 'text';

/** Bulmaca arşivinden, kayıtlı kağıtlardan veya PGN/FEN metninden soru ekleme. */
export const AddQuestionsModal: React.FC<{
  initial: AddSource;
  puzzles: Puzzle[];
  sheets: Worksheet[];
  onAdd: (questions: WorksheetQuestion[]) => void;
  onClose: () => void;
}> = ({ initial, puzzles, sheets, onAdd, onClose }) => {
  const [source, setSource] = useState<AddSource>(initial);
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<Map<string, WorksheetQuestion>>(new Map());
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = search.trim().toLocaleLowerCase('tr');
  const foundPuzzles = useMemo(
    () => puzzles.filter((p) => p.fen && !p.imageData && (!difficulty || p.difficulty === difficulty)
      && (!q || `${p.title} ${p.category} ${p.theme ?? ''}`.toLocaleLowerCase('tr').includes(q))),
    [puzzles, difficulty, q],
  );
  const foundSheets = useMemo(
    () => sheets.flatMap((s) => s.questions.map((question, i) => ({ s, question, i })))
      .filter(({ s, question }) => !q || `${s.folder} ${s.title} ${question.note}`.toLocaleLowerCase('tr').includes(q)),
    [sheets, q],
  );
  const total = source === 'archive' ? foundPuzzles.length : foundSheets.length;
  // Yalnızca görünen kadarı çözümlenir; arşivde binlerce bulmaca olabilir.
  const items: Item[] = useMemo(
    () => (source === 'archive'
      ? foundPuzzles.slice(0, limit).map((p) => ({ key: `p${p.id}`, label: p.title, sub: [p.theme || p.category, p.difficulty].filter(Boolean).join(' · '), question: questionFromPuzzle(p) }))
      : source === 'sheets'
        ? foundSheets.slice(0, limit).map(({ s, question, i }) => ({ key: `s${s.id}-${question.id}`, label: `${s.title} · Soru ${i + 1}`, sub: s.folder || 'Klasörsüz', question }))
        : []),
    [source, foundPuzzles, foundSheets, limit],
  );
  const parsed = useMemo(() => (source === 'text' ? parseQuestionsText(text) : { questions: [], failed: 0 }), [source, text]);
  const count = source === 'text' ? parsed.questions.length : picked.size;

  // Üst çubuğun altında kalmaması için panel düzeninin dışında açılır.
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/80 p-3 sm:p-6">
      <div role="dialog" aria-modal="true" aria-label="Soru ekle" className="flex max-h-full w-full max-w-4xl flex-col rounded-2xl border border-white/10 bg-slate-800">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 p-4">
          <div className="flex flex-wrap gap-1 rounded-xl bg-black/30 p-1">
            {([['archive', 'Bulmaca arşivi'], ['sheets', 'Kayıtlı kağıtlar'], ['text', 'PGN / FEN']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={source === key} onClick={() => { setSource(key); setLimit(PAGE); setPicked(new Map()); }}
                className={`rounded-lg px-3 py-2 text-xs font-bold ${source === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="p-2 text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {source === 'text' ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">PGN metnini veya her satıra bir FEN yapıştırın. FEN başlıklı PGN'lerde hamleler cevap olur; normal oyunlarda oyunun son konumu soru olarak eklenir.</p>
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-slate-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-600"><FileUp className="w-4 h-4" />Dosya seç (.pgn, .txt)</button>
              <input ref={fileRef} type="file" accept=".pgn,.txt,.fen,text/plain" className="hidden" onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) setText(await file.text());
              }} />
              <textarea className={`${INPUT} font-mono text-xs`} rows={12} value={text} onChange={(e) => setText(e.target.value)} aria-label="PGN veya FEN metni" spellCheck={false} />
              {text.trim() ? (
                <p className="text-sm text-slate-300">{parsed.questions.length} soru bulundu{parsed.failed ? <span className="text-amber-300"> · {parsed.failed} kayıt okunamadı ve atlanacak</span> : null}</p>
              ) : null}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                <input type="search" className={INPUT} value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} placeholder={source === 'archive' ? 'Başlık, tema veya kategori ara' : 'Klasör veya kağıt adı ara'} aria-label="Ara" />
                {source === 'archive' ? (
                  <select className={`${INPUT} sm:w-44`} value={difficulty} onChange={(e) => { setDifficulty(e.target.value); setLimit(PAGE); }} aria-label="Zorluk">
                    <option value="">Tüm zorluklar</option><option>Kolay</option><option>Orta</option><option>Zor</option>
                  </select>
                ) : null}
              </div>
              {items.length === 0 ? <p className="p-10 text-center text-sm text-slate-400">{source === 'archive' ? 'Uygun bulmaca bulunamadı.' : 'Kayıtlı kağıtlarda uygun soru yok.'}</p> : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {items.map((item) => {
                  const on = picked.has(item.key);
                  return (
                    <button key={item.key} type="button" aria-pressed={on}
                      onClick={() => setPicked((prev) => {
                        const next = new Map(prev);
                        if (!next.delete(item.key)) next.set(item.key, item.question);
                        return next;
                      })}
                      className={`relative rounded-xl border p-2 text-left ${on ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/10 bg-slate-900/50 hover:border-white/30'}`}>
                      <span className="block rounded bg-white p-1"><DiagramBoard fen={item.question.fen} flipped={item.question.flipped} /></span>
                      <span className="mt-1.5 block truncate text-xs font-bold text-white">{item.label}</span>
                      <span className="block truncate text-xs text-slate-400">{item.sub}</span>
                      {on ? <Check className="absolute right-2 top-2 h-6 w-6 rounded-full bg-emerald-500 p-1 text-white" /> : null}
                    </button>
                  );
                })}
              </div>
              {total > items.length ? (
                <button type="button" onClick={() => setLimit((v) => v + PAGE)} className="mt-4 w-full rounded-xl bg-slate-700 py-2.5 text-sm font-bold text-white hover:bg-slate-600">Daha fazla göster ({total - items.length})</button>
              ) : null}
            </>
          )}
        </div>

        <div className="border-t border-white/10 p-4 text-right">
          <button type="button" disabled={count === 0}
            onClick={() => onAdd(source === 'text' ? parsed.questions : [...picked.values()].map((x) => newQuestion(x)))}
            className="min-h-[44px] rounded-xl bg-emerald-600 px-6 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
            {count > 0 ? `${count} soruyu ekle` : 'Soru seçin'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
