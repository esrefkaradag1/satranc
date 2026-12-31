import {
  normalizeQuestion, normalizeWorksheet,
  type LibraryQuestion, type LibrarySection, type Worksheet, type WorksheetQuestion,
} from '../lib/worksheet';
import { getServiceSupabase, readSessionScope } from './supabase';

/**
 * Kurulum: supabase_worksheets.sql
 * Aynı tabloda üç kayıt türü durur (data.kind): kağıt (boş), kütüphane sorusu ('question'), kütüphane alt bölümü ('section').
 */
const TABLE = 'chess_worksheets';
const PAGE = 1000;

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
      : `${action}. Lütfen yeniden deneyin.`,
  );
}

/** Yöneticinin seçili kulübü; kulüp/antrenörde oturumdaki kulüp geçerlidir. */
function ownerClub(adminClubId: string | null | undefined): string | null {
  const scope = readSessionScope();
  return (scope.role === 'admin' ? adminClubId : scope.clubId) ?? null;
}

export type WorksheetStore = { sheets: Worksheet[]; questions: LibraryQuestion[]; sections: LibrarySection[] };

export async function loadWorksheetStore(): Promise<WorksheetStore> {
  const store: WorksheetStore = { sheets: [], questions: [], sections: [] };
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client()
      .from(TABLE)
      .select('id,club_id,folder,title,data,updated_at')
      .order('updated_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw toError(error, 'Çalışma kağıtları alınamadı');
    for (const row of data ?? []) {
      const raw = (row.data ?? {}) as { kind?: string; order?: number; question?: Partial<WorksheetQuestion> };
      const base = { id: String(row.id), clubId: row.club_id || undefined, path: String(row.folder ?? '') };
      if (raw.kind === 'section') {
        store.sections.push(base);
      } else if (raw.kind === 'question') {
        const question = normalizeQuestion(raw.question);
        if (question) store.questions.push({ ...base, question, order: Number(raw.order) || 0 });
      } else {
        const sheet = normalizeWorksheet({ ...raw, id: row.id, clubId: row.club_id, folder: row.folder, title: row.title, updatedAt: row.updated_at });
        if (sheet) store.sheets.push(sheet);
      }
    }
    if ((data ?? []).length < PAGE) break;
  }
  store.questions.sort((a, b) => a.order - b.order);
  store.sections.reverse();
  return store;
}

export async function saveWorksheet(sheet: Worksheet, adminClubId: string | null): Promise<Worksheet> {
  const clubId = ownerClub(sheet.clubId ?? adminClubId);
  const updatedAt = new Date().toISOString();
  const { id, folder, title, paper, layout, answers, qrOn, qrUrl, qrLabel, questions } = sheet;
  const { error } = await client().from(TABLE).upsert({
    id,
    club_id: clubId,
    folder: folder.trim(),
    title: title.trim(),
    data: { paper, layout, answers, qrOn, qrUrl, qrLabel, questions },
    updated_at: updatedAt,
  });
  if (error) throw toError(error, 'Çalışma kağıdı kaydedilemedi');
  return { ...sheet, folder: folder.trim(), title: title.trim(), clubId: clubId ?? undefined, updatedAt };
}

export async function addLibraryQuestions(path: string, questions: WorksheetQuestion[], adminClubId: string | null): Promise<LibraryQuestion[]> {
  const clubId = ownerClub(adminClubId);
  const now = Date.now();
  const added = questions.map((q, i): LibraryQuestion => {
    const id = crypto.randomUUID();
    return { id, clubId: clubId ?? undefined, path, order: now + i, question: { ...q, id } };
  });
  const { error } = await client().from(TABLE).upsert(added.map(({ id, order, question }) => ({
    id, club_id: clubId, folder: path, title: '', data: { kind: 'question', order, question }, updated_at: new Date(now).toISOString(),
  })));
  if (error) throw toError(error, 'Soru kütüphaneye kaydedilemedi');
  return added;
}

export async function addLibrarySection(path: string, adminClubId: string | null): Promise<LibrarySection> {
  const clubId = ownerClub(adminClubId);
  const id = crypto.randomUUID();
  const { error } = await client().from(TABLE).upsert({
    id, club_id: clubId, folder: path, title: '', data: { kind: 'section' }, updated_at: new Date().toISOString(),
  });
  if (error) throw toError(error, 'Bölüm eklenemedi');
  return { id, clubId: clubId ?? undefined, path };
}

/** Kağıt, kütüphane sorusu veya alt bölüm siler. */
export async function deleteWorksheetRows(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await client().from(TABLE).delete().in('id', ids.slice(i, i + 100));
    if (error) throw toError(error, 'Silinemedi');
  }
}
