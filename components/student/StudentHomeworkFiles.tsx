import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { HomeworkAssignment, HomeworkAttachment, HomeworkSubmission } from '../../types';
import { HomeworkAttachmentList } from '../homework/HomeworkAttachmentList';
import { HomeworkFilePicker } from '../homework/HomeworkFilePicker';

/** Öğrenci panelinde dosyalı ödev: antrenörün dosyaları + isteğe bağlı cevap dosyası + teslim. */
export const StudentHomeworkFiles: React.FC<{
  homework: HomeworkAssignment;
  studentId: string;
  submission?: HomeworkSubmission;
  /** Yoksa (veli görünümü) yalnızca okunur. */
  onSubmit?: (homeworkId: string, files: HomeworkAttachment[]) => Promise<boolean>;
}> = ({ homework, studentId, submission, onSubmit }) => {
  const [files, setFiles] = useState<HomeworkAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async () => {
    setBusy(true);
    setFailed(false);
    const ok = await onSubmit!(homework.id, files);
    setBusy(false);
    setFailed(!ok);
  };

  return (
    <div className="mt-4 space-y-3">
      <HomeworkAttachmentList items={homework.attachments ?? []} />
      {submission ? (
        submission.files?.length ? (
          <div>
            <p className="mb-2 text-xs font-bold text-slate-300">Teslim edilen dosyalar</p>
            <HomeworkAttachmentList items={submission.files} />
          </div>
        ) : null
      ) : onSubmit ? (
        <>
          <p className="text-xs text-slate-400">Cevabınızı dosya olarak da gönderebilirsiniz (isteğe bağlı).</p>
          <HomeworkFilePicker folder={`teslim/${studentId}`} items={files} onChange={setFiles} onBusyChange={setBusy} />
          {failed ? <p role="alert" className="text-xs text-rose-300">Teslim kaydedilemedi. Lütfen yeniden deneyin.</p> : null}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-60 sm:w-auto"
          >
            <Check className="w-4 h-4" />Ödevi teslim et
          </button>
        </>
      ) : null}
    </div>
  );
};
