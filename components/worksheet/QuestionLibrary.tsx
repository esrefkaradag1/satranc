import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { cleanName, isDefaultSection, libraryPath, type LibraryFolder, type LibraryQuestion } from '../../lib/worksheet';
import { DiagramBoard } from './WorksheetSheets';

const AddRow: React.FC<{ placeholder: string; primary?: boolean; onAdd: (name: string) => Promise<boolean> }> = ({ placeholder, primary, onAdd }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="flex gap-1.5" onSubmit={async (e) => {
      e.preventDefault();
      const clean = cleanName(name);
      if (!clean || busy) return;
      setBusy(true);
      if (await onAdd(clean)) setName('');
      setBusy(false);
    }}>
      <input className="ws-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" disabled={busy || !name.trim()} aria-label={`${placeholder} ekle`} className={`ws-btn !px-3 ${primary ? 'ws-primary' : ''}`}><Plus className="h-4 w-4" /></button>
    </form>
  );
};

/** Sol panel: klasör → alt bölüm → sorular */
export const QuestionLibrary: React.FC<{
  folders: LibraryFolder[];
  questions: LibraryQuestion[];
  active: string | null;
  onSelect: (path: string) => void;
  onAddSection: (path: string) => Promise<boolean>;
  onOpenAll: (path: string) => void;
  onUse: (item: LibraryQuestion) => void;
  onDelete: (item: LibraryQuestion) => void;
  onDeleteSection: (path: string) => void;
}> = ({ folders, questions, active, onSelect, onAddSection, onOpenAll, onUse, onDelete, onDeleteSection }) => {
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  // Seçilen bölümün klasörü açılır; diğerleri kullanıcının bıraktığı gibi kalır.
  useEffect(() => {
    if (active) setOpenFolders((prev) => ({ ...prev, [active.split(' / ')[0]!]: true }));
  }, [active]);
  const count = (match: (path: string) => boolean) => questions.filter((q) => match(q.path)).length;
  const items = questions.filter((q) => q.path === active);

  return (
    <div className="space-y-2">
      <AddRow primary placeholder="Yeni klasör" onAdd={(name) => onAddSection(libraryPath(name.toLocaleUpperCase('tr'), 'Genel'))} />
      {folders.map((f) => {
        const open = !!openFolders[f.name];
        return (
          <div key={f.name} className="ws-folder">
            <button type="button" aria-expanded={open} onClick={() => setOpenFolders((prev) => ({ ...prev, [f.name]: !open }))}>
              {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="ws-count">{count((p) => f.sections.some((s) => s.path === p))}</span>
            </button>
            {open ? (
              <div className="space-y-1 p-1.5">
                {f.sections.map((s) => (
                  <button key={s.path} type="button" className="ws-section" aria-current={s.path === active} onClick={() => onSelect(s.path)}>
                    <span className="truncate">{s.name}</span><span className="ws-count">{count((p) => p === s.path)}</span>
                  </button>
                ))}
                <AddRow placeholder="Alt bölüm" onAdd={(name) => onAddSection(libraryPath(f.name, name))} />
              </div>
            ) : null}
          </div>
        );
      })}

      {active ? (
        <div className="border-t border-white/10 pt-3">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="min-w-0 flex-1 text-sm font-extrabold">{active} ({items.length})</h3>
            {items.length ? <button type="button" className="ws-btn ws-primary ws-small" onClick={() => onOpenAll(active)}>Tümünü aç</button> : null}
            {isDefaultSection(active) ? null : <button type="button" className="ws-icon ws-danger" title="Alt bölümü sil" aria-label={`${active} bölümünü sil`} onClick={() => onDeleteSection(active)}><Trash2 className="h-4 w-4" /></button>}
          </div>
          {items.length === 0 ? <p className="text-sm text-slate-300">Bu bölüm boş. Kağıttaki bir sorunun kitap simgesine basarak buraya kaydedebilirsiniz.</p> : (
            <ul className="space-y-2">
              {items.map((item, i) => (
                <li key={item.id} className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-900/60 p-2">
                  <span className="w-14 shrink-0 rounded bg-white"><DiagramBoard fen={item.question.fen} flipped={item.question.flipped} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-slate-300">{i + 1}. {item.question.note || item.question.answer || 'Soru'}</span>
                    <button type="button" className="ws-btn ws-small mt-1" onClick={() => onUse(item)}>Kağıda ekle</button>
                  </span>
                  <button type="button" className="ws-icon ws-danger" aria-label={`${i + 1}. soruyu kütüphaneden sil`} title="Kütüphaneden sil" onClick={() => onDelete(item)}><X className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
};
