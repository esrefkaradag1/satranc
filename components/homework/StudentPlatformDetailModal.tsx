import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { HomeworkAssignment, Student } from '../../types';
import type { PlatformStudentStat } from '../../lib/homeworkStatsBuilders';
import type { PlatformDayStats } from '../../lib/homeworkPlatformUtils';
import { formatHomeworkDuration } from '../../lib/homeworkAnalysisUtils';
import { PlatformDailyPuzzlesSection } from './PlatformDailyPuzzlesSection';

type Props = {
  stat: PlatformStudentStat;
  homework: HomeworkAssignment;
  student: Student;
  viewDate: string;
  platformStats?: PlatformDayStats;
  onClose: () => void;
  /** Detayda biriken canlı sayılar → üst listedeki gün kartını güncelle. */
  onDiscoveredStats?: (stats: PlatformDayStats) => void;
};

export const StudentPlatformDetailModal: React.FC<Props> = ({
  stat,
  homework,
  student,
  viewDate,
  platformStats,
  onClose,
  onDiscoveredStats,
}) => {
  const [goalActivity, setGoalActivity] = useState<{
    puzzleCorrect: number;
    puzzleWrong: number;
    games: number;
    activityTimeSeconds: number;
  } | null>(null);
  const handleGoalActivityChange = useCallback((data: {
    puzzleCorrect: number;
    puzzleWrong: number;
    games: number;
    activityTimeSeconds: number;
  }) => {
    setGoalActivity(data);
  }, []);

  useEffect(() => {
    setGoalActivity(null);
  }, [stat.studentId, viewDate]);

  const games = Math.max(
    goalActivity?.games ?? 0,
    platformStats?.games ?? 0,
    stat.todayGames ?? 0,
  );
  const gameTarget = Math.max(0, stat.dailyGameTarget ?? homework.dailyGameTarget ?? 0);
  const puzzleTarget = Math.max(0, stat.dailyPuzzleTarget ?? homework.dailyPuzzleTarget ?? 0);
  // ChessDuello payı ayrı tutulur: canlı Lichess/Chess.com detayı onu içermez ve
  // keşfedilen sayılar kaydedilirken Chess.com hanesine yazılmamalı.
  const duelloPassed = platformStats?.chessDuelloPuzzlePassed ?? 0;
  const duelloFailed = platformStats?.chessDuelloPuzzleFailed ?? 0;
  const platformCorrect = Math.max(
    goalActivity?.puzzleCorrect ?? 0,
    (platformStats?.puzzlePassed ?? 0) - duelloPassed,
    (stat.correct ?? 0) - duelloPassed,
  );
  const platformWrong = Math.max(
    goalActivity?.puzzleWrong ?? 0,
    (platformStats?.puzzleFailed ?? 0) - duelloFailed,
    (stat.wrong ?? 0) - duelloFailed,
  );
  const puzzleCorrect = platformCorrect + duelloPassed;
  const puzzleWrong = platformWrong + duelloFailed;
  const dateLabel = new Date(`${viewDate}T12:00:00`).toLocaleDateString('tr-TR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const platformTimeSec = Math.max(
    goalActivity?.activityTimeSeconds ?? 0,
    stat.timeSeconds ?? 0,
    platformStats?.activityTimeSeconds ?? 0,
  );

  // Canlı detay → üst liste / DB (Chess.com son-25 penceresi düşmeden önce kilitle).
  useEffect(() => {
    if (!onDiscoveredStats || !goalActivity) return;
    const puzzleSolved = platformCorrect + platformWrong;
    if (puzzleSolved <= 0 && games <= 0 && platformTimeSec <= 0) return;

    const prevSolved = Math.max(0, (platformStats?.puzzleSolved ?? 0) - duelloPassed - duelloFailed);
    const prevGames = platformStats?.games ?? 0;
    const prevTime = platformStats?.activityTimeSeconds ?? 0;
    // Yalnızca iyileşme varsa yaz — gereksiz patch döngüsünü kes.
    if (
      puzzleSolved <= prevSolved
      && games <= prevGames
      && platformTimeSec <= prevTime
    ) {
      return;
    }

    const lichessPuzzlePassed = platformStats?.lichessPuzzlePassed ?? 0;
    const lichessPuzzleFailed = platformStats?.lichessPuzzleFailed ?? 0;
    const lichessPuzzles = platformStats?.lichessPuzzles ?? (lichessPuzzlePassed + lichessPuzzleFailed);
    const chessComPuzzlePassed = Math.max(
      0,
      platformCorrect - lichessPuzzlePassed,
      platformStats?.chessComPuzzlePassed ?? 0,
    );
    const chessComPuzzleFailed = Math.max(
      0,
      platformWrong - lichessPuzzleFailed,
      platformStats?.chessComPuzzleFailed ?? 0,
    );
    const chessComPuzzles = Math.max(
      chessComPuzzlePassed + chessComPuzzleFailed,
      platformStats?.chessComPuzzles ?? 0,
    );

    onDiscoveredStats({
      games: Math.max(games, prevGames),
      puzzleSolved: Math.max(puzzleSolved, prevSolved),
      puzzlePassed: platformCorrect,
      puzzleFailed: platformWrong,
      lichessGames: platformStats?.lichessGames ?? 0,
      lichessPuzzles,
      lichessPuzzlePassed,
      lichessPuzzleFailed,
      chessComGames: Math.max(platformStats?.chessComGames ?? 0, games - (platformStats?.lichessGames ?? 0)),
      chessComPuzzles,
      chessComPuzzlePassed,
      chessComPuzzleFailed,
      ...(platformTimeSec > 0 ? { activityTimeSeconds: platformTimeSec } : {}),
    });
  }, [
    goalActivity,
    games,
    platformCorrect,
    platformWrong,
    duelloPassed,
    duelloFailed,
    platformTimeSec,
    platformStats,
    onDiscoveredStats,
  ]);

  return (
    <div className="modal-overlay z-50" onClick={onClose}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" aria-hidden />
      <div
        className="modal-panel relative max-w-6xl bg-[#0f172a] border border-white/10 sm:rounded-2xl rounded-t-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#1a2332]/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600/80 to-indigo-700/80 text-white flex items-center justify-center text-sm font-black shrink-0">
              {stat.initials}
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-white truncate">{stat.name}</h3>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {homework.title} · Günlük program · {dateLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 border-b border-white/[0.06] bg-black/20 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            {[
              {
                label: 'Maç',
                value: gameTarget > 0 ? `${games}/${gameTarget}` : games || '—',
                color: 'text-sky-300',
              },
              { label: 'Bulmaca doğru', value: puzzleCorrect, color: 'text-emerald-400' },
              { label: 'Bulmaca yanlış', value: puzzleWrong, color: 'text-rose-400' },
              {
                label: 'Platform süresi',
                value: platformTimeSec > 0 ? formatHomeworkDuration(platformTimeSec) : '—',
                color: 'text-slate-200',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2.5 text-center"
              >
                <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{item.label}</p>
                <p className={`text-lg font-black mt-0.5 tabular-nums ${item.color}`}>{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-scroll-body p-4 sm:p-5 custom-scrollbar">
          <PlatformDailyPuzzlesSection
            key={`${student.id}-${viewDate}`}
            student={student}
            viewDate={viewDate}
            platformStats={platformStats}
            dailyPuzzleTarget={puzzleTarget}
            dailyGameTarget={gameTarget}
            onGoalActivityChange={handleGoalActivityChange}
          />
        </div>
      </div>
    </div>
  );
};
