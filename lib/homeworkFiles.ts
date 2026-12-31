import type { HomeworkAttachment } from '../types';
import { getRuntimeEnv } from '../runtimeEnv';
import { getServiceSupabase, readSessionToken } from '../services/supabase';

/** Özel (herkese kapalı) kova — kurulum: supabase_homework_files.sql */
const BUCKET = 'homework-files';
export const HOMEWORK_FILE_MAX_MB = 50;
export const HOMEWORK_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm';

const TYPES: Record<string, { mime: string; kind: HomeworkAttachment['kind'] }> = {
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  jpg: { mime: 'image/jpeg', kind: 'image' },
  jpeg: { mime: 'image/jpeg', kind: 'image' },
  png: { mime: 'image/png', kind: 'image' },
  webp: { mime: 'image/webp', kind: 'image' },
  mp4: { mime: 'video/mp4', kind: 'video' },
  mov: { mime: 'video/quicktime', kind: 'video' },
  webm: { mime: 'video/webm', kind: 'video' },
};

const fileType = (name: string) => TYPES[name.split('.').pop()?.toLowerCase() ?? ''];

/** Uygunsa null, değilse kullanıcıya gösterilecek neden. */
export function homeworkFileProblem(file: File): string | null {
  if (!fileType(file.name)) return `"${file.name}" desteklenmiyor. PDF, JPG, PNG, WEBP, MP4, MOV veya WEBM seçin.`;
  if (file.size === 0) return `"${file.name}" boş görünüyor.`;
  if (file.size > HOMEWORK_FILE_MAX_MB * 1024 * 1024) {
    return `"${file.name}" ${HOMEWORK_FILE_MAX_MB} MB sınırını aşıyor. Büyük videoları YouTube'a (liste dışı) yükleyip bağlantısını ekleyin.`;
  }
  return null;
}

/** Yalnızca http(s) bağlantıları kabul edilir (javascript: vb. engellenir). */
export function safeHttpUrl(raw: string | undefined): string | null {
  const text = raw?.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** folder: `odev` (antrenör) veya `teslim/<öğrenci id>`. Büyük videoda ilerleme görünsün diye XHR kullanılır. */
export function uploadHomeworkFile(
  file: File,
  folder: string,
  onProgress?: (percent: number) => void,
): Promise<HomeworkAttachment> {
  const problem = homeworkFileProblem(file);
  const type = fileType(file.name);
  const token = readSessionToken();
  if (problem || !type) return Promise.reject(new Error(problem ?? 'Dosya türü desteklenmiyor.'));
  if (!token) return Promise.reject(new Error('Oturumunuz sona ermiş. Yeniden giriş yapın.'));

  const id = crypto.randomUUID();
  const path = `${folder}/${id}.${file.name.split('.').pop()!.toLowerCase()}`;
  const base = getRuntimeEnv('VITE_SUPABASE_URL').replace(/\/+$/, '');
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${base}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', getRuntimeEnv('VITE_SUPABASE_ANON_KEY'));
    xhr.setRequestHeader('Content-Type', type.mime);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new Error(`"${file.name}" yüklenemedi. İnternet bağlantınızı kontrol edin.`));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ id, kind: type.kind, name: file.name, path, size: file.size });
        return;
      }
      console.error('[homeworkFiles] yükleme hatası', xhr.status, xhr.responseText.slice(0, 300));
      const tooLarge = xhr.status === 413 || /exceeded the maximum/i.test(xhr.responseText);
      const noBucket = /bucket not found/i.test(xhr.responseText);
      reject(new Error(
        tooLarge ? `"${file.name}" sunucunun izin verdiği boyuttan büyük. Videoyu bağlantı olarak ekleyin.`
          : noBucket ? 'Dosya alanı henüz kurulmamış (supabase_homework_files.sql çalıştırılmalı).'
            : `"${file.name}" yüklenemedi (hata ${xhr.status}).`,
      ));
    };
    xhr.send(file);
  });
}

/** Dosya herkese açık değildir; 2 saat geçerli bağlantı üretilir. */
export async function homeworkFileUrl(item: HomeworkAttachment): Promise<string> {
  if (item.kind === 'link') {
    const url = safeHttpUrl(item.url);
    if (url) return url;
    throw new Error('Bağlantı geçersiz.');
  }
  const sb = getServiceSupabase();
  if (!sb || !item.path) throw new Error('Dosya açılamadı. Yeniden giriş yapın.');
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(item.path, 2 * 60 * 60);
  if (error || !data?.signedUrl) throw new Error('Dosya açılamadı; silinmiş olabilir.');
  return data.signedUrl;
}

export async function removeHomeworkFiles(items: HomeworkAttachment[]): Promise<void> {
  const paths = items.map((i) => i.path).filter((p): p is string => !!p);
  const sb = getServiceSupabase();
  if (!sb || paths.length === 0) return;
  const { error } = await sb.storage.from(BUCKET).remove(paths);
  if (error) console.warn('[homeworkFiles] dosya silinemedi:', error.message);
}
