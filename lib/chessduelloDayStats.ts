import { cachedDuelloAnalytics } from './chessduelloMemberCache';
import type { PlatformDayStats } from './homeworkPlatformUtils';

/** Bir günün ChessDuello bulmaca sayıları (Coach API analytics.trend). */
export type ChessDuelloDayPuzzles = { count: number; passed: number; failed: number };

/** studentId → ISO gün → sayılar */
export type ChessDuelloPuzzlesByStudent = Record<string, Record<string, ChessDuelloDayPuzzles>>;

/** Coach API analytics sınırı 10/dk: ardışık çağrılar arasında bu kadar bekle. */
export const CHESSDUELLO_ANALYTICS_GAP_MS = 6500;
/** Beklemeden gönderilen ilk istek sayısı (kota 10/dk; pay bırakılır). */
export const CHESSDUELLO_BURST = 6;
export const CHESSDUELLO_REFRESH_MS = 10 * 60_000;

/**
 * Üyenin son 30 gündeki günlük bulmaca denemeleri (ChessDuello eğitim + maç).
 * `trend[].attempts` = cevaplanan, `correct` = doğru.
 */
export async function fetchChessDuelloDayPuzzles(
  memberId: string,
  clubId?: string,
): Promise<Record<string, ChessDuelloDayPuzzles>> {
  const analytics = await cachedDuelloAnalytics(memberId, clubId);
  const out: Record<string, ChessDuelloDayPuzzles> = {};
  for (const row of analytics?.trend ?? []) {
    const iso = String(row.day ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    const attempts = Math.max(0, Number(row.attempts) || 0);
    const correct = Math.min(attempts, Math.max(0, Number(row.correct) || 0));
    if (attempts === 0) continue;
    out[iso] = { count: attempts, passed: correct, failed: attempts - correct };
  }
  return out;
}

const EMPTY_DAY: PlatformDayStats = {
  games: 0,
  puzzleSolved: 0,
  puzzlePassed: 0,
  puzzleFailed: 0,
  lichessGames: 0,
  lichessPuzzles: 0,
  lichessPuzzlePassed: 0,
  lichessPuzzleFailed: 0,
  chessComGames: 0,
  chessComPuzzles: 0,
  chessComPuzzlePassed: 0,
  chessComPuzzleFailed: 0,
};

/**
 * Lichess/Chess.com günlük istatistiklerine ChessDuello bulmacalarını ekler.
 * Girdi değişmez; önbelleğe/DB'ye yazılan ham veri ChessDuello'suz kalır
 * (çifte sayımı önler).
 */
export function overlayChessDuelloPuzzles(
  base: Record<string, Record<string, PlatformDayStats>>,
  duello: ChessDuelloPuzzlesByStudent,
): Record<string, Record<string, PlatformDayStats>> {
  const studentIds = Object.keys(duello);
  if (studentIds.length === 0) return base;
  const out: Record<string, Record<string, PlatformDayStats>> = { ...base };
  for (const sid of studentIds) {
    const days = duello[sid];
    if (!days) continue;
    const byDay = { ...(out[sid] ?? {}) };
    for (const [iso, d] of Object.entries(days)) {
      const prev = byDay[iso] ?? EMPTY_DAY;
      byDay[iso] = {
        ...prev,
        puzzleSolved: prev.puzzleSolved + d.count,
        puzzlePassed: prev.puzzlePassed + d.passed,
        puzzleFailed: prev.puzzleFailed + d.failed,
        chessDuelloPuzzles: d.count,
        chessDuelloPuzzlePassed: d.passed,
        chessDuelloPuzzleFailed: d.failed,
      };
    }
    out[sid] = byDay;
  }
  return out;
}
