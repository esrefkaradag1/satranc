import {
  chessduelloAllMembers,
  chessduelloAnalytics,
  chessduelloTraining,
  type ChessDuelloAnalytics,
  type ChessDuelloMember,
  type ChessDuelloTraining,
} from './chessduelloClient';

/**
 * ChessDuello yanıtları için kısa ömürlü bellek önbelleği. Coach API analizi dakikada
 * 10 istekle sınırlı; aynı öğrenciye tekrar bakınca yeniden istek atılmaz ve pencere anında açılır.
 */
const TTL_MS = 8 * 60_000;
const store = new Map<string, { at: number; value: Promise<unknown> }>();

function cached<T>(key: string, load: () => Promise<T>, force = false): Promise<T> {
  const hit = store.get(key);
  if (!force && hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
  const value = load();
  const entry = { at: Date.now(), value };
  store.set(key, entry);
  // Hata önbellekte kalmasın.
  value.catch(() => {
    if (store.get(key) === entry) store.delete(key);
  });
  return value;
}

export function cachedDuelloMembers(clubId?: string, force = false): Promise<ChessDuelloMember[]> {
  return cached(`members:${clubId ?? ''}`, () => chessduelloAllMembers(clubId), force);
}

export function cachedDuelloTraining(memberId: string, clubId?: string, force = false): Promise<ChessDuelloTraining | null> {
  return cached(`training:${memberId}`, async () => (await chessduelloTraining(memberId, clubId)).data ?? null, force);
}

/** Son 30 gün analizi; günlük program sayacı ve analiz penceresi aynı yanıtı paylaşır. */
export function cachedDuelloAnalytics(memberId: string, clubId?: string, force = false): Promise<ChessDuelloAnalytics | null> {
  return cached(`analytics:${memberId}`, async () => (await chessduelloAnalytics(memberId, clubId, 30)).data ?? null, force);
}

/** Yanıt bellekte hazırsa bekleme (kota) gerekmez. */
export function hasCachedDuelloAnalytics(memberId: string): boolean {
  const hit = store.get(`analytics:${memberId}`);
  return !!hit && Date.now() - hit.at < TTL_MS;
}
