import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Camera, Copy, FilePlus2, FileText, FlipVertical2, FolderOpen, Library, Loader2, Pencil, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { useApp } from '../../AppContext';
import { useActiveClubId } from '../../hooks/useActiveClubId';
import { safeHttpUrl } from '../../lib/homeworkFiles';
import {
  EMPTY_FEN, PAPERS, buildFen, fenTurn, hasCastling, newQuestion, newWorksheet, normalizeWorksheet, parseBoard,
  type Worksheet, type WorksheetQuestion,
} from '../../lib/worksheet';
import { formatOpenRouterError, imageToFenMultiple } from '../../services/geminiService';
import { readSessionScope } from '../../services/supabase';
import { deleteWorksheet, loadWorksheets, saveWorksheet } from '../../services/worksheetService';
import { AddQuestionsModal, type AddSource } from './AddQuestionsModal';
import { QuestionEditor } from './QuestionEditor';
import { WorksheetSheets } from './WorksheetSheets';

const INPUT = 'w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-400';
const LABEL = 'mb-1.5 block text-xs font-bold text-slate-300';
const BUTTON = 'inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-slate-700 px-4 text-sm font-bold text-white hover:bg-slate-600 disabled:opacity-50';
const CONTROL = 'rounded-md bg-slate-800 p-1.5 text-white shadow hover:bg-indigo-600 disabled:opacity-40';
const FOLDER_IDEAS = ['Açılış', 'Oyunortası / Tek Hamlede Mat', 'Oyunortası / Çatal', 'Oyunortası / Şiş', 'Oyunortası / Açmaz', 'Oyunsonu'];
const MM = 96 / 25.4;

const draftKey = () => {
  const { role, clubId } = readSessionScope();
  return `netchess_worksheet_draft_${role ?? ''}_${clubId ?? ''}`;
};
type Draft = { sheet: Worksheet; dirty: boolean };
function readDraft(): Draft {
  try {
    const raw = JSON.parse(localStorage.getItem(draftKey()) ?? 'null') as Draft | null;
    const sheet = normalizeWorksheet(raw?.sheet);
    if (sheet) return { sheet, dirty: !!raw!.dirty };
  } catch { /* bozuk taslak yok sayılır */ }
  return { sheet: newWorksheet(), dirty: false };
}

const WorksheetPage: React.FC = () => {
  const { puzzles, confirmDialog, showToast } = useApp();
  const activeClubId = useActiveClubId();
  const [{ sheet, dirty }, setDraft] = useState<Draft>(readDraft);
  const [saved, setSaved] = useState<Worksheet[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | string>('loading');
  const [busy, setBusy] = useState<'save' | 'photo' | null>(null);
  const [editing, setEditing] = useState<{ question: WorksheetQuestion; isNew: boolean } | null>(null);
  const [adding, setAdding] = useState<AddSource | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewWidth, setPreviewWidth] = useState(0);

  const update = useCallback((fields: Partial<Worksheet> | ((s: Worksheet) => Partial<Worksheet>)) => {
    setDraft(({ sheet: s }) => ({ sheet: { ...s, ...(typeof fields === 'function' ? fields(s) : fields) }, dirty: true }));
  }, []);
  const addQuestions = useCallback((questions: WorksheetQuestion[]) => {
    update((s) => ({ questions: [...s.questions, ...questions] }));
  }, [update]);

  const refresh = useCallback(async () => {
    try {
      setSaved(await loadWorksheets());
      setListState('ready');
    } catch (e) {
      setListState(e instanceof Error ? e.message : 'Liste alınamadı.');
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  // Kaydedilmemiş çalışma sayfa yenilense de kaybolmaz.
  useEffect(() => {
    try {
      localStorage.setItem(draftKey(), JSON.stringify({ sheet, dirty }));
    } catch { /* depolama dolu */ }
  }, [sheet, dirty]);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setPreviewWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visible = useMemo(
    () => (activeClubId ? saved.filter((s) => !s.clubId || s.clubId === activeClubId) : saved),
    [saved, activeClubId],
  );
  const folders = useMemo(() => {
    const map = new Map<string, Worksheet[]>();
    for (const s of visible) map.set(s.folder, [...(map.get(s.folder) ?? []), s]);
    return [...map].sort(([a], [b]) => a.localeCompare(b, 'tr'));
  }, [visible]);

  const replace = async (next: Worksheet, nextDirty = false) => {
    if (dirty && sheet.questions.length > 0) {
      const ok = await confirmDialog({
        title: 'Kaydedilmemiş değişiklik var',
        message: `"${sheet.title}" kağıdındaki değişiklikler kaybolacak.`,
        confirmLabel: 'Kaydetmeden devam et',
        variant: 'danger',
      });
      if (!ok) return;
    }
    setDraft({ sheet: next, dirty: nextDirty });
  };

  const save = async () => {
    if (!sheet.title.trim()) {
      showToast('Kağıda bir başlık yazın.', 'error');
      return;
    }
    setBusy('save');
    const before = sheet;
    try {
      const done = await saveWorksheet(before, activeClubId);
      // Kayıt sürerken yapılan değişiklikler korunur.
      setDraft((d) => (d.sheet === before ? { sheet: done, dirty: false } : { sheet: { ...d.sheet, clubId: done.clubId }, dirty: true }));
      showToast('Çalışma kağıdı kaydedildi.', 'success');
      await refresh();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Kaydedilemedi.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (target: Worksheet) => {
    const ok = await confirmDialog({ title: 'Kağıdı sil', message: `"${target.title}" kalıcı olarak silinecek.`, confirmLabel: 'Sil', variant: 'danger' });
    if (!ok) return;
    try {
      await deleteWorksheet(target.id);
      setSaved((prev) => prev.filter((s) => s.id !== target.id));
      if (sheet.id === target.id) setDraft({ sheet: newWorksheet(), dirty: false });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Silinemedi.', 'error');
    }
  };

  const readPhoto = async (file: File) => {
    setBusy('photo');
    try {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const dataUrl = isPdf
        ? await (await import('../../services/pdfToImage')).pdfFirstPageToDataUrl(file)
        : await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Dosya okunamadı.'));
            reader.readAsDataURL(file);
          });
      const questions = (await imageToFenMultiple(dataUrl)).flatMap(({ fen }) => {
        const board = parseBoard(fen);
        return board ? [newQuestion({ fen: buildFen(board, fenTurn(fen), hasCastling(fen)) })] : [];
      });
      if (questions.length === 0) {
        showToast('Görselde tahta bulunamadı. Daha net bir fotoğraf deneyin.', 'error');
        return;
      }
      addQuestions(questions);
      showToast(`${questions.length} soru eklendi${isPdf ? " (PDF'in ilk sayfasından)" : ''}. Taşları ve hamle sırasını kontrol edin.`, 'success');
    } catch (e) {
      showToast(formatOpenRouterError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const print = () => {
    const previous = document.title;
    document.title = sheet.title.trim() || 'Çalışma Kağıdı';
    window.print();
    document.title = previous;
  };

  const move = (index: number, by: number) => update((s) => {
    const questions = [...s.questions];
    const [q] = questions.splice(index, 1);
    questions.splice(index + by, 0, q!);
    return { questions };
  });

  const paperPx = PAPERS[sheet.paper].width * MM;
  const zoom = previewWidth ? Math.min(1, previewWidth / paperPx) : 1;
  const qrInvalid = !!sheet.qrUrl.trim() && !safeHttpUrl(sheet.qrUrl);
  const missingAnswers = sheet.answers === 'none' ? 0 : sheet.questions.filter((q) => !q.answer).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Çalışma Kağıdı</h1>
          <p className="text-sm text-slate-400">{sheet.questions.length} soru · {dirty ? 'Kaydedilmemiş değişiklik var' : sheet.updatedAt ? 'Kaydedildi' : 'Yeni kağıt'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void replace(newWorksheet())} className={BUTTON}><FilePlus2 className="w-4 h-4" />Yeni kağıt</button>
          <button type="button" onClick={() => void save()} disabled={busy === 'save' || sheet.questions.length === 0} className={`${BUTTON} !bg-emerald-600 hover:!bg-emerald-500`}>
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Kaydet
          </button>
          <button type="button" onClick={print} disabled={sheet.questions.length === 0} className={`${BUTTON} !bg-indigo-600 hover:!bg-indigo-500`}><Printer className="w-4 h-4" />Yazdır / PDF</button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className="space-y-2 rounded-2xl border border-white/10 bg-slate-800/40 p-4">
            <h2 className="text-sm font-bold text-white">Soru ekle</h2>
            <button type="button" onClick={() => setAdding('archive')} className={`${BUTTON} w-full`}><Library className="w-4 h-4" />Arşivden seç</button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setEditing({ question: newQuestion({ fen: EMPTY_FEN }), isNew: true })} className={`${BUTTON} !px-2`}><Plus className="w-4 h-4" />Elle diz</button>
              <button type="button" onClick={() => setAdding('text')} className={`${BUTTON} !px-2`}><FileText className="w-4 h-4" />PGN / FEN</button>
            </div>
            <button type="button" onClick={() => photoRef.current?.click()} disabled={busy === 'photo'} className={`${BUTTON} w-full`}>
              {busy === 'photo' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}{busy === 'photo' ? 'Tahta okunuyor…' : 'Fotoğraf veya PDF'}
            </button>
            <input ref={photoRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void readPhoto(file);
            }} />
          </section>

          <section className="space-y-3 rounded-2xl border border-white/10 bg-slate-800/40 p-4">
            <h2 className="text-sm font-bold text-white">Kağıt ayarları</h2>
            <label className="block"><span className={LABEL}>Başlık</span>
              <input className={INPUT} value={sheet.title} maxLength={80} onChange={(e) => update({ title: e.target.value })} /></label>
            <label className="block"><span className={LABEL}>Klasör</span>
              <input className={INPUT} list="worksheet-folders" value={sheet.folder} maxLength={80} onChange={(e) => update({ folder: e.target.value })} placeholder="Ör. Oyunortası / Çatal" />
              <datalist id="worksheet-folders">{[...new Set([...folders.map(([f]) => f), ...FOLDER_IDEAS])].filter(Boolean).map((f) => <option key={f} value={f} />)}</datalist></label>
            <div className="grid grid-cols-2 gap-2">
              <label><span className={LABEL}>Kağıt</span>
                <select className={INPUT} value={sheet.paper} onChange={(e) => update({ paper: e.target.value as Worksheet['paper'] })}><option value="a4">A4</option><option value="a5">A5</option></select></label>
              <label><span className={LABEL}>Sayfa başına</span>
                <select className={INPUT} value={sheet.layout} onChange={(e) => update({ layout: e.target.value as Worksheet['layout'] })}><option value="2x2">4 soru</option><option value="2x3">6 soru</option><option value="3x3">9 soru</option></select></label>
            </div>
            <label className="block"><span className={LABEL}>Cevap anahtarı</span>
              <select className={INPUT} value={sheet.answers} onChange={(e) => update({ answers: e.target.value as Worksheet['answers'] })}><option value="none">Gösterme</option><option value="inline">Soruların altında</option><option value="page">Sonda ayrı sayfada</option></select>
              {missingAnswers ? <span className="mt-1 block text-xs text-amber-300">{missingAnswers} sorunun cevabı girilmemiş.</span> : null}</label>
            <label className="block"><span className={LABEL}>QR kod bağlantısı (isteğe bağlı)</span>
              <input className={INPUT} type="url" value={sheet.qrUrl} onChange={(e) => update({ qrUrl: e.target.value })} placeholder="Ör. YouTube ders videosu" />
              {qrInvalid ? <span className="mt-1 block text-xs text-rose-300">Geçerli bir bağlantı yazın.</span> : null}</label>
            {sheet.qrUrl.trim() ? (
              <label className="block"><span className={LABEL}>QR açıklaması</span>
                <input className={INPUT} value={sheet.qrLabel} maxLength={50} onChange={(e) => update({ qrLabel: e.target.value })} placeholder="Ör. Çözüm videosu" /></label>
            ) : null}
          </section>

          <section className="rounded-2xl border border-white/10 bg-slate-800/40 p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-white"><FolderOpen className="w-4 h-4 text-indigo-300" />Kayıtlı kağıtlar</h2>
            {listState === 'loading' ? <p className="text-sm text-slate-400">Yükleniyor…</p>
              : listState !== 'ready' ? (
                <div className="space-y-2"><p role="alert" className="text-sm text-rose-300">{listState}</p>
                  <button type="button" onClick={() => void refresh()} className={BUTTON}>Yeniden dene</button></div>
              ) : visible.length === 0 ? <p className="text-sm text-slate-400">Henüz kayıtlı kağıt yok.</p>
                : folders.map(([folder, list]) => (
                  <details key={folder} open className="mt-1">
                    <summary className="cursor-pointer py-1.5 text-xs font-bold text-slate-300">{folder || 'Klasörsüz'} ({list.length})</summary>
                    <ul>
                      {list.map((s) => (
                        <li key={s.id} className={`flex items-center rounded-lg ${s.id === sheet.id ? 'bg-indigo-500/20' : 'hover:bg-white/5'}`}>
                          <button type="button" onClick={() => void replace(s)} className="min-w-0 flex-1 px-2 py-2 text-left">
                            <span className="block truncate text-sm font-semibold text-white">{s.title}</span>
                            <span className="text-xs text-slate-400">{s.questions.length} soru · {s.updatedAt ? new Date(s.updatedAt).toLocaleDateString('tr-TR') : ''}</span>
                          </button>
                          <button type="button" title="Kopyasını aç" aria-label={`${s.title} kopyasını aç`} className="p-2 text-slate-400 hover:text-white"
                            onClick={() => void replace({ ...s, id: crypto.randomUUID(), title: `${s.title} (kopya)`, updatedAt: undefined }, true)}><Copy className="w-4 h-4" /></button>
                          <button type="button" title="Sil" aria-label={`${s.title} kağıdını sil`} className="p-2 text-slate-400 hover:text-rose-300" onClick={() => void remove(s)}><Trash2 className="w-4 h-4" /></button>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
          </section>
        </div>

        <div ref={previewRef} className="min-w-0">
          {sheet.questions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/15 p-12 text-center text-sm text-slate-400">Kağıt boş. Soldan arşivden soru seçin, konumu elle dizin veya bir fotoğraf yükleyin.</p>
          ) : (
            <div className="mx-auto flex w-fit flex-col gap-6" style={{ zoom }}>
              <WorksheetSheets sheet={sheet} renderControls={(q, i) => (
                <div className="absolute right-1 top-1 flex gap-1 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                  <button type="button" title="Düzenle" aria-label={`Soru ${i + 1} düzenle`} className={CONTROL} onClick={() => setEditing({ question: q, isNew: false })}><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Tahtayı çevir" aria-label={`Soru ${i + 1} tahtasını çevir`} className={CONTROL} onClick={() => update((s) => ({ questions: s.questions.map((x) => (x.id === q.id ? { ...x, flipped: !x.flipped } : x)) }))}><FlipVertical2 className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Öne al" aria-label={`Soru ${i + 1} öne al`} className={CONTROL} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Sona al" aria-label={`Soru ${i + 1} sona al`} className={CONTROL} disabled={i === sheet.questions.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Sil" aria-label={`Soru ${i + 1} sil`} className={`${CONTROL} hover:!bg-rose-600`} onClick={() => update((s) => ({ questions: s.questions.filter((x) => x.id !== q.id) }))}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              )} />
            </div>
          )}
        </div>
      </div>

      {editing ? (
        <QuestionEditor
          key={editing.question.id}
          question={editing.question}
          isNew={editing.isNew}
          onClose={() => setEditing(null)}
          onSave={(q) => {
            if (editing.isNew) addQuestions([q]);
            else update((s) => ({ questions: s.questions.map((x) => (x.id === q.id ? q : x)) }));
            setEditing(null);
          }}
        />
      ) : null}
      {adding ? (
        <AddQuestionsModal
          initial={adding}
          puzzles={puzzles}
          sheets={visible}
          onClose={() => setAdding(null)}
          onAdd={(questions) => { addQuestions(questions); setAdding(null); }}
        />
      ) : null}

      {/* Baskı kopyası: panel düzeninden (kenar çubuğu, kaydırma, ölçek) bağımsız olsun diye body altında. */}
      {createPortal(
        <div id="worksheet-print">
          <style>{`
            #worksheet-print { display: none; }
            @page { size: ${sheet.paper === 'a5' ? 'A5' : 'A4'} portrait; margin: 0; }
            @media print {
              html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
              body > *:not(#worksheet-print) { display: none !important; }
              #worksheet-print { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              #worksheet-print .worksheet-sheet { break-after: page; break-inside: avoid; }
              #worksheet-print .worksheet-sheet:last-child { break-after: auto; }
            }
          `}</style>
          <WorksheetSheets sheet={sheet} />
        </div>,
        document.body,
      )}
    </div>
  );
};

export default WorksheetPage;
