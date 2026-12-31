import { normalizeWorksheet, type Worksheet } from '../lib/worksheet';
import { getServiceSupabase, readSessionScope } from './supabase';

/** Kurulum: supabase_worksheets.sql */
const TABLE = 'chess_worksheets';

function client() {
  const sb = getServiceSupabase();
  if (!sb) throw new Error('Oturumunuz sona ermiş. Yeniden giriş yapın.');
  return sb;
}

function toError(error: { code?: string; message: string }, action: string): Error {
  console.error(`[worksheets] ${action}:`, error.code, error.message);
  return new Error(
    error.code === 'PGRST205' || error.code === '42P01'
      ? 'Çalışma kağıdı tablosu henüz kurulmamış (supabase_worksheets.sql çalıştırılmalı).'
      : `Çalışma kağıdı ${action}. Lütfen yeniden deneyin.`,
  );
}

export async function loadWorksheets(): Promise<Worksheet[]> {
  const { data, error } = await client()
    .from(TABLE)
    .select('id,club_id,folder,title,data,updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw toError(error, 'listesi alınamadı');
  return (data ?? []).flatMap((row) => {
    const sheet = normalizeWorksheet({
      ...(row.data as object),
      id: row.id,
      clubId: row.club_id,
      folder: row.folder,
      title: row.title,
      updatedAt: row.updated_at,
    });
    return sheet ? [sheet] : [];
  });
}

/** adminClubId: yöneticinin seçili kulübü; kulüp/antrenörde oturumdaki kulüp geçerlidir. */
export async function saveWorksheet(sheet: Worksheet, adminClubId: string | null): Promise<Worksheet> {
  const scope = readSessionScope();
  const clubId = scope.role === 'admin' ? sheet.clubId ?? adminClubId : scope.clubId;
  const updatedAt = new Date().toISOString();
  const { id, folder, title, paper, layout, answers, qrUrl, qrLabel, questions } = sheet;
  const { error } = await client().from(TABLE).upsert({
    id,
    club_id: clubId ?? null,
    folder: folder.trim(),
    title: title.trim(),
    data: { paper, layout, answers, qrUrl, qrLabel, questions },
    updated_at: updatedAt,
  });
  if (error) throw toError(error, 'kaydedilemedi');
  return { ...sheet, folder: folder.trim(), title: title.trim(), clubId: clubId ?? undefined, updatedAt };
}

export async function deleteWorksheet(id: string): Promise<void> {
  const { error } = await client().from(TABLE).delete().eq('id', id);
  if (error) throw toError(error, 'silinemedi');
}
