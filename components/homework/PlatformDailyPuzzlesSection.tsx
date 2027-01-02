import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import {
  CheckCircle2, Clock, ExternalLink, Loader2, Play, XCircle, Swords,
} from 'lucide-react';
import type { Student } from '../../types';
import type { ChessComPuzzleAttempt, ChessComPuzzleTab } from '../../lib/chesscomPuzzleParse';
import type { PlatformDayStats } from '../../lib/homeworkPlatformUtils';
import {
  fetchChessComPuzzlesForDay,
  capDailyPuzzleDisplay,
  puzzleAttemptMatchesDay,
  type PlatformChessComPuzzleRow,
} from '../../lib/homeworkPlatformUtils';
import { timestampMatchesDay } from '../../lib/homeworkDayUtils';
import { fetchLichessPuzzlesForDay, isStudentLichessOAuthConnected, type PlatformLichessPuzzleRow } from '../../services/lichessOAuthClient';
import { dedupeChessComPuzzleAttempts } from '../../lib/chesscomPuzzleParse';
import {
  emptyActivityRecords,
  loadPlatformDayActivity,
  mergeById,
  savePlatformDayActivity,
  type PlatformDayActivityRecords,
} from '../../services/platformActivityCacheService';
import {
  chessComPuzzleAnalysisUrl,
  fetchChessComGamesListForDay,
  fetchLichessGamePgn,
  fetchLichessGamesForDay,
  formatChessComAttemptTime,
  formatChessComGameTime,
  formatChessComPuzzleTime,
  type ChessComGame,
  type LichessGame,
} from '../../services/chessPlatformService';
import { chessComGameDurationSeconds, lichessGameDurationSeconds } from '../../lib/chesscomGameDuration';
import { CHESSBOARD_ANIMATION, CHESSBOARD_NO_NOTATION } from '../../lib/chessBoardUi';
import { ChessBoardFrame } from '../chess/ChessBoardFrame';
import ChessComPuzzleViewerModal from '../ChessComPuzzleViewerModal';
import ChessComGameViewerModal from '../ChessComGameViewerModal';
import LichessGameViewerModal from '../LichessGameViewerModal';
import StudentPuzzlePlayModal from '../StudentPuzzlePlayModal';
import { fetchPuzzleById } from '../../services/lichessService';
import type { Puzzle } from '../../types';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Birleştirilmiş Chess.com denemelerinden kronolojik (eski→yeni) benzersiz kart listesi. */
function buildChessComRows(attempts: ChessComPuzzleAttempt[]): PlatformChessComPuzzleRow[] {
  return dedupeChessComPuzzleAttempts(attempts)
    .slice()
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map((attempt) => ({ source: 'chesscom' as const, tab: 'rated' as ChessComPuzzleTab, attempt }));
}

function pgnToFinalFen(pgn: string): string {
  try {
    const g = new Chess();
    g.loadPgn(pgn, { strict: false });
    return g.fen();
  } catch {
    return parseSetupFen(pgn) ?? START_FEN;
  }
}

function lichessGameLabel(game: LichessGame, username: string): string {
  const u = username.trim().toLowerCase();
  const isWhite = game.players?.white?.user?.name?.toLowerCase() === u
    || game.players?.white?.user?.id?.toLowerCase() === u;
  const opp = isWhite ? game.players?.black?.user?.name : game.players?.white?.user?.name;
  const result = game.winner === 'white' ? '1-0' : game.winner === 'black' ? '0-1' : '½-½';
  return `${game.speed ?? game.perf ?? 'oyun'} · ${result}${opp ? ` · ${opp}` : ''}`;
}

function lichessPlayerRating(game: LichessGame, username: string): number | undefined {
  const u = username.trim().toLowerCase();
  const white = game.players?.white;
  const black = game.players?.black;
  if (white?.user?.name?.toLowerCase() === u || white?.user?.id?.toLowerCase() === u) return white.rating;
  if (black?.user?.name?.toLowerCase() === u || black?.user?.id?.toLowerCase() === u) return black.rating;
  return undefined;
}

function formatLichessGameDuration(game: LichessGame): string {
  const start = game.createdAt;
  const end = game.lastMoveAt ?? start;
  if (!start || !end) return '—';
  const sec = Math.max(0, Math.round((end - start) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatLichessGameTime(ts?: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function lichessMatchResult(game: LichessGame, username: string): 'win' | 'loss' | 'draw' | null {
  const u = username.trim().toLowerCase();
  const isWhite = game.players?.white?.user?.name?.toLowerCase() === u
    || game.players?.white?.user?.id?.toLowerCase() === u;
  const isBlack = game.players?.black?.user?.name?.toLowerCase() === u
    || game.players?.black?.user?.id?.toLowerCase() === u;
  if (!isWhite && !isBlack) return null;
  if (!game.winner) return 'draw';
  if (game.winner === 'white') return isWhite ? 'win' : 'loss';
  return isBlack ? 'win' : 'loss';
}

const TAB_LABELS: Record<ChessComPuzzleTab, string> = {
  rated: 'Puanlı',
  learning: 'Özel',
  rush: 'Hücum',
};

function sanitizePuzzlePgn(raw: string): string {
  return raw
    .replace(/\{\[%clk[^\]]*\]\}/gi, '')
    .replace(/\{\[%eval[^\]]*\]\}/gi, '')
    .replace(/\{\[%emt[^\]]*\]\}/gi, '')
    .trim();
}

function parseSetupFen(pgn: string): string | null {
  const m = pgn.match(/\[FEN\s+"([^"]+)"\]/i);
  return m?.[1]?.trim() ?? null;
}

function buildMoveList(pgn: string): string[] {
  try {
    const setup = parseSetupFen(pgn);
    const g = new Chess(setup ?? undefined);
    g.loadPgn(pgn, { strict: false });
    return g.history();
  } catch {
    return [];
  }
}

function formatDayLabel(dayIso: string): string {
  try {
    return new Date(`${dayIso}T12:00:00`).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return dayIso;
  }
}

type ChessComCardProps = {
  row: PlatformChessComPuzzleRow;
  username: string;
  onOpenViewer: (attempt: ChessComPuzzleAttempt) => void;
};

const ChessComPuzzleCard: React.FC<ChessComCardProps> = ({ row, username, onOpenViewer }) => {
  const { attempt, tab } = row;

  const boardFen = useMemo(() => {
    if (attempt.fen?.trim()) return attempt.fen.trim();
    return START_FEN;
  }, [attempt.fen]);

  const resultMeta = attempt.passed
    ? { label: 'Doğru', icon: CheckCircle2, badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', border: 'border-emerald-500/35' }
    : { label: 'Yanlış', icon: XCircle, badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30', border: 'border-rose-500/35' };
  const StatusIcon = resultMeta.icon;

  return (
    <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${resultMeta.border} ring-white/5`}>
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#3d6e4e] text-white">
            Chess.com
          </span>
          <span className="text-[10px] font-bold text-slate-400 uppercase">{TAB_LABELS[tab]}</span>
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${resultMeta.badge}`}>
          <StatusIcon className="w-3 h-3" />
          {resultMeta.label}
        </span>
      </div>

      <div className="p-3 bg-black/25">
        <button
          type="button"
          onClick={() => onOpenViewer(attempt)}
          className="block w-full max-w-[240px] mx-auto text-left rounded-lg overflow-hidden border border-white/10 shadow-inner hover:border-emerald-500/40 transition-colors"
          title="Hamleleri göster"
        >
          <ChessBoardFrame
            boardOrientation={attempt.flipBoard ? 'black' : 'white'}
            hideCoordinates
            className="w-full"
            boardClassName="relative"
          >
            <div className="absolute inset-0 w-full h-full">
              <Chessboard
                options={{
                  id: `platform-cc-${attempt.id}`,
                  position: boardFen,
                  allowDragging: false,
                  boardOrientation: attempt.flipBoard ? 'black' : 'white',
                  darkSquareStyle: { backgroundColor: '#779952' },
                  lightSquareStyle: { backgroundColor: '#edeed1' },
                  ...CHESSBOARD_ANIMATION,
                  ...CHESSBOARD_NO_NOTATION,
                }}
              />
            </div>
          </ChessBoardFrame>
        </button>
        <p className="mt-2 text-center text-xs font-semibold text-slate-400">
          Bulmaca #{attempt.id}
        </p>
      </div>

      <div className="px-4 py-3 border-t border-white/[0.06] space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Kullanıcı</span>
          <span className="font-semibold text-slate-200">@{username}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Bulmaca Rating</span>
          <span className="font-semibold text-slate-200">{attempt.puzzleRating || '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Hamle</span>
          <span className="font-semibold text-slate-200">
            {attempt.movesCorrect}/{attempt.movesTotal}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Süre</span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-200 tabular-nums">
            <Clock className="w-3 h-3 text-slate-500" />
            {formatChessComPuzzleTime(attempt.myTimeSec)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Tarih</span>
          <span className="font-semibold text-slate-300">{formatChessComAttemptTime(attempt.date)}</span>
        </div>

        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
            Oynanan Hamleler
          </p>
          {attempt.movesTotal > 0 ? (
            <p className="text-xs text-slate-300">
              Chess.com özeti: {attempt.movesCorrect}/{attempt.movesTotal} hamle doğru
              {attempt.passed ? ' · çözüldü' : ' · tamamlanamadı'}
            </p>
          ) : (
            <p className="text-xs text-slate-500">Hamle kaydı yok</p>
          )}
        </div>

        <a
          href={chessComPuzzleAnalysisUrl(attempt.id)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 mt-1"
          onClick={(e) => e.stopPropagation()}
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Chess.com&apos;da aç
        </a>
        <button
          type="button"
          onClick={() => onOpenViewer(attempt)}
          className="block w-full mt-2 text-[11px] font-bold text-indigo-400 hover:text-indigo-300 text-left"
        >
          Hamleleri göster →
        </button>
      </div>
    </div>
  );
};

const LichessPuzzleCard: React.FC<{
  row: PlatformLichessPuzzleRow;
  username: string;
}> = ({ row, username }) => {
  const { attempt } = row;
  const [playing, setPlaying] = useState<Puzzle | null>(null);
  const [loadingPlay, setLoadingPlay] = useState(false);
  const boardFen = attempt.fen?.trim() || START_FEN;
  const resultMeta = attempt.win
    ? { label: 'Doğru', icon: CheckCircle2, badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', border: 'border-emerald-500/35' }
    : { label: 'Yanlış', icon: XCircle, badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30', border: 'border-rose-500/35' };
  const StatusIcon = resultMeta.icon;

  const handlePlay = async () => {
    setLoadingPlay(true);
    try {
      const puzzle = await fetchPuzzleById(attempt.puzzleId);
      if (puzzle) setPlaying(puzzle);
    } finally {
      setLoadingPlay(false);
    }
  };

  return (
    <>
    <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${resultMeta.border} ring-white/5`}>
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#262421] text-[#81b64c] border border-[#81b64c]/30">
            Lichess
          </span>
          <span className="text-[10px] font-bold text-slate-400 uppercase truncate">Bulmaca</span>
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${resultMeta.badge}`}>
          <StatusIcon className="w-3 h-3" />
          {resultMeta.label}
        </span>
      </div>

      <div className="p-3 bg-black/25">
        <a
          href={`https://lichess.org/training/${encodeURIComponent(attempt.puzzleId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full max-w-[240px] mx-auto text-left rounded-lg overflow-hidden border border-white/10 shadow-inner hover:border-[#81b64c]/40 transition-colors"
        >
          <ChessBoardFrame boardOrientation="white" hideCoordinates className="w-full" boardClassName="relative">
            <div className="absolute inset-0 w-full h-full">
              <Chessboard
                options={{
                  id: `platform-lichess-puzzle-${attempt.id}`,
                  position: boardFen,
                  allowDragging: false,
                  boardOrientation: 'white',
                  darkSquareStyle: { backgroundColor: '#779952' },
                  lightSquareStyle: { backgroundColor: '#edeed1' },
                  ...CHESSBOARD_ANIMATION,
                  ...CHESSBOARD_NO_NOTATION,
                }}
              />
            </div>
          </ChessBoardFrame>
        </a>
        <p className="mt-2 text-center text-xs font-semibold text-slate-400">
          Bulmaca #{attempt.puzzleId}
        </p>
      </div>

      <div className="px-4 py-3 border-t border-white/[0.06] space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Kullanıcı</span>
          <span className="font-semibold text-slate-200">@{username}</span>
        </div>
        {attempt.rating != null ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Rating</span>
            <span className="font-semibold text-slate-200">{attempt.rating}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Tarih</span>
          <span className="font-semibold text-slate-300">
            {formatLichessGameTime(attempt.date)}
          </span>
        </div>
        {attempt.themes ? (
          <p className="text-[10px] text-slate-500 leading-relaxed pt-1 border-t border-white/[0.06]">
            {attempt.themes.split(' ').slice(0, 4).join(' · ')}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void handlePlay()}
            disabled={loadingPlay}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-300 hover:text-sky-200 disabled:opacity-50"
          >
            {loadingPlay ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Site içinde oyna
          </button>
          <a
            href={`https://lichess.org/training/${encodeURIComponent(attempt.puzzleId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#81b64c] hover:text-[#a5d46f]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Lichess&apos;te aç
          </a>
        </div>
      </div>
    </div>
    {playing ? (
      <StudentPuzzlePlayModal puzzle={playing} onClose={() => setPlaying(null)} />
    ) : null}
    </>
  );
};

function sanitizeChessComGamePgn(raw: string): string {
  return raw
    .replace(/\{\[%clk[^\]]*\]\}/gi, '')
    .replace(/\{\[%eval[^\]]*\]\}/gi, '')
    .replace(/\{\[%emt[^\]]*\]\}/gi, '')
    .trim();
}

function chessComGameMoveList(pgn: string): string[] {
  const clean = sanitizeChessComGamePgn(pgn);
  if (!clean) return [];
  try {
    const g = new Chess();
    g.loadPgn(clean, { strict: false });
    return g.history();
  } catch {
    return [];
  }
}

function chessComGameLabel(game: ChessComGame, username: string): string {
  const u = username.trim().toLowerCase();
  const isWhite = game.white?.username?.toLowerCase() === u;
  const opp = isWhite ? game.black?.username : game.white?.username;
  const timeClass = game.time_class ?? 'oyun';
  const myResult = isWhite ? game.white?.result : game.black?.result;
  const score = myResult === 'win'
    ? (isWhite ? '1-0' : '0-1')
    : ['checkmated', 'resigned', 'timeout', 'abandoned', 'lose', 'loss'].includes(myResult ?? '')
      ? (isWhite ? '0-1' : '1-0')
      : '½-½';
  return `${timeClass}${opp ? ` · ${score} · ${opp}` : ` · ${score}`}`;
}

function chessComMatchResult(game: ChessComGame, username: string): 'win' | 'loss' | 'draw' | null {
  const u = username.trim().toLowerCase();
  const isWhite = game.white?.username?.toLowerCase() === u;
  const isBlack = game.black?.username?.toLowerCase() === u;
  if (!isWhite && !isBlack) return null;
  const myResult = isWhite ? game.white?.result : game.black?.result;
  if (myResult === 'win') return 'win';
  if (['checkmated', 'resigned', 'timeout', 'abandoned', 'lose', 'loss'].includes(myResult ?? '')) return 'loss';
  if (['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(myResult ?? '')) {
    return 'draw';
  }
  return null;
}

function chessComPlayerRating(game: ChessComGame, username: string): number | undefined {
  const u = username.trim().toLowerCase();
  if (game.white?.username?.toLowerCase() === u) return game.white.rating;
  if (game.black?.username?.toLowerCase() === u) return game.black.rating;
  return undefined;
}

function chessComGameDuration(game: ChessComGame): string {
  const sec = chessComGameDurationSeconds(game);
  if (sec <= 0) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

type ChessComSingleMatchCardProps = {
  game: ChessComGame;
  username: string;
};

const ChessComSingleMatchCard: React.FC<ChessComSingleMatchCardProps> = ({ game, username }) => {
  const [viewerOpen, setViewerOpen] = useState(false);
  const rawPgn = game.pgn?.trim() ?? '';
  const cleanPgn = useMemo(() => (rawPgn ? sanitizeChessComGamePgn(rawPgn) : ''), [rawPgn]);
  const moves = useMemo(() => (cleanPgn ? chessComGameMoveList(cleanPgn) : []), [cleanPgn]);
  const fen = useMemo(() => (cleanPgn ? pgnToFinalFen(cleanPgn) : START_FEN), [cleanPgn]);
  const u = username.trim().toLowerCase();
  const orientation: 'white' | 'black' =
    game.black?.username?.toLowerCase() === u && game.white?.username?.toLowerCase() !== u
      ? 'black'
      : 'white';
  const matchResult = chessComMatchResult(game, username);
  const resultMeta = matchResult === 'win'
    ? { label: 'Kazandı', icon: CheckCircle2, badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', border: 'border-emerald-500/35' }
    : matchResult === 'loss'
      ? { label: 'Kaybetti', icon: XCircle, badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30', border: 'border-rose-500/35' }
      : matchResult === 'draw'
        ? { label: 'Berabere', icon: Swords, badge: 'bg-slate-500/20 text-slate-300 border-slate-500/30', border: 'border-slate-500/35' }
        : { label: 'Maç', icon: Swords, badge: 'bg-slate-500/20 text-slate-300 border-slate-500/30', border: 'border-emerald-500/35' };
  const StatusIcon = resultMeta.icon;
  const fullMoves = moves.length > 0 ? Math.ceil(moves.length / 2) : 0;
  const gameUrl = game.url?.trim() || (game.uuid ? `https://www.chess.com/game/live/${game.uuid}` : '');

  return (
    <>
      <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${resultMeta.border} ring-white/5`}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#3d6e4e] text-white">
              Chess.com
            </span>
            <span className="text-[10px] font-bold text-slate-400 uppercase">Maç</span>
          </div>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${resultMeta.badge}`}>
            <StatusIcon className="w-3 h-3" />
            {resultMeta.label}
          </span>
        </div>

        <div className="p-3 bg-black/25">
          {cleanPgn ? (
            <>
              <button
                type="button"
                onClick={() => setViewerOpen(true)}
                className="block w-full max-w-[240px] mx-auto text-left rounded-lg overflow-hidden border border-white/10 shadow-inner hover:border-emerald-500/40 transition-colors"
                title="Hamleleri göster"
              >
                <ChessBoardFrame boardOrientation={orientation} hideCoordinates className="w-full" boardClassName="relative">
                  <div className="absolute inset-0 w-full h-full">
                    <Chessboard
                      options={{
                        id: `platform-cc-game-${game.uuid ?? game.url ?? 'x'}`,
                        position: fen,
                        allowDragging: false,
                        boardOrientation: orientation,
                        darkSquareStyle: { backgroundColor: '#779952' },
                        lightSquareStyle: { backgroundColor: '#edeed1' },
                        ...CHESSBOARD_ANIMATION,
                        ...CHESSBOARD_NO_NOTATION,
                      }}
                    />
                  </div>
                </ChessBoardFrame>
              </button>
              <p className="mt-2 text-center text-xs font-semibold text-slate-400 px-1">
                {chessComGameLabel(game, username)}
              </p>
            </>
          ) : (
            <p className="text-center text-xs text-amber-400/90 py-8">PGN bulunamadı</p>
          )}
        </div>

        <div className="px-4 py-3 border-t border-white/[0.06] space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Kullanıcı</span>
            <span className="font-semibold text-slate-200">@{username}</span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Maç Rating</span>
            <span className="font-semibold text-slate-200">{chessComPlayerRating(game, username) ?? '—'}</span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Hamle</span>
            <span className="font-semibold text-slate-200">{fullMoves > 0 ? fullMoves : '—'}</span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Süre</span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-200 tabular-nums">
              <Clock className="w-3 h-3 text-slate-500" />
              {chessComGameDuration(game)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Tarih</span>
            <span className="font-semibold text-slate-300">{formatChessComGameTime(game.end_time)}</span>
          </div>

          <div className="pt-2 border-t border-white/[0.06]">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              Oynanan Hamleler
            </p>
            {moves.length > 0 ? (
              <p className="font-mono text-[11px] text-slate-300 break-all leading-relaxed">
                {moves.join(' · ')}
              </p>
            ) : (
              <p className="text-xs text-slate-500">Hamle kaydı yok</p>
            )}
          </div>

          {gameUrl ? (
            <a
              href={gameUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 mt-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Chess.com&apos;da aç
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            disabled={!cleanPgn}
            className="block w-full mt-2 text-[11px] font-bold text-indigo-400 hover:text-indigo-300 text-left disabled:opacity-40"
          >
            Hamleleri göster →
          </button>
        </div>
      </div>

      <ChessComGameViewerModal
        game={viewerOpen ? game : null}
        viewerUsername={username}
        onClose={() => setViewerOpen(false)}
      />
    </>
  );
};

type ChessComMatchGoalCardsProps = {
  username: string;
  viewDate: string;
  gameTarget: number;
  summaryGameCount?: number;
  onGamesTimeSeconds?: (seconds: number) => void;
};

const ChessComMatchGoalCards: React.FC<ChessComMatchGoalCardsProps> = ({
  username,
  viewDate,
  gameTarget,
  summaryGameCount = 0,
  onGamesTimeSeconds,
}) => {
  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<ChessComGame[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setGames([]);
    onGamesTimeSeconds?.(0);

    fetchChessComGamesListForDay(username, viewDate)
      .then((fetched) => {
        if (cancelled) return;
        // O günün tüm maçları (hedefle sınırlama yok).
        const picks = [...fetched].sort((a, b) => (a.end_time ?? 0) - (b.end_time ?? 0));
        if (picks.length === 0) {
          if (summaryGameCount > 0) {
            setGames([]);
            setLoadError(null);
            return;
          }
          setLoadError('Bugünkü maç bulunamadı');
          return;
        }
        setGames(picks);
        const sec = picks.reduce((sum, g) => sum + chessComGameDurationSeconds(g), 0);
        onGamesTimeSeconds?.(sec);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Chess.com maçları alınamadı');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      onGamesTimeSeconds?.(0);
    };
  }, [username, viewDate, gameTarget, summaryGameCount, onGamesTimeSeconds]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-600/40 bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ring-white/5">
        <div className="flex items-center justify-center gap-2 py-16 text-slate-500 text-xs">
          <Loader2 className="w-4 h-4 animate-spin" />
          Chess.com maçları yükleniyor…
        </div>
      </div>
    );
  }

  if (games.length === 0) {
    if (summaryGameCount > 0) {
      return (
        <div className="rounded-xl border border-emerald-500/30 bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ring-emerald-500/10 p-4">
          <p className="text-xs text-slate-400">
            @{username} — Chess.com bugün <span className="text-white font-bold">{summaryGameCount}</span> maç kaydı var;
            detay listesi şu an alınamadı.
          </p>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Hedef: {summaryGameCount}/{gameTarget || summaryGameCount} maç
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-xl border border-slate-600/40 bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ring-white/5">
        <p className="text-center text-xs text-amber-400/90 py-8">{loadError ?? 'Maç yok'}</p>
      </div>
    );
  }

  return (
    <>
      {games.map((game) => (
        <ChessComSingleMatchCard
          key={game.uuid || game.url || `${game.end_time}`}
          game={game}
          username={username}
        />
      ))}
    </>
  );
};

type LichessSingleMatchCardProps = {
  game: LichessGame;
  username: string;
  gameGoalMet: boolean;
};

const LichessSingleMatchCard: React.FC<LichessSingleMatchCardProps> = ({
  game,
  username,
  gameGoalMet,
}) => {
  const [loading, setLoading] = useState(true);
  const [pgn, setPgn] = useState('');
  const [fen, setFen] = useState(START_FEN);
  const [pgnError, setPgnError] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPgnError(null);
    setPgn('');
    setFen(START_FEN);

    fetchLichessGamePgn(game.id)
      .then((fetchedPgn) => {
        if (cancelled) return;
        if (fetchedPgn?.trim()) {
          const clean = sanitizePuzzlePgn(fetchedPgn);
          setPgn(clean);
          setFen(pgnToFinalFen(clean));
        } else {
          setPgnError('Hamle verisi yüklenemedi');
        }
      })
      .catch(() => {
        if (!cancelled) setPgnError('Hamle verisi yüklenemedi');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [game.id]);

  const moves = useMemo(() => (pgn ? buildMoveList(pgn) : []), [pgn]);
  const orientation: 'white' | 'black' = (() => {
    const u = username.trim().toLowerCase();
    const w = game?.players?.white?.user?.name?.toLowerCase() ?? game?.players?.white?.user?.id?.toLowerCase();
    return w === u ? 'white' : 'black';
  })();
  const matchResult = game ? lichessMatchResult(game, username) : null;
  const resultMeta = matchResult === 'win'
    ? { label: 'Kazandı', icon: CheckCircle2, badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', border: 'border-emerald-500/35' }
    : matchResult === 'loss'
      ? { label: 'Kaybetti', icon: XCircle, badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30', border: 'border-rose-500/35' }
      : matchResult === 'draw'
        ? { label: 'Berabere', icon: Swords, badge: 'bg-slate-500/20 text-slate-300 border-slate-500/30', border: 'border-slate-500/35' }
        : gameGoalMet
          ? { label: 'Tamam', icon: CheckCircle2, badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', border: 'border-[#81b64c]/35' }
          : { label: 'Bekliyor', icon: Swords, badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30', border: 'border-slate-600/40' };
  const StatusIcon = resultMeta.icon;
  const fullMoves = moves.length > 0 ? Math.ceil(moves.length / 2) : 0;

  return (
    <>
      <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${resultMeta.border} ring-white/5`}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#262421] text-[#81b64c] border border-[#81b64c]/30">
              Lichess
            </span>
            <span className="text-[10px] font-bold text-slate-400 uppercase">Maç</span>
          </div>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${resultMeta.badge}`}>
            <StatusIcon className="w-3 h-3" />
            {resultMeta.label}
          </span>
        </div>

        <div className="p-3 bg-black/25">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-slate-500 text-xs">
              <Loader2 className="w-4 h-4 animate-spin" />
              Maç yükleniyor…
            </div>
          ) : game ? (
            <>
              <button
                type="button"
                onClick={() => setViewerOpen(true)}
                className="block w-full max-w-[240px] mx-auto text-left rounded-lg overflow-hidden border border-white/10 shadow-inner hover:border-[#81b64c]/40 transition-colors"
                title="Hamleleri göster"
              >
                <ChessBoardFrame boardOrientation={orientation} hideCoordinates className="w-full" boardClassName="relative">
                  <div className="absolute inset-0 w-full h-full">
                    <Chessboard
                      options={{
                        id: `platform-lichess-${game.id}`,
                        position: fen,
                        allowDragging: false,
                        boardOrientation: orientation,
                        darkSquareStyle: { backgroundColor: '#779952' },
                        lightSquareStyle: { backgroundColor: '#edeed1' },
                        ...CHESSBOARD_ANIMATION,
                        ...CHESSBOARD_NO_NOTATION,
                      }}
                    />
                  </div>
                </ChessBoardFrame>
              </button>
              <p className="mt-2 text-center text-xs font-semibold text-slate-400 px-1">
                {lichessGameLabel(game, username)}
              </p>
            </>
          ) : (
            <p className="text-center text-xs text-amber-400/90 py-8">{pgnError ?? 'Maç yok'}</p>
          )}
        </div>

        <div className="px-4 py-3 border-t border-white/[0.06] space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Kullanıcı</span>
              <span className="font-semibold text-slate-200">@{username}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Maç Rating</span>
              <span className="font-semibold text-slate-200">{lichessPlayerRating(game, username) ?? '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Hamle</span>
              <span className="font-semibold text-slate-200">
                {fullMoves > 0 ? fullMoves : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Süre</span>
              <span className="inline-flex items-center gap-1 font-semibold text-slate-200 tabular-nums">
                <Clock className="w-3 h-3 text-slate-500" />
                {formatLichessGameDuration(game)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Tarih</span>
              <span className="font-semibold text-slate-300">{formatLichessGameTime(game.createdAt)}</span>
            </div>
            {game.opening?.name ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">Açılış</span>
                <span className="font-semibold text-slate-300 text-right truncate max-w-[60%]">{game.opening.name}</span>
              </div>
            ) : null}

            <div className="pt-2 border-t border-white/[0.06]">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Oynanan Hamleler
              </p>
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Hamleler yükleniyor…
                </div>
              ) : pgnError ? (
                <p className="text-xs text-amber-400/90">{pgnError}</p>
              ) : moves.length > 0 ? (
                <p className="font-mono text-[11px] text-slate-300 break-all leading-relaxed">
                  {moves.join(' · ')}
                </p>
              ) : (
                <p className="text-xs text-slate-500">Hamle kaydı yok</p>
              )}
            </div>

            <a
              href={`https://lichess.org/${game.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#81b64c] hover:text-[#a5d46f] mt-1"
              onClick={(e) => e.stopPropagation()}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Lichess&apos;te aç
            </a>
            <button
              type="button"
              onClick={() => setViewerOpen(true)}
              className="block w-full mt-2 text-[11px] font-bold text-indigo-400 hover:text-indigo-300 text-left"
            >
            Hamleleri göster →
          </button>
        </div>
      </div>

      <LichessGameViewerModal
        game={viewerOpen ? game : null}
        onClose={() => setViewerOpen(false)}
      />
    </>
  );
};

type LichessMatchCardProps = {
  username: string;
  viewDate: string;
  gameTarget: number;
  gameGoalMet: boolean;
  /** Aktivite özetinden bilinen maç sayısı — liste API boş dönerse yedek kart */
  summaryGameCount?: number;
  onGamesTimeSeconds?: (seconds: number) => void;
};

const LichessMatchSummaryCard: React.FC<{
  username: string;
  gameCount: number;
  gameTarget: number;
  gameGoalMet: boolean;
}> = ({ username, gameCount, gameTarget, gameGoalMet }) => (
  <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${gameGoalMet ? 'border-sky-500/35 ring-sky-500/10' : 'border-slate-600/40 ring-slate-500/10'}`}>
    <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
      <div className="flex items-center gap-2">
        <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#262421] text-[#81b64c] border border-[#81b64c]/30">
          Lichess
        </span>
        <span className="text-[10px] font-bold text-slate-400 uppercase">Günlük özet</span>
      </div>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${gameGoalMet ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border-amber-500/30'}`}>
        {gameGoalMet ? <CheckCircle2 className="w-3 h-3" /> : <Swords className="w-3 h-3" />}
        {gameGoalMet ? 'Tamam' : 'Kayıtlı'}
      </span>
    </div>
    <div className="px-4 py-5 space-y-2 text-sm">
      <p className="text-xs text-slate-400">
        @{username} — Lichess aktivite API&apos;si bugün <span className="text-white font-bold">{gameCount}</span> maç kaydetti.
        Tek tek maç listesi şu an alınamadı (limit veya gecikme).
      </p>
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-500">Toplam maç</span>
        <span className="font-bold text-white tabular-nums">
          {gameCount}/{gameTarget || gameCount}
        </span>
      </div>
      <a
        href={`https://lichess.org/@/${encodeURIComponent(username)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#81b64c] hover:text-[#a5d46f] mt-1"
      >
        <ExternalLink className="w-3.5 h-3.5" />
        Lichess profilinde aç
      </a>
    </div>
  </div>
);

const LichessMatchGoalCards: React.FC<LichessMatchCardProps> = ({
  username,
  viewDate,
  gameTarget,
  gameGoalMet,
  summaryGameCount = 0,
  onGamesTimeSeconds,
}) => {
  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<LichessGame[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setGames([]);
    onGamesTimeSeconds?.(0);

    fetchLichessGamesForDay(username, viewDate)
      .then((fetched) => {
        if (cancelled) return;
        // O günün tüm maçları (hedefle sınırlama yok).
        const picks = [...fetched].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
        if (picks.length === 0) {
          if (summaryGameCount > 0) {
            setGames([]);
            setLoadError(null);
            return;
          }
          setLoadError('Bugünkü maç bulunamadı');
          return;
        }
        setGames(picks);
        const sec = picks.reduce((sum, g) => sum + lichessGameDurationSeconds(g), 0);
        onGamesTimeSeconds?.(sec);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Lichess maçları alınamadı');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      onGamesTimeSeconds?.(0);
    };
  }, [username, viewDate, gameTarget, summaryGameCount, onGamesTimeSeconds]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-600/40 bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ring-white/5">
        <div className="flex items-center justify-center gap-2 py-16 text-slate-500 text-xs">
          <Loader2 className="w-4 h-4 animate-spin" />
          Lichess maçları yükleniyor…
        </div>
      </div>
    );
  }

  if (games.length === 0) {
    if (summaryGameCount > 0) {
      return (
        <LichessMatchSummaryCard
          username={username}
          gameCount={summaryGameCount}
          gameTarget={gameTarget}
          gameGoalMet={gameGoalMet}
        />
      );
    }
    return (
      <div className="rounded-xl border border-slate-600/40 bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ring-white/5">
        <p className="text-center text-xs text-amber-400/90 py-8">{loadError ?? 'Maç yok'}</p>
      </div>
    );
  }

  return (
    <>
      {games.map((game) => (
        <LichessSingleMatchCard
          key={game.id}
          game={game}
          username={username}
          gameGoalMet={gameGoalMet}
        />
      ))}
    </>
  );
};

type Props = {
  student: Student;
  viewDate: string;
  platformStats?: PlatformDayStats;
  dailyPuzzleTarget?: number;
  dailyGameTarget?: number;
  onGoalActivityChange?: (data: {
    puzzleCorrect: number;
    puzzleWrong: number;
    games: number;
    activityTimeSeconds: number;
  }) => void;
};

export const PlatformDailyPuzzlesSection: React.FC<Props> = ({
  student,
  viewDate,
  platformStats,
  dailyPuzzleTarget = 0,
  dailyGameTarget = 0,
  onGoalActivityChange,
}) => {
  const [loading, setLoading] = useState(false);
  const [lichessLoading, setLichessLoading] = useState(false);
  const [chessComRows, setChessComRows] = useState<PlatformChessComPuzzleRow[]>([]);
  const [lichessRows, setLichessRows] = useState<PlatformLichessPuzzleRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lichessLoadError, setLichessLoadError] = useState<string | null>(null);
  const [viewerAttempt, setViewerAttempt] = useState<ChessComPuzzleAttempt | null>(null);
  const [platformFilter, setPlatformFilter] = useState<'all' | 'chesscom' | 'lichess' | 'chessduello'>('all');
  const [chessComGamesTimeSec, setChessComGamesTimeSec] = useState(0);
  const [lichessGamesTimeSec, setLichessGamesTimeSec] = useState(0);

  const handleChessComGamesTime = useCallback((sec: number) => {
    setChessComGamesTimeSec(Math.max(0, sec));
  }, []);
  const handleLichessGamesTime = useCallback((sec: number) => {
    setLichessGamesTimeSec(Math.max(0, sec));
  }, []);

  const lichessUsername = student.lichessUsername?.trim() || '';
  const chessComUsername = student.chessComUsername?.trim().toLowerCase() || '';

  // Birikimli aktivite önbelleği (bulmacalar): sıfırdan çekmek yerine yenileri ekler.
  const activityRef = useRef<PlatformDayActivityRecords>(emptyActivityRecords());
  const cachePromiseRef = useRef<Promise<void> | null>(null);
  const forcedRefreshRef = useRef(false);

  // Öğrenci/gün değişince önbelleği yükle ve UI'yı anında kayıtlı verilerle doldur.
  useEffect(() => {
    forcedRefreshRef.current = false;
    activityRef.current = emptyActivityRecords();
    setChessComRows([]);
    setLichessRows([]);
    setChessComGamesTimeSec(0);
    setLichessGamesTimeSec(0);
    const p = (async () => {
      const raw = student.id
        ? await loadPlatformDayActivity(student.id, viewDate)
        : emptyActivityRecords();
      // Yalnızca GÖRÜNTÜLENEN güne ait kayıtları tut (eski önbellek başka gün sızdırmışsa arındır).
      const cached: PlatformDayActivityRecords = {
        chessComPuzzles: raw.chessComPuzzles.filter((a) => puzzleAttemptMatchesDay(a.date, viewDate)),
        lichessPuzzles: raw.lichessPuzzles.filter((a) => timestampMatchesDay(a.date, viewDate)),
      };
      activityRef.current = cached;
      if (cached.chessComPuzzles.length > 0) {
        setChessComRows(buildChessComRows(cached.chessComPuzzles));
      }
      if (cached.lichessPuzzles.length > 0) {
        setLichessRows(cached.lichessPuzzles.map((attempt) => ({ source: 'lichess' as const, attempt })));
      }
    })();
    cachePromiseRef.current = p;
  }, [student.id, viewDate]);

  const persistActivity = useCallback(() => {
    if (student.id) void savePlatformDayActivity(student.id, viewDate, activityRef.current);
  }, [student.id, viewDate]);

  const load = useCallback(async (force = false) => {
    if (!chessComUsername) {
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      await cachePromiseRef.current;
      const rows = await fetchChessComPuzzlesForDay(chessComUsername, viewDate, { force });
      const merged = mergeById(
        activityRef.current.chessComPuzzles,
        rows.map((r) => r.attempt),
        (a) => a.id,
      ).filter((a) => puzzleAttemptMatchesDay(a.date, viewDate));
      activityRef.current = { ...activityRef.current, chessComPuzzles: merged };
      setChessComRows(buildChessComRows(merged));
      persistActivity();
    } catch {
      // Hata durumunda kayıtlı (önbellekten gelen) satırları koru, temizleme.
      setLoadError('Chess.com bulmacaları yüklenemedi');
    } finally {
      setLoading(false);
    }
  }, [chessComUsername, viewDate, persistActivity]);

  useEffect(() => {
    void load();
  }, [load]);

  const lichessPuzzles = platformStats?.lichessPuzzles ?? 0;
  const lichessPassed = platformStats?.lichessPuzzlePassed ?? 0;
  const lichessFailed = platformStats?.lichessPuzzleFailed ?? 0;
  const lichessGames = platformStats?.lichessGames ?? 0;
  const chessComGames = platformStats?.chessComGames ?? 0;
  const chessComPuzzles = platformStats?.chessComPuzzles ?? 0;
  const totalGames = platformStats?.games ?? 0;
  const totalPuzzlesSolved = platformStats?.puzzleSolved ?? 0;

  // İstatistik Chess.com'da bulmaca sayarken detay listesi (eski önbellek) daha az
  // kart döndürdüyse bir kez zorla yenile — "20 doğru ama 5 kart" durumunu onarır.
  useEffect(() => {
    if (loading || !chessComUsername || forcedRefreshRef.current) return;
    if (chessComPuzzles > 0 && chessComRows.length < chessComPuzzles) {
      forcedRefreshRef.current = true;
      void load(true);
    }
  }, [loading, chessComUsername, chessComPuzzles, chessComRows.length, load]);

  const effectivePuzzleTarget = Math.max(
    dailyPuzzleTarget,
    lichessPassed + lichessFailed,
    chessComPuzzles,
    totalPuzzlesSolved,
  );
  const effectiveGameTarget = Math.max(dailyGameTarget, totalGames, lichessGames, chessComGames);

  // Günün TÜM Chess.com bulmacaları (hedefle sınırlanmaz).
  const goalPuzzleRows = chessComRows;

  const loadLichess = useCallback(async () => {
    if (!isStudentLichessOAuthConnected(student)) {
      // OAuth yoksa taze çekemeyiz; kayıtlı (önbellek) satırları koru.
      setLichessLoadError(null);
      return;
    }
    setLichessLoading(true);
    setLichessLoadError(null);
    try {
      await cachePromiseRef.current;
      // Hedef sınırı yok: günün tamamını çek (varsayılan üst sınır).
      const rows = await fetchLichessPuzzlesForDay(student.id, viewDate, undefined, student);
      const merged = mergeById(
        activityRef.current.lichessPuzzles,
        rows.map((r) => r.attempt),
        (a) => a.id,
      ).filter((a) => timestampMatchesDay(a.date, viewDate));
      activityRef.current = { ...activityRef.current, lichessPuzzles: merged };
      setLichessRows(merged.map((attempt) => ({ source: 'lichess' as const, attempt })));
      persistActivity();
    } catch {
      setLichessLoadError('Lichess bulmacaları yüklenemedi');
    } finally {
      setLichessLoading(false);
    }
  }, [student, viewDate, persistActivity]);

  useEffect(() => {
    void loadLichess();
  }, [loadLichess]);

  const showChessCom = platformFilter === 'all' || platformFilter === 'chesscom';
  const showLichess = platformFilter === 'all' || platformFilter === 'lichess';
  const showChessDuello = platformFilter === 'all' || platformFilter === 'chessduello';
  const duelloPuzzles = platformStats?.chessDuelloPuzzles ?? 0;
  const duelloPassed = platformStats?.chessDuelloPuzzlePassed ?? 0;
  const duelloFailed = platformStats?.chessDuelloPuzzleFailed ?? 0;
  const hasDuello = Boolean(student.chessDuelloMemberId?.trim()) || duelloPuzzles > 0;
  const platformTabs = ([
    { key: 'all', label: 'Tümü', show: true },
    { key: 'chesscom', label: 'Chess.com', show: Boolean(chessComUsername) },
    { key: 'lichess', label: 'Lichess', show: Boolean(lichessUsername) },
    { key: 'chessduello', label: 'ChessDuello', show: hasDuello },
  ] as const).filter((t) => t.show);
  const canFilterPlatforms = platformTabs.length > 2;

  // Lichess bulmaca detayları yalnızca OAuth ile gelir; OAuth yoksa en azından
  // günlük sayıları (doğru/yanlış) özet kartında göster — Chess.com kartları olsa bile gizleme.
  const showLichessPuzzleSummary = showLichess && Boolean(lichessUsername) && lichessPuzzles > 0 && lichessRows.length === 0;
  const gameGoalMet = effectiveGameTarget > 0 && totalGames >= effectiveGameTarget;
  const hasPlatformActivity = totalGames > 0 || totalPuzzlesSolved > 0;
  const hasContent = hasPlatformActivity
    || showLichessPuzzleSummary
    || goalPuzzleRows.length > 0
    || lichessRows.length > 0
    || effectiveGameTarget > 0
    || effectivePuzzleTarget > 0
    || loading
    || lichessLoading;

  useEffect(() => {
    if (!onGoalActivityChange) return;
    const ccCorrect = goalPuzzleRows.filter((r) => r.attempt.passed).length;
    const ccWrong = goalPuzzleRows.filter((r) => !r.attempt.passed).length;
    const lichessCorrect = lichessRows.filter((r) => r.attempt.win).length;
    const lichessWrong = lichessRows.filter((r) => !r.attempt.win).length;

    // Kartlarda görünen sürelerin toplamı — önbellekteki şişik/eksik time_seconds yerine.
    const listedPuzzleSec = goalPuzzleRows.reduce(
      (sum, r) => sum + Math.max(0, r.attempt.myTimeSec ?? 0),
      0,
    );
    const listedCount = goalPuzzleRows.length;
    const totalPuzzleCount = Math.max(chessComPuzzles, listedCount);
    // Listede süre yoksa veya daha az bulmaca varsa kalanlar için ~45 sn tahmin.
    const avgListed = listedCount > 0
      ? listedPuzzleSec / listedCount
      : 45;
    const chessComPuzzleSec = listedCount >= totalPuzzleCount && listedPuzzleSec > 0
      ? listedPuzzleSec
      : Math.round(Math.max(listedPuzzleSec, totalPuzzleCount * Math.max(avgListed, 20)));
    const lichessPuzzleSec = Math.max(lichessPuzzles, lichessRows.length) * 45;
    const activityTimeSeconds = Math.round(
      chessComGamesTimeSec + lichessGamesTimeSec + chessComPuzzleSec + lichessPuzzleSec,
    );

    onGoalActivityChange({
      puzzleCorrect: ccCorrect + lichessCorrect,
      puzzleWrong: ccWrong + lichessWrong,
      games: totalGames,
      activityTimeSeconds,
    });
  }, [
    goalPuzzleRows,
    lichessRows,
    totalGames,
    chessComPuzzles,
    lichessPuzzles,
    chessComGamesTimeSec,
    lichessGamesTimeSec,
    onGoalActivityChange,
  ]);

  if (!lichessUsername && !chessComUsername && !hasDuello) {
    return (
      <p className="text-center text-slate-500 py-8 text-sm">
        Öğrencinin Lichess, Chess.com veya ChessDuello kullanıcı adı tanımlı değil.
      </p>
    );
  }

  if (!hasContent && !loadError) {
    return (
      <p className="text-center text-slate-500 py-8 text-sm">
        {formatDayLabel(viewDate)} için platform aktivitesi bulunamadı.
        {chessComUsername || lichessUsername ? ' Platform Çek ile yeniden deneyin.' : ''}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-white">Platform Aktiviteleri</h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {formatDayLabel(viewDate)}
            {(effectivePuzzleTarget > 0 || effectiveGameTarget > 0) && (
              <>
                {' · '}
                Ödev hedefi:
                {effectivePuzzleTarget > 0 ? ` ${effectivePuzzleTarget} bulmaca` : ''}
                {effectivePuzzleTarget > 0 && effectiveGameTarget > 0 ? ' ·' : ''}
                {effectiveGameTarget > 0 ? ` ${effectiveGameTarget} maç` : ''}
              </>
            )}
          </p>
          <p className="text-[10px] text-slate-600 mt-1">
            O gün yapılan tüm bulmaca ve maçlar gösterilir; her açılışta yalnızca yeni kayıtlar eklenir.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {lichessUsername ? (
            <a
              href={`https://lichess.org/@/${encodeURIComponent(lichessUsername)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-[#81b64c]/40 bg-[#81b64c]/10 px-2.5 py-1 text-[11px] font-bold text-[#81b64c] hover:bg-[#81b64c]/20 transition-colors"
              title={`Lichess profili: ${lichessUsername}`}
            >
              <ExternalLink className="w-3 h-3" />
              Lichess
            </a>
          ) : null}
          {chessComUsername ? (
            <a
              href={`https://www.chess.com/member/${encodeURIComponent(chessComUsername)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-400 hover:bg-emerald-500/20 transition-colors"
              title={`Chess.com profili: ${chessComUsername}`}
            >
              <ExternalLink className="w-3 h-3" />
              Chess.com
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => { void load(true); void loadLichess(); }}
            disabled={loading || lichessLoading}
            className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 disabled:opacity-50"
          >
            Yenile
          </button>
        </div>
      </div>

      {canFilterPlatforms ? (
        <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141b28] p-1">
          {platformTabs.map((tab) => {
            const active = platformFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setPlatformFilter(tab.key)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                  active
                    ? tab.key === 'lichess'
                      ? 'bg-[#81b64c] text-[#1a2010]'
                      : tab.key === 'chesscom'
                        ? 'bg-[#3d6e4e] text-white'
                        : tab.key === 'chessduello'
                          ? 'bg-violet-600 text-white'
                        : 'bg-indigo-500 text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {showChessDuello && hasDuello && (duelloPuzzles > 0 || platformFilter === 'chessduello') ? (
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">ChessDuello</p>
            <p className="text-xs text-slate-300 mt-0.5">
              {duelloPuzzles > 0
                ? `Bu gün ${duelloPuzzles} bulmaca: ${duelloPassed} doğru, ${duelloFailed} yanlış`
                : 'Bu gün ChessDuello bulmacası görünmüyor (veri son 30 günü kapsar).'}
            </p>
          </div>
          {duelloPuzzles > 0 ? (
            <p className="text-2xl font-black tabular-nums text-violet-200">%{Math.round((duelloPassed / duelloPuzzles) * 100)}</p>
          ) : null}
        </div>
      ) : null}

      {showLichessPuzzleSummary ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#1a2332]/80 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-block px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-[#262421] text-[#81b64c] border border-[#81b64c]/30">
                Lichess
              </span>
              <p className="mt-2 text-sm font-semibold text-white">@{lichessUsername}</p>
              <p className="text-xs text-slate-400 mt-1">
                {lichessRows.length > 0
                  ? 'OAuth ile bağlı hesaptan bulmaca geçmişi listeleniyor.'
                  : 'OAuth bağlantısı yok — yalnızca günlük özet görünür. Öğrenci panelinden Lichess hesabını bağlatın.'}
              </p>
            </div>
            <div className="text-right text-xs space-y-1">
              <p className="text-slate-500">
                Bulmaca: <span className="text-white font-bold">{lichessPuzzles}</span>
              </p>
              <p className="text-emerald-400">
                Doğru: <span className="font-bold">{lichessPassed}</span>
              </p>
              <p className="text-rose-400">
                Yanlış: <span className="font-bold">{lichessFailed}</span>
              </p>
            </div>
          </div>
          <a
            href={`https://lichess.org/@/${encodeURIComponent(lichessUsername)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#81b64c] hover:text-[#a5d46f] mt-3"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Lichess profilinde aç
          </a>
        </div>
      ) : null}

      {loading && goalPuzzleRows.length === 0 && lichessRows.length === 0 && !hasPlatformActivity ? (
        <div className="flex items-center justify-center gap-2 py-10 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          Platform bulmacaları yükleniyor…
        </div>
      ) : null}

      {(loadError || lichessLoadError) ? (
        <p className="text-sm text-rose-400/90 text-center">{loadError || lichessLoadError}</p>
      ) : null}

      {showLichess && lichessUsername && platformStats?.lichessError ? (
        <p className="text-center text-xs text-amber-400/90">
          Lichess verisine şu an ulaşılamıyor (limit/gecikme). Birazdan “Yenile” ile tekrar deneyin.
        </p>
      ) : null}

      {showChessCom && chessComUsername && chessComPuzzles > goalPuzzleRows.length && goalPuzzleRows.length > 0 ? (
        <p className="mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
          Bu gün {chessComPuzzles} Chess.com bulmacası çözülmüş, ancak Chess.com herkese
          açık olarak yalnızca en son ~25 bulmacanın tahtasını verir. Bu yüzden{' '}
          {goalPuzzleRows.length} tanesinin tahtası gösteriliyor; sayaç (doğru/yanlış)
          günün tamamını yansıtır. Detay gün içinde açıldıkça yeni bulmacalar birikir.
        </p>
      ) : null}

      {goalPuzzleRows.length > 0 || lichessRows.length > 0 || lichessGames > 0 || chessComGames > 0 || effectiveGameTarget > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {showLichess && lichessUsername && lichessGames > 0 ? (
            <LichessMatchGoalCards
              username={lichessUsername}
              viewDate={viewDate}
              gameTarget={Math.max(effectiveGameTarget, lichessGames)}
              gameGoalMet={gameGoalMet}
              summaryGameCount={lichessGames}
              onGamesTimeSeconds={handleLichessGamesTime}
            />
          ) : null}
          {showChessCom && chessComUsername && chessComGames > 0 ? (
            <ChessComMatchGoalCards
              username={chessComUsername}
              viewDate={viewDate}
              gameTarget={Math.max(effectiveGameTarget, chessComGames)}
              summaryGameCount={chessComGames}
              onGamesTimeSeconds={handleChessComGamesTime}
            />
          ) : null}
          {showLichess && lichessUsername && lichessGames === 0 && chessComGames === 0 && effectiveGameTarget > 0 ? (
            <div className={`rounded-xl border bg-[#1a2332]/90 overflow-hidden shadow-lg ring-1 ${gameGoalMet ? 'border-sky-500/35 ring-sky-500/10' : 'border-slate-600/40 ring-slate-500/10'}`}>
              <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-white/[0.02]">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-sky-600/30 text-sky-200">
                    Maç
                  </span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Günlük hedef</span>
                </div>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${gameGoalMet ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border-amber-500/30'}`}>
                  {gameGoalMet ? <CheckCircle2 className="w-3 h-3" /> : <Swords className="w-3 h-3" />}
                  {gameGoalMet ? 'Tamam' : 'Bekliyor'}
                </span>
              </div>
              <div className="px-4 py-5 space-y-2 text-sm">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Toplam maç</span>
                  <span className="font-bold text-white tabular-nums">{totalGames}/{effectiveGameTarget || totalGames}</span>
                </div>
                {chessComUsername ? (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Chess.com</span>
                    <span className="font-semibold text-slate-300">{platformStats?.chessComGames ?? 0}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          {showChessCom && goalPuzzleRows.map((row) => (
            <ChessComPuzzleCard
              key={`${row.tab}-${row.attempt.id}`}
              row={row}
              username={chessComUsername}
              onOpenViewer={setViewerAttempt}
            />
          ))}
          {showLichess && lichessRows.map((row) => (
            <LichessPuzzleCard
              key={row.attempt.id}
              row={row}
              username={lichessUsername}
            />
          ))}
        </div>
      ) : null}

      {platformFilter === 'chesscom' && chessComGames === 0 && goalPuzzleRows.length === 0 && !loading ? (
        <p className="text-center text-xs text-slate-500 py-6">
          Chess.com için bu gün kayıt bulunamadı.
        </p>
      ) : null}
      {platformFilter === 'lichess' && lichessGames === 0 && lichessRows.length === 0 && !showLichessPuzzleSummary && !lichessLoading ? (
        <p className="text-center text-xs text-slate-500 py-6">
          Lichess için bu gün kayıt bulunamadı.
        </p>
      ) : null}

      <ChessComPuzzleViewerModal
        attempt={viewerAttempt}
        onClose={() => setViewerAttempt(null)}
      />

      {showChessCom && chessComUsername && !loading && goalPuzzleRows.length === 0 && effectivePuzzleTarget > 0 && !loadError && chessComPuzzles === 0 ? (
        <p className="text-center text-xs text-slate-500">
          Chess.com&apos;da bu gün için kayıtlı bulmaca yok.
        </p>
      ) : null}
    </div>
  );
};
