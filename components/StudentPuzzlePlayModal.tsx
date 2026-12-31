import { PIECE_NAME_TR } from '../lib/studyUtils';
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Chessboard } from 'react-chessboard';
import { useClickToMove } from '../hooks/useClickToMove';
import { promo, usePromotionPicker } from '../lib/promotion';
import { CHESSBOARD_ANIMATION, CHESSBOARD_NO_NOTATION, chessboardDomId } from '../lib/chessBoardUi';
import { ChessBoardFrame } from './chess/ChessBoardFrame';
import { isBoardFlipShortcutKey, keyboardTargetAllowsBoardShortcut } from '../lib/boardFlipShortcut';
import { Chess, type Square } from 'chess.js';
import { X, CheckCircle2, Lightbulb, ListChecks, ChevronRight } from 'lucide-react';
import type { Puzzle } from '../types';
import { fetchPuzzleById } from '../services/lichessService';
import {
  applyPuzzleMove,
  applySolutionMoveOnGame,
  displayPuzzleMoveLabel,
  dropMatchesSolutionMove,
  formatMoveLabel,
  initCoachStyleSession,
  isStudentMoveAtIndex,
  isMoveLegalForSideToMove,
  materializeLichessPuzzleRecord,
  nextStudentSolutionIndex,
  fenBeforeSolutionMove,
  puzzleBoardOrientationForStudent,
  puzzleMoveHighlightStyles,
} from '../lib/puzzlePlayUtils';
import { StudyGamebookGuide } from './study/StudyGamebookGuide';

export interface HomeworkAttemptRecord {
  studentId: string;
  homeworkId: string;
  puzzleId: string;
  puzzleTitle: string;
  correct: boolean;
  movesPlayed: string[];
  solutionMoves: string[];
  finalFen?: string;
  thinkSeconds?: number;
  hintUsed?: boolean;
}

interface StudentPuzzlePlayModalProps {
  puzzle: Puzzle;
  onClose: () => void;
  homeworkId?: string;
  studentId?: string;
  onAttemptRecord?: (record: HomeworkAttemptRecord) => void;
  nextPuzzle?: Puzzle | null;
  onPlayNext?: (puzzle: Puzzle) => void;
}

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function makeGameFromFen(fen: string): Chess {
  try {
    return new Chess(fen);
  } catch {
    return new Chess(DEFAULT_FEN);
  }
}

/** Hamle sayacı hariç pozisyon karşılaştırması. */
function fenPositionsEqual(a: string, b: string): boolean {
  const norm = (f: string) => f.trim().split(/\s+/).slice(0, 4).join(' ');
  try {
    return norm(a) === norm(b);
  } catch {
    return a === b;
  }
}

/** Bulmaca yönetimi solution modu: history.length ile çözüm indeksi, çift ply öğrenci. */
const StudentPuzzlePlayModal: React.FC<StudentPuzzlePlayModalProps> = ({
  puzzle, onClose, homeworkId, studentId, onAttemptRecord, nextPuzzle, onPlayNext,
}) => {
  const { guard: promoGuard, element: promoElement } = usePromotionPicker();
  const puzzleResetKey = useMemo(
    () => `${puzzle.id}|${puzzle.fen ?? ''}|${(puzzle.solution ?? []).join(',')}`,
    [puzzle.id, puzzle.fen, puzzle.solution],
  );
  const [playPuzzle, setPlayPuzzle] = useState(puzzle);
  const [lichessRepairing, setLichessRepairing] = useState(false);

  // Yalnızca içerik (id/FEN/çözüm) değişince: üst bileşen her render'da yeni nesne verse de
  // oturum sıfırlanmaz (aksi halde Başlat'tan sonra tahta "gidip gelir").
  useEffect(() => {
    setPlayPuzzle(puzzle);
  }, [puzzleResetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const materializedPuzzle = useMemo(
    () => materializeLichessPuzzleRecord(playPuzzle),
    [puzzleResetKey, playPuzzle],
  );

  const session = useMemo(
    () => initCoachStyleSession(materializedPuzzle),
    [materializedPuzzle],
  );
  const { playFen, solutionMoves, studentColor, setupMoveSan, rawFen } = session;
  const hasSetupMove = !!setupMoveSan && !fenPositionsEqual(rawFen, playFen);
  const fullSolution = solutionMoves.length > 0
    ? solutionMoves
    : (Array.isArray(playPuzzle.solution) ? playPuzzle.solution.filter(Boolean) : []);

  const lichessRepairAttemptedRef = useRef(false);

  useEffect(() => {
    lichessRepairAttemptedRef.current = false;
  }, [puzzleResetKey]);

  // Bozuk kayıt: çözüm tahtayla uyuşmuyorsa Lichess API'den taze veri çek
  useEffect(() => {
    if (lichessRepairAttemptedRef.current) return;
    const lichessId = playPuzzle.lichessId?.trim() || playPuzzle.id?.trim();
    if (!lichessId || playPuzzle.source === 'custom') return;

    const firstIdx = nextStudentSolutionIndex(playFen, solutionMoves, 0, studentColor);
    const firstOk = firstIdx != null && isMoveLegalForSideToMove(
      fenBeforeSolutionMove(playFen, solutionMoves, firstIdx),
      solutionMoves[firstIdx]!,
    );
    if (solutionMoves.length > 0 && firstOk) return;

    lichessRepairAttemptedRef.current = true;
    let cancelled = false;
    setLichessRepairing(true);
    fetchPuzzleById(lichessId)
      .then((fresh) => {
        if (cancelled || !fresh) return;
        setPlayPuzzle((prev) => materializeLichessPuzzleRecord({
          ...prev,
          fen: fresh.fen,
          solution: fresh.solution,
          hint: fresh.hint,
          lichessSetupMove: fresh.lichessSetupMove ?? prev.lichessSetupMove,
          lichessId: fresh.lichessId ?? prev.lichessId,
          source: 'lichess',
        }));
      })
      .finally(() => {
        if (!cancelled) setLichessRepairing(false);
      });
    return () => { cancelled = true; };
  }, [playPuzzle.id, playPuzzle.lichessId, playPuzzle.source, playFen, solutionMoves, studentColor]);

  const movesPlayedRef = useRef<string[]>([]);
  const reportedRef = useRef(false);
  const puzzleStartRef = useRef<number>(0);
  const sessionHintUsedRef = useRef(false);
  const playFenRef = useRef(playFen);
  /** Çözüm hattındaki ply — FEN'den kurulan game'de history boş kalır, indeks ayrı tutulur. */
  const [solutionPly, setSolutionPly] = useState(0);

  const [movesPlayed, setMovesPlayed] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [game, setGame] = useState(() => makeGameFromFen(hasSetupMove ? rawFen : playFen));
  const [status, setStatus] = useState<'playing' | 'wrong' | 'solved'>('playing');
  const [hintRevealed, setHintRevealed] = useState(false);
  const [solutionRevealed, setSolutionRevealed] = useState(false);
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [autoPlayError, setAutoPlayError] = useState<string | null>(null);
  const [puzzleModalBoardOrientation, setPuzzleModalBoardOrientation] = useState<'white' | 'black'>(() =>
    puzzleBoardOrientationForStudent(studentColor),
  );
  const [lastMoveStyles, setLastMoveStyles] = useState<Record<string, React.CSSProperties>>({});
  /** Rakibin son (kurulum) hamlesini vurgular — öğrenci pozisyonun nasıl oluştuğunu görür. */
  const refreshSetupHighlight = useCallback(() => {
    if (setupMoveSan && rawFen !== playFen) {
      setLastMoveStyles(puzzleMoveHighlightStyles(rawFen, setupMoveSan));
      return;
    }
    // Kurulum tahtada zaten oynanmış: kareler UCI'den (ör. f6g8) okunur.
    const setupUci = materializedPuzzle.lichessSetupMove?.trim();
    if (setupUci) {
      setLastMoveStyles(puzzleMoveHighlightStyles(null, setupUci));
      return;
    }
    setLastMoveStyles({});
  }, [setupMoveSan, rawFen, playFen, materializedPuzzle.lichessSetupMove]);

  const markHintUsed = useCallback(() => {
    sessionHintUsedRef.current = true;
  }, []);

  const resetPlay = useCallback((opts?: { keepHint?: boolean }) => {
    playFenRef.current = playFen;
    movesPlayedRef.current = [];
    const keepHint = opts?.keepHint ?? sessionHintUsedRef.current;
    if (!keepHint) {
      reportedRef.current = false;
      sessionHintUsedRef.current = false;
      setHintRevealed(false);
      setSolutionRevealed(false);
    } else {
      sessionHintUsedRef.current = true;
    }
    puzzleStartRef.current = Date.now();
    setMovesPlayed([]);
    setSubmitted(false);
    setAutoPlaying(false);
    setStatus('playing');
    setAutoPlayError(null);
    setPuzzleModalBoardOrientation(puzzleBoardOrientationForStudent(studentColor));
    setSolutionPly(0);
    // Kurulum hamlesi henüz uygulanmamışsa kurulum öncesinden başla; efekt onu kendisi oynar.
    setGame(makeGameFromFen(hasSetupMove ? rawFen : playFen));
    if (hasSetupMove) {
      setLastMoveStyles({});
    } else {
      refreshSetupHighlight();
    }
  }, [playFen, rawFen, studentColor, refreshSetupHighlight, hasSetupMove]);

  // Yeni bulmaca → oturumu sıfırla
  useEffect(() => {
    sessionHintUsedRef.current = false;
    reportedRef.current = false;
    resetPlay();
  }, [playPuzzle.id]); // eslint-disable-line react-hooks/exhaustive-deps -- playFen değişiminde ipucu korunur

  // Lichess onarımı / FEN güncellemesi → tahtayı sıfırla, ipucu kullanımını koru
  useEffect(() => {
    resetPlay({ keepHint: sessionHintUsedRef.current });
  }, [playFen, studentColor, resetPlay]);

  const currentPly = solutionPly;

  const reportAttempt = useCallback(
    (correct: boolean, finalFen?: string) => {
      if (reportedRef.current || !homeworkId || !studentId || !onAttemptRecord) return;
      reportedRef.current = true;
      onAttemptRecord({
        studentId,
        homeworkId,
        puzzleId: playPuzzle.id,
        puzzleTitle: playPuzzle.title,
        correct,
        movesPlayed: [...movesPlayedRef.current],
        solutionMoves: [...fullSolution],
        finalFen: finalFen || undefined,
        thinkSeconds: puzzleStartRef.current > 0
          ? Math.max(1, Math.round((Date.now() - puzzleStartRef.current) / 1000))
          : undefined,
        hintUsed: sessionHintUsedRef.current,
      });
      setSubmitted(true);
    },
    [homeworkId, studentId, onAttemptRecord, playPuzzle.id, playPuzzle.title, fullSolution]
  );

  /** Yanlış cevaptan sonra ipucu tıklanabilsin diye denemeyi kapatınca / tekrar dene / sonraki soruda kaydet. */
  const flushAttemptIfNeeded = useCallback(
    (correct: boolean, finalFen?: string) => {
      if (reportedRef.current || !homeworkId || !studentId || !onAttemptRecord) return;
      const hasActivity =
        movesPlayedRef.current.length > 0
        || status === 'wrong'
        || sessionHintUsedRef.current;
      if (!correct && !hasActivity) return;
      reportAttempt(correct, finalFen);
    },
    [homeworkId, studentId, onAttemptRecord, reportAttempt, status],
  );

  const revealHint = useCallback(() => {
    markHintUsed();
    setHintRevealed(true);
  }, [markHintUsed]);

  const revealSolution = useCallback(() => {
    markHintUsed();
    setSolutionRevealed(true);
  }, [markHintUsed]);

  // Kurulum + rakip hamleleri: Başlat sonrası sırayla oyna.
  useEffect(() => {
    if (status !== 'playing') return;

    const fen = game.fen();
    const setupDone = !hasSetupMove || !fenPositionsEqual(fen, rawFen);

    // Kurulum hamlesi (rawFen → playFen)
    if (hasSetupMove && !setupDone && setupMoveSan) {
      setAutoPlaying(true);
      setAutoPlayError(null);
      const timer = setTimeout(() => {
        const g = makeGameFromFen(rawFen);
        const mv = applySolutionMoveOnGame(g, setupMoveSan);
        if (!mv) {
          setAutoPlaying(false);
          setAutoPlayError('Kurulum hamlesi uygulanamadı. Bulmaca verisi hatalı olabilir; sayfayı yenileyin veya antrenöre bildirin.');
          return;
        }
        setLastMoveStyles(puzzleMoveHighlightStyles(rawFen, setupMoveSan));
        setGame(makeGameFromFen(g.fen()));
        setSolutionPly(0);
        setAutoPlaying(false);
      }, 450);
      return () => clearTimeout(timer);
    }

    if (!setupDone || solutionMoves.length === 0) return;

    const ply = solutionPly;
    if (ply >= solutionMoves.length) {
      // Mat ile biten bulmacada oyun bitmiş olur — bu da çözüm sayılır (eski koşul !isGameOver
      // mat bulmacalarını hiç "çözüldü" yapmıyor, kapatınca yanlış deneme kaydediyordu).
      if (ply > 0) {
        setStatus('solved');
        reportAttempt(true, game.fen());
      }
      return;
    }
    if (game.turn() === studentColor) {
      setAutoPlaying(false);
      return;
    }
    setAutoPlaying(true);
    setAutoPlayError(null);
    const timer = setTimeout(() => {
      const fenBefore = game.fen();
      const g = makeGameFromFen(fenBefore);
      const mv = applySolutionMoveOnGame(g, solutionMoves[ply]!);
      if (!mv) {
        setAutoPlaying(false);
        setAutoPlayError('Rakip hamlesi uygulanamadı. Bulmaca verisi hatalı olabilir; sayfayı yenileyin veya antrenöre bildirin.');
        return;
      }
      setLastMoveStyles(puzzleMoveHighlightStyles(fenBefore, solutionMoves[ply]!));
      const nextPly = ply + 1;
      setSolutionPly(nextPly);
      setGame(makeGameFromFen(g.fen()));
      setAutoPlaying(false);
      if (nextPly >= solutionMoves.length || g.isGameOver()) {
        setStatus('solved');
        reportAttempt(true, g.fen());
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [hasSetupMove, rawFen, playFen, setupMoveSan, game, solutionPly, solutionMoves, status, reportAttempt, studentColor]);

  useEffect(() => {
    if (!showSuccessToast) return;
    const t = setTimeout(() => setShowSuccessToast(false), 3000);
    return () => clearTimeout(t);
  }, [showSuccessToast]);

  const handleClose = useCallback(() => {
    flushAttemptIfNeeded(status === 'solved', game.fen());
    onClose();
  }, [status, game, flushAttemptIfNeeded, onClose]);

  const tryAgain = useCallback(() => {
    reportedRef.current = false;
    resetPlay({ keepHint: true });
  }, [resetPlay]);

  const handlePlayNext = useCallback(() => {
    if (!nextPuzzle || !onPlayNext) return;
    flushAttemptIfNeeded(status === 'solved', game.fen());
    onPlayNext(nextPuzzle);
  }, [nextPuzzle, onPlayNext, status, game, flushAttemptIfNeeded]);

  const canDragStudentPiece = useCallback(
    ({ piece }: { piece?: { pieceType?: string } | string }) => {
      if (hasSetupMove && fenPositionsEqual(game.fen(), rawFen)) return false;
      if (status === 'solved' || autoPlaying) return false;
      if (game.turn() !== studentColor) return false;
      if (solutionPly >= solutionMoves.length) return false;
      const pieceType = typeof piece === 'string' ? piece : piece?.pieceType ?? '';
      const colorChar = typeof pieceType === 'string' ? pieceType.charAt(0) : '';
      if (colorChar !== 'w' && colorChar !== 'b') return false;
      return colorChar === game.turn() && colorChar === studentColor;
    },
    [hasSetupMove, rawFen, game, status, autoPlaying, studentColor, solutionPly, solutionMoves],
  );

  const onPieceDrop = useCallback(
    (sourceSquare: string, targetSquare: string) => {
      if (hasSetupMove && fenPositionsEqual(game.fen(), rawFen)) return false;
      if (status === 'solved' || autoPlaying) return false;
      if (game.isGameOver()) return false;
      if (status === 'wrong') setStatus('playing');
      setHintRevealed(false);
      setSolutionRevealed(false);

      const ply = solutionPly;
      if (game.turn() !== studentColor) return false;

      const copy = makeGameFromFen(game.fen());
      const piece = copy.get(sourceSquare as Square);
      if (!piece || piece.color !== copy.turn() || piece.color !== studentColor) return false;

      if (ply >= solutionMoves.length) {
        setStatus('wrong');
        reportAttempt(false, game.fen());
        return false;
      }

      const expectedMove = solutionMoves[ply] ?? '';
      const match = dropMatchesSolutionMove(game.fen(), sourceSquare, targetSquare, expectedMove);

      if (!match.ok) {
        const wrongCopy = makeGameFromFen(game.fen());
        let wrongMove: ReturnType<typeof wrongCopy.move> | null = null;
        try {
          wrongMove = wrongCopy.move({ from: sourceSquare, to: targetSquare, promotion: promo() });
        } catch {
          wrongMove = null;
        }
        // Son hamlede çözümden farklı ama mat eden hamle de doğrudur (Lichess kuralı).
        if (wrongMove && wrongCopy.isCheckmate() && ply === solutionMoves.length - 1) {
          movesPlayedRef.current = [...movesPlayedRef.current, wrongMove.san];
          setMovesPlayed([...movesPlayedRef.current]);
          setLastMoveStyles(puzzleMoveHighlightStyles(game.fen(), `${wrongMove.from}${wrongMove.to}`));
          setSolutionPly(solutionMoves.length);
          setGame(makeGameFromFen(wrongCopy.fen()));
          return true;
        }
        if (wrongMove) {
          movesPlayedRef.current = [...movesPlayedRef.current, wrongMove.san];
          setMovesPlayed([...movesPlayedRef.current]);
          setStatus('wrong');
          // Yanlış hamle sonrası FEN kaydet — antrenör oynatmada hamleyi görebilsin.
          reportAttempt(false, wrongCopy.fen());
        } else {
          setStatus('wrong');
          reportAttempt(false, game.fen());
        }
        return false;
      }

      const played = applyPuzzleMove(copy, expectedMove)
        ?? copy.move({ from: sourceSquare, to: targetSquare, promotion: promo() });
      if (!played) {
        setStatus('wrong');
        reportAttempt(false, game.fen());
        return false;
      }

      movesPlayedRef.current = [...movesPlayedRef.current, played.san];
      setMovesPlayed([...movesPlayedRef.current]);
      setLastMoveStyles(puzzleMoveHighlightStyles(game.fen(), expectedMove));
      setSolutionPly(ply + 1);
      setGame(makeGameFromFen(copy.fen()));
      return true;
    },
    [hasSetupMove, rawFen, game, solutionMoves, solutionPly, status, autoPlaying, studentColor, reportAttempt]
  );

  const handleDrop = useCallback(
    function self(args: { sourceSquare: string; targetSquare: string }): boolean {
      try {
        if (promoGuard(game.fen(), args.sourceSquare, args.targetSquare, () => { self(args); })) return false;
        return onPieceDrop(args.sourceSquare, args.targetSquare);
      } catch {
        setStatus('wrong');
        reportAttempt(false, game.fen());
        return false;
      }
    },
    [onPieceDrop, reportAttempt, promoGuard, game]
  );

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (!isBoardFlipShortcutKey(e) || !keyboardTargetAllowsBoardShortcut(e)) return;
      e.preventDefault();
      setPuzzleModalBoardOrientation((o) => (o === 'white' ? 'black' : 'white'));
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, []);

  const lastMoveSquares = lastMoveStyles;

  const sideToMove = game.turn();
  const turnLabel = sideToMove === 'w' ? 'Beyaz' : 'Siyah';
  const studentLabel = studentColor === 'w' ? 'Beyaz' : 'Siyah';
  const isStudentTurn = status === 'playing'
    && sideToMove === studentColor
    && !autoPlaying;

  const studentMoveIndex = nextStudentSolutionIndex(
    playFenRef.current,
    solutionMoves,
    currentPly,
    studentColor,
  );
  const expectedStudentMove = studentMoveIndex != null ? solutionMoves[studentMoveIndex] : undefined;
  const expectedMoveFen = studentMoveIndex != null
    ? fenBeforeSolutionMove(playFenRef.current, solutionMoves, studentMoveIndex)
    : game.fen();

  // İpucu cevabı vermez: yalnızca oynanacak taşı söyler ve karesini işaretler.
  const hintPiece = useMemo(() => {
    if (!expectedStudentMove) return null;
    const mv = applyPuzzleMove(makeGameFromFen(expectedMoveFen), expectedStudentMove);
    return mv ? { square: mv.from as string, label: `${PIECE_NAME_TR[mv.piece] ?? 'Taş'} (${mv.from})` } : null;
  }, [expectedStudentMove, expectedMoveFen]);
  const hintMessage = hintRevealed
    ? (hintPiece ? `Oynamanız gereken taş: ${hintPiece.label}` : 'Bu pozisyonda geçerli ipucu yok.')
    : null;
  const hintSquareStyles: Record<string, React.CSSProperties> = hintRevealed && hintPiece && status !== 'solved'
    ? { [hintPiece.square]: { backgroundColor: 'rgba(251, 191, 36, 0.65)' } }
    : {};
  const remainingStudentMoves = useMemo(() => {
    const out: string[] = [];
    for (let i = currentPly; i < solutionMoves.length; i++) {
      if (!isStudentMoveAtIndex(playFenRef.current, solutionMoves, i, studentColor)) continue;
      out.push(displayPuzzleMoveLabel(playFenRef.current, solutionMoves, i));
    }
    return out;
  }, [currentPly, solutionMoves, game.fen(), studentColor]);

  // Tıkla-oynat: taşa tıkla → yasal kareler → hedefe tıkla (sürükle-bırak ile aynı değerlendirme).
  const clickMove = useClickToMove({
    fen: game.fen(),
    enabled: isStudentTurn,
    playerColor: studentColor,
    onMove: (from, to) => handleDrop({ sourceSquare: from, targetSquare: to }),
  });

  const boardOptions = {
    id: chessboardDomId('puzzle-play', playPuzzle?.id),
    position: game.fen(),
    boardOrientation: puzzleModalBoardOrientation,
    squareStyles: { ...lastMoveSquares, ...hintSquareStyles, ...clickMove.squareStyles },
    onSquareClick: clickMove.onSquareClick,
    darkSquareStyle: { backgroundColor: '#779952' },
    lightSquareStyle: { backgroundColor: '#edeed1' },
    ...CHESSBOARD_ANIMATION,
    allowDragging: isStudentTurn,
    canDragPiece: canDragStudentPiece,
    onPieceDrop: handleDrop,
  };

  const primaryBtn = 'flex-1 min-w-[8rem] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm transition-all';

  return createPortal(
    <>
    {promoElement}
    <div className="modal-overlay z-[100] sm:!items-center sm:!justify-center sm:!p-6" style={{ backdropFilter: 'none', background: 'rgba(5, 8, 18, 0.88)' }} onClick={handleClose}>
      {showSuccessToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[101] flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm shadow-lg border border-emerald-500/50 animate-in fade-in slide-in-from-top-2 duration-300">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          Başarıyla gönderildi! Antrenör Ödev Takibinde görecektir.
        </div>
      )}
      <div
        className="modal-panel bg-slate-900 border border-slate-700 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg md:max-w-2xl lg:max-w-5xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-700 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black text-white truncate">{playPuzzle.title}</h3>
            <p className="text-xs text-slate-400 mt-0.5">{playPuzzle.points} puan · {playPuzzle.difficulty}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition-all shrink-0"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="modal-scroll-body p-3 sm:p-4 lg:p-6">
          <div className="flex flex-col lg:flex-row lg:items-start gap-4 lg:gap-6">
            {/* Tahta: ekran yüksekliğine sığacak kadar büyük */}
            <div className="w-full lg:flex-1 min-w-0 flex justify-center">
              <div className="w-full" style={{ maxWidth: 'min(100%, calc(100dvh - 11rem))' }}>
                <ChessBoardFrame boardOrientation={puzzleModalBoardOrientation} className="max-w-full mx-auto relative">
                  <Chessboard options={{ ...boardOptions, ...CHESSBOARD_NO_NOTATION }} />
                </ChessBoardFrame>
              </div>
            </div>

            {/* Yan panel: durum, ipucu, hamleler, sonuç ve işlemler */}
            <aside className="w-full lg:w-[340px] lg:shrink-0 flex flex-col gap-3">
              {lichessRepairing ? (
                <p className="text-xs text-sky-300/90">Bulmaca Lichess&apos;ten yükleniyor…</p>
              ) : solutionMoves.length === 0 ? (
                <p className="text-xs text-rose-300/90">
                  Bu bulmacanın çözüm kaydı tahtayla uyuşmuyor. Antrenörden bulmacayı Lichess&apos;ten yeniden çekmesini isteyin veya sonraki soruya geçin.
                </p>
              ) : (
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Tahta öğretmenin belirlediği pozisyonda. Sadece doğru hamleleri yapın; farklı hamle hata verir.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[11px] font-bold px-3 py-1 rounded-full border ${
                    isStudentTurn
                      ? 'text-indigo-200 border-indigo-500/40 bg-indigo-500/15'
                      : 'text-slate-400 border-white/10 bg-slate-800/60'
                  }`}
                >
                  Sırada: {turnLabel}
                  {isStudentTurn ? ' · Sizin hamleniz' : status === 'playing' ? ' · Rakip' : ''}
                </span>
                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                  Siz: {studentLabel}
                </span>
              </div>

              {hasSetupMove && setupMoveSan ? (
                <p className="text-xs text-sky-300/90">
                  Rakibin son hamlesi: <span className="font-mono font-bold">{setupMoveSan}</span>
                </p>
              ) : null}
              {autoPlaying ? <p className="text-xs text-slate-400">Rakip hamle oynanıyor…</p> : null}
              {autoPlayError ? <p className="text-xs text-rose-300/90">{autoPlayError}</p> : null}

              {status === 'playing' && isStudentTurn && !hintRevealed ? (
                <button
                  type="button"
                  onClick={revealHint}
                  className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold hover:bg-amber-500/25 transition-colors"
                >
                  <Lightbulb className="w-3.5 h-3.5" /> İpucu
                </button>
              ) : null}
              {hintMessage && status === 'playing' ? (
                <p className="text-xs text-amber-200/90 flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                  <span>{hintMessage}</span>
                </p>
              ) : null}

              {movesPlayed.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/50">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Yaptığınız hamleler</p>
                  <p className="text-sm text-slate-300 font-mono">
                    {movesPlayed.map((m, i) => (
                      <span key={i}>
                        {i % 2 === 0 && <span className="text-slate-500 mr-1">{Math.floor(i / 2) + 1}.</span>}
                        {m}{i < movesPlayed.length - 1 ? ' ' : ''}
                      </span>
                    ))}
                  </p>
                </div>
              )}

              {status === 'playing' && isStudentTurn ? (
                <StudyGamebookGuide
                  comment="Burada hangi hamleyi yapardınız?"
                  feedback="play"
                  turnColor={studentColor === 'w' ? 'white' : 'black'}
                  instruction={
                    studentColor === 'w'
                      ? 'Beyaz için en iyi hamleyi bulunuz'
                      : 'Siyah için en iyi hamleyi bulunuz'
                  }
                />
              ) : null}

              {status === 'wrong' && (
                <div className="space-y-3">
                  <StudyGamebookGuide
                    comment={
                      homeworkId && studentId
                        ? submitted
                          ? 'Olmadı! Başka bir şey dene. Deneme kaydedildi; antrenör Ödev Takibinde görecektir.'
                          : 'Olmadı! Başka bir şey dene. Kapatınca deneme kaydedilir (ipucu dahil).'
                        : 'Olmadı! Başka bir şey dene.'
                    }
                    feedback="bad"
                    turnColor={studentColor === 'w' ? 'white' : 'black'}
                    actions={[
                      {
                        id: 'retry',
                        label: 'Tekrar dene',
                        onClick: tryAgain,
                        variant: 'danger',
                        icon: 'retry',
                      },
                    ]}
                    hint={hintMessage}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={revealHint}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold text-sm hover:bg-amber-500/30 transition-colors"
                    >
                      <Lightbulb className="w-4 h-4" /> İpucu
                    </button>
                    <button
                      type="button"
                      onClick={revealSolution}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-600/80 border border-slate-500/50 text-slate-200 font-bold text-sm hover:bg-slate-500/50 transition-colors"
                    >
                      <ListChecks className="w-4 h-4" /> Çözümü Göster
                    </button>
                  </div>
                  {solutionRevealed && (
                    <div className="p-3 rounded-xl border border-rose-500/20 bg-rose-500/10">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Çözüm (kalan hamleleriniz)</p>
                      {remainingStudentMoves.length > 0 ? (
                        <p className="text-sm font-mono text-slate-300 break-all">
                          {remainingStudentMoves.map((label, i) => (
                            <span key={i}>
                              {i > 0 && ' → '}
                              <span className="text-amber-300">{label}</span>
                            </span>
                          ))}
                        </p>
                      ) : (
                        <p className="text-sm text-slate-500">Bu bulmaca için kayıtlı çözüm hamlesi yok.</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {status === 'solved' && (
                <StudyGamebookGuide
                  comment={`Tebrikler! Bu dersi tamamladınız. +${playPuzzle.points} puan${
                    homeworkId && studentId ? '\nDeneme kaydedildi; antrenör Ödev Takibinde görecektir.' : ''
                  }`}
                  feedback="end"
                  turnColor={studentColor === 'w' ? 'white' : 'black'}
                  actions={[
                    {
                      id: 'retry',
                      label: 'Tekrar oyna',
                      onClick: tryAgain,
                      variant: 'neutral',
                      icon: 'retry',
                    },
                  ]}
                />
              )}

              {/* İşlemler — telefonda altta sabit, geniş ekranda yan panelin sonunda */}
              <div className="sticky bottom-0 lg:static -mx-3 sm:-mx-4 lg:mx-0 px-3 sm:px-4 lg:px-0 py-3 lg:py-0 bg-slate-900/95 lg:bg-transparent border-t border-slate-700 lg:border-0 flex flex-wrap gap-2">
                {nextPuzzle && onPlayNext && (status === 'wrong' || status === 'solved' || submitted) ? (
                  <button type="button" onClick={handlePlayNext} className={`${primaryBtn} bg-indigo-600 hover:bg-indigo-500 text-white`}>
                    Sonraki soru
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : nextPuzzle && onPlayNext && status === 'playing' ? (
                  <button type="button" onClick={handlePlayNext} className={`${primaryBtn} bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200`}>
                    Soruyu geç
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : null}
                <button type="button" onClick={handleClose} className={`${primaryBtn} bg-slate-700 hover:bg-slate-600 text-white`}>
                  Kapat
                </button>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
    </>,
    document.body,
  );
};

export default StudentPuzzlePlayModal;
