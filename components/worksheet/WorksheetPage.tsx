import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowUp, ArrowUpDown, BookOpen, Camera, Copy, Eye, EyeOff, FilePlus2, FileText, Library, Loader2,
  Pencil, Plus, Printer, QrCode, RotateCw, Save, Trash2, X,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { useActiveClubId } from '../../hooks/useActiveClubId';
import { safeHttpUrl } from '../../lib/homeworkFiles';
import {
  FIRST_SECTION, PAPERS, START_FEN, buildFen, buildLibraryTree, fenTurn, flipCoordinates, hasCastling, newQuestion, newWorksheet,
  normalizeWorksheet, parseBoard, type LibraryQuestion, type Worksheet, type WorksheetQuestion,
} from '../../lib/worksheet';
import { formatOpenRouterError, imageToFenMultiple } from '../../services/geminiService';
import { readSessionScope } from '../../services/supabase';
import {
  addLibraryQuestions, addLibrarySection, deleteWorksheetRows, loadWorksheetStore, saveWorksheet, type WorksheetStore,
} from '../../services/worksheetService';
import { AddQuestionsModal, type AddSource } from './AddQuestionsModal';
import { PlayBoardModal } from './PlayBoardModal';
import { QuestionEditor } from './QuestionEditor';
import { QuestionLibrary } from './QuestionLibrary';
import { SaveToLibraryModal } from './SaveToLibraryModal';
import { WorksheetSheets } from './WorksheetSheets';
import './worksheet.css';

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
  const [store, setStore] = useState<WorksheetStore>({ sheets: [], questions: [], sections: [] });
  const [listState, setListState] = useState<'loading' | 'ready' | string>('loading');
  const [busy, setBusy] = useState<'save' | 'photo' | 'library' | null>(null);
  const [editing, setEditing] = useState<{ question: WorksheetQuestion; number?: number } | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  /** Kütüphaneye kaydedilecekler; number yoksa kağıdın tamamı */
  const [toLibrary, setToLibrary] = useState<{ questions: WorksheetQuestion[]; number?: number } | null>(null);
  const [section, setSection] = useState<string | null>(FIRST_SECTION);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth >= 1024);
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
      setStore(await loadWorksheetStore());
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

  const mine = useMemo(() => {
    const own = <T extends { clubId?: string }>(rows: T[]) => (activeClubId ? rows.filter((r) => !r.clubId || r.clubId === activeClubId) : rows);
    return { sheets: own(store.sheets), questions: own(store.questions), sections: own(store.sections) };
  }, [store, activeClubId]);
  const folders = useMemo(
    () => buildLibraryTree([...mine.sections.map((s) => s.path), ...mine.questions.map((q) => q.path)]),
    [mine],
  );
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of mine.questions) map.set(q.path, (map.get(q.path) ?? 0) + 1);
    return map;
  }, [mine]);

  const replace = async (next: Worksheet, nextDirty = false): Promise<boolean> => {
    if (dirty && sheet.questions.length > 0) {
      const ok = await confirmDialog({
        title: 'Kaydedilmemiş değişiklik var',
        message: `"${sheet.title}" kağıdındaki değişiklikler kaybolacak.`,
        confirmLabel: 'Kaydetmeden devam et',
        variant: 'danger',
      });
      if (!ok) return false;
    }
    setDraft({ sheet: next, dirty: nextDirty });
    return true;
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
      await deleteWorksheetRows([target.id]);
      setStore((prev) => ({ ...prev, sheets: prev.sheets.filter((s) => s.id !== target.id) }));
      if (sheet.id === target.id) setDraft({ sheet: newWorksheet(), dirty: false });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Silinemedi.', 'error');
    }
  };

  /** Bölümdeki tüm sorularla yeni kağıt; kağıt ayarları korunur. */
  const openSection = (path: string) => {
    const questions = mine.questions.filter((q) => q.path === path).map((q) => newQuestion(q.question));
    const { paper, layout, answers, qrOn, qrUrl, qrLabel } = sheet;
    return replace({ ...newWorksheet(), paper, layout, answers, qrOn, qrUrl, qrLabel, questions });
  };
  const selectSection = (path: string) => {
    setSection(path);
    // Kaydedilmemiş çalışma varken yalnızca liste gösterilir; "Tümünü aç" ile yüklenir.
    if (counts.get(path) && (!dirty || sheet.questions.length === 0)) void openSection(path);
  };
  const addSection = async (path: string): Promise<boolean> => {
    if (!folders.some((f) => f.sections.some((s) => s.path === path))) {
      try {
        const added = await addLibrarySection(path, activeClubId);
        setStore((prev) => ({ ...prev, sections: [...prev.sections, added] }));
      } catch (e) {
        showToast(e instanceof Error ? e.message : 'Bölüm eklenemedi.', 'error');
        return false;
      }
    }
    setSection(path);
    return true;
  };
  const saveToLibrary = async (path: string) => {
    // Aynı soru aynı bölüme ikinci kez yazılmaz.
    const key = (q: WorksheetQuestion) => `${q.fen}|${q.answer}|${q.note}|${q.flipped}`;
    const seen = new Set(mine.questions.filter((q) => q.path === path).map((q) => key(q.question)));
    const fresh = toLibrary!.questions.filter((q) => !seen.has(key(q)) && !!seen.add(key(q)));
    if (fresh.length === 0) {
      showToast('Bu bölümde zaten kayıtlı.', 'success');
      setToLibrary(null);
      return;
    }
    setBusy('library');
    try {
      const added = await addLibraryQuestions(path, fresh, activeClubId);
      setStore((prev) => ({ ...prev, questions: [...prev.questions, ...added] }));
      const skipped = toLibrary!.questions.length - fresh.length;
      showToast(`${added.length} soru "${path}" bölümüne kaydedildi.${skipped ? ` ${skipped} soru zaten vardı.` : ''}`, 'success');
      setSection(path);
      setToLibrary(null);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Kaydedilemedi.', 'error');
    } finally {
      setBusy(null);
    }
  };
  const deleteFromLibrary = async (title: string, message: string, ids: string[]): Promise<boolean> => {
    if (!(await confirmDialog({ title, message, confirmLabel: 'Sil', variant: 'danger' }))) return false;
    try {
      await deleteWorksheetRows(ids);
      setStore((prev) => ({ ...prev, questions: prev.questions.filter((q) => !ids.includes(q.id)), sections: prev.sections.filter((s) => !ids.includes(s.id)) }));
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Silinemedi.', 'error');
      return false;
    }
  };
  const deleteSection = async (path: string) => {
    const count = counts.get(path) ?? 0;
    const ids = [...mine.questions, ...mine.sections].filter((r) => r.path === path).map((r) => r.id);
    const done = await deleteFromLibrary('Alt bölümü sil', count ? `"${path}" ve içindeki ${count} soru kalıcı olarak silinecek.` : `"${path}" silinecek.`, ids);
    if (done) setSection(null);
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

  const change = (next: WorksheetQuestion, warn = false) => {
    update((s) => ({ questions: s.questions.map((x) => (x.id === next.id ? next : x)) }));
    if (warn && next.answer) showToast('Konum değişti; cevabın hâlâ doğru olduğunu kontrol edin.', 'info');
  };
  const removeQuestion = (q: WorksheetQuestion) => update((s) => ({ questions: s.questions.filter((x) => x.id !== q.id) }));

  const paperPx = PAPERS[sheet.paper].width * MM;
  const zoom = previewWidth ? Math.min(1, previewWidth / paperPx) : 1;
  const qrInvalid = !!sheet.qrUrl.trim() && !safeHttpUrl(sheet.qrUrl);
  const missingAnswers = sheet.answers === 'none' ? 0 : sheet.questions.filter((q) => !q.answer).length;
  const empty = sheet.questions.length === 0;
  const playingIndex = sheet.questions.findIndex((q) => q.id === playing);
  const playingQuestion = sheet.questions[playingIndex];
  const toggleAnswers = (value: 'inline' | 'page') => update({ answers: sheet.answers === value ? 'none' : value });

  return (
    <div className="ws overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="ws-btn" aria-pressed={panelOpen} onClick={() => setPanelOpen((v) => !v)}><Library className="h-4 w-4" />Kütüphane</button>
          <h1 className="text-lg font-extrabold">Çalışma Kağıdı</h1>
          <p className="text-sm text-slate-600">{sheet.questions.length} soru · {dirty ? 'Kaydedilmemiş değişiklik var' : sheet.updatedAt ? 'Kaydedildi' : 'Yeni kağıt'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="ws-input !w-auto font-bold" aria-label="Kağıt boyutu" value={sheet.paper} onChange={(e) => update({ paper: e.target.value as Worksheet['paper'] })}><option value="a4">A4 (210×297)</option><option value="a5">A5 (148×210)</option></select>
          <select className="ws-input !w-auto font-bold" aria-label="Sayfa düzeni" value={sheet.layout} onChange={(e) => update({ layout: e.target.value as Worksheet['layout'] })}><option value="2x2">2×2 (4 soru)</option><option value="2x3">2×3 (6 soru)</option><option value="3x3">3×3 (9 soru)</option></select>
          <button type="button" className="ws-btn" aria-pressed={sheet.answers === 'inline'} onClick={() => toggleAnswers('inline')}>
            {sheet.answers === 'inline' ? <><EyeOff className="h-4 w-4" />Cevapları gizle</> : <><Eye className="h-4 w-4" />Cevap anahtarı</>}
          </button>
          <button type="button" className="ws-btn" aria-pressed={sheet.answers === 'page'} title="Cevapları en sona ayrı bir sayfa olarak ekler" onClick={() => toggleAnswers('page')}><FileText className="h-4 w-4" />Ayrı cevap sayfası</button>
          <button type="button" className="ws-btn" aria-pressed={sheet.qrOn} onClick={() => update({ qrOn: !sheet.qrOn })}><QrCode className="h-4 w-4" />QR kod: {sheet.qrOn ? 'Açık' : 'Kapalı'}</button>
          <button type="button" className="ws-btn" onClick={() => setEditing({ question: newQuestion({ fen: START_FEN }) })}><Plus className="h-4 w-4" />Yeni soru</button>
          <button type="button" className="ws-btn" onClick={() => setAdding('archive')}><BookOpen className="h-4 w-4" />Bulmaca arşivi</button>
          <button type="button" className="ws-btn" title="Fotoğraf veya PDF" onClick={() => photoRef.current?.click()} disabled={busy === 'photo'}>
            {busy === 'photo' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}{busy === 'photo' ? 'Tahta okunuyor…' : 'Fotoğraf'}
          </button>
          <input ref={photoRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readPhoto(file);
          }} />
          <button type="button" className="ws-btn" onClick={() => setAdding('text')}><FileText className="h-4 w-4" />PGN yükle</button>
          <button type="button" className="ws-btn" title="Kağıttaki tüm soruları kütüphaneye kaydeder" disabled={empty} onClick={() => setToLibrary({ questions: sheet.questions })}><Library className="h-4 w-4" />Tümünü kaydet</button>
          <button type="button" className="ws-btn ws-primary" onClick={print} disabled={empty}><Printer className="h-4 w-4" />Yazdır / PDF</button>
        </div>
        {sheet.qrOn ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="flex-1"><span className="ws-label">QR kod bağlantısı</span>
              <input className="ws-input" type="url" value={sheet.qrUrl} onChange={(e) => update({ qrUrl: e.target.value })} placeholder="Video bağlantısı (YouTube vb.)" />
              {qrInvalid ? <span className="mt-1 block text-sm text-red-700">Geçerli bir bağlantı yazın.</span> : null}</label>
            <label className="sm:w-64"><span className="ws-label">QR açıklaması (isteğe bağlı)</span>
              <input className="ws-input" value={sheet.qrLabel} maxLength={50} onChange={(e) => update({ qrLabel: e.target.value })} placeholder="Ör. Çözüm videosu" /></label>
          </div>
        ) : null}
        {missingAnswers ? <p className="text-sm font-semibold text-amber-700">{missingAnswers} sorunun cevabı girilmemiş.</p> : null}
      </div>

      <div className={panelOpen ? 'lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]' : ''}>
        {panelOpen ? (
          <aside className="space-y-4 border-b border-slate-200 p-3 lg:border-b-0 lg:border-r">
            <div className="space-y-2">
              <div className="flex items-center justify-between"><h2 className="font-extrabold">Soru Kütüphanesi</h2>
                <button type="button" className="ws-icon" aria-label="Kütüphaneyi gizle" onClick={() => setPanelOpen(false)}><X className="h-4 w-4" /></button></div>
              <button type="button" className="ws-btn ws-primary w-full" onClick={async () => { if (await replace(newWorksheet())) setSection(null); }}><FilePlus2 className="h-4 w-4" />Yeni çalışma</button>
              {listState === 'loading' ? <p className="text-sm text-slate-600">Yükleniyor…</p>
                : listState !== 'ready' ? (
                  <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{listState}</p>
                    <button type="button" onClick={() => void refresh()} className="ws-btn">Yeniden dene</button></div>
                ) : (
                  <QuestionLibrary
                    folders={folders} questions={mine.questions} active={section}
                    onSelect={selectSection} onAddSection={addSection} onOpenAll={(path) => void openSection(path)}
                    onUse={(item: LibraryQuestion) => addQuestions([newQuestion(item.question)])}
                    onDelete={(item) => void deleteFromLibrary('Soruyu sil', 'Soru kütüphaneden kalıcı olarak silinecek.', [item.id])}
                    onDeleteSection={(path) => void deleteSection(path)}
                  />
                )}
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-4">
              <h2 className="font-extrabold">Kayıtlı kağıtlar</h2>
              <label className="block"><span className="ws-label">Kağıt başlığı</span>
                <input className="ws-input" value={sheet.title} maxLength={80} onChange={(e) => update({ title: e.target.value })} /></label>
              <button type="button" onClick={() => void save()} disabled={busy === 'save' || empty} className="ws-btn w-full">
                {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Bu kağıdı kaydet
              </button>
              <ul>
                {mine.sheets.map((s) => (
                  <li key={s.id} className={`flex items-center rounded-lg ${s.id === sheet.id ? 'bg-blue-50' : 'hover:bg-slate-100'}`}>
                    <button type="button" onClick={() => void replace(s)} className="min-w-0 flex-1 px-2 py-2 text-left">
                      <span className="block truncate text-sm font-semibold">{s.title}</span>
                      <span className="block truncate text-xs text-slate-600">{[s.folder, `${s.questions.length} soru`, s.updatedAt ? new Date(s.updatedAt).toLocaleDateString('tr-TR') : ''].filter(Boolean).join(' · ')}</span>
                    </button>
                    <button type="button" title="Kopyasını aç" aria-label={`${s.title} kopyasını aç`} className="p-2 text-slate-500 hover:text-slate-900"
                      onClick={() => void replace({ ...s, id: crypto.randomUUID(), title: `${s.title} (kopya)`, updatedAt: undefined }, true)}><Copy className="h-4 w-4" /></button>
                    <button type="button" title="Sil" aria-label={`${s.title} kağıdını sil`} className="p-2 text-slate-500 hover:text-red-700" onClick={() => void remove(s)}><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        ) : null}

        <div className="min-w-0 bg-slate-100 p-3 sm:p-6">
          <div ref={previewRef}>
            {empty ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-600">Kağıt boş. Yukarıdan yeni soru ekleyin, bulmaca arşivinden seçin ya da fotoğraf veya PGN yükleyin.</p>
            ) : (
              <div className="mx-auto flex w-fit flex-col gap-6 [&>section]:shadow-xl" style={{ zoom }}>
                <WorksheetSheets sheet={sheet} controls={{
                  onOpen: (q) => setPlaying(q.id),
                  onTurn: (q) => change({ ...q, fen: buildFen(parseBoard(q.fen)!, fenTurn(q.fen) === 'w' ? 'b' : 'w', hasCastling(q.fen)) }, true),
                  actions: (q, i) => (
                    <>
                      <span className="ws-card-actions">
                        <button type="button" title="Kütüphaneye kaydet" aria-label={`Soru ${i + 1} kütüphaneye kaydet`} onClick={() => setToLibrary({ questions: [q], number: i + 1 })}><Library /></button>
                        <button type="button" title="Bakış açısını çevir (taşlar yerinde kalır)" aria-label={`Soru ${i + 1} bakış açısını çevir`} onClick={() => change(flipCoordinates(q), true)}><ArrowUpDown /></button>
                        <button type="button" title="Tahtayı 180° döndür" aria-label={`Soru ${i + 1} tahtasını döndür`} onClick={() => change({ ...q, flipped: !q.flipped })}><RotateCw /></button>
                        <button type="button" title="Düzenle" aria-label={`Soru ${i + 1} düzenle`} onClick={() => setEditing({ question: q, number: i + 1 })}><Pencil /></button>
                        <button type="button" title="Sil" aria-label={`Soru ${i + 1} sil`} className="ws-danger" onClick={() => removeQuestion(q)}><Trash2 /></button>
                      </span>
                      <span className="ws-card-move">
                        <button type="button" title="Öne al" aria-label={`Soru ${i + 1} öne al`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></button>
                        <button type="button" title="Sona al" aria-label={`Soru ${i + 1} sona al`} disabled={i === sheet.questions.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
                      </span>
                    </>
                  ),
                }} />
              </div>
            )}
          </div>
        </div>
      </div>

      {playingQuestion ? (
        <PlayBoardModal
          key={playingQuestion.id}
          question={playingQuestion}
          number={playingIndex + 1}
          onClose={() => setPlaying(null)}
          actions={(
            <>
              <button type="button" className="ws-btn ws-small" onClick={() => { setPlaying(null); setEditing({ question: playingQuestion, number: playingIndex + 1 }); }}><Pencil className="h-4 w-4" />Düzenle</button>
              <button type="button" className="ws-btn ws-small" onClick={() => { setPlaying(null); setToLibrary({ questions: [playingQuestion], number: playingIndex + 1 }); }}><Library className="h-4 w-4" />Kütüphaneye kaydet</button>
              <button type="button" className="ws-btn ws-small" onClick={() => { setPlaying(null); removeQuestion(playingQuestion); }}><Trash2 className="h-4 w-4" />Sil</button>
            </>
          )}
        />
      ) : null}
      {toLibrary ? (
        <SaveToLibraryModal
          title={toLibrary.number ? `Soru ${toLibrary.number} kütüphaneye kaydet` : `${toLibrary.questions.length} soruyu kütüphaneye kaydet`}
          folders={folders} counts={counts} initial={section ?? FIRST_SECTION} busy={busy === 'library'}
          onSave={(path) => void saveToLibrary(path)}
          onClose={() => setToLibrary(null)}
        />
      ) : null}
      {editing ? (
        <QuestionEditor
          key={editing.question.id}
          question={editing.question}
          number={editing.number}
          onClose={() => setEditing(null)}
          onSave={(q) => {
            if (editing.number) change(q);
            else addQuestions([q]);
            setEditing(null);
          }}
        />
      ) : null}
      {adding ? (
        <AddQuestionsModal
          initial={adding}
          puzzles={puzzles}
          sheets={mine.sheets}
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
