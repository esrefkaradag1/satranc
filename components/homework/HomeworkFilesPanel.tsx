import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, CircleDashed, Link2, Plus, Send, Trash2 } from 'lucide-react';
import type { HomeworkAssignment, HomeworkAttachment, Student } from '../../types';
import { useApp } from '../../AppContext';
import { resolveHomeworkAssignees } from '../../homeworkUtils';
import { removeHomeworkFiles, safeHttpUrl } from '../../lib/homeworkFiles';
import { HomeworkAttachmentList } from './HomeworkAttachmentList';
import { HomeworkFilePicker } from './HomeworkFilePicker';

const INPUT = 'w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-400';
const LABEL = 'mb-1.5 block text-xs font-bold text-slate-300';

const dateTR = (iso?: string) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('tr-TR') : null);

/** Ödev Yönetimi → PDF & Video: dosyalı ödev gönderme ve teslim takibi. */
export const HomeworkFilesPanel: React.FC<{ visibleStudents: Student[] }> = ({ visibleStudents }) => {
  const {
    scopedStudents, scopedHomeworks, scopedTrainingGroups, homeworkSubmissions,
    addHomework, deleteHomework, confirmDialog, showToast,
  } = useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [mode, setMode] = useState<'groups' | 'students'>('groups');
  const [groups, setGroups] = useState<string[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState<HomeworkAttachment[]>([]);
  const [link, setLink] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const groupNames = useMemo(
    () => [...new Set(scopedTrainingGroups.map((g) => g.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')),
    [scopedTrainingGroups],
  );
  const activeStudents = useMemo(() => scopedStudents.filter((s) => s.status !== 'inactive'), [scopedStudents]);
  const searchedStudents = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return activeStudents.filter((s) => !q || s.name.toLocaleLowerCase('tr').includes(q) || studentIds.includes(s.id));
  }, [activeStudents, search, studentIds]);

  const visibleIds = useMemo(() => new Set(visibleStudents.map((s) => s.id)), [visibleStudents]);
  const rows = useMemo(
    () => scopedHomeworks
      .filter((hw) => (hw.attachments?.length ?? 0) > 0)
      .map((hw) => ({ hw, assignees: resolveHomeworkAssignees(hw, activeStudents) }))
      .filter(({ assignees }) => assignees.length === 0 || assignees.some((s) => visibleIds.has(s.id)))
      .sort((a, b) => (b.hw.createdAt ?? '').localeCompare(a.hw.createdAt ?? '')),
    [scopedHomeworks, activeStudents, visibleIds],
  );

  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, value: string) =>
    set((prev) => (prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]));

  const addLink = () => {
    const url = safeHttpUrl(link);
    if (!url) {
      setError('Geçerli bir bağlantı yazın (ör. YouTube adresi).');
      return;
    }
    setError(null);
    setFiles((prev) => [...prev, { id: crypto.randomUUID(), kind: 'link', name: url.replace(/^https?:\/\/(www\.)?/, ''), url }]);
    setLink('');
  };

  const send = async () => {
    const targets = mode === 'groups' ? groups.map((g) => `group:${g}`) : studentIds;
    const problem = !title.trim() ? 'Ödev başlığı yazın.'
      : files.length === 0 ? 'En az bir dosya veya bağlantı ekleyin.'
        : targets.length === 0 ? (mode === 'groups' ? 'En az bir grup seçin.' : 'En az bir öğrenci seçin.') : null;
    setError(problem);
    if (problem) return;
    setSaving(true);
    const ok = await addHomework({
      title: title.trim(),
      description: note.trim() || undefined,
      attachments: files,
      puzzles: [],
      dueDate,
      endDate: dueDate || undefined,
      assignedTo: targets,
    });
    setSaving(false);
    if (!ok) {
      setError('Ödev kaydedilemedi. Dosyalarınız duruyor; yeniden göndermeyi deneyin.');
      return;
    }
    showToast('Ödev gönderildi.', 'success');
    setTitle(''); setNote(''); setDueDate(''); setGroups([]); setStudentIds([]); setSearch(''); setFiles([]); setFormOpen(false);
  };

  const remove = async (hw: HomeworkAssignment) => {
    const ok = await confirmDialog({
      title: 'Ödevi sil',
      message: `"${hw.title}" ve dosyaları (öğrenci teslimleri dahil) kalıcı olarak silinecek.`,
      confirmLabel: 'Sil',
      variant: 'danger',
    });
    if (!ok) return;
    const submitted = homeworkSubmissions.filter((s) => s.homeworkId === hw.id).flatMap((s) => s.files ?? []);
    deleteHomework(hw.id);
    void removeHomeworkFiles([...(hw.attachments ?? []), ...submitted]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">PDF, fotoğraf, video veya bağlantı içeren ödevler.</p>
        <button
          type="button"
          onClick={() => setFormOpen((v) => !v)}
          disabled={uploading || saving}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />{formOpen ? 'Formu kapat' : 'Dosyalı ödev gönder'}
        </button>
      </div>

      {formOpen ? (
        <div className="space-y-4 rounded-2xl border border-white/10 bg-slate-800/40 p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <label><span className={LABEL}>Başlık</span>
              <input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ör. Çatal taktiği çalışma kâğıdı" />
            </label>
            <label><span className={LABEL}>Son tarih (isteğe bağlı)</span>
              <input className={INPUT} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
          </div>
          <label className="block"><span className={LABEL}>Açıklama (isteğe bağlı)</span>
            <textarea className={INPUT} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>

          <div>
            <span className={LABEL}>Dosyalar</span>
            <HomeworkFilePicker folder="odev" items={files} onChange={setFiles} onBusyChange={setUploading} />
            <div className="mt-2 flex gap-2">
              <input
                className={INPUT}
                type="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }}
                placeholder="Veya YouTube / web bağlantısı yapıştırın"
                aria-label="Bağlantı"
              />
              <button type="button" onClick={addLink} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-700 px-3 text-sm font-bold text-white hover:bg-slate-600">
                <Link2 className="w-4 h-4" />Ekle
              </button>
            </div>
          </div>

          <div>
            <span className={LABEL}>Kime</span>
            <div className="mb-2 inline-flex rounded-xl bg-black/30 p-1">
              {([['groups', 'Gruplar'], ['students', 'Öğrenciler']] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}
                  className={`rounded-lg px-4 py-2 text-xs font-bold ${mode === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'students' ? (
              <input className={`${INPUT} mb-2`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Öğrenci ara..." aria-label="Öğrenci ara" />
            ) : null}
            <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
              {(mode === 'groups'
                ? groupNames.map((g) => ({ id: g, name: g, sub: '' }))
                : searchedStudents.map((s) => ({ id: s.id, name: s.name, sub: s.group ?? '' }))
              ).map((o) => (
                <label key={o.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-white hover:bg-white/5">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-indigo-500"
                    checked={(mode === 'groups' ? groups : studentIds).includes(o.id)}
                    onChange={() => toggle(mode === 'groups' ? setGroups : setStudentIds, o.id)}
                  />
                  <span className="min-w-0 truncate">{o.name}</span>
                  {o.sub ? <span className="ml-auto shrink-0 text-xs text-slate-500">{o.sub}</span> : null}
                </label>
              ))}
            </div>
          </div>

          {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
          <button
            type="button"
            onClick={() => void send()}
            disabled={uploading || saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-60 sm:w-auto"
          >
            <Send className="w-4 h-4" />
            {uploading ? 'Dosya yükleniyor…' : saving ? 'Gönderiliyor…' : 'Ödevi gönder'}
          </button>
        </div>
      ) : null}

      {rows.length === 0 && !formOpen ? (
        <p className="rounded-xl border border-dashed border-white/10 p-10 text-center text-sm text-slate-400">
          Henüz dosyalı ödev yok. "Dosyalı ödev gönder" ile PDF veya video paylaşabilirsiniz.
        </p>
      ) : null}

      {rows.map(({ hw, assignees }) => {
        const byStudent = new Map(homeworkSubmissions.filter((s) => s.homeworkId === hw.id).map((s) => [s.studentId, s]));
        const done = assignees.filter((s) => byStudent.has(s.id)).length;
        const open = openId === hw.id;
        return (
          <div key={hw.id} className="rounded-2xl border border-white/10 bg-slate-800/40">
            <div className="flex items-center gap-2 p-3">
              <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : hw.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-white">{hw.title}</span>
                  <span className="text-xs text-slate-400">
                    {hw.attachments!.length} dosya{dateTR(hw.createdAt) ? ` · ${dateTR(hw.createdAt)}` : ''}{hw.dueDate ? ` · son tarih ${dateTR(hw.dueDate)}` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-emerald-300">{done}/{assignees.length} teslim</span>
              </button>
              <button type="button" onClick={() => void remove(hw)} aria-label={`${hw.title} ödevini sil`} className="p-2.5 text-slate-400 hover:text-rose-300">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            {open ? (
              <div className="space-y-3 border-t border-white/5 p-3">
                {hw.description ? <p className="whitespace-pre-line text-sm text-slate-300">{hw.description}</p> : null}
                <HomeworkAttachmentList items={hw.attachments!} />
                <ul className="divide-y divide-white/5">
                  {assignees.map((s) => {
                    const sub = byStudent.get(s.id);
                    return (
                      <li key={s.id} className="space-y-2 py-2">
                        <div className="flex items-center gap-2 text-sm">
                          {sub ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" /> : <CircleDashed className="w-4 h-4 shrink-0 text-slate-500" />}
                          <span className="min-w-0 flex-1 truncate text-white">{s.name}</span>
                          <span className="shrink-0 text-xs text-slate-400">{sub ? `Teslim: ${dateTR(sub.submittedAt)}` : 'Bekleniyor'}</span>
                        </div>
                        {sub?.files?.length ? <HomeworkAttachmentList items={sub.files} /> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};
