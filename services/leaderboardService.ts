import type { HomeworkPuzzleAttempt, Student } from '../types';
import {
  chessComGameInvolvesUser,
  fetchChessComMemberStats,
  fetchChessComMonthGamesViaProxy,
  fetchChessComPlayer,
  fetchChessComStats,
  fetchLichessActivity,
  fetchLichessGamesForRange,
  fetchLichessUser,
  fetchLichessUsers,
  isChessPlatformBackendAvailable,
  isLichessGloballyRateLimited,
  lichessActivityFetchWasOk,
  reconcileChessComMemberStats,
  type ChessComGame,
  type LichessActivity,
  type LichessUserProfile,
} from './chessPlatformService';
import { chessduelloAnalytics } from '../lib/chessduelloClient';
import { loadPlatformDayStatsFromDb } from './platformStatsCacheService';
import { addLichessGameToByMode, lichessGameTimestampMs } from '../lib/lichessGameResults';
import { LICHESS_GAME_COUNT_FIX_VERSION } from '../lib/lichessCountGuard';
import type { PlatformDayStats } from '../lib/homeworkPlatformUtils';
import { istanbulDayKey } from '../lib/homeworkDayUtils';
import {
  loadRemotePeriodStats,
  saveRemotePeriodStats,
  wasHarvestedToday,
} from '../lib/leaderboardPeriodRemoteStore';
import { PERIOD_GAME_COUNT_VERSION, type CachedStudentPeriodStats } from '../lib/leaderboardPeriodCache';
import { isChessComGameAborted } from '../lib/platformWeekStatsDerive';
import {
  buildLeaderboardPlatformSnapshot,
  leaderboardModeRating,
  type LeaderboardPlatformSnapshot,
} from '../lib/leaderboardPlatformUtils';
import {
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type LeaderboardPointSettings,
  type LeaderboardRankMode,
  type PeriodBounds,
  DEFAULT_LEADERBOARD_POINT_SETTINGS,
  entryForStudent,
  getPeriodBounds,
  isEpochMsInPeriod,
  isTimestampInPeriod,
  lichessActivityGameCount,
  lichessActivityGameResultsByMode,
  lichessActivityPuzzleCount,
  parseLichessActivityPuzzles,
  rankLeaderboardEntries,
} from '../lib/leaderboardUtils';
import {
  type GameResultsByMode,
  emptyGameResultsByMode,
  normalizeScoringMode,
  sumGameResultsByMode,
} from '../lib/leaderboardPointSettings';
import {
  readCachedStudentPeriodStats,
  writeCachedStudentPeriodStats,
  mergePeriodStatsMax,
} from '../lib/leaderboardPeriodCache';

const PLATFORM_SNAPSHOT_CACHE_TTL_MS = 60 * 60 * 1000;
const LEADERBOARD_STUDENT_CONCURRENCY = 4;
const STUDENT_ROW_TIMEOUT_MS = 8_000;
const SCAN_BUDGET_MS = 18_000;
const CHESSCOM_USERNAME_RE = /^[a-z0-9_-]{1,25}$/i;

const platformSnapshotCache = new Map<string, { at: number; snapshot: LeaderboardPlatformSnapshot }>();

const RATING_PLATFORM_MODES = new Set<LeaderboardRankMode>([
  'rapid',
  'blitz',
  'bullet',
  'classical',
  'puzzle',
]);

function rankModeNeedsPeriodStats(mode: LeaderboardRankMode): boolean {
  return mode === 'activity';
}

function rankModeNeedsPlatformApi(mode: LeaderboardRankMode): boolean {
  return RATING_PLATFORM_MODES.has(mode);
}

function minimalPlatformSnapshot(student: Student): LeaderboardPlatformSnapshot {
  const hasLichess = !!student.lichessUsername?.trim();
  const hasChessCom = !!student.chessComUsername?.trim();
  return {
    primaryPlatform:
      hasLichess && hasChessCom ? 'both' : hasLichess ? 'lichess' : hasChessCom ? 'chesscom' : 'none',
    lichessUsername: student.lichessUsername?.trim() || undefined,
    chessComUsername: student.chessComUsername?.trim() || undefined,
    chessDuelloMemberId: student.chessDuelloMemberId?.trim() || undefined,
    ukd: student.ukd != null && student.ukd > 0 ? student.ukd : undefined,
    fideElo: student.elo != null && student.elo > 0 ? student.elo : undefined,
  };
}

function platformSnapshotCacheKey(student: Student): string {
  return `${student.id}:${student.lichessUsername ?? ''}:${student.chessComUsername ?? ''}:${student.ukd ?? ''}:${student.elo ?? ''}`;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const worker = async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) break;
      results[index] = await fn(items[index]!, index);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

function chessComGameResult(game: ChessComGame, username: string): 'win' | 'draw' | 'loss' | null {
  const me = username.toLowerCase();
  const white = (game.white?.username || '').toLowerCase();
  const black = (game.black?.username || '').toLowerCase();
  const isWhite = white === me;
  const isBlack = black === me;
  if (!isWhite && !isBlack) return null;
  const myResult = isWhite ? game.white?.result : game.black?.result;
  if (myResult === 'win') return 'win';
  if (myResult === 'draw' || myResult === 'agreed' || myResult === 'repetition' || myResult === 'stalemate' || myResult === 'insufficient'
    || myResult === 'timevsinsufficient' || myResult === '50move') {
    return 'draw';
  }
  if (myResult === 'lose' || myResult === 'resigned' || myResult === 'timeout' || myResult === 'checkmated' || myResult === 'abandoned'
    || myResult === 'kingofthehill' || myResult === 'threecheck' || myResult === 'bughousepartnerlose') {
    return 'loss';
  }
  return null;
}

function addChessComGameToByMode(byMode: GameResultsByMode, game: ChessComGame, username: string): void {
  const result = chessComGameResult(game, username);
  if (!result) return;
  const mode = normalizeScoringMode(game.time_class || game.time_control || 'other');
  if (result === 'win') byMode[mode].wins += 1;
  else if (result === 'draw') byMode[mode].draws += 1;
  else byMode[mode].losses += 1;
}

function chessComRangeMonths(bounds: PeriodBounds): Array<{ year: string; month: string }> {
  const months: Array<{ year: string; month: string }> = [];
  const cursor = new Date(bounds.endMs);
  cursor.setDate(1);
  cursor.setHours(0, 0, 0, 0);
  const earliest = new Date(bounds.startMs);
  earliest.setDate(1);
  earliest.setHours(0, 0, 0, 0);
  while (cursor.getTime() >= earliest.getTime()) {
    months.push({
      year: String(cursor.getFullYear()),
      month: String(cursor.getMonth() + 1).padStart(2, '0'),
    });
    cursor.setMonth(cursor.getMonth() - 1);
  }
  return months;
}

function isoDaysInBounds(bounds: PeriodBounds): string[] {
  const out: string[] = [];
  const cursor = new Date(bounds.startMs);
  const endDay = istanbulDayKey(new Date(bounds.endMs));
  for (let i = 0; i < 40; i += 1) {
    const key = istanbulDayKey(cursor);
    out.push(key);
    if (key >= endDay) break;
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

function statsFromLichessActivity(
  activities: LichessActivity[],
  bounds: PeriodBounds,
): Omit<CachedStudentPeriodStats, 'cachedAt'> {
  const gameResultsByMode = emptyGameResultsByMode();
  let puzzles = 0;
  let puzzleWrong = 0;
  let games = 0;
  for (const row of activities) {
    const start = row.interval?.start;
    if (!start || !isEpochMsInPeriod(start, bounds)) continue;
    puzzles += lichessActivityPuzzleCount(row);
    const parsed = parseLichessActivityPuzzles(row);
    puzzleWrong += parsed.failed;
    games += lichessActivityGameCount(row);
    const modeResults = lichessActivityGameResultsByMode(row);
    for (const mode of Object.keys(modeResults) as (keyof GameResultsByMode)[]) {
      gameResultsByMode[mode].wins += modeResults[mode].wins;
      gameResultsByMode[mode].draws += modeResults[mode].draws;
      gameResultsByMode[mode].losses += modeResults[mode].losses;
    }
  }
  const totals = sumGameResultsByMode(gameResultsByMode);
  return {
    puzzles,
    puzzleWrong,
    games: Math.max(games, totals.games),
    internalPuzzles: 0,
    wins: totals.wins,
    draws: totals.draws,
    losses: totals.losses,
    gameResultsByMode,
    countVersion: PERIOD_GAME_COUNT_VERSION,
  };
}

/**
 * Yalnızca dönemin içindeki günler toplanır: hafta ayın 1'inde başlatıldığı için çağıranın
 * verdiği "bu haftanın günleri" önceki ayın son günlerini de içerebilir.
 */
function statsFromPlatformDays(
  byDay: Record<string, PlatformDayStats> | undefined,
  bounds: PeriodBounds,
): Omit<CachedStudentPeriodStats, 'cachedAt'> {
  const empty = {
    puzzles: 0,
    puzzleWrong: 0,
    games: 0,
    internalPuzzles: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    gameResultsByMode: emptyGameResultsByMode(),
    countVersion: PERIOD_GAME_COUNT_VERSION,
  };
  if (!byDay) return empty;
  const periodDays = new Set(isoDaysInBounds(bounds));
  for (const [day, stats] of Object.entries(byDay)) {
    if (!periodDays.has(day.slice(0, 10))) continue;
    empty.puzzles += Math.max(
      0,
      stats.puzzlePassed || ((stats.lichessPuzzlePassed || 0) + (stats.chessComPuzzlePassed || 0)),
    );
    empty.puzzleWrong += Math.max(
      0,
      stats.puzzleFailed || ((stats.lichessPuzzleFailed || 0) + (stats.chessComPuzzleFailed || 0)),
    );
    // Eski sürümle (turnuva maçları çift sayılmış) yazılan günlerin Lichess maç sayısı güvenilmez;
    // gün yeniden çekilene kadar yalnızca Chess.com sayısı alınır, Lichess maçları aktiviteden gelir.
    const lichessGamesTrusted = (stats.lichessCountVersion ?? 0) >= LICHESS_GAME_COUNT_FIX_VERSION;
    empty.games += Math.max(
      0,
      lichessGamesTrusted
        ? stats.games || ((stats.lichessGames || 0) + (stats.chessComGames || 0))
        : (stats.chessComGames || 0),
    );
  }
  return empty;
}

function withHomeworkInternals(
  stats: Omit<CachedStudentPeriodStats, 'cachedAt'>,
  internalCorrect: number,
  internalWrong: number,
): Omit<CachedStudentPeriodStats, 'cachedAt'> {
  const extPuzzles = Math.max(0, stats.puzzles - (stats.internalPuzzles ?? 0));
  const extWrong = Math.max(0, stats.puzzleWrong - Math.max(0, (stats.internalPuzzles ?? 0) - internalCorrect));
  return {
    ...stats,
    puzzles: extPuzzles + internalCorrect,
    puzzleWrong: extWrong + internalWrong,
    internalPuzzles: internalCorrect,
  };
}

function raceWithTimeout<T>(work: Promise<T>, timeoutMs: number, fallback: () => T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback());
    }, timeoutMs);
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(fallback());
      },
    );
  });
}

/** Dönem içindeki Chess.com maçları — yalnızca gerekli arşiv ayları (400 oyun taraması yok). */
async function fetchChessComGamesForPeriod(
  username: string,
  bounds: PeriodBounds,
): Promise<ChessComGame[]> {
  const trimmed = username.trim().toLowerCase();
  if (!trimmed || !CHESSCOM_USERNAME_RE.test(trimmed)) return [];
  try {
    const all: ChessComGame[] = [];
    for (const { year, month } of chessComRangeMonths(bounds)) {
      const monthGames = await fetchChessComMonthGamesViaProxy(trimmed, year, month);
      for (const game of monthGames) {
        const ms = (game.end_time ?? 0) * 1000;
        if (ms <= 0 || !isEpochMsInPeriod(ms, bounds)) continue;
        if (!chessComGameInvolvesUser(game, trimmed)) continue;
        if (isChessComGameAborted(game)) continue;
        all.push(game);
      }
    }
    return all;
  } catch {
    return [];
  }
}

async function studentPeriodStats(
  student: Student,
  bounds: PeriodBounds,
  homeworkAttempts: HomeworkPuzzleAttempt[],
  opts?: {
    allowLiveLichess?: boolean;
    remote?: CachedStudentPeriodStats | null;
    dayStats?: Record<string, PlatformDayStats>;
    persistRemote?: boolean;
    period?: LeaderboardPeriod;
  },
): Promise<{
  puzzles: number;
  puzzleWrong: number;
  games: number;
  internalPuzzles: number;
  wins: number;
  draws: number;
  losses: number;
  gameResultsByMode: GameResultsByMode;
}> {
  const cached = readCachedStudentPeriodStats(student.id, bounds);
  const internalCorrect = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && a.correct,
  ).length;
  const internalWrong = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && !a.correct,
  ).length;

  let externalCorrect = 0;
  let externalWrong = 0;
  let games = 0;
  const gameResultsByMode = emptyGameResultsByMode();

  const lichessUsername = student.lichessUsername?.trim();
  const chessComUsername = student.chessComUsername?.trim();

  const allowLiveLichess = opts?.allowLiveLichess === true;
  const skipLichess = !lichessUsername || isLichessGloballyRateLimited() || !allowLiveLichess;
  const [lichessActivityResult, chessComGames] = await Promise.all([
    skipLichess
      ? Promise.resolve([] as Awaited<ReturnType<typeof fetchLichessActivity>>)
      : fetchLichessActivity(lichessUsername).catch(() => [] as Awaited<ReturnType<typeof fetchLichessActivity>>),
    chessComUsername && allowLiveLichess
      ? raceWithTimeout(
        fetchChessComGamesForPeriod(chessComUsername, bounds),
        6_000,
        () => [] as ChessComGame[],
      )
      : Promise.resolve([] as ChessComGame[]),
  ]);

  const fromActivity = statsFromLichessActivity(lichessActivityResult, bounds);
  externalCorrect += Math.max(0, fromActivity.puzzles);
  externalWrong += Math.max(0, fromActivity.puzzleWrong);
  games += fromActivity.games;
  for (const mode of Object.keys(gameResultsByMode) as (keyof GameResultsByMode)[]) {
    gameResultsByMode[mode].wins += fromActivity.gameResultsByMode[mode].wins;
    gameResultsByMode[mode].draws += fromActivity.gameResultsByMode[mode].draws;
    gameResultsByMode[mode].losses += fromActivity.gameResultsByMode[mode].losses;
  }

  if (chessComUsername) {
    for (const game of chessComGames) {
      games += 1;
      addChessComGameToByMode(gameResultsByMode, game, chessComUsername);
    }
  }

  const totals = sumGameResultsByMode(gameResultsByMode);

  const fresh = {
    puzzles: externalCorrect + internalCorrect,
    puzzleWrong: externalWrong + internalWrong,
    games,
    internalPuzzles: internalCorrect,
    wins: totals.wins,
    draws: totals.draws,
    losses: totals.losses,
    gameResultsByMode,
    countVersion: PERIOD_GAME_COUNT_VERSION,
  };

  const hasPlatformAccount = !!(lichessUsername || chessComUsername);
  const externalEmpty = externalCorrect === 0 && externalWrong === 0 && games === 0;

  if (cached && hasPlatformAccount && externalEmpty) {
    const extPuzzles = Math.max(0, cached.puzzles - (cached.internalPuzzles ?? 0));
    const extWrong = Math.max(0, cached.puzzleWrong - Math.max(0, (cached.internalPuzzles ?? 0) - internalCorrect));
    let merged = mergePeriodStatsMax(cached, {
      puzzles: extPuzzles + internalCorrect,
      puzzleWrong: extWrong + internalWrong,
      games: cached.games,
      internalPuzzles: internalCorrect,
      wins: cached.wins,
      draws: cached.draws,
      losses: cached.losses,
      gameResultsByMode: cached.gameResultsByMode,
    });
    if (opts?.remote) merged = mergePeriodStatsMax(merged, opts.remote);
    const fromDays = statsFromPlatformDays(opts?.dayStats, bounds);
    if (fromDays.puzzles > 0 || fromDays.games > 0 || fromDays.puzzleWrong > 0) {
      merged = mergePeriodStatsMax(merged, withHomeworkInternals(fromDays, internalCorrect, internalWrong));
    }
    writeCachedStudentPeriodStats(student.id, bounds, merged);
    if (opts?.persistRemote && opts.period) {
      void saveRemotePeriodStats(student.id, opts.period, bounds.startMs, merged);
    }
    return merged;
  }

  let merged = cached ? mergePeriodStatsMax(cached, fresh) : fresh;
  if (opts?.remote) merged = mergePeriodStatsMax(merged, opts.remote);
  const fromDays = statsFromPlatformDays(opts?.dayStats, bounds);
  if (fromDays.puzzles > 0 || fromDays.games > 0 || fromDays.puzzleWrong > 0) {
    merged = mergePeriodStatsMax(merged, withHomeworkInternals(fromDays, internalCorrect, internalWrong));
  }
  writeCachedStudentPeriodStats(student.id, bounds, merged);
  if (opts?.persistRemote && opts.period) {
    void saveRemotePeriodStats(student.id, opts.period, bounds.startMs, merged);
  }
  return merged;
}

async function studentPlatformSnapshot(
  student: Student,
  lichessProfileOverride?: LichessUserProfile | null,
): Promise<LeaderboardPlatformSnapshot> {
  const cacheKey = platformSnapshotCacheKey(student);
  const cached = platformSnapshotCache.get(cacheKey);
  if (cached && Date.now() - cached.at < PLATFORM_SNAPSHOT_CACHE_TTL_MS) {
    return cached.snapshot;
  }

  const lichessUsername = student.lichessUsername?.trim();
  const chessComUsername = student.chessComUsername?.trim();
  const overrideKey = (lichessProfileOverride?.id || lichessProfileOverride?.username || '').toLowerCase();
  const wantKey = (lichessUsername || '').toLowerCase();
  const bundled = overrideKey && wantKey && overrideKey === wantKey ? lichessProfileOverride : null;

  const [lichessProfile, chessComProfile, memberStatsRaw, pubStats] = await Promise.all([
    bundled
      ? Promise.resolve(bundled)
      : lichessUsername ? fetchLichessUser(lichessUsername).catch(() => null) : Promise.resolve(null),
    chessComUsername ? fetchChessComPlayer(chessComUsername).catch(() => null) : Promise.resolve(null),
    chessComUsername && isChessPlatformBackendAvailable()
      ? fetchChessComMemberStats(chessComUsername).catch(() => null)
      : Promise.resolve(null),
    chessComUsername ? fetchChessComStats(chessComUsername).catch(() => null) : Promise.resolve(null),
  ]);

  const memberStats = reconcileChessComMemberStats(memberStatsRaw, pubStats, chessComProfile);

  const snapshot = buildLeaderboardPlatformSnapshot(student, lichessProfile, memberStats, pubStats);
  platformSnapshotCache.set(cacheKey, { at: Date.now(), snapshot });
  return snapshot;
}

async function buildStudentLeaderboardRow(
  student: Student,
  bounds: PeriodBounds,
  homeworkAttempts: HomeworkPuzzleAttempt[],
  rankMode: LeaderboardRankMode,
  opts?: {
    allowLiveLichess?: boolean;
    remote?: CachedStudentPeriodStats | null;
    dayStats?: Record<string, PlatformDayStats>;
    persistRemote?: boolean;
    period?: LeaderboardPeriod;
    lichessProfile?: LichessUserProfile | null;
  },
): Promise<Omit<LeaderboardEntry, 'rank' | 'score' | 'rankMetric'>> {
  const needsPeriod = rankModeNeedsPeriodStats(rankMode);
  const needsPlatformApi = rankModeNeedsPlatformApi(rankMode);

  const [stats, platform] = await Promise.all([
    needsPeriod
      ? studentPeriodStats(student, bounds, homeworkAttempts, opts)
      : Promise.resolve({
          puzzles: 0,
          puzzleWrong: 0,
          games: 0,
          internalPuzzles: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          gameResultsByMode: emptyGameResultsByMode(),
        }),
    needsPlatformApi
      ? studentPlatformSnapshot(student, opts?.lichessProfile)
      : Promise.resolve(minimalPlatformSnapshot(student)),
  ]);

  const displayStats = needsPeriod
    ? stats
    : {
        ...stats,
        puzzles: platform.puzzle?.games ?? 0,
        games:
          rankMode === 'puzzle'
            ? (platform.puzzle?.games ?? 0)
            : RATING_PLATFORM_MODES.has(rankMode)
              ? (leaderboardModeRating(platform, rankMode)?.games ?? 0)
              : stats.games,
      };

  return entryForStudent(
    student,
    displayStats.puzzles,
    displayStats.games,
    displayStats.internalPuzzles,
    platform,
    displayStats.gameResultsByMode,
    displayStats.wins,
    displayStats.draws,
    displayStats.losses,
    displayStats.puzzleWrong ?? 0,
  );
}

function cachedStudentLeaderboardRow(
  student: Student,
  bounds: PeriodBounds,
  homeworkAttempts: HomeworkPuzzleAttempt[],
  cached: Omit<CachedStudentPeriodStats, 'cachedAt'> | null = readCachedStudentPeriodStats(student.id, bounds),
): Omit<LeaderboardEntry, 'rank' | 'score' | 'rankMetric'> {
  const internalCorrect = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && a.correct,
  ).length;
  const internalWrong = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && !a.correct,
  ).length;
  if (!cached) {
    return entryForStudent(
      student,
      internalCorrect,
      0,
      internalCorrect,
      minimalPlatformSnapshot(student),
      emptyGameResultsByMode(),
      0,
      0,
      0,
      internalWrong,
    );
  }
  const extPuzzles = Math.max(0, cached.puzzles - (cached.internalPuzzles ?? 0));
  const extWrong = Math.max(0, cached.puzzleWrong - Math.max(0, (cached.internalPuzzles ?? 0) - internalCorrect));
  return entryForStudent(
    student,
    extPuzzles + internalCorrect,
    cached.games,
    internalCorrect,
    minimalPlatformSnapshot(student),
    cached.gameResultsByMode,
    cached.wins,
    cached.draws,
    cached.losses,
    extWrong + internalWrong,
  );
}

/** Kulüp öğrencileri için haftalık/aylık lider tablosu */
export async function buildClubLeaderboard(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
  rankMode: LeaderboardRankMode = 'activity',
  onProgress?: (done: number, total: number, partial?: LeaderboardEntry[]) => void,
  pointSettings: LeaderboardPointSettings = DEFAULT_LEADERBOARD_POINT_SETTINGS,
): Promise<LeaderboardEntry[]> {
  const bounds = getPeriodBounds(period);
  const total = peers.length;
  const days = isoDaysInBounds(bounds);
  const ids = peers.map((peer) => String(peer.id));
  const lichessNames = peers.map((peer) => peer.lichessUsername?.trim() || '').filter(Boolean);
  const [dayDb, remotePeriod, bulkUsers] = await Promise.all([
    rankMode === 'activity' ? loadPlatformDayStatsFromDb(ids, days) : Promise.resolve(null),
    loadRemotePeriodStats(ids, period, bounds.startMs),
    rankModeNeedsPlatformApi(rankMode)
      ? fetchLichessUsers(lichessNames)
      : Promise.resolve(new Map<string, LichessUserProfile>()),
  ]);

  const partialRows: Array<Omit<LeaderboardEntry, 'rank' | 'score' | 'rankMetric'>> = new Array(total);
  let done = 0;
  const rows = await mapWithConcurrency(peers, LEADERBOARD_STUDENT_CONCURRENCY, async (student, index) => {
    const row = await raceWithTimeout(
      buildStudentLeaderboardRow(student, bounds, homeworkAttempts, rankMode, {
        allowLiveLichess: false,
        remote: remotePeriod.get(String(student.id)) ?? null,
        dayStats: dayDb?.stats[String(student.id)],
        persistRemote: rankMode === 'activity',
        period,
        lichessProfile: bulkUsers.get((student.lichessUsername || '').trim().toLowerCase()) ?? null,
      }),
      STUDENT_ROW_TIMEOUT_MS,
      () => cachedStudentLeaderboardRow(student, bounds, homeworkAttempts),
    );
    partialRows[index] = row;
    done += 1;
    onProgress?.(
      done,
      total,
      rankLeaderboardEntries(
        partialRows.filter((entry): entry is Omit<LeaderboardEntry, 'rank' | 'score' | 'rankMetric'> => !!entry),
        rankMode,
        pointSettings,
      ),
    );
    return row;
  });

  const ranked = rankLeaderboardEntries(rows, rankMode, pointSettings);
  onProgress?.(total, total, ranked);
  return ranked;
}

export async function persistLeaderboardStatsFromDays(
  student: Student,
  byDay: Record<string, PlatformDayStats>,
  homeworkAttempts: HomeworkPuzzleAttempt[] = [],
): Promise<void> {
  if (!student.id || !byDay || Object.keys(byDay).length === 0) return;
  const period: LeaderboardPeriod = 'week';
  const bounds = getPeriodBounds(period);
  const internalCorrect = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && a.correct,
  ).length;
  const internalWrong = homeworkAttempts.filter(
    (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && !a.correct,
  ).length;
  const fromDays = withHomeworkInternals(statsFromPlatformDays(byDay, bounds), internalCorrect, internalWrong);
  const cached = readCachedStudentPeriodStats(student.id, bounds);
  const merged = cached ? mergePeriodStatsMax(cached, fromDays) : fromDays;
  writeCachedStudentPeriodStats(student.id, bounds, merged);
  await saveRemotePeriodStats(student.id, period, bounds.startMs, merged);
}

/** ChessDuello bir bulmaca düellosu platformu (maç değil) — süre penceresi (days)
 * bazlı analytics döner, Lichess gibi tarih aralığıyla filtrelenebilir ham satır
 * vermez. Dönem uzunluğuna en yakın gün sayısını isteyip o pencerenin toplamını
 * bulmaca sayacına ekliyoruz. */
async function chessDuelloPuzzlesForBounds(
  student: Student,
  bounds: PeriodBounds,
  clubId: string | undefined,
): Promise<{ correct: number; wrong: number }> {
  const memberId = student.chessDuelloMemberId?.trim();
  if (!memberId || !clubId) return { correct: 0, wrong: 0 };
  const days = Math.max(1, Math.ceil((bounds.endMs - bounds.startMs) / 86_400_000));
  try {
    const res = await chessduelloAnalytics(memberId, clubId, days);
    const attempts = Math.max(0, res.data?.attempts ?? 0);
    const correct = Math.max(0, Math.min(attempts, res.data?.correct ?? 0));
    return { correct, wrong: Math.max(0, attempts - correct) };
  } catch {
    return { correct: 0, wrong: 0 };
  }
}

function addChessDuelloPuzzles(
  stats: Omit<CachedStudentPeriodStats, 'cachedAt'>,
  duello: { correct: number; wrong: number },
): Omit<CachedStudentPeriodStats, 'cachedAt'> {
  if (duello.correct === 0 && duello.wrong === 0) return stats;
  return {
    ...stats,
    puzzles: stats.puzzles + duello.correct,
    puzzleWrong: stats.puzzleWrong + duello.wrong,
  };
}

function hasMissingGameResults(
  stats: { games: number; gameResultsByMode: GameResultsByMode } | null | undefined,
): boolean {
  return !!stats && stats.games > sumGameResultsByMode(stats.gameResultsByMode).games;
}

const RESULTS_FILL_KEY = 'lb-results-fill-v3';
/** Uzun aylık listeler Lichess'te saniyede ~20 maçla akar; 12 sn yetmiyordu. */
const RESULTS_FETCH_TIMEOUT_MS = 45_000;
/** Eksik/yarıda kalan listeyi aynı gün yeniden dene (tam sonuç gelirse gün boyu denenmez). */
const RESULTS_FILL_RETRY_MS = 20 * 60_000;

/**
 * Aynı öğrenci+dönem için sonuç taraması günde bir kez denenir (bulunamazsa sonsuz döngü olmasın).
 * Denemeden sonra öğrenci yeni maç oynadıysa (sayı arttıysa) aynı gün yeniden denenir.
 */
function resultsFillAttemptedToday(studentId: string, bounds: PeriodBounds, games: number): boolean {
  try {
    const raw = window.localStorage.getItem(RESULTS_FILL_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const [day, retryAt, triedGames] = (map[`${studentId}:${bounds.startMs}`] ?? '').split('|');
    if (day !== istanbulDayKey(new Date())) return false;
    if (games > Number(triedGames || 0)) return false;
    return !retryAt || Date.now() < Number(retryAt);
  } catch {
    return false;
  }
}

function markResultsFillAttempted(studentId: string, bounds: PeriodBounds, complete: boolean, games: number): void {
  try {
    const raw = window.localStorage.getItem(RESULTS_FILL_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const today = istanbulDayKey(new Date());
    for (const k of Object.keys(map)) if (!map[k]?.startsWith(today)) delete map[k];
    map[`${studentId}:${bounds.startMs}`] = `${today}|${complete ? '' : Date.now() + RESULTS_FILL_RETRY_MS}|${games}`;
    window.localStorage.setItem(RESULTS_FILL_KEY, JSON.stringify(map));
  } catch {
    /* depolama yoksa yine çalışır */
  }
}

/**
 * Maç sayısı günlük platform özetlerinden (yalnızca sayı) ve Lichess aktivitesinden
 * (turnuva maçları sonuçsuz) gelir; G/B/M bu yüzden 0 kalır. Dönemin oyun listelerinden
 * (Lichess + Chess.com) kesin sonuçları hesaplayıp tamamlar.
 */
async function fillGameResultsFromGameLists(
  stats: Omit<CachedStudentPeriodStats, 'cachedAt'>,
  student: Student,
  bounds: PeriodBounds,
): Promise<Omit<CachedStudentPeriodStats, 'cachedAt'>> {
  if (!hasMissingGameResults(stats) || !student.id) return stats;
  if (resultsFillAttemptedToday(String(student.id), bounds, stats.games)) return stats;
  const lichessUsername = student.lichessUsername?.trim();
  const chessComUsername = student.chessComUsername?.trim();
  if (!lichessUsername && !chessComUsername) return stats;

  const lichessSkipped = !!lichessUsername && isLichessGloballyRateLimited();
  const [lichessGames, chessComGames] = await Promise.all([
    lichessUsername && !lichessSkipped
      ? raceWithTimeout(
        fetchLichessGamesForRange(lichessUsername, bounds.startMs, bounds.endMs).catch(() => []),
        RESULTS_FETCH_TIMEOUT_MS,
        () => [],
      )
      : Promise.resolve([]),
    chessComUsername
      ? raceWithTimeout(fetchChessComGamesForPeriod(chessComUsername, bounds), RESULTS_FETCH_TIMEOUT_MS, () => [] as ChessComGame[])
      : Promise.resolve([] as ChessComGame[]),
  ]);

  const byMode = emptyGameResultsByMode();
  if (lichessUsername) {
    for (const g of lichessGames) {
      if (g.status === 'started' || g.status === 'created') continue; // süren maç: sonuç yok
      const ts = lichessGameTimestampMs(g);
      if (ts > 0 && !isEpochMsInPeriod(ts, bounds)) continue;
      addLichessGameToByMode(byMode, g, lichessUsername);
    }
  }
  if (chessComUsername) {
    for (const g of chessComGames) addChessComGameToByMode(byMode, g, chessComUsername);
  }
  const t = sumGameResultsByMode(byMode);
  // Lichess limit yüzünden atlandı/yarıda kaldıysa "denendi" sayma; sonraki taramada tekrar dene.
  if (!lichessSkipped && !(lichessUsername && isLichessGloballyRateLimited())) {
    markResultsFillAttempted(String(student.id), bounds, t.games >= stats.games, stats.games);
  }

  if (t.games <= sumGameResultsByMode(stats.gameResultsByMode).games) return stats;
  return {
    ...stats,
    games: Math.max(stats.games, t.games),
    wins: t.wins,
    draws: t.draws,
    losses: t.losses,
    gameResultsByMode: byMode,
  };
}

export async function persistLeaderboardStatsFromActivity(
  student: Student,
  activities: LichessActivity[],
  homeworkAttempts: HomeworkPuzzleAttempt[] = [],
  opts?: { stampEmpty?: boolean; clubId?: string },
): Promise<void> {
  if (!student.id) return;
  if (activities.length === 0 && !opts?.stampEmpty) return;
  for (const period of ['week', 'month'] as const) {
    const bounds = getPeriodBounds(period);
    const internalCorrect = homeworkAttempts.filter(
      (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && a.correct,
    ).length;
    const internalWrong = homeworkAttempts.filter(
      (a) => a.studentId === student.id && isTimestampInPeriod(a.timestamp, bounds) && !a.correct,
    ).length;
    const duello = await chessDuelloPuzzlesForBounds(student, bounds, opts?.clubId);
    const fromActivity = withHomeworkInternals(
      addChessDuelloPuzzles(statsFromLichessActivity(activities, bounds), duello),
      internalCorrect,
      internalWrong,
    );
    const cached = readCachedStudentPeriodStats(student.id, bounds);
    // Sunucudaki satır günlük özetlerden gelen maç sayısını taşır; sonuç eksikliğini görmek için gerekli.
    const remote = (await loadRemotePeriodStats([String(student.id)], period, bounds.startMs)).get(String(student.id)) ?? null;
    let merged = cached ? mergePeriodStatsMax(cached, fromActivity) : fromActivity;
    if (remote) merged = mergePeriodStatsMax(merged, remote);
    merged = await fillGameResultsFromGameLists(merged, student, bounds);
    writeCachedStudentPeriodStats(student.id, bounds, merged);
    await saveRemotePeriodStats(student.id, period, bounds.startMs, merged);
  }
}

let clubHarvestInFlight = false;
let resultsFillInFlight = false;

/**
 * Toplam maç sayısı G/B/M toplamından büyük kalan öğrencileri maç listelerinden tamamlar.
 * Günlük taramadan bağımsızdır: Lichess aktivitesi okunamasa da çalışır, öğrencinin
 * hesabına girmek gerekmez.
 */
export async function fillClubMissingGameResults(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
  opts?: { shouldAbort?: () => boolean; onStudent?: (entry: LeaderboardEntry) => void },
): Promise<void> {
  if (resultsFillInFlight) return;
  resultsFillInFlight = true;
  try {
    const bounds = getPeriodBounds(period);
    const remote = await loadRemotePeriodStats(peers.map((p) => String(p.id)), period, bounds.startMs);
    for (const student of peers) {
      if (opts?.shouldAbort?.()) return;
      const server = remote.get(String(student.id)) ?? null;
      const local = readCachedStudentPeriodStats(student.id, bounds);
      const stats = local && server ? mergePeriodStatsMax(local, server) : (server ?? local);
      if (!stats || !hasMissingGameResults(stats)) continue;
      if (resultsFillAttemptedToday(String(student.id), bounds, stats.games)) continue;
      const before = sumGameResultsByMode(stats.gameResultsByMode).games;
      const filled = await fillGameResultsFromGameLists(stats, student, bounds);
      if (sumGameResultsByMode(filled.gameResultsByMode).games <= before) continue;
      writeCachedStudentPeriodStats(student.id, bounds, filled);
      await saveRemotePeriodStats(student.id, period, bounds.startMs, filled);
      const ranked = rankLeaderboardEntries(
        [cachedStudentLeaderboardRow(student, bounds, homeworkAttempts, filled)],
        'activity',
      )[0];
      if (ranked) opts?.onStudent?.(ranked);
    }
  } finally {
    resultsFillInFlight = false;
  }
}

export async function harvestStaleLeaderboardStudent(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
): Promise<LeaderboardEntry | null> {
  const rows = await harvestClubLeaderboardDaily(peers, homeworkAttempts, period, { limit: 1 });
  return rows[0] ?? null;
}

/**
 * Lichess activity limiti (15/2dk) yüzünden günde bir, yavaş sıra.
 * Öğrenci girişi gerekmez; antrenör sayfası açıkken kulüp listesini çeker.
 */
export async function harvestClubLeaderboardDaily(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
  opts?: {
    limit?: number;
    shouldAbort?: () => boolean;
    onStudent?: (entry: LeaderboardEntry) => void;
    clubId?: string;
  },
): Promise<LeaderboardEntry[]> {
  if (clubHarvestInFlight) return [];
  const bounds = getPeriodBounds(period);
  const remote = await loadRemotePeriodStats(peers.map((p) => String(p.id)), period, bounds.startMs);
  const due = peers.filter((peer) => {
    if (!peer.lichessUsername?.trim() && !peer.chessComUsername?.trim() && !peer.chessDuelloMemberId?.trim()) {
      return false;
    }
    const r = remote.get(String(peer.id));
    const c = readCachedStudentPeriodStats(peer.id, bounds);
    if (
      (hasMissingGameResults(r) || hasMissingGameResults(c))
      && !resultsFillAttemptedToday(String(peer.id), bounds, Math.max(r?.games ?? 0, c?.games ?? 0))
    ) {
      return true;
    }
    if (wasHarvestedToday(r?.cachedAt)) return false;
    return !wasHarvestedToday(c?.cachedAt);
  });
  if (due.length === 0) return [];

  clubHarvestInFlight = true;
  const updated: LeaderboardEntry[] = [];
  const cap = Math.max(1, opts?.limit ?? due.length);
  try {
    for (const student of due.slice(0, cap)) {
      if (opts?.shouldAbort?.()) break;
      const username = student.lichessUsername?.trim();
      // Lichess limitteyken Lichess'li öğrenciyi atla; Chess.com/ChessDuello'lular yine işlensin.
      if (username && isLichessGloballyRateLimited()) continue;
      const activities = username
        ? await fetchLichessActivity(username).catch(() => [] as LichessActivity[])
        : [];
      if (username) {
        if (isLichessGloballyRateLimited() && activities.length === 0) continue;
        if (!lichessActivityFetchWasOk(username)) continue;
      }
      await persistLeaderboardStatsFromActivity(student, activities, homeworkAttempts, {
        stampEmpty: true,
        clubId: opts?.clubId,
      });
      const ranked = rankLeaderboardEntries(
        [await buildStudentLeaderboardRow(student, bounds, homeworkAttempts, 'activity', {
          allowLiveLichess: false,
          persistRemote: true,
          period,
        })],
        'activity',
      )[0];
      if (!ranked) continue;
      updated.push(ranked);
      opts?.onStudent?.(ranked);
    }
  } finally {
    clubHarvestInFlight = false;
  }
  return updated;
}

/**
 * Supabase'teki öğrenci+dönem kayıtlarından kurulan tablo. Tüm-tablo snapshot'larının aksine
 * dönemle doğru kapsamlıdır; çağıran taraf bunu birleştirmeden doğrudan göstermelidir.
 * Hiç uzak kayıt yoksa null döner.
 */
export async function buildClubLeaderboardFromPeriodStats(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
  pointSettings: LeaderboardPointSettings = DEFAULT_LEADERBOARD_POINT_SETTINGS,
): Promise<LeaderboardEntry[] | null> {
  if (peers.length === 0) return null;
  const bounds = getPeriodBounds(period);
  const remote = await loadRemotePeriodStats(peers.map((p) => String(p.id)), period, bounds.startMs);
  if (remote.size === 0) return null;
  const rows = peers.map((student) => {
    const local = readCachedStudentPeriodStats(student.id, bounds);
    const server = remote.get(String(student.id)) ?? null;
    const stats = local && server ? mergePeriodStatsMax(local, server) : (server ?? local);
    return cachedStudentLeaderboardRow(student, bounds, homeworkAttempts, stats);
  });
  return rankLeaderboardEntries(rows, 'activity', pointSettings);
}

/** API beklerken anında gösterilecek önbellek tablosu (yalnızca aktivite modu). */
export function buildCachedClubLeaderboardPreview(
  peers: Student[],
  homeworkAttempts: HomeworkPuzzleAttempt[],
  period: LeaderboardPeriod,
  rankMode: LeaderboardRankMode = 'activity',
  pointSettings: LeaderboardPointSettings = DEFAULT_LEADERBOARD_POINT_SETTINGS,
): LeaderboardEntry[] {
  if (rankMode !== 'activity' || peers.length === 0) return [];
  const bounds = getPeriodBounds(period);
  const rows = peers.map((student) => cachedStudentLeaderboardRow(student, bounds, homeworkAttempts));
  return rankLeaderboardEntries(rows, rankMode, pointSettings);
}
