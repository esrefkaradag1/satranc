import React, { useState } from 'react';
import { ExternalLink, FileText, Image as ImageIcon, Link2, Loader2, Play, Video, X } from 'lucide-react';
import type { HomeworkAttachment } from '../../types';
import { homeworkFileUrl } from '../../lib/homeworkFiles';

const ICONS = { pdf: FileText, image: ImageIcon, video: Video, link: Link2 } as const;

/** Ödev dosyaları: video yerinde oynar, diğerleri yeni sekmede açılır. onRemove verilirse çıkarma düğmesi görünür. */
export const HomeworkAttachmentList: React.FC<{
  items: HomeworkAttachment[];
  onRemove?: (item: HomeworkAttachment) => void;
}> = ({ items, onRemove }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [video, setVideo] = useState<{ id: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = async (item: HomeworkAttachment) => {
    setError(null);
    if (video?.id === item.id) {
      setVideo(null);
      return;
    }
    // Sekme, tıklama anında açılmazsa tarayıcı açılır pencere sayıp engeller.
    const tab = item.kind === 'video' ? null : window.open('', '_blank');
    if (tab) tab.opener = null;
    setBusyId(item.id);
    try {
      const url = await homeworkFileUrl(item);
      if (item.kind === 'video') setVideo({ id: item.id, url });
      else if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setError(e instanceof Error ? e.message : 'Dosya açılamadı.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2">
      {items.map((item) => {
        const Icon = ICONS[item.kind] ?? FileText;
        return (
          <div key={item.id} className="rounded-xl border border-white/10 bg-slate-900/50 overflow-hidden">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => void open(item)}
                disabled={busyId === item.id}
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left hover:bg-white/5 transition-colors"
              >
                <Icon className="w-4 h-4 shrink-0 text-indigo-300" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{item.name}</span>
                {item.size ? (
                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                    {item.size >= 1048576 ? `${(item.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(item.size / 1024))} KB`}
                  </span>
                ) : null}
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-indigo-300">
                  {busyId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    : item.kind === 'video' ? <Play className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                  {item.kind === 'video' ? (video?.id === item.id ? 'Kapat' : 'İzle') : 'Aç'}
                </span>
              </button>
              {onRemove ? (
                <button
                  type="button"
                  onClick={() => onRemove(item)}
                  aria-label={`${item.name} dosyasını çıkar`}
                  className="p-3 text-slate-400 hover:text-rose-300"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
            {video?.id === item.id ? (
              <video
                src={video.url}
                controls
                autoPlay
                playsInline
                onError={() => setError('Bu video tarayıcınızda oynatılamadı. MP4 biçimi önerilir.')}
                className="w-full max-h-[60vh] bg-black"
              />
            ) : null}
          </div>
        );
      })}
      {error ? <p role="alert" className="text-xs text-rose-300">{error}</p> : null}
    </div>
  );
};
