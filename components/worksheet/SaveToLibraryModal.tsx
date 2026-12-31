import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Save, X } from 'lucide-react';
import type { LibraryFolder } from '../../lib/worksheet';
import './worksheet.css';

/** Tek soruyu veya kağıttaki tüm soruları kütüphanede bir alt bölüme kaydetme */
export const SaveToLibraryModal: React.FC<{
  title: string;
  folders: LibraryFolder[];
  counts: Map<string, number>;
  initial: string;
  busy: boolean;
  onSave: (path: string) => void;
  onClose: () => void;
}> = ({ title, folders, counts, initial, busy, onSave, onClose }) => {
  const [path, setPath] = useState(initial);
  const folder = folders.find((f) => f.sections.some((s) => s.path === path)) ?? folders[0]!;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="ws ws-overlay">
      <form role="dialog" aria-modal="true" aria-label={title} className="ws-modal max-w-md" onSubmit={(e) => { e.preventDefault(); onSave(path); }}>
        <div className="ws-modal-head"><h2>{title}</h2><button type="button" className="ws-icon" onClick={onClose} aria-label="Kapat"><X className="h-4 w-4" /></button></div>
        <div className="space-y-4 p-5">
          <label className="block"><span className="ws-label">Klasör</span>
            <select className="ws-input" value={folder.name} onChange={(e) => setPath(folders.find((f) => f.name === e.target.value)!.sections[0]!.path)}>
              {folders.map((f) => <option key={f.name}>{f.name}</option>)}
            </select></label>
          <label className="block"><span className="ws-label">Alt bölüm</span>
            <select className="ws-input" value={path} onChange={(e) => setPath(e.target.value)}>
              {folder.sections.map((s) => <option key={s.path} value={s.path}>{s.name} ({counts.get(s.path) ?? 0} soru)</option>)}
            </select></label>
        </div>
        <div className="ws-modal-foot">
          <button type="button" className="ws-btn" onClick={onClose}>İptal</button>
          <button type="submit" className="ws-btn ws-primary" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Kaydet</button>
        </div>
      </form>
    </div>,
    document.body,
  );
};
