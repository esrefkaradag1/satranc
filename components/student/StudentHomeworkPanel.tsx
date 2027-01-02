import React, { useEffect, useMemo, useState } from 'react';
import {
  Grid, RefreshCw, Play, Clock, Search, CheckCircle2, CircleDashed,
  ChevronDown, ChevronUp, Target, ExternalLink, AlertCircle, FileText } from 'lucide-react';
import { StudentHomeworkFiles } from './StudentHomeworkFiles';
import type { HomeworkAssignment, HomeworkAttachment, HomeworkPuzzleAttempt, HomeworkSubmission, Puzzle, Student } from '../../types';
import { evaluatePlatformDailyGoals } from '../../lib/homeworkPlatformUtils';
import { homeworkHasPlatformGoals } from '../../lib/homeworkStatsBuilders';
import { homeworkDueEndMs, isDailyHomeworkDayClosed } from '../../lib/homeworkDayUtils';
import { nextHomeworkPuzzle } from '../../lib/puzzlePlayUtils';
import {
  StudentWeeklyHomeworkGrid,
  computeStudentWeeklySummary,
} from './StudentWeeklyHomeworkGrid';
import type { PlatformDayStats } from '../../lib/homeworkPlatformUtils';

export type HomeworkPlayPayload = {
  puzzle: Puzzle;
  homeworkId: string;
  openKey: string;
  nextPuzzle?: Puzzle | null;
};

type Props = {
  /**
   * all: tüm ödevler (veli). training: öğrencinin Antrenman sekmesi — salt bulmaca ödevleri
   * Bulmaca Çöz'e taşındı. puzzles: Bulmaca Çöz sekmesi — yalnızca bulmaca içeren ödevler.
   */
  mode?: 'all' | 'training' | 'puzzles' | 'files';
  student: Student;
  viewAs?: 'student' | 'parent';
  assignedHomeworks: HomeworkAssignment[];
  puzzles: Puzzle[];
  homeworkAttempts: HomeworkPuzzleAttempt[];
  homeworkSubmissions: HomeworkSubmission[];
  homeworksLoading: boolean;
  homeworkDayKey: string;
  todayExternalGameCount: number;
  todayExternalPuzzleCount: number;
  todayExternalPuzzlePassed: number;
  weekPlatformStatsByDate?: Record<string, PlatformDayStats | undefined>;
  loadingExternalGameCount: boolean;
  externalStatsNote?: string | null;
  midnightCountdown: string;
  onRefresh: () => void;
  onRefreshPlatform?: () => void;
  platformStatsFetched?: boolean;
  onPlayPuzzle: (payload: HomeworkPlayPayload) => void;
  onDailyGoalsComplete?: (homeworkId: string) => void;
  /** Dosyalı ödev teslimi; verilmezse salt okunur */
  onSubmitFiles?: (homeworkId: string, files: HomeworkAttachment[]) => Promise<boolean>;
};

function formatDateTR(iso?: string) {
  if (!iso?.trim()) return '—';
  try {
    return new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return iso;
  }
}

type HwProgress = {
  hw: HomeworkAssignment;
  hwPuzzles: Puzzle[];
  totalPoints: number;
  solvedCount: number;
  wrongCount: number;
  progressPct: number;
  status: 'Başlamadı' | 'Devam Ediyor' | 'Tamamlandı' | 'Yapılmadı' | 'Kısmi yaptı';
  isOverdue: boolean;
  daysLeft: number | null;
  isUrgent: boolean;
  nextPuzzle: Puzzle | null;
  puzzleStates: Array<{ puzzle: Puzzle; state: 'done' | 'wrong' | 'pending' }>;
  dailyPuzzleTarget: number;
  dailyGameTarget: number;
  todayPuzzleSolved: number;
  todayPuzzleAccuracy: number;
  puzzleGoalMet: boolean;
  gameGoalMet: boolean;
  dailyGoalsMet: boolean;
};

export function buildHomeworkProgress(
  hw: HomeworkAssignment,
  student: Student,
  puzzles: Puzzle[],
  attempts: HomeworkPuzzleAttempt[],
  submissions: HomeworkSubmission[],
  todayKey: string,
  todayExternalGameCount: number,
  todayExternalPuzzleCount: number,
  todayExternalPuzzlePassed: number,
  weekPlatformStatsByDate: Record<string, PlatformDayStats | undefined> = {},
): HwProgress {
  const hwPuzzles = hw.puzzles
    .map((id) => puzzles.find((p) => p.id === id))
    .filter((p): p is Puzzle => p != null);
  const totalPoints = hwPuzzles.reduce((s, p) => s + p.points, 0);
  const studentAttempts = attempts.filter((a) => a.studentId === student.id && a.homeworkId === hw.id);
  const assignedIds = new Set(hw.puzzles);
  for (const id of hw.puzzles) {
    const p = puzzles.find((x) => x.id === id);
    if (p?.lichessId?.trim()) assignedIds.add(p.lichessId.trim());
  }
  const assignedAttempts = studentAttempts.filter((a) => assignedIds.has(a.puzzleId));
  const submitted = submissions.some((s) => s.studentId === student.id && s.homeworkId === hw.id);

  const solvedIds = new Set(assignedAttempts.filter((a) => a.correct).map((a) => a.puzzleId));
  const wrongIds = new Set(assignedAttempts.filter((a) => !a.correct).map((a) => a.puzzleId));
  const solvedCount = hwPuzzles.filter((p) => solvedIds.has(p.id) || (p.lichessId && solvedIds.has(p.lichessId))).length;
  const wrongCount = hwPuzzles.filter((p) => {
    const failed = wrongIds.has(p.id) || (p.lichessId ? wrongIds.has(p.lichessId) : false);
    const solved = solvedIds.has(p.id) || (p.lichessId ? solvedIds.has(p.lichessId) : false);
    return failed && !solved;
  }).length;

  const puzzleIsSolved = (puzzle: Puzzle) =>
    solvedIds.has(puzzle.id) || (!!puzzle.lichessId?.trim() && solvedIds.has(puzzle.lichessId.trim()));
  const puzzleIsWrong = (puzzle: Puzzle) =>
    (wrongIds.has(puzzle.id) || (!!puzzle.lichessId?.trim() && wrongIds.has(puzzle.lichessId.trim())))
    && !puzzleIsSolved(puzzle);

  const puzzleStates = hwPuzzles.map((puzzle) => {
    if (puzzleIsSolved(puzzle)) return { puzzle, state: 'done' as const };
    if (puzzleIsWrong(puzzle)) return { puzzle, state: 'wrong' as const };
    return { puzzle, state: 'pending' as const };
  });

  const studentTarget = hw.studentDailyTargets?.[student.id];
  const currentDayKey = (() => {
    const d = new Date(`${todayKey}T12:00:00`);
    const day = d.getDay();
    return day === 0 ? 7 : day;
  })();
  const dayTarget = studentTarget?.weeklySchedule?.[currentDayKey];
  const dailyPuzzleTarget = Math.max(0, dayTarget?.dailyPuzzleTarget ?? studentTarget?.dailyPuzzleTarget ?? hw.dailyPuzzleTarget ?? 0);
  const dailyGameTarget = Math.max(0, dayTarget?.dailyGameTarget ?? studentTarget?.dailyGameTarget ?? hw.dailyGameTarget ?? 0);
  const minPuzzleAccuracy = Math.max(0, Math.min(100, dayTarget?.minPuzzleAccuracyPct ?? studentTarget?.minPuzzleAccuracyPct ?? hw.minPuzzleAccuracyPct ?? 60));
  const todayPlatformPuzzleSolved = todayExternalPuzzleCount;
  const todayPlatformPuzzlePassed = todayExternalPuzzlePassed;
  const platformGoals = evaluatePlatformDailyGoals(
    dailyGameTarget,
    dailyPuzzleTarget,
    minPuzzleAccuracy,
    todayExternalGameCount,
    todayPlatformPuzzleSolved,
    todayPlatformPuzzlePassed,
  );
  const puzzleGoalMet = platformGoals.puzzlesMet;
  const gameGoalMet = platformGoals.gamesMet;
  const todayPuzzleAccuracy = platformGoals.puzzleAccuracy;

  const nextPuzzle = puzzleStates.find((x) => x.state !== 'done')?.puzzle ?? null;
  const total = hwPuzzles.length;
  const hasDailyTargets = dailyPuzzleTarget > 0 || dailyGameTarget > 0;
  const dailyGoalsMet = platformGoals.done;
  const dailyStarted = hasDailyTargets && (todayPlatformPuzzleSolved > 0 || todayExternalGameCount > 0);
  const dailyGoalCount = (dailyGameTarget > 0 ? 1 : 0) + (dailyPuzzleTarget > 0 ? 1 : 0);
  const dailyGoalDoneCount = (dailyGameTarget > 0 && gameGoalMet ? 1 : 0) + (dailyPuzzleTarget > 0 && puzzleGoalMet ? 1 : 0);
  // Dosyalı ödevde sayılacak bulmaca yok; yalnızca teslim edilince tamamlanır.
  const awaitingSubmit = total === 0 && (hw.attachments?.length ?? 0) > 0 && !submitted;
  const puzzlesDone = !awaitingSubmit && (total === 0 || solvedCount >= total);
  const isPlatformHomework = total === 0 && (hasDailyTargets || homeworkHasPlatformGoals(hw));

  let progressPct: number;
  let status: HwProgress['status'];

  if (isPlatformHomework) {
    const weeklySummary = computeStudentWeeklySummary(hw, studentTarget, todayKey, weekPlatformStatsByDate);
    progressPct = weeklySummary.dueDays > 0 ? weeklySummary.progressPct : 0;
    const weekComplete = weeklySummary.dueDays > 0 && weeklySummary.completedDays >= weeklySummary.dueDays;
    const hasWeekProgress = weeklySummary.completedDays > 0 || dailyStarted;
    const todayClosedMissed = isDailyHomeworkDayClosed(todayKey) && hasDailyTargets && !dailyGoalsMet;
    if (weekComplete) {
      status = 'Tamamlandı';
    } else if (todayClosedMissed && dailyStarted && !dailyGoalsMet) {
      status = 'Kısmi yaptı';
    } else if (todayClosedMissed && !hasWeekProgress && assignedAttempts.length === 0) {
      status = 'Yapılmadı';
    } else if (hasWeekProgress || assignedAttempts.length > 0) {
      status = 'Devam Ediyor';
    } else if (todayClosedMissed) {
      status = 'Yapılmadı';
    } else {
      status = 'Başlamadı';
    }
  } else {
    progressPct = total > 0
      ? Math.round((solvedCount / total) * 100)
      : hasDailyTargets
        ? (dailyGoalCount > 0 ? Math.round((dailyGoalDoneCount / dailyGoalCount) * 100) : 0)
        : (submitted ? 100 : 0);
    if (hasDailyTargets && dailyGoalsMet) {
      const dailyPct = dailyGoalCount > 0 ? Math.round((dailyGoalDoneCount / dailyGoalCount) * 100) : 100;
      progressPct = total > 0 ? Math.max(progressPct, dailyPct) : dailyPct;
    }

    status = 'Başlamadı';
    if (submitted || (puzzlesDone && (!hasDailyTargets || dailyGoalsMet))) {
      status = 'Tamamlandı';
    } else if (assignedAttempts.length > 0 || dailyStarted || (hasDailyTargets && dailyGoalsMet && !puzzlesDone)) {
      status = 'Devam Ediyor';
    }
  }

  const dueEnd = homeworkDueEndMs(hw.dueDate);
  const nowMs = Date.now();
  const isOverdue = !!(dueEnd != null && dueEnd < nowMs && status !== 'Tamamlandı');
  const daysLeft = dueEnd != null && dueEnd >= nowMs
    ? Math.ceil((dueEnd - nowMs) / (24 * 60 * 60 * 1000))
    : null;
  const isUrgent = isOverdue || (daysLeft != null && daysLeft <= 3 && status !== 'Tamamlandı');

  return {
    hw,
    hwPuzzles,
    totalPoints,
    solvedCount,
    wrongCount,
    progressPct,
    status,
    isOverdue,
    daysLeft,
    isUrgent,
    nextPuzzle,
    puzzleStates,
    dailyPuzzleTarget,
    dailyGameTarget,
    todayPuzzleSolved: todayPlatformPuzzleSolved,
    todayPuzzleAccuracy,
    puzzleGoalMet,
    gameGoalMet,
    dailyGoalsMet,
  };
}

const STATUS_META = {
  Tamamlandı: { pill: 'bg-emerald-500/15 text-emerald-400', icon: CheckCircle2 },
  'Kısmi yaptı': { pill: 'bg-orange-500/15 text-orange-400', icon: AlertCircle },
  'Devam Ediyor': { pill: 'bg-amber-500/15 text-amber-400', icon: Play },
  Yapılmadı: { pill: 'bg-rose-500/15 text-rose-400', icon: AlertCircle },
  Başlamadı: { pill: 'bg-slate-500/15 text-slate-400', icon: CircleDashed },
} as const;

export const StudentHomeworkPanel: React.FC<Props> = ({
  mode = 'all',
  student,
  viewAs = 'student',
  assignedHomeworks,
  puzzles,
  homeworkAttempts,
  homeworkSubmissions,
  homeworksLoading,
  homeworkDayKey,
  todayExternalGameCount,
  todayExternalPuzzleCount,
  todayExternalPuzzlePassed,
  weekPlatformStatsByDate = {},
  loadingExternalGameCount,
  externalStatsNote,
  midnightCountdown,
  onRefresh,
  onRefreshPlatform,
  platformStatsFetched = false,
  onPlayPuzzle,
  onDailyGoalsComplete,
  onSubmitFiles,
}) => {
  const parentView = viewAs === 'parent';
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const lichessUsername = student.lichessUsername?.trim() || '';
  const chessComUsername = student.chessComUsername?.trim() || '';
  const hasPlatformAccount = !!(lichessUsername || chessComUsername);

  const progressList = useMemo(
    () => assignedHomeworks.map((hw) =>
      buildHomeworkProgress(
        hw, student, puzzles, homeworkAttempts, homeworkSubmissions,
        homeworkDayKey, todayExternalGameCount, todayExternalPuzzleCount, todayExternalPuzzlePassed,
        weekPlatformStatsByDate,
      ),
    ),
    [
      assignedHomeworks, student, puzzles, homeworkAttempts, homeworkSubmissions,
      homeworkDayKey, todayExternalGameCount, todayExternalPuzzleCount, todayExternalPuzzlePassed,
      weekPlatformStatsByDate,
    ],
  );

  useEffect(() => {
    if (!onDailyGoalsComplete) return;
    for (const item of progressList) {
      const isPlatform = item.hwPuzzles.length === 0
        && (item.dailyPuzzleTarget > 0 || item.dailyGameTarget > 0 || homeworkHasPlatformGoals(item.hw));
      if (!isPlatform || item.status !== 'Tamamlandı') continue;
      const submitted = homeworkSubmissions.some(
        (s) => s.studentId === student.id && s.homeworkId === item.hw.id,
      );
      if (!submitted) onDailyGoalsComplete(item.hw.id);
    }
  }, [progressList, homeworkSubmissions, student.id, onDailyGoalsComplete]);

  const visibleList = useMemo(() => {
    const hasTrainingGoals = (item: HwProgress) =>
      item.dailyPuzzleTarget > 0 || item.dailyGameTarget > 0 || homeworkHasPlatformGoals(item.hw);
    const isFile = (item: HwProgress) =>
      (item.hw.attachments?.length ?? 0) > 0 && item.hw.puzzles.length === 0 && !hasTrainingGoals(item);
    if (mode === 'files') return progressList.filter(isFile);
    if (mode === 'all') return progressList.filter((item) => !isFile(item));
    if (mode === 'puzzles') return progressList.filter((item) => item.hw.puzzles.length > 0);
    // training: bulmacası olmayanlar + bulmacayla birlikte günlük/platform hedefi olanlar
    return progressList.filter((item) => !isFile(item) && (item.hw.puzzles.length === 0 || hasTrainingGoals(item)));
  }, [progressList, mode]);
  const fileHomeworkCount = mode === 'training' || mode === 'all'
    ? progressList.filter((item) => (item.hw.attachments?.length ?? 0) > 0 && item.hw.puzzles.length === 0 && !visibleList.includes(item)).length
    : 0;
  const puzzleMode = mode === 'puzzles';
  const fileMode = mode === 'files';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = visibleList;
    if (q) list = list.filter((p) => p.hw.title.toLowerCase().includes(q));

    return [...list].sort((a, b) => {
      if (a.status === 'Tamamlandı' && b.status !== 'Tamamlandı') return 1;
      if (b.status === 'Tamamlandı' && a.status !== 'Tamamlandı') return -1;
      if (a.isOverdue && !b.isOverdue) return -1;
      if (b.isOverdue && !a.isOverdue) return 1;
      if (a.isUrgent && !b.isUrgent) return -1;
      if (b.isUrgent && !a.isUrgent) return 1;
      const da = a.hw.dueDate || a.hw.endDate || '';
      const db = b.hw.dueDate || b.hw.endDate || '';
      if (da && db) return da.localeCompare(db);
      return b.hw.title.localeCompare(a.hw.title, 'tr');
    });
  }, [visibleList, search]);

  const makePlayPayload = (puzzle: Puzzle, hw: HomeworkAssignment): HomeworkPlayPayload => {
    const item = progressList.find((x) => x.hw.id === hw.id);
    const solved = (item?.puzzleStates ?? [])
      .filter((x) => x.state === 'done')
      .flatMap((x) => [x.puzzle.id, x.puzzle.lichessId?.trim()].filter((id): id is string => !!id));
    return {
      puzzle,
      homeworkId: hw.id,
      openKey: `${hw.id}:${puzzle.id}:${Date.now()}`,
      nextPuzzle: nextHomeworkPuzzle(hw, puzzle.id, puzzles, solved),
    };
  };

  const renderCard = (item: HwProgress) => {
    const meta = STATUS_META[item.status];
    const StatusIcon = meta.icon;
    const isExpanded = parentView
      ? false
      : expandedId === item.hw.id || item.hwPuzzles.length <= 4;
    const hasDaily = item.dailyPuzzleTarget > 0 || item.dailyGameTarget > 0;
    const hasFiles = (item.hw.attachments?.length ?? 0) > 0;
    const isFileHomework = hasFiles && item.hwPuzzles.length === 0 && !hasDaily;
    const isDailyOnly = item.hwPuzzles.length === 0 && hasDaily;
    const isPlatformProgram = isDailyOnly || (item.hwPuzzles.length === 0 && homeworkHasPlatformGoals(item.hw));
    const studentTarget = item.hw.studentDailyTargets?.[student.id];
    const weeklySummary = isPlatformProgram
      ? computeStudentWeeklySummary(item.hw, studentTarget, homeworkDayKey, weekPlatformStatsByDate)
      : null;

    return (
      <div
        key={item.hw.id}
        className={`rounded-2xl border overflow-hidden transition-colors ${
          item.isUrgent && item.status !== 'Tamamlandı'
            ? 'bg-rose-500/[0.04] border-rose-500/25'
            : 'bg-slate-800/60 border-slate-700/50 hover:border-indigo-600/30'
        }`}
      >
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white truncate">{item.hw.title}</h3>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${meta.pill}`}>
                  <StatusIcon className="w-3 h-3" />
                  {item.status}
                </span>
                {item.isOverdue && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-bold">Süresi geçti</span>
                )}
                {!item.isOverdue && item.daysLeft != null && item.daysLeft <= 3 && item.status !== 'Tamamlandı' && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">{item.daysLeft} gün kaldı</span>
                )}
              </div>
              {item.hw.description && (
                <p className={`text-slate-400 text-sm mt-1 ${isFileHomework ? 'whitespace-pre-line' : 'line-clamp-2'}`}>{item.hw.description}</p>
              )}
            </div>
            <div className="text-right shrink-0">
              {isPlatformProgram && weeklySummary && weeklySummary.totalScheduledDays > 0 ? (
                <>
                  <p className="text-2xl font-black text-white tabular-nums">
                    {weeklySummary.completedDays}/{weeklySummary.dueDays}
                  </p>
                  <p className="text-[10px] text-slate-500 font-bold uppercase">haftalık gün</p>
                </>
              ) : isDailyOnly || (hasDaily && item.dailyGoalsMet) ? (
                <>
                  <p className="text-2xl font-black text-white tabular-nums">{item.progressPct}%</p>
                  <p className="text-[10px] text-slate-500 font-bold uppercase">
                    {isDailyOnly ? 'bugünkü hedef' : 'bugün tamam'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-2xl font-black text-white tabular-nums">
                    {isFileHomework ? item.hw.attachments!.length : `${item.solvedCount}/${item.hwPuzzles.length}`}
                  </p>
                  <p className="text-[10px] text-slate-500 font-bold uppercase">{isFileHomework ? 'dosya' : 'bulmaca'}</p>
                </>
              )}
            </div>
          </div>

          <div className="mt-3 h-2 bg-white/5 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                item.status === 'Tamamlandı' ? 'bg-emerald-500' : item.status === 'Devam Ediyor' ? 'bg-indigo-500' : 'bg-slate-600'
              }`}
              style={{
                width: `${isPlatformProgram && weeklySummary && weeklySummary.dueDays > 0
                  ? weeklySummary.progressPct
                  : item.progressPct}%`,
              }}
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span>Son tarih: <strong className="text-slate-200">{formatDateTR(item.hw.dueDate)}</strong></span>
            {isFileHomework ? null : <span>Puan: <strong className="text-amber-400">{item.totalPoints}</strong></span>}
            {item.wrongCount > 0 && (
              <span className="text-rose-400">{item.wrongCount} yanlış deneme</span>
            )}
          </div>

          {hasDaily && !isPlatformProgram && (
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
              {item.dailyGameTarget > 0 && (
                <span className={`px-2 py-1 rounded-lg border ${item.gameGoalMet ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20'}`}>
                  Maç {todayExternalGameCount}/{item.dailyGameTarget}
                  {loadingExternalGameCount ? ' …' : ''}
                </span>
              )}
              {item.dailyPuzzleTarget > 0 && (
                <span className={`px-2 py-1 rounded-lg border ${item.puzzleGoalMet ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20'}`}>
                  Bugün bulmaca {item.todayPuzzleSolved}/{item.dailyPuzzleTarget}
                  {item.todayPuzzleSolved > 0 ? ` · %${Math.round(item.todayPuzzleAccuracy)} doğru` : ''}
                </span>
              )}
            </div>
          )}

          {hasFiles ? (
            <StudentHomeworkFiles
              homework={item.hw}
              studentId={student.id}
              submission={homeworkSubmissions.find((s) => s.studentId === student.id && s.homeworkId === item.hw.id)}
              onSubmit={parentView ? undefined : onSubmitFiles}
            />
          ) : null}

          {isPlatformProgram ? (
            <StudentWeeklyHomeworkGrid
              homework={item.hw}
              studentTarget={studentTarget}
              todayKey={homeworkDayKey}
              weekStatsByDate={weekPlatformStatsByDate}
              loading={loadingExternalGameCount}
            />
          ) : null}

          {isPlatformProgram && item.status !== 'Tamamlandı' && !hasPlatformAccount && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Günlük hedefler Lichess veya Chess.com hesabınızdan otomatik sayılır.
                Profilinizde kullanıcı adınız tanımlı olmalı.
              </span>
            </div>
          )}

          {isPlatformProgram && item.status !== 'Tamamlandı' && (
            <div className="mt-4 rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3 space-y-2">
              <p className="text-xs text-slate-300">
                Haftalık hedeflerinizi Lichess veya Chess.com üzerinde tamamlayın; her günün ilerlemesi otomatik güncellenir.
                Chess.com&apos;da yalnızca <strong className="text-slate-200">Puanlı</strong> bulmacalar sayılır.
              </p>
              <div className="flex flex-wrap gap-2">
                {lichessUsername ? (
                  <a
                    href={`https://lichess.org/@/${encodeURIComponent(lichessUsername)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold hover:bg-sky-500/25"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Lichess (@{lichessUsername})
                  </a>
                ) : null}
                {chessComUsername ? (
                  <a
                    href={`https://www.chess.com/member/${encodeURIComponent(chessComUsername)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Chess.com (@{chessComUsername})
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={onRefreshPlatform ?? onRefresh}
                  disabled={homeworksLoading || loadingExternalGameCount}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600/80 text-white text-xs font-bold hover:bg-indigo-500 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingExternalGameCount ? 'animate-spin' : ''}`} />
                  Platform verisini çek
                </button>
              </div>
            </div>
          )}

          {item.nextPuzzle && item.status !== 'Tamamlandı' && !parentView && (
            <button
              type="button"
              onClick={() => onPlayPuzzle(makePlayPayload(item.nextPuzzle!, item.hw))}
              className="mt-4 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-lg shadow-indigo-900/30 transition-colors"
            >
              <Play className="w-4 h-4" />
              Devam et — {item.nextPuzzle.title}
            </button>
          )}
        </div>

        {item.hwPuzzles.length > 0 && !parentView && (
          <div className="border-t border-slate-700/50">
            {item.hwPuzzles.length > 4 && (
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded && expandedId === item.hw.id ? null : item.hw.id)}
                className="w-full px-4 py-2.5 flex items-center justify-center gap-2 text-xs font-bold text-indigo-400 hover:bg-white/[0.03]"
              >
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                {isExpanded ? 'Bulmacaları gizle' : `${item.hwPuzzles.length} bulmacayı göster`}
              </button>
            )}
            {isExpanded && (
              <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {item.puzzleStates.map(({ puzzle, state }, idx) => (
                  <button
                    key={puzzle.id}
                    type="button"
                    onClick={() => onPlayPuzzle(makePlayPayload(puzzle, item.hw))}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left text-sm transition-all ${
                      state === 'done'
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                        : state === 'wrong'
                          ? 'bg-rose-500/10 border-rose-500/25 text-rose-200 hover:bg-rose-500/15'
                          : 'bg-indigo-600/10 border-indigo-600/30 text-indigo-100 hover:bg-indigo-600/20'
                    }`}
                  >
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black shrink-0 ${
                      state === 'done' ? 'bg-emerald-500/30' : state === 'wrong' ? 'bg-rose-500/30' : 'bg-indigo-500/30'
                    }`}>
                      {state === 'done' ? '✓' : state === 'wrong' ? '✗' : idx + 1}
                    </span>
                    <span className="flex-1 min-w-0 truncate font-medium">{puzzle.title}</span>
                    <span className="text-[10px] font-bold opacity-70 shrink-0">{puzzle.points}p</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {item.hwPuzzles.length === 0 && item.hw.puzzles.length > 0 && (
          <div className="px-4 pb-4 text-xs text-slate-500">
            Bulmaca listesi yüklenemedi. Yenile butonunu deneyin.
          </div>
        )}
      </div>
    );
  };

  // Bulmaca Çöz sekmesi: bulmaca ödevi yoksa bölüm hiç görünmez
  if (puzzleMode && !homeworksLoading && visibleList.length === 0) return null;
  const hiddenPuzzleHomeworks = mode === 'training'
    ? progressList.filter((item) => item.hw.puzzles.length > 0 && !visibleList.includes(item)).length
    : 0;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-gradient-to-br from-indigo-600/15 via-violet-600/10 to-transparent border border-indigo-600/20 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Grid className="w-5 h-5 text-indigo-400" />
            {fileMode ? 'PDF ve Dosya Ödevleri' : puzzleMode ? 'Bulmaca Ödevlerim' : parentView ? 'Antrenman' : 'Antremanım'}
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            {fileMode
              ? (parentView ? 'Antrenörün gönderdiği PDF, görsel ve video ödevleri.' : 'Antrenörünüzün gönderdiği PDF, görsel ve video ödevleri. Çözümünüzü buradan teslim edin.')
              : puzzleMode
              ? 'Antrenörünüzün verdiği bulmaca ödevleri. Kaldığınız yerden devam edin.'
              : parentView
              ? (visibleList.length > 0
                ? 'Çocuğunuzun haftalık antrenman programı ve tamamlama durumu aşağıda listelenir.'
                : 'Öğretmenin atadığı haftalık program burada görünür.')
              : (visibleList.length > 0
                ? 'Haftalık antrenman programınız aşağıda listelenir.'
                : 'Öğretmeninizin atadığı haftalık program burada görünür.')}
          </p>
        </div>
        <button
          type="button"
          disabled={homeworksLoading}
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition-colors disabled:opacity-70"
        >
          <RefreshCw className={`w-4 h-4 ${homeworksLoading ? 'animate-spin' : ''}`} />
          Yenile
        </button>
      </div>

      {homeworksLoading && (
        <div className="rounded-2xl bg-slate-800/50 border border-slate-700/50 p-8 text-center">
          <RefreshCw className="w-10 h-10 text-indigo-400 animate-spin mx-auto mb-2" />
          <p className="text-slate-400 text-sm">{puzzleMode || fileMode ? 'Ödevler yükleniyor...' : 'Antreman yükleniyor...'}</p>
        </div>
      )}

      {!homeworksLoading && visibleList.length > 0 && (
        <>
          {visibleList.length > 1 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Antrenman ara..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700/50 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/50"
              />
            </div>
          )}

          <div className="space-y-4">
            {filtered.length > 0 ? (
              filtered.map(renderCard)
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-slate-500 text-sm">
                Aramanıza uygun antrenman bulunamadı.
              </div>
            )}
          </div>

          {!puzzleMode && !fileMode && (<>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 px-1">
            <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>Günlük hedefler gece yarısı sıfırlanır.</span>
            <span className="text-indigo-400/80">
              {isDailyHomeworkDayClosed(homeworkDayKey)
                ? '· Bugünkü gün kapandı (23:59)'
                : `· Gün sonu (23:59): ${midnightCountdown}`}
            </span>
          </div>
          {externalStatsNote && (
            <div className="flex items-start gap-2 rounded-xl border border-slate-600/40 bg-slate-800/60 px-3 py-2 text-xs text-slate-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{externalStatsNote}</span>
            </div>
          )}
          {!platformStatsFetched && !loadingExternalGameCount && (
            <div className="flex items-start gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/5 px-3 py-2 text-xs text-indigo-200/90">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Lichess ve Chess.com verisi yükleniyor; tamamlanma durumu birkaç saniye içinde güncellenir.</span>
            </div>
          )}
          </>)}
        </>
      )}

      {hiddenPuzzleHomeworks > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/5 px-3 py-2 text-xs text-indigo-200/90">
          <Target className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Bulmaca ödevleriniz ({hiddenPuzzleHomeworks}) <strong>Bulmaca Çöz</strong> sayfasında.</span>
        </div>
      )}

      {fileHomeworkCount > 0 && !fileMode && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-100/90">
          <FileText className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {fileHomeworkCount} PDF / dosya ödevi{' '}
            <a href="#/dosya-odevleri" className="font-bold underline underline-offset-2">PDF / Dosya Ödevleri</a> sayfasında.
          </span>
        </div>
      )}

      {!homeworksLoading && visibleList.length === 0 && fileHomeworkCount === 0 && hiddenPuzzleHomeworks === 0 && (
        <div className="rounded-2xl bg-slate-800/50 border border-slate-700/50 p-10 text-center">
          <Target className="w-12 h-12 text-slate-500 mx-auto mb-3" />
          <h3 className="text-white font-bold mb-1">
            {fileMode ? 'Henüz dosya ödevi yok' : parentView ? 'Henüz atanmış antrenman yok' : 'Henüz atanmış bulmaca yok'}
          </h3>
          <p className="text-slate-400 text-sm">
            {parentView
              ? 'Yeni antrenman programları atandığında burada görünecek.'
              : 'Yeni ödevler geldiğinde burada görünecek.'}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-300 text-sm font-medium"
          >
            <RefreshCw className="w-4 h-4" />
            Veriyi yenile
          </button>
        </div>
      )}
    </div>
  );
};
