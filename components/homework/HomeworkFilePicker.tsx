import React, { useId, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import type { HomeworkAttachment } from '../../types';
import { HOMEWORK_FILE_ACCEPT, HOMEWORK_FILE_MAX_MB, removeHomeworkFiles, uploadHomeworkFile } from '../../lib/homeworkFiles';
import { HomeworkAttachmentList } from './HomeworkAttachmentList';

/** Dosya seç → hemen yükle → listede göster. */
export const HomeworkFilePicker: React.FC<{
  folder: string;
  items: HomeworkAttachment[];
  onChange: React.Dispatch<React.SetStateAction<HomeworkAttachment[]>>;
  onBusyChange: (busy: boolean) => void;
}> = ({ folder, items, onChange, onBusyChange }) => {
  const inputId = useId();
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    setErrors([]);
    onBusyChange(true);
    for (const file of files) {
      setProgress({ name: file.name, percent: 0 });
      try {
        const item = await uploadHomeworkFile(file, folder, (percent) => setProgress({ name: file.name, percent }));
        onChange((prev) => [...prev, item]);
      } catch (e) {
        setErrors((prev) => [...prev, e instanceof Error ? e.message : 'Dosya yüklenemedi.']);
      }
    }
    setProgress(null);
    onBusyChange(false);
  };

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/20 bg-slate-900/40 px-4 py-3 text-center ${progress ? 'opacity-70' : 'cursor-pointer hover:border-indigo-400/60'}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!progress) void upload(Array.from(e.dataTransfer.files));
        }}
      >
        <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
          {progress ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-indigo-300" />}
          {progress ? `${progress.name} yükleniyor · %${progress.percent}` : 'PDF, fotoğraf veya video seç'}
        </span>
        <span className="text-xs text-slate-400">Dosya başına en çok {HOMEWORK_FILE_MAX_MB} MB · video için MP4 önerilir</span>
      </label>
      <input
        id={inputId}
        type="file"
        multiple
        accept={HOMEWORK_FILE_ACCEPT}
        disabled={!!progress}
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void upload(files);
        }}
      />
      {errors.map((message) => <p key={message} role="alert" className="text-xs text-rose-300">{message}</p>)}
      {items.length > 0 ? (
        <HomeworkAttachmentList
          items={items}
          onRemove={(item) => {
            onChange((prev) => prev.filter((x) => x.id !== item.id));
            void removeHomeworkFiles([item]);
          }}
        />
      ) : null}
    </div>
  );
};
