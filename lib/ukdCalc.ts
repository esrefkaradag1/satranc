/**
 * UKD değişimi tahmini — TSF-TK-PRS/05 ve TSF'nin 13 Ekim 2011 duyurusu (tsf.org.tr/haber/4990):
 * - K: 2400+ 10 · 2000–2399 15 · 1600–1999 20 · 1300–1599 25 · 1299 ve altı 30
 * - Puan farkı en fazla 350 sayılır.
 * - UKD'siz rakip: galibiyet/yenilgi ±K×0,1, beraberlik 0.
 * - Oynanmadan biten turlar sayılmaz; UKD 1000'in altına düşmez.
 */
export type UkdScore = 1 | 0.5 | 0;
export const UKD_MIN = 1000;
const MAX_DIFF = 350;

/** Puan farkı üst sınırı → üstün tarafın beklenen skoru (FIDE dönüşüm tablosu, 350'ye kadar) */
const EXPECTED: [number, number][] = [
  [3, 0.5], [10, 0.51], [17, 0.52], [25, 0.53], [32, 0.54], [39, 0.55], [46, 0.56], [53, 0.57], [61, 0.58], [68, 0.59],
  [76, 0.6], [83, 0.61], [91, 0.62], [98, 0.63], [106, 0.64], [113, 0.65], [121, 0.66], [129, 0.67], [137, 0.68], [145, 0.69],
  [153, 0.7], [162, 0.71], [170, 0.72], [179, 0.73], [188, 0.74], [197, 0.75], [206, 0.76], [215, 0.77], [225, 0.78], [235, 0.79],
  [245, 0.8], [256, 0.81], [267, 0.82], [278, 0.83], [290, 0.84], [302, 0.85], [315, 0.86], [328, 0.87], [344, 0.88], [MAX_DIFF, 0.89],
];

export function ukdK(ukd: number): number {
  if (ukd >= 2400) return 10;
  if (ukd >= 2000) return 15;
  if (ukd >= 1600) return 20;
  if (ukd >= 1300) return 25;
  return 30;
}

export function expectedScore(own: number, opponent: number): number {
  const diff = Math.min(MAX_DIFF, Math.abs(own - opponent));
  const high = EXPECTED.find(([limit]) => diff <= limit)![1];
  return own >= opponent ? high : 1 - high;
}

/** opponent = 0: rakibin UKD'si yok */
export function ukdChange(own: number, opponent: number, score: UkdScore): number {
  const k = ukdK(own);
  const change = opponent > 0 ? k * (score - expectedScore(own, opponent)) : k * 0.2 * (score - 0.5);
  return Math.round(change * 100) / 100;
}

export function newUkd(own: number, totalChange: number): number {
  return Math.max(UKD_MIN, Math.round(own + totalChange));
}

/** chess-results bağlantısı veya yalnızca turnuva numarası */
export function parseChessResultsLink(raw: string): { tnr: string; snr?: string } | null {
  const value = raw.trim();
  if (/^\d{3,9}$/.test(value)) return { tnr: value };
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!/(^|\.)chess-results\.com$/i.test(url.hostname)) return null;
    const tnr = /\/tnr(\d{1,9})\.aspx$/i.exec(url.pathname)?.[1];
    if (!tnr) return null;
    const snr = url.searchParams.get('snr');
    return { tnr, snr: snr && /^\d{1,5}$/.test(snr) ? snr : undefined };
  } catch {
    return null;
  }
}

const nameKey = (name: string) =>
  name.toLocaleLowerCase('tr').replace(/[âîû]/g, (c) => ({ â: 'a', î: 'i', û: 'u' })[c] ?? c)
    .split(/[^\p{L}]+/u).filter(Boolean).sort().join(' ');

/** "AYŞE, YILMAZ" ile "Ayşe Yılmaz" aynı kişidir (ad/soyad sırası fark etmez). */
export const samePerson = (a: string, b: string): boolean => !!nameKey(a) && nameKey(a) === nameKey(b);
