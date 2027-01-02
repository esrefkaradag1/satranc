import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, Square } from 'chess.js';
import {
  ChevronLeft, ChevronRight, SkipBack, SkipForward, Play,
  MessageCircle, Check, X, BookMarked, RefreshCw, Eye, Phone,
  Lightbulb, RotateCcw, Zap, FlipHorizontal,
  Search, ListChecks, Star, Globe, Lock, Clock, Heart, ArrowLeft, Video, Highlighter, Plus,
  MessageSquare, Send, Menu, Users, MousePointer2, Highlighter as HighlighterIcon, Loader2,
  UserPlus, Trash2, Keyboard, Settings2,
} from 'lucide-react';
import { Study, StudyChapter, StudyChatMessage, BottomTab } from '../lib/studyTypes';
import StudyCallPanel from './StudyCallPanel';
import { createStudyCall } from '../services/studyCall';
import { loadStudiesAsync, saveStudyAsync, deleteStudyAsync, subscribeToStudies } from '../studyStorage';
import {
  getBestMove,
  getBestMoveAsync,
  getEvaluationPawns,
  getEvaluationPawnsAsync,
  stockfishHardTimeoutMs,
  VS_COMPUTER_ENGINE_LEVEL,
  VS_COMPUTER_MAX_WAIT_MS,
  VS_COMPUTER_SEARCH_DEPTH,
} from '../services/chessEngine';
import { canWriteSupabase } from '../services/supabase';
import { COMPUTER_MOVE_LABEL, HINT_MOVE_LABEL, SOLUTION_APPLY_LABEL, logStudyEvent, loadStudyEvents } from '../studyEvents';
import { appendStudyPracticeLogs } from '../studyPracticeLogs';
import { studyEventsToMoveAnalysis, mergePracticeLogEntries } from '../lib/studyAnalysisEvents';
import { useChessWheelNavigation } from '../hooks/useChessWheelNavigation';
import { CHESSBOARD_ANIMATION, CHESSBOARD_NO_NOTATION, squareMarksToStyles, SQUARE_MARK_BUTTON_PREVIEW, type SquareMarkColor, chessboardDomId } from '../lib/chessBoardUi';
import { useStudyCall } from '../hooks/useStudyCall';
import { useApp } from '../AppContext';
import { canExportStudy } from '../lib/studyPermissions';
import { useStudyChapterSync } from '../hooks/useStudyChapterSync';
import { DEFAULT_FEN, makeBuilderGame, applyMove, sideToMove,
  chapterModeBadge, formatChapterListLabel, chapterListLabelMatches, loadStudySelection, saveStudySelection,
  loadProgress, saveProgress, fenToCurrentFen,
  loadVcProgress, saveVcProgress,
  readLiveAnalysisChapter, appendLiveAnalysisMove, startNewLiveAnalysisAttempt,
  type LiveAnalysisChapterState,
  describeGameOutcomeFromFen, matedKingSquareFromFen, describeGameOutcome,
  studyEvalBarMode, PIECE_NAME_TR, genId, migrateStudy, migrateChapter, studyDisplayEmoji,
  normalizeStudentPlaysColor, canStudentDragPieceOnFen, studentCanMovePieces, studentPlaysColorLabel,
} from '../lib/studyUtils';
import { applyPuzzleMove, dropMatchesSolutionMove, fenAtPuzzleMoveIndex, normalizeStudyChapterPuzzle, resolveExpectedMoveSquares, resolveStudyChapterSolutionMoves } from '../lib/puzzlePlayUtils';
import { StudyMoveTree } from './study/StudyMoveTree';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { EngineAnalysis } from './study/EngineAnalysis';
import { StudyBottomTools } from './study/StudyBottomTools';
import { StudyBoardPgnHeader } from './study/StudyBoardPgnHeader';
import { StudyGamebookGuide, type GamebookFloorAction } from './study/StudyGamebookGuide';
import { buildStudyBoardPgnDisplay } from '../lib/studyPgnTags';
import { loadStudyPresence, subscribeStudyPresence, upsertPresence } from '../services/studyActions';
import { serializePath } from '../lib/studySync/types';
import { mainlineNodeIdForFen, mainlineSansFromTree, sanitizeChapterVariations, fenAtSyncPath, mergeMainlineMoves } from '../lib/studySync/moveList';
import { liveLessonFenAt } from '../lib/liveLessonVariations';
import { ChessBoardFrame, ChessEvalBar } from './chess/ChessBoardFrame';
import type { EvalBarDisplay } from '../hooks/useStableEvalDisplay';
import { cpWinningChances, winningChancesToBarPercent } from '../lib/winningChances';
import { getTerminalEval, terminalEvalToBarPercent } from '../lib/analysisTerminal';
import { useStudyBoardSettings } from '../hooks/useStudyBoardSettings';
import { engineMasterTogglePatch, DEFAULT_STUDY_BOARD_SETTINGS } from '../lib/studyBoardSettings';
import { useStudyKeyboardShortcuts } from '../hooks/useStudyKeyboardShortcuts';
import { StudyKeyboardHelpModal } from './study/StudyKeyboardHelpModal';
import { StudyBoardSettingsPanel } from './study/StudyBoardSettingsPanel';
import { computeThreatOverlay } from '../lib/chessThreats';
import { ResponsiveTable } from './ui/ResponsiveTable';
import { coachIdFromMemberId, isCoachMemberId, resolveStudyMembers, toCoachMemberId } from '../lib/studyMemberUtils';
import { promo, usePromotionPicker } from '../lib/promotion';
import { fetchStudentActivityAuto, fetchStudentLivePlatformStatus } from '../services/externalGameShareClient';

const OFF_EVAL_BAR: EvalBarDisplay = { whitePercent: 50, label: '—', winningChances: 0, pending: false };
const STUDY_PLATFORM_IDLE_POLL_MS = 20_000;
const STUDY_PLATFORM_ACTIVE_POLL_MS = 8_000;

function materialEvalToBarDisplay(pawns: number): EvalBarDisplay {
  const chances = cpWinningChances(Math.round(pawns * 100));
  return {
    whitePercent: winningChancesToBarPercent(chances),
    label: `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`,
    winningChances: chances,
    pending: false,
  };
}

function lastMoveHighlightFromSan(fenBefore: string, san: string): Record<string, React.CSSProperties> {
  try {
    const g = makeBuilderGame(fenBefore);
    const m = g.move(san);
    if (!m) return {};
    const style: React.CSSProperties = { backgroundColor: 'rgba(155, 199, 0, 0.41)' };
    return { [m.from]: style, [m.to]: style };
  } catch {
    return {};
  }
}

function fenAfterSans(startFen: string, sans: string[]): string {
  try {
    const g = makeBuilderGame(startFen);
    for (const san of sans) {
      const played = applyPuzzleMove(g, san);
      if (!played) break;
    }
    return g.fen();
  } catch {
    return startFen;
  }
}


const PRESENCE_FOLLOW_MAX_AGE_MS = 3 * 60 * 1000;
type Feedback = 'correct' | 'wrong' | 'solved' | null;

const isAutomaticVcGameOver = (game: any): boolean => {
  return game.isCheckmate() || game.isStalemate() || game.isInsufficientMaterial();
};

/**
 * Tam oyun bitiş kontrolü (mat/pat/yetersiz materyal + 3 konum tekrarı + 50 hamle
 * kuralı) — lila/FIDE'de 3 konum tekrarı da 50 hamle de otomatik biter, oyuncunun
 * ayrıca "berabere talep et" demesine gerek yoktur (bkz. chess.js `isDraw()`).
 * chess.js'in konum tekrarını görebilmesi için TÜM hamlelerin başlangıç FEN'inden
 * itibaren sırayla oynatılmış olması gerekir — sadece son hamleyi uygulayan bir
 * `Chess` nesnesi tekrarı asla göremez (bu yüzden ayrı bir fonksiyon).
 */
function isVcGameOverFromHistory(startFen: string, history: string[]): boolean {
  try {
    const game = makeBuilderGame(startFen);
    for (const san of history) {
      const played = game.move(san);
      if (!played) break;
    }
    return isAutomaticVcGameOver(game) || game.isThreefoldRepetition() || game.isDrawByFiftyMoves();
  } catch {
    return false;
  }
}
type ChapterMoveAnalysisItem = {
  id: string;
  moveNo: number;
  played: string;
  expected: string;
  isCorrect: boolean;
  thinkMs: number;
  atIso: string;
};

interface StudentStudyViewProps {
  studentId: string | null;
  studentName?: string;
  /** Admin/öğretmen: çalışmayı öğrencinin gördüğü gibi salt okunur önizle */
  previewMode?: boolean;
  previewStudyId?: string | null;
  onExitPreview?: () => void;
}

const StudentStudyView: React.FC<StudentStudyViewProps> = ({
  studentId,
  studentName = 'Öğrenci',
  previewMode = false,
  previewStudyId = null,
  onExitPreview,
}) => {
  const { guard: promoGuard, element: promoElement } = usePromotionPicker();
  const { students, coaches, auth, confirmDialog } = useApp();
  const [studies, setStudies] = useState<Study[]>([]);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const selectedStudyIdRef = useRef<string | null>(
    previewMode && previewStudyId ? previewStudyId : null,
  );
  /** Öğretmendeki gibi girişte tüm çalışmalar listesi; son dosyaya otomatik gitme. */
  const [selectedStudyId, setSelectedStudyId] = useState<string | null>(
    () => (previewMode && previewStudyId ? previewStudyId : null),
  );
  selectedStudyIdRef.current = selectedStudyId;
  const [selectedChapterIndex, setSelectedChapterIndex] = useState(0);
  const [listSearch, setListSearch] = useState('');
  const [studyListCategory, setStudyListCategory] = useState<'mine' | 'teacher'>('teacher');
  const [currentMoveIndex, setCurrentMoveIndex] = useState(0);
  const [currentVariation, setCurrentVariation] = useState<[number, number, number] | null>(null);
  const [hoverPly, setHoverPly] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const [chapterSolved, setChapterSolved] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>(() => loadProgress(studentId));
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoReplyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pieceDropRef = useRef<(args: { sourceSquare: string; targetSquare: string | null; piece?: any }) => boolean>(() => false);
  const vcDropRef = useRef<(args: { sourceSquare: string; targetSquare: string | null; piece?: any }) => boolean>(() => false);
  const applyingSolutionRef = useRef(false);
  const [platformActivityLoading, setPlatformActivityLoading] = useState(false);
  const [platformActivityError, setPlatformActivityError] = useState<string | null>(null);
  const [platformActivitySummary, setPlatformActivitySummary] = useState<string | null>(null);
  const [platformActivityUpdatedAt, setPlatformActivityUpdatedAt] = useState<string | null>(null);
  const [platformLiveFlags, setPlatformLiveFlags] = useState<{
    lichessLive: boolean;
    chesscomLive: boolean;
    lichessPuzzleRecent: boolean;
    chesscomPuzzleRecent: boolean;
  } | null>(null);

  // Board UI state
  const [optionSquares, setOptionSquares] = useState<Record<string, React.CSSProperties>>({});
  const [lastMoveSquares, setLastMoveSquares] = useState<Record<string, React.CSSProperties>>({});
  const [moveFrom, setMoveFrom] = useState<string | null>(null);
  const [clickMoveSquares, setClickMoveSquares] = useState<Record<string, React.CSSProperties>>({});
  const [squareMarks, setSquareMarks] = useState<Partial<Record<string, SquareMarkColor>>>({});
  const [markBrush, setMarkBrush] = useState<'off' | SquareMarkColor>('off');
  const [drawArrowsEnabled, setDrawArrowsEnabled] = useState(false);
  const [boardArrows, setBoardArrows] = useState<Array<{ startSquare: string; endSquare: string; color: string }>>([]);
  const [circleMarks, setCircleMarks] = useState<Record<string, boolean>>({});

  // vs Computer mode
  const [vsComputer, setVsComputer] = useState(false);
  const [vcFen, setVcFen] = useState(DEFAULT_FEN);
  const [vcHistory, setVcHistory] = useState<string[]>([]);
  const [vcOrientation, setVcOrientation] = useState<'white' | 'black'>('white');
  const [vcLevel, setVcLevel] = useState(20);
  const [vcThinking, setVcThinking] = useState(false);
  const [vcManualGameOver, setVcManualGameOver] = useState(false);
  const [vcMoveQuality, setVcMoveQuality] = useState<{ label: string; bestSan: string; color: string } | null>(null);
  const [vcHint, setVcHint] = useState<string | null>(null);
  const [vcOptionSquares, setVcOptionSquares] = useState<Record<string, React.CSSProperties>>({});
  const [vcLastMoveSquares, setVcLastMoveSquares] = useState<Record<string, React.CSSProperties>>({});
  const [vcMoveFrom, setVcMoveFrom] = useState<string | null>(null);
  /** VS bitince geçmişi incelemek için gösterilen ply (null = canlı uç) */
  const [vcReviewPly, setVcReviewPly] = useState<number | null>(null);

  const [showCallPanel, setShowCallPanel] = useState(false);
  const [liveAnalysisNote, setLiveAnalysisNote] = useState<string | null>(null);
  const [laAnalyzing, setLaAnalyzing] = useState(false);
  const [laReplyThinking, setLaReplyThinking] = useState(false);
  const [laHintThinking, setLaHintThinking] = useState(false);
  const [laMoveQuality, setLaMoveQuality] = useState<{ label: string; bestSan: string; color: string } | null>(null);
  const [laHint, setLaHint] = useState<string | null>(null);
  const [evalBar, setEvalBar] = useState<EvalBarDisplay>(OFF_EVAL_BAR);
  const [replyToCoach, setReplyToCoach] = useState('');
  const [chapterMoveAnalysis, setChapterMoveAnalysis] = useState<ChapterMoveAnalysisItem[]>([]);
  /** Canlı analiz: öğrenciye özel hamleler (paylaşılan chapter.moves'a yazılmaz) */
  const [liveSessionMoves, setLiveSessionMoves] = useState<string[]>([]);
  const [liveAttemptHistory, setLiveAttemptHistory] = useState<LiveAnalysisChapterState['attempts']>([]);
  const [bottomTab, setBottomTab] = useState<BottomTab>('comments');
  const [leftTab, setLeftTab] = useState<'chapters' | 'members'>('chapters');
  const [chapterSearch, setChapterSearch] = useState('');
  const [chatInput, setChatInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Motor analizi için state
  const { settings: storedBoardSettings, toggleSetting: toggleStoredBoardSetting, updateSettings: updateStoredBoardSettings } = useStudyBoardSettings();
  // Öğrenci motor/değerlendirme çubuğu/ok ayarlarını değiştiremez: tarayıcıda (ör. antrenör hesabı
  // aynı tarayıcıda kapatmışsa) saklı değerler yok sayılır, varsayılan davranış uygulanır.
  const boardSettings = useMemo(() => ({
    ...storedBoardSettings,
    showEvalBar: DEFAULT_STUDY_BOARD_SETTINGS.showEvalBar,
    showEngineAnalysis: DEFAULT_STUDY_BOARD_SETTINGS.showEngineAnalysis,
    showBestMoveArrows: DEFAULT_STUDY_BOARD_SETTINGS.showBestMoveArrows,
    showVariationArrows: DEFAULT_STUDY_BOARD_SETTINGS.showVariationArrows,
  }), [storedBoardSettings]);
  const STUDENT_LOCKED_SETTINGS: (keyof typeof storedBoardSettings)[] = ['showEvalBar', 'showEngineAnalysis', 'showBestMoveArrows', 'showVariationArrows'];
  const toggleBoardSetting = useCallback((key: keyof typeof storedBoardSettings) => {
    if (STUDENT_LOCKED_SETTINGS.includes(key)) return;
    toggleStoredBoardSetting(key);
  }, [toggleStoredBoardSetting]);
  const updateBoardSettings = useCallback((patch: Partial<typeof storedBoardSettings>) => {
    const { showEvalBar, showEngineAnalysis, showBestMoveArrows, showVariationArrows, ...allowed } = patch;
    if (Object.keys(allowed).length) updateStoredBoardSettings(allowed);
  }, [updateStoredBoardSettings]);
  const [showStudyHelp, setShowStudyHelp] = useState(false);
  const [showStudySettings, setShowStudySettings] = useState(false);
  const [engineHoverMove, setEngineHoverMove] = useState<{ from: string; to: string } | null>(null);
  const [engineTopMove, setEngineTopMove] = useState<{ from: string; to: string } | null>(null);
  
  const {
    status: callStatus,
    localStream: callLocalStream,
    remoteStream: callRemoteStream,
    incomingOffer: callIncomingOffer,
    error: callError,
    startCall: callStartCall,
    acceptCall: callAcceptCall,
    endCall: callEndCall,
    setIncomingOffer: setCallIncomingOffer,
  } = useStudyCall(selectedStudyId, studentName, 'student');

  useEffect(() => {
    if (callIncomingOffer && !showCallPanel) {
      setShowCallPanel(true);
    }
  }, [callIncomingOffer, showCallPanel]);
  const [chapterStartMs, setChapterStartMs] = useState<number>(Date.now());
  const [lastActionMs, setLastActionMs] = useState<number>(Date.now());
  const laAutoReplyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Persistence ──────────────────────────────────────────────────────────────
  const refreshStudies = useCallback(() => {
    loadStudiesAsync().then(fresh => setStudies(fresh)).catch(() => {});
  }, []);

  const mergeStudiesFromServer = useCallback((prev: Study[], fresh: Study[]) => {
    const next = fresh
      .filter((s) => !deletedIdsRef.current.has(s.id))
      .map(migrateStudy);
    const activeId = selectedStudyIdRef.current;
    if (!activeId || next.some((s) => s.id === activeId)) return next;
    const pinned = prev.find((s) => s.id === activeId);
    return pinned ? [...next, migrateStudy(pinned)] : next;
  }, []);

  useEffect(() => {
    refreshStudies();
    const unsub = subscribeToStudies((fresh) => {
      setStudies((prev) => mergeStudiesFromServer(prev, fresh));
    });
    return unsub;
  }, [refreshStudies, mergeStudiesFromServer]);

  const studentStudies = useMemo(() => {
    if (previewMode && previewStudyId) {
      const s = studies.find((x) => x.id === previewStudyId);
      return s ? [s] : [];
    }
    if (!studentId) return studies;
    return studies.filter(s => s.memberIds.some(id => String(id) === String(studentId)));
  }, [studies, studentId, previewMode, previewStudyId]);

  const myStudies = useMemo(
    () => studentStudies.filter(
      (s) => s.studentCreated && String(s.createdByStudentId ?? '') === String(studentId ?? '')
    ),
    [studentStudies, studentId]
  );

  const teacherStudies = useMemo(
    () => studentStudies.filter((s) => !s.studentCreated),
    [studentStudies]
  );

  const displayedStudies = useMemo(() => {
    const base = studyListCategory === 'mine' ? myStudies : teacherStudies;
    const sorted = [...base].sort(
      (a, b) =>
        (Date.parse(b.updatedAt ?? b.createdAt) || 0) - (Date.parse(a.updatedAt ?? a.createdAt) || 0),
    );
    const q = listSearch.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((s) => s.title.toLowerCase().includes(q));
  }, [studyListCategory, myStudies, teacherStudies, listSearch]);

  const createStudentStudy = useCallback(() => {
    if (!studentId) return;
    const id = genId();
    const now = new Date().toISOString();
    const study = migrateStudy({
      id,
      title: `${studentName} — Çalışma ${myStudies.length + 1}`,
      emoji: '♟️',
      chapters: [migrateChapter({ id: genId(), title: 'Bölüm 1' })],
      memberIds: [studentId],
      createdAt: now,
      updatedAt: now,
      visibility: 'private',
      chat: 'members',
      computerAnalysis: 'none',
      openingExplorer: 'everyone',
      clonePermission: 'members',
      shareExport: 'members',
      syncEnabled: true,
      studyComments: 'none',
      tags: [],
      topicTags: [],
      chatMessages: [],
      liked: false,
      likes: 0,
      studentCreated: true,
      createdByStudentId: studentId,
      sharedWithCoach: false,
      studentPlaysColor: 'white',
    });
    setStudies((prev) => [...prev, study]);
    void saveStudyAsync(study);
    setStudyListCategory('mine');
    setSelectedStudyId(id);
    setSelectedChapterIndex(0);
    setCurrentMoveIndex(0);
  }, [studentId, studentName, myStudies.length]);

  const canDeleteOwnStudy = useCallback((study: Study) => {
    if (!studentId || previewMode) return false;
    return (
      study.studentCreated === true
      && String(study.createdByStudentId ?? '') === String(studentId)
    );
  }, [studentId, previewMode]);

  const deleteStudentStudy = useCallback(async (study: Study, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!canDeleteOwnStudy(study)) return;
    const ok = await confirmDialog({
      title: 'Çalışmayı sil',
      message: `"${study.title}" kalıcı olarak silinsin mi?`,
      confirmLabel: 'Sil',
      variant: 'danger',
    });
    if (!ok) return;
    deletedIdsRef.current.add(study.id);
    setStudies((prev) => prev.filter((s) => s.id !== study.id));
    if (selectedStudyId === study.id) {
      setSelectedStudyId(null);
      setSelectedChapterIndex(0);
      setCurrentMoveIndex(0);
    }
    void deleteStudyAsync(study.id);
  }, [canDeleteOwnStudy, confirmDialog, selectedStudyId]);

  useEffect(() => {
    if (previewMode) return;
    if (selectedStudyId && studentStudies.length > 0 && !studentStudies.find(s => s.id === selectedStudyId)) {
      setSelectedStudyId(studentStudies[0].id);
      setSelectedChapterIndex(0);
    }
  }, [previewMode, studentStudies, selectedStudyId]);

  useEffect(() => {
    if (previewMode) return;
    saveStudySelection(studentId, selectedStudyId, selectedChapterIndex);
  }, [previewMode, studentId, selectedStudyId, selectedChapterIndex]);

  const selectedStudy = useMemo(() => studentStudies.find(s => s.id === selectedStudyId) ?? null, [studentStudies, selectedStudyId]);
  const selectedChapter = useMemo(() => {
    if (!selectedStudy || selectedStudy.chapters.length === 0) return null;
    const idx = Math.min(selectedChapterIndex, selectedStudy.chapters.length - 1);
    return selectedStudy.chapters[idx];
  }, [selectedStudy, selectedChapterIndex]);

  const chapterInteractiveType = useMemo(
    () =>
      selectedChapter?.lessonMode === 'interactive'
        ? (selectedChapter.interactiveType ?? 'puzzle')
        : null,
    [selectedChapter?.lessonMode, selectedChapter?.interactiveType],
  );

  const isLiveAnalysis = chapterInteractiveType === 'liveAnalysis';
  const isInteractivePuzzle = chapterInteractiveType === 'puzzle';

  const {
    legacyChapter,
    syncState,
    jumpToMoveIndex,
    jumpToVariation,
    jumpToNodePath,
    makeMove,
    sticky,
    setSticky,
    behind,
    catchUp,
    updatePresencePayload,
  } = useStudyChapterSync({
    study: selectedStudy,
    chapter: selectedChapter,
    actorId: String(studentId ?? 'student'),
    actorRole: 'student',
    initialSticky: false,
    initialWrite: false,
  });

  /** Hamle bul: kayıtlı bölüm tanımı kullanılır; canlı sync hamleleri çözüm hattına karıştırılmaz. */
  const puzzleSourceChapter = useMemo((): StudyChapter | null => {
    if (!selectedChapter) return null;
    if (!isInteractivePuzzle) return selectedChapter;

    const savedMoves = resolveStudyChapterSolutionMoves(selectedChapter).filter(Boolean);
    if (savedMoves.length > 0) {
      return {
        ...selectedChapter,
        fen: selectedChapter.fen,
        moves: savedMoves,
      };
    }

    const syncMoves = (legacyChapter?.moves ?? []).filter(Boolean);
    if (syncMoves.length === 0) return selectedChapter;
    return {
      ...selectedChapter,
      fen: selectedChapter.fen?.trim() || legacyChapter?.fen || selectedChapter.fen,
      moves: syncMoves,
      seedTree: selectedChapter.seedTree ?? legacyChapter?.seedTree,
    };
  }, [selectedChapter, legacyChapter, isInteractivePuzzle]);

  const effectiveChapter = useMemo(() => {
    if (!selectedChapter) return legacyChapter;
    if (isInteractivePuzzle) return puzzleSourceChapter ?? selectedChapter;
    return legacyChapter ?? selectedChapter;
  }, [selectedChapter, legacyChapter, isInteractivePuzzle, puzzleSourceChapter]);

  const coachPresenceUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of coaches) ids.add(String(c.id));
    for (const mid of selectedStudy?.memberIds ?? []) {
      if (isCoachMemberId(mid)) {
        const cid = coachIdFromMemberId(mid);
        if (cid) ids.add(cid);
      }
    }
    return ids;
  }, [coaches, selectedStudy?.memberIds]);

  const isCoachPresenceRow = useCallback((row: { user_id?: unknown } | null | undefined) => {
    if (!row?.user_id) return false;
    const uid = String(row.user_id);
    if (coachPresenceUserIds.has(uid)) return true;
    return uid.startsWith('coach:');
  }, [coachPresenceUserIds]);

  const shouldFollowPresenceRow = useCallback((row: {
    user_id?: unknown;
    chapter_id?: unknown;
    sticky?: unknown;
    last_seen?: unknown;
  } | null | undefined) => {
    if (!row?.chapter_id || !row.sticky) return false;
    if (String(row.user_id) === String(studentId)) return false;
    if (!isCoachPresenceRow(row)) return false;
    const lastSeen = row.last_seen ? new Date(String(row.last_seen)).getTime() : 0;
    if (lastSeen && Date.now() - lastSeen > PRESENCE_FOLLOW_MAX_AGE_MS) return false;
    return true;
  }, [studentId, isCoachPresenceRow]);

  const selectChapterIndex = useCallback((idx: number) => {
    setSelectedChapterIndex(idx);
    setCurrentMoveIndex(0);
    setCurrentVariation(null);
    setFeedback(null);
    setFeedbackText(null);
    void setSticky(false);
  }, [setSticky]);

  const puzzlePlayNorm = useMemo(() => {
    if (!isInteractivePuzzle || !puzzleSourceChapter) return null;
    return normalizeStudyChapterPuzzle(puzzleSourceChapter);
  }, [
    isInteractivePuzzle,
    puzzleSourceChapter?.id,
    puzzleSourceChapter?.fen,
    puzzleSourceChapter?.moves,
    puzzleSourceChapter?.orientation,
    puzzleSourceChapter?.seedTree,
    puzzleSourceChapter?.puzzleSetupPly,
    legacyChapter?.moves,
  ]);

  const boardPgnDisplay = useMemo(() => {
    if (!selectedStudy || !effectiveChapter) return null;
    return buildStudyBoardPgnDisplay(
      selectedStudy.title,
      effectiveChapter.title,
      selectedChapterIndex,
      effectiveChapter.pgnTags,
    );
  }, [selectedStudy?.title, effectiveChapter?.title, effectiveChapter?.pgnTags, selectedChapterIndex]);

  /** Tahta = bulmacada normalize çözüm hattı (sync kirlenmesin). */
  const chapterMovesForUi = useMemo(() => {
    if (isLiveAnalysis) return liveSessionMoves;
    if (isInteractivePuzzle && puzzlePlayNorm) return puzzlePlayNorm.studentMoves;
    if (vsComputer) return effectiveChapter?.moves ?? [];
    if (!syncState?.tree?.mainline || syncState.tree.mainline.length <= 1) {
      return effectiveChapter?.moves ?? [];
    }
    const rootFen = syncState.tree.nodes[syncState.tree.rootId]?.fen ?? DEFAULT_FEN;
    const fromTree = mainlineSansFromTree(syncState.tree, rootFen);
    const legacy = effectiveChapter?.moves ?? [];
    return mergeMainlineMoves(legacy, fromTree);
  }, [isLiveAnalysis, liveSessionMoves, isInteractivePuzzle, puzzlePlayNorm, vsComputer, syncState, effectiveChapter?.moves, effectiveChapter?.id]);

  const moveListChapter = useMemo(() => {
    if (!effectiveChapter) return null;
    const fen = isInteractivePuzzle && puzzlePlayNorm
      ? puzzlePlayNorm.startFen
      : effectiveChapter.fen;
    const vars = sanitizeChapterVariations({ ...effectiveChapter, fen, moves: chapterMovesForUi }, chapterMovesForUi);
    return { ...effectiveChapter, fen, moves: chapterMovesForUi, variations: vars };
  }, [effectiveChapter, chapterMovesForUi, isInteractivePuzzle, puzzlePlayNorm]);

  const isVcGameOver = useMemo(() => {
    if (vcManualGameOver) return true;
    const startFen = isInteractivePuzzle && puzzlePlayNorm
      ? puzzlePlayNorm.startFen
      : (effectiveChapter?.fen || DEFAULT_FEN);
    return isVcGameOverFromHistory(startFen, vcHistory);
  }, [isInteractivePuzzle, puzzlePlayNorm, effectiveChapter?.fen, vcHistory, vcManualGameOver]);

  const canClaimDraw = useMemo(() => {
    if (isVcGameOver) return false;
    try {
      const startFen = isInteractivePuzzle && puzzlePlayNorm
        ? puzzlePlayNorm.startFen
        : (effectiveChapter?.fen || DEFAULT_FEN);
      const game = makeBuilderGame(startFen);
      for (const move of vcHistory) {
        game.move(move);
      }
      return game.isThreefoldRepetition() || game.isDrawByFiftyMoves();
    } catch {
      return false;
    }
  }, [isInteractivePuzzle, puzzlePlayNorm, effectiveChapter?.fen, vcHistory, isVcGameOver]);

  const vcOutcome = useMemo(() => {
    if (!isVcGameOver || !effectiveChapter) return null;
    const startFen = isInteractivePuzzle && puzzlePlayNorm
      ? puzzlePlayNorm.startFen
      : (effectiveChapter.fen || DEFAULT_FEN);
    return describeGameOutcome(startFen, vcHistory);
  }, [isVcGameOver, effectiveChapter, isInteractivePuzzle, puzzlePlayNorm, vcHistory]);

  /**
   * Rakibin hamlesini kaydederken güncel geçmişi okumak için ref.
   * (`doComputerMove` bağımlılık listesine `vcHistory` eklemek, motora karşı
   * oyun döngüsünü gereksiz yere yeniden başlatırdı.)
   */
  const vcHistoryRef = useRef<string[]>([]);
  useEffect(() => {
    vcHistoryRef.current = vcHistory;
  }, [vcHistory]);

  /**
   * Bölüm bazlı gerçek vs-bilgisayar geçmişi.
   *
   * `chess_study_presence` tablosunda öğrenci başına TEK satır vardır
   * (onConflict: study_id,user_id); `chapter_id` yalnızca son oynanan bölümü
   * tutar. Öğrenci başka bölüme geçince önceki bölümün oyunu kayboluyor,
   * antrenörün hamle kaydı ekranı rakip hamlelerini tahminle yeniden kurmak
   * zorunda kalıyordu (ör. maçta Şc6 oynandı ama kayıtta Şc8 görünüyordu).
   * Bu harita tüm bölümlerin gerçek oyununu presence payload'ıyla taşır.
   */
  const vcHistoriesForPresence = useCallback((): Record<string, string[]> => {
    if (!studentId) return {};
    const map: Record<string, string[]> = {};
    try {
      const all = loadVcProgress(studentId);
      for (const [id, entry] of Object.entries(all ?? {})) {
        const history = (entry as { history?: unknown })?.history;
        if (Array.isArray(history) && history.length > 0) {
          map[id] = history.filter((m): m is string => typeof m === 'string');
        }
      }
    } catch {
      /* localStorage erişilemezse yalnızca aktif bölüm gider */
    }
    const currentId = effectiveChapter?.id ?? selectedChapter?.id;
    if (currentId && vcHistory.length > 0) map[currentId] = vcHistory;
    return map;
  }, [studentId, effectiveChapter?.id, selectedChapter?.id, vcHistory]);

  // Periodic presence update (like StudyPage)
  useEffect(() => {
    if (!selectedStudy || !effectiveChapter || !studentId) return;
    const interval = setInterval(() => {
      const payload: any = {};
      if (vsComputer) {
        payload.vsComputer = true;
        payload.fen = vcFen;
        payload.history = vcHistory;
        payload.vcHistory = vcHistory;
        payload.thinking = vcThinking;
        payload.gameOver = isVcGameOver;
      }
      // Bölüm bazlı geçmişler her zaman taşınır: bulmaca bölümündeyken atılan
      // "sticky" nabız vsComputer payload'ını sıfırladığı için bu bölümlerin
      // gerçek oyunu daha önce kayıttan tamamen kayboluyordu.
      payload.vcHistories = vcHistoriesForPresence();
      // `updatePresencePayload` already knows studyId/chapterId/userId/path/sticky from the sync hook.
      // Passing a nested object here breaks the expected payload shape and makes teacher UI miss `vsComputer`.
      void updatePresencePayload(payload);
    }, 5000);
    return () => clearInterval(interval);
  }, [selectedStudy, effectiveChapter, studentId, vsComputer, vcFen, vcHistory, vcThinking, isVcGameOver, syncState, sticky, vcHistoriesForPresence]);

  const isVsComputer = useMemo(() => {
    const ch = selectedChapter ?? effectiveChapter;
    return !!ch && ch.lessonMode === 'interactive' && ch.interactiveType === 'vsComputer';
  }, [
    selectedChapter?.id,
    selectedChapter?.lessonMode,
    selectedChapter?.interactiveType,
    effectiveChapter?.id,
    effectiveChapter?.lessonMode,
    effectiveChapter?.interactiveType,
  ]);
  const isInteractive = useMemo(
    () => !!effectiveChapter && effectiveChapter.lessonMode === 'interactive',
    [effectiveChapter]
  );

  const memberStudents = useMemo(() => {
    if (!selectedStudy) return [];
    return resolveStudyMembers(selectedStudy.memberIds, students, coaches);
  }, [selectedStudy, students, coaches]);

  const canManageMembers = useMemo(() => {
    if (previewMode) return false;
    if (!selectedStudy || !studentId) return false;
    return (
      selectedStudy.studentCreated === true &&
      String(selectedStudy.createdByStudentId ?? '') === String(studentId)
    );
  }, [selectedStudy, studentId, previewMode]);

  const currentStudent = useMemo(
    () => students.find((s) => String(s.id) === String(studentId)),
    [students, studentId],
  );

  const availableStudentsToAdd = useMemo(() => {
    if (!selectedStudy || !studentId) return [];
    const memberSet = new Set(selectedStudy.memberIds.map(String));
    const group = (currentStudent?.group || '').trim();
    let pool = students.filter((s) => String(s.id) !== String(studentId) && !memberSet.has(String(s.id)));
    if (group) {
      const inGroup = pool.filter((s) => (s.group || '').trim() === group);
      if (inGroup.length > 0) pool = inGroup;
    }
    return pool.map((s) => ({ id: String(s.id), name: s.name }));
  }, [selectedStudy, students, studentId, currentStudent?.group]);

  const availableCoachesToAdd = useMemo(() => {
    if (!selectedStudy) return [];
    const memberSet = new Set(selectedStudy.memberIds.map(String));
    return coaches
      .filter((c) => !memberSet.has(toCoachMemberId(String(c.id))))
      .map((c) => ({ id: toCoachMemberId(String(c.id)), name: c.name, coachId: String(c.id) }));
  }, [selectedStudy, coaches]);

  const updateStudyMembers = useCallback((memberIds: string[]) => {
    if (!selectedStudy) return;
    setStudies((prev) => {
      const next = prev.map((s) =>
        s.id === selectedStudy.id ? { ...s, memberIds, updatedAt: new Date().toISOString() } : s,
      );
      const updated = next.find((s) => s.id === selectedStudy.id);
      if (updated) void saveStudyAsync(updated);
      return next;
    });
  }, [selectedStudy]);

  const addStudyMember = useCallback((memberId: string) => {
    if (!selectedStudy || selectedStudy.memberIds.includes(memberId)) return;
    updateStudyMembers([...selectedStudy.memberIds, memberId]);
  }, [selectedStudy, updateStudyMembers]);

  const removeStudyMember = useCallback((memberId: string) => {
    if (!selectedStudy) return;
    if (String(memberId) === String(studentId)) return;
    updateStudyMembers(selectedStudy.memberIds.filter((id) => id !== memberId));
  }, [selectedStudy, studentId, updateStudyMembers]);

  const toggleShareWithCoach = useCallback(() => {
    if (!selectedStudy || !canManageMembers) return;
    const next = !selectedStudy.sharedWithCoach;
    const updated = {
      ...selectedStudy,
      sharedWithCoach: next,
      updatedAt: new Date().toISOString(),
    };
    setStudies((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    void saveStudyAsync(updated);
  }, [selectedStudy, canManageMembers]);

  const [presenceByUserId, setPresenceByUserId] = useState<Record<string, any>>({});
  const pendingCoachChapterIdRef = useRef<string | null>(null);

  const followCoachChapter = useCallback((chapterId: string) => {
    if (!selectedStudy?.syncEnabled || !sticky) return;
    const idx = selectedStudy.chapters.findIndex((c) => String(c.id) === String(chapterId));
    if (idx === -1) {
      pendingCoachChapterIdRef.current = chapterId;
      refreshStudies();
      return;
    }
    pendingCoachChapterIdRef.current = null;
    if (idx !== selectedChapterIndex) {
      setSelectedChapterIndex(idx);
      setCurrentMoveIndex(0);
      setCurrentVariation(null);
      setFeedback(null);
      setFeedbackText(null);
    }
  }, [selectedStudy, sticky, selectedChapterIndex, refreshStudies]);

  useEffect(() => {
    const pendingId = pendingCoachChapterIdRef.current;
    if (!pendingId || !selectedStudy?.syncEnabled || !sticky) return;
    const idx = selectedStudy.chapters.findIndex((c) => String(c.id) === String(pendingId));
    if (idx >= 0) followCoachChapter(pendingId);
  }, [selectedStudy?.chapters, selectedStudy?.syncEnabled, sticky, followCoachChapter]);

  const followCoachChapterRef = useRef(followCoachChapter);
  followCoachChapterRef.current = followCoachChapter;
  const shouldFollowPresenceRowRef = useRef(shouldFollowPresenceRow);
  shouldFollowPresenceRowRef.current = shouldFollowPresenceRow;

  useEffect(() => {
    const studyId = selectedStudy?.id;
    const syncEnabled = selectedStudy?.syncEnabled;
    if (!studyId) { setPresenceByUserId({}); return; }
    let mounted = true;
    loadStudyPresence(studyId).then((rows) => {
      if (!mounted) return;
      const next: Record<string, any> = {};
      for (const r of rows) next[String(r.user_id)] = r;
      setPresenceByUserId(next);
      if (syncEnabled && sticky && studentId) {
        for (const r of rows) {
          if (!shouldFollowPresenceRowRef.current(r)) continue;
          followCoachChapterRef.current(String(r.chapter_id));
          break;
        }
      }
    }).catch(() => {});
    const unsub = subscribeStudyPresence({
      studyId,
      onRow: (row) => {
        if (!mounted) return;
        setPresenceByUserId((prev) => ({ ...prev, [String(row.user_id)]: row }));
        if (!syncEnabled || !sticky || !studentId) return;
        if (!shouldFollowPresenceRowRef.current(row)) return;
        followCoachChapterRef.current(String(row.chapter_id));
      },
    });
    return () => { mounted = false; unsub(); };
    // selectedStudy objesinin referansı her liste güncellemesinde değiştiği için
    // sadece ihtiyaç duyulan primitive alanlar bağımlılık olarak kullanılıyor;
    // güncel callback'lere ref üzerinden erişiliyor (gereksiz resubscribe'ı önler).
  }, [selectedStudy?.id, selectedStudy?.syncEnabled, sticky, studentId]);

  // Öğrenci presence (antrenör bölüm takibi için) — payload gönderme; vsComputer state silinmesin.
  useEffect(() => {
    if (!selectedStudy?.id || !studentId || !effectiveChapter) return;
    const push = () => {
      void upsertPresence({
        studyId: selectedStudy.id,
        userId: String(studentId),
        chapterId: effectiveChapter.id,
        path: syncState ? serializePath(syncState.currentPath) : null,
        sticky: !!sticky,
      });
    };
    push();
    const interval = setInterval(push, 5000);
    return () => clearInterval(interval);
  }, [selectedStudy?.id, studentId, effectiveChapter?.id, syncState, sticky]);

  const formatPresence = useCallback((row: any) => {
    if (!row) return null;
    const chapId = row.chapter_id ? String(row.chapter_id) : null;
    const ch = chapId ? selectedStudy?.chapters?.find(c => String(c.id) === chapId) : null;
    const ply = row.path ? Math.max(0, String(row.path).split('.').filter(Boolean).length - 1) : 0;
    const chIdx = ch && selectedStudy ? selectedStudy.chapters.findIndex(c => c.id === ch.id) : -1;
    const labelNo = chIdx >= 0 ? `${chIdx + 1}. ` : '';
    const raw = (ch?.title ?? '').trim();
    const modeLabel = ch ? chapterModeBadge(ch).label : '';
    const chapterTitle = ch
      ? `${labelNo}${raw || 'Adsız'} · ${modeLabel}`
      : chapId
        ? `id:${chapId.slice(0, 8)}`
        : '—';
    return {
      sticky: !!row.sticky,
      chapterTitle,
      ply,
    };
  }, [selectedStudy?.chapters, selectedStudy]);

  const filteredChapters = useMemo(() => {
    if (!selectedStudy) return [];
    const q = chapterSearch.trim().toLowerCase();
    if (!q) return selectedStudy.chapters.map((ch, idx) => ({ ch, idx }));
    return selectedStudy.chapters
      .map((ch, idx) => ({ ch, idx }))
      .filter(({ ch }) => chapterListLabelMatches(ch, q, selectedStudy.chapters));
  }, [selectedStudy, chapterSearch]);

  const refreshPlatformActivity = useCallback(async () => {
    if (!studentId || !selectedStudyId) {
      setPlatformActivitySummary(null);
      setPlatformActivityUpdatedAt(null);
      setPlatformLiveFlags(null);
      setPlatformActivityError(null);
      return;
    }
    setPlatformActivityLoading(true);
    try {
      const [activity, liveFlags] = await Promise.all([
        fetchStudentActivityAuto(studentId),
        fetchStudentLivePlatformStatus(studentId),
      ]);
      setPlatformLiveFlags(liveFlags);
      if (activity.ok && activity.snapshot) {
        const sourceLabel = activity.snapshot.source === 'chesscom' ? 'Chess.com' : 'Lichess';
        const kindLabel = activity.snapshot.activityKind === 'puzzle' ? 'bulmaca' : 'canlı oyun';
        setPlatformActivitySummary(`${sourceLabel} üzerinde ${kindLabel}: ${activity.snapshot.label}`);
        setPlatformActivityUpdatedAt(activity.snapshot.updatedAt || new Date().toISOString());
        setPlatformActivityError(null);
      } else {
        setPlatformActivitySummary(null);
        setPlatformActivityUpdatedAt(null);
        setPlatformActivityError(activity.error || null);
      }
    } catch {
      setPlatformActivityError('Platform aktivitesi şu an alınamadı.');
    } finally {
      setPlatformActivityLoading(false);
    }
  }, [studentId, selectedStudyId]);

  /** Boolean primitive — object referansı her poll'da değiştiği için effect deps'e konmaz. */
  const platformLiveActivity = useMemo(
    () =>
      !!platformLiveFlags &&
      (platformLiveFlags.lichessLive ||
        platformLiveFlags.chesscomLive ||
        platformLiveFlags.lichessPuzzleRecent ||
        platformLiveFlags.chesscomPuzzleRecent),
    [
      platformLiveFlags?.lichessLive,
      platformLiveFlags?.chesscomLive,
      platformLiveFlags?.lichessPuzzleRecent,
      platformLiveFlags?.chesscomPuzzleRecent,
    ],
  );

  useEffect(() => {
    if (!studentId || !selectedStudyId) {
      setPlatformActivitySummary(null);
      setPlatformActivityUpdatedAt(null);
      setPlatformLiveFlags(null);
      setPlatformActivityError(null);
      return;
    }
    const pollMs = platformLiveActivity ? STUDY_PLATFORM_ACTIVE_POLL_MS : STUDY_PLATFORM_IDLE_POLL_MS;
    void refreshPlatformActivity();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshPlatformActivity();
    }, pollMs);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void refreshPlatformActivity();
    };
    window.addEventListener('focus', handleVisibility);
    window.addEventListener('online', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', handleVisibility);
      window.removeEventListener('online', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [studentId, selectedStudyId, platformLiveActivity, refreshPlatformActivity]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedStudy?.chatMessages?.length]);
  const hintText = useMemo(() => {
    if (!effectiveChapter) return '';
    if (effectiveChapter.moveHint?.trim()) return effectiveChapter.moveHint.trim();
    return '';
  }, [effectiveChapter]);

  const currentMoveIndexFromSync = useMemo(() => {
    const path = syncState?.currentPath || [];
    return Math.max(0, path.length - 1);
  }, [syncState]);

  const syncPathFen = useMemo(() => fenAtSyncPath(syncState), [syncState]);

  const totalMoves = chapterMovesForUi.length;
  const isComplete = isLiveAnalysis ? false : totalMoves > 0 && currentMoveIndex >= totalMoves;

  const currentFen = useMemo(() => {
    if (isLiveAnalysis && moveListChapter) {
      return fenToCurrentFen(moveListChapter, currentMoveIndex);
    }
    // Öğrenci bulmacasında sync köküne dönme — çözüm bitince sonda kalır
    if (isInteractivePuzzle) {
      if (!puzzlePlayNorm) return DEFAULT_FEN;
      return fenAtPuzzleMoveIndex(
        puzzlePlayNorm.startFen,
        chapterMovesForUi,
        currentMoveIndex,
      );
    }
    if (syncPathFen) return syncPathFen;
    if (!moveListChapter) return DEFAULT_FEN;
    return fenToCurrentFen(moveListChapter, currentMoveIndex);
  }, [isLiveAnalysis, moveListChapter, currentMoveIndex, isInteractivePuzzle, syncPathFen, puzzlePlayNorm, chapterMovesForUi]);

  /** Bulmacada çözüm sızmasın: motor, ana hat hamle listesi ve ileri sarma kapalı; ipuçları butonlarla. */
  const hideEngineForStudentPuzzle = useMemo(
    () => isInteractivePuzzle && !isLiveAnalysis && !vsComputer && !isComplete,
    [isInteractivePuzzle, isLiveAnalysis, vsComputer, isComplete]
  );

  const chapterOrientation = effectiveChapter?.orientation ?? 'white';
  const [studentBoardOrientation, setStudentBoardOrientation] = useState<'white' | 'black'>(chapterOrientation);
  const [puzzleSetupPreviewFen, setPuzzleSetupPreviewFen] = useState<string | null>(null);

  useEffect(() => {
    // Bulmaca çözümünde sticky sync başa atmasın
    if (isInteractivePuzzle || hideEngineForStudentPuzzle || vsComputer || isLiveAnalysis) return;
    if (!sticky) return;
    if (currentMoveIndexFromSync === currentMoveIndex) return;
    const now = Date.now();
    if (now - lastActionMs > 350) {
      setCurrentMoveIndex(currentMoveIndexFromSync);
      setCurrentVariation(null);
      setFreePlayFen(null);
    }
  }, [isInteractivePuzzle, hideEngineForStudentPuzzle, vsComputer, isLiveAnalysis, sticky, currentMoveIndexFromSync, currentMoveIndex, lastActionMs]);

  useEffect(() => {
    if (!sticky || vsComputer || isLiveAnalysis || hideEngineForStudentPuzzle || isInteractivePuzzle) return;
    void catchUp();
  }, [selectedChapter?.id, sticky, vsComputer, isLiveAnalysis, hideEngineForStudentPuzzle, isInteractivePuzzle, catchUp]);

  useEffect(() => {
    if (!hideEngineForStudentPuzzle) return;
    setEngineTopMove(null);
    setEngineHoverMove(null);
  }, [hideEngineForStudentPuzzle, effectiveChapter?.id, currentMoveIndex]);

  useEffect(() => {
    // Kurulum hamlesi metinde gösterilir; tahtayı eski FEN'e kilitleme
    // (react-chessboard position güncellemesi kaçırınca taşlar kayboluyordu).
    setPuzzleSetupPreviewFen(null);
  }, [effectiveChapter?.id, isInteractivePuzzle]);

  const studentPlaysColor = normalizeStudentPlaysColor(selectedStudy?.studentPlaysColor);
  const studentMoveEnabled = studentCanMovePieces(studentPlaysColor);
  /** Bulmacada öğrenci rengi — study.studentPlaysColor kısıtını geçersiz kılar (none/black/white). */
  const puzzleBoardInteraction = hideEngineForStudentPuzzle && !!puzzlePlayNorm;
  const boardDraggingEnabled = puzzleBoardInteraction || studentMoveEnabled;

  useEffect(() => {
    if (isInteractivePuzzle && puzzlePlayNorm) {
      setStudentBoardOrientation(puzzlePlayNorm.studentColor === 'b' ? 'black' : 'white');
      return;
    }
    setStudentBoardOrientation(chapterOrientation);
  }, [effectiveChapter?.id, chapterOrientation, isInteractivePuzzle, puzzlePlayNorm?.studentColor]);

  const flipStudentBoard = useCallback(() => {
    setStudentBoardOrientation((o) => (o === 'white' ? 'black' : 'white'));
  }, []);

  const [freePlayFen, setFreePlayFen] = useState<string | null>(null);

  const vcStartFen = useMemo(() => {
    if (!effectiveChapter) return DEFAULT_FEN;
    try {
      return fenToCurrentFen(effectiveChapter, 0);
    } catch {
      return effectiveChapter.fen || DEFAULT_FEN;
    }
  }, [effectiveChapter?.id, effectiveChapter?.fen, effectiveChapter?.moves]);

  const studyBoardFen = useMemo(() => {
    if (vsComputer) {
      if (vcReviewPly != null && vcReviewPly >= 0 && vcReviewPly < vcHistory.length) {
        return fenAfterSans(vcStartFen, vcHistory.slice(0, vcReviewPly));
      }
      return vcFen;
    }
    if (puzzleSetupPreviewFen && hideEngineForStudentPuzzle) return puzzleSetupPreviewFen;
    if (isComplete && hoverPly !== null && (moveListChapter ?? effectiveChapter) && totalMoves > 0) {
      return fenToCurrentFen(moveListChapter ?? effectiveChapter!, Math.min(Math.max(0, hoverPly), totalMoves));
    }
    if (freePlayFen != null) return freePlayFen;
    return currentFen;
  }, [vsComputer, vcFen, vcReviewPly, vcHistory, vcStartFen, puzzleSetupPreviewFen, hideEngineForStudentPuzzle, isComplete, hoverPly, effectiveChapter, moveListChapter, totalMoves, freePlayFen, currentFen]);

  const scenarioText = useMemo(() => {
    if (vsComputer && isVcGameOver) {
      return vcOutcome
        ? `${vcOutcome.title}. ${vcOutcome.subtitle}`
        : 'Oyun bitti.';
    }
    if (isInteractivePuzzle && isComplete) {
      return 'Bölüm tamamlandı. Sonraki bölüme geçebilir veya tekrar deneyebilirsiniz.';
    }
    if (effectiveChapter?.guidedPrompt?.trim()) return effectiveChapter.guidedPrompt.trim();
    if (effectiveChapter?.comment?.trim()) return effectiveChapter.comment.trim();
    if (isInteractivePuzzle && puzzlePlayNorm) {
      const turnCode = sideToMove(studyBoardFen) === 'white' ? 'w' : 'b';
      if (totalMoves === 0) {
        const atPuzzleStart = puzzlePlayNorm.startFen !== (effectiveChapter?.fen || DEFAULT_FEN);
        return atPuzzleStart
          ? 'Pozisyon hazır. Antrenör çözüm hamlesini kaydedene kadar bekleyin.'
          : 'Antrenör çözüm hattını kaydedene kadar bekleyin veya antrenörünüze yazın.';
      }
      const studentLabel = puzzlePlayNorm.studentColor === 'w' ? 'Beyaz' : 'Siyah';
      const opponentLabel = puzzlePlayNorm.studentColor === 'w' ? 'Siyah' : 'Beyaz';
      if (turnCode !== puzzlePlayNorm.studentColor) {
        return `${opponentLabel} hamlesini bilgisayar, antrenörün kaydettiği hatta göre oynuyor.`;
      }
      return `Sıra ${studentLabel} tarafında. Yalnızca ${studentLabel.toLowerCase()} taşları oynatın; ${opponentLabel.toLowerCase()} hamlesini bilgisayar yapacak.`;
    }
    return 'Bu pozisyonda en iyi devam yolunu bulun. Hamleleri tahtada sürükleyerek oynayın.';
  }, [
    effectiveChapter,
    isInteractivePuzzle,
    puzzlePlayNorm,
    vsComputer,
    isVcGameOver,
    vcOutcome,
    isComplete,
    totalMoves,
    studyBoardFen,
  ]);

  const turn = sideToMove(studyBoardFen);
  const studentTurnCode: 'w' | 'b' | null =
    studentPlaysColor === 'white' ? 'w' : studentPlaysColor === 'black' ? 'b' : null;
  /** `both`: her iki renk de oynanır; tek renge düşme ve motorun karşılık vermesi olmaz. */
  const effectiveStudentTurnCode: 'w' | 'b' | null = useMemo(() => {
    if (studentTurnCode) return studentTurnCode;
    return null;
  }, [studentTurnCode]);

  // ── Eval çubuğu: StudyPage (kulüp paneli) ile AYNI, kanıtlanmış yol ──
  // Çubuğu EngineAnalysis'in `onEvalBarChange`'i sürer (gerçek Stockfish değeri).
  // EngineAnalysis `hidden lg:flex` sarmalayıcıda olsa da React tüm ekranlarda mount eder
  // (yalnızca görsel gizlenir), bu yüzden çubuk her ekranda beslenir.
  // Motor çubuğu sürmüyorsa (bulmacada gizli, VS bilgisayar oynarken, mat/pat) materyal/terminal göster.
  const terminalEval = useMemo(() => getTerminalEval(studyBoardFen), [studyBoardFen]);
  /** Antrenör "Bilgisayar Analizi: Kapalı" seçtiyse motor, çubuk ve oklar gizlenir (öğrencinin kendi çalışması hariç). */
  const analysisAllowed = !!selectedStudy && (
    selectedStudy.computerAnalysis !== 'none'
    || (!!studentId && String(selectedStudy.createdByStudentId ?? '') === String(studentId))
    // Bilgisayara karşı maç bitti: sızacak çözüm yok, öğrenci maçını inceleyebilir
    || (vsComputer && isVcGameOver)
  );
  const evalBarMode = studyEvalBarMode(selectedStudy);
  const vcInProgress = vsComputer && !isVcGameOver;
  const evalBarAllowed =
    analysisAllowed && evalBarMode !== 'off' && (!vcInProgress || evalBarMode === 'always');
  const engineDrivesBar =
    !hideEngineForStudentPuzzle
    && boardSettings.showEvalBar
    && evalBarAllowed
    && !terminalEval;

  useEffect(() => {
    if (engineDrivesBar) return; // EngineAnalysis.onEvalBarChange çubuğu sürüyor
    if (terminalEval) {
      setEvalBar({
        whitePercent: terminalEvalToBarPercent(terminalEval),
        label: terminalEval.label,
        winningChances: terminalEval.kind === 'checkmate' ? (terminalEval.whiteAdvantage ? 1 : -1) : 0,
        pending: false,
      });
      return;
    }
    try {
      setEvalBar(materialEvalToBarDisplay(getEvaluationPawns(makeBuilderGame(studyBoardFen))));
    } catch {
      setEvalBar(OFF_EVAL_BAR);
    }
  }, [studyBoardFen, engineDrivesBar, terminalEval]);

  const progressKey = effectiveChapter ? `${selectedStudy?.id}_${effectiveChapter.id}` : null;
  const recordProgress = useCallback((key: string, idx: number) => {
    if (previewMode) return;
    setProgress(prev => {
      const next = { ...prev, [key]: Math.max(prev[key] ?? 0, idx) };
      saveProgress(next, studentId);
      return next;
    });
  }, [previewMode, studentId]);

  useEffect(() => {
    setProgress(loadProgress(studentId));
  }, [studentId]);

  useEffect(() => {
    setSquareMarks({}); setBoardArrows([]); setCircleMarks({}); setMarkBrush('off'); setHoverPly(null); setFeedback(null); setFeedbackText(null);
    setChapterSolved(false);
    setCurrentVariation(null);
    setLiveAnalysisNote(null);
    setLaMoveQuality(null);
    setLaHint(null);
    const now = Date.now();
    setChapterStartMs(now);
    setLastActionMs(now);
    setChapterMoveAnalysis([]);
    setVcReviewPly(null);
    setLastMoveSquares({});
    if (!effectiveChapter) { setCurrentMoveIndex(0); return; }
    setCurrentMoveIndex(0);
    setFreePlayFen(null);

    if (isLiveAnalysis && selectedStudy?.id && effectiveChapter.id && studentId) {
      const saved = readLiveAnalysisChapter(studentId, selectedStudy.id, effectiveChapter.id);
      setLiveSessionMoves(saved.current.moves);
      setLiveAttemptHistory(saved.attempts);
    } else {
      setLiveSessionMoves([]);
      setLiveAttemptHistory([]);
    }

    if (previewMode || !selectedStudy?.id || !effectiveChapter.id || !studentId) return;
    let cancelled = false;
    void loadStudyEvents(selectedStudy.id).then((events) => {
      if (cancelled) return;
      const rows = studyEventsToMoveAnalysis(
        events.filter(
          (event) =>
            String(event.studentId) === String(studentId)
            && event.chapterId === effectiveChapter.id,
        ),
      );
      if (rows.length === 0) return;
      setChapterMoveAnalysis(rows.filter((row) => row.isCorrect).map((row) => ({
        id: row.id,
        moveNo: row.moveNo,
        played: row.playedSan,
        expected: row.expectedSan,
        isCorrect: row.isCorrect,
        thinkMs: row.thinkMs,
        atIso: row.atIso,
      })));
    });
    return () => { cancelled = true; };
  }, [effectiveChapter?.id, totalMoves, studentPlaysColor, isLiveAnalysis, previewMode, selectedStudy?.id, studentId]);

  const puzzleSolutionKey = useMemo(
    () => `${puzzlePlayNorm?.startFen ?? ''}|${chapterMovesForUi.join('\u001f')}`,
    [puzzlePlayNorm?.startFen, chapterMovesForUi],
  );

  const isStudentTurnInPuzzle = useMemo(() => {
    if (!hideEngineForStudentPuzzle || !puzzlePlayNorm) return true;
    if (currentMoveIndex >= totalMoves) return false;
    const turnCode = sideToMove(studyBoardFen) === 'white' ? 'w' : 'b';
    return turnCode === puzzlePlayNorm.studentColor;
  }, [hideEngineForStudentPuzzle, puzzlePlayNorm, studyBoardFen, currentMoveIndex, totalMoves]);

  const puzzlePlayFen = useMemo(() => {
    if (!isInteractivePuzzle || !puzzlePlayNorm) return studyBoardFen;
    if (puzzleSetupPreviewFen && hideEngineForStudentPuzzle) {
      return fenAtPuzzleMoveIndex(
        puzzlePlayNorm.startFen,
        chapterMovesForUi,
        currentMoveIndex,
      );
    }
    return studyBoardFen;
  }, [
    isInteractivePuzzle,
    puzzlePlayNorm,
    studyBoardFen,
    puzzleSetupPreviewFen,
    hideEngineForStudentPuzzle,
    currentMoveIndex,
    chapterMovesForUi,
  ]);

  const boardGameOutcome = useMemo(() => {
    if (hideEngineForStudentPuzzle) return null;
    return describeGameOutcomeFromFen(studyBoardFen);
  }, [studyBoardFen, hideEngineForStudentPuzzle]);

  /** Bulmacada gizli; bilgisayara karşı ve normal çalışmada tahta yanında avantaj çubuğu */
  const showEvalBar = !hideEngineForStudentPuzzle && boardSettings.showEvalBar && evalBarAllowed;
  const engineEnabled = analysisAllowed && boardSettings.showEngineAnalysis;

  /** Motor paneli tek yerde çalışır: geniş ekranda sağ sütun, tablet/telefonda tahtanın altı. */
  const isLgUp = useMediaQuery('(min-width: 1024px)');
  const enginePanel = !hideEngineForStudentPuzzle && analysisAllowed && (!vcInProgress || evalBarAllowed) ? (
    // Maç sürerken yalnızca çubuk beslenir; hamle önerileri öğrenciye gösterilmez.
            <div className={vcInProgress ? 'hidden' : 'contents'}>
            <EngineAnalysis
              fen={studyBoardFen}
              enabled={
                engineEnabled
                || boardSettings.showEvalBar
                || boardSettings.showBestMoveArrows
                || boardSettings.showVariationArrows
              }
              onToggle={() => updateBoardSettings(engineMasterTogglePatch(boardSettings))}
              onHoverMove={setEngineHoverMove}
              onTopMoveUpdate={setEngineTopMove}
              onEvalBarChange={boardSettings.showEvalBar && evalBarAllowed ? setEvalBar : undefined}
              onOpenBoardPrefs={() => setShowStudySettings(true)}
            />
            </div>
  ) : !hideEngineForStudentPuzzle && !vcInProgress && selectedStudy && !analysisAllowed ? (
    <p className="px-4 py-3 text-xs text-slate-400 leading-relaxed">Antrenörünüz bu çalışmada bilgisayar analizini kapatmış.</p>
  ) : null;

  const matedKingHighlight = useMemo(() => {
    const sq = matedKingSquareFromFen(studyBoardFen);
    if (!sq) return {} as Record<string, React.CSSProperties>;
    const key = String(sq).toLowerCase();
    return {
      [key]: {
        boxShadow: 'inset 0 0 0 3px rgba(239,68,68,0.95)',
        backgroundColor: 'rgba(220,38,38,0.28)',
      } as React.CSSProperties,
    };
  }, [studyBoardFen]);

  const studentMainMergedSquareStyles = useMemo(() => {
    return {
      ...lastMoveSquares,
      ...optionSquares,
      ...clickMoveSquares,
      ...squareMarksToStyles(circleMarks as any),
      ...matedKingHighlight,
      ...(boardSettings.showThreats ? computeThreatOverlay(studyBoardFen).squareStyles : {}),
    };
  }, [lastMoveSquares, optionSquares, clickMoveSquares, circleMarks, matedKingHighlight, boardSettings.showThreats, studyBoardFen]);

  const studentThreatArrows = useMemo(
    () => (boardSettings.showThreats ? computeThreatOverlay(studyBoardFen).arrows : []),
    [boardSettings.showThreats, studyBoardFen],
  );

  const formatDuration = useCallback((ms: number) => {
    const totalSec = Math.max(0, Math.round(ms / 1000));
    const minutes = Math.floor(totalSec / 60);
    const seconds = totalSec % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }, []);

  const totalThinkMs = useMemo(() => Math.max(0, Date.now() - chapterStartMs), [chapterStartMs, chapterMoveAnalysis.length]);
  const totalCorrectThinkMs = useMemo(
    () => chapterMoveAnalysis.filter((x) => x.isCorrect).reduce((sum, x) => sum + x.thinkMs, 0),
    [chapterMoveAnalysis]
  );
  const totalWrongThinkMs = useMemo(
    () => chapterMoveAnalysis.filter((x) => !x.isCorrect).reduce((sum, x) => sum + x.thinkMs, 0),
    [chapterMoveAnalysis]
  );
  const studentBottomAnalysisEntries = useMemo(
    () => chapterMoveAnalysis.map((item) => ({
      id: item.id,
      moveNo: item.moveNo,
      playedSan: item.played,
      expectedSan: item.expected,
      isCorrect: item.isCorrect,
      thinkMs: item.thinkMs,
      atIso: item.atIso,
    })),
    [chapterMoveAnalysis]
  );

  useEffect(() => {
    if (!effectiveChapter || vsComputer || isComplete || totalMoves === 0) return;
    if (isLiveAnalysis || isInteractivePuzzle) return;
    if (effectiveStudentTurnCode == null) return;
    const fenAtIndex = fenToCurrentFen(effectiveChapter, currentMoveIndex);
    const turnCode = sideToMove(fenAtIndex) === 'white' ? 'w' : 'b';
    if (turnCode === effectiveStudentTurnCode) return;
    if (autoReplyTimer.current) clearTimeout(autoReplyTimer.current);
    autoReplyTimer.current = setTimeout(() => {
      setCurrentMoveIndex((i) => Math.min(totalMoves, i + 1));
      setLastActionMs(Date.now());
    }, 420);
    return () => {
      if (autoReplyTimer.current) clearTimeout(autoReplyTimer.current);
    };
  }, [effectiveChapter, currentMoveIndex, totalMoves, effectiveStudentTurnCode, isComplete, vsComputer, isLiveAnalysis, isInteractivePuzzle]);

  const showFeedback = useCallback((f: Feedback, text?: string | null) => {
    setFeedback(f);
    setFeedbackText(text ?? null);
    if (f === 'solved') setChapterSolved(true);
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    if (f === 'correct') feedbackTimer.current = setTimeout(() => { setFeedback(null); setFeedbackText(null); }, 1200);
    else if (f === 'wrong') feedbackTimer.current = setTimeout(() => { setFeedback(null); setFeedbackText(null); }, 3500);
  }, []);

  /** Hamle bul: karşı rengi öğrenci oynatmaz; antrenörün kaydettiği hamleyi bilgisayar uygular. */
  useEffect(() => {
    if (!hideEngineForStudentPuzzle || !puzzlePlayNorm || isComplete) return;
    if (currentMoveIndex >= totalMoves || totalMoves === 0) return;

    const fenBefore = fenAtPuzzleMoveIndex(
      puzzlePlayNorm.startFen,
      chapterMovesForUi,
      currentMoveIndex,
    );
    const turnCode = sideToMove(fenBefore) === 'white' ? 'w' : 'b';
    if (turnCode === puzzlePlayNorm.studentColor) return;

    const san = chapterMovesForUi[currentMoveIndex];
    if (!san) return;

    let cancelled = false;
    if (autoReplyTimer.current) clearTimeout(autoReplyTimer.current);
    autoReplyTimer.current = setTimeout(() => {
      if (cancelled) return;
      const game = makeBuilderGame(fenBefore);
      const played = applyPuzzleMove(game, san);
      if (!played) {
        setLaHint('Kayıtlı rakip hamlesi bu pozisyonda oynanamadı. Antrenörünüze bildirin.');
        return;
      }
      const nextIdx = currentMoveIndex + 1;
      setFreePlayFen(null);
      setCurrentMoveIndex(nextIdx);
      setLastMoveSquares(lastMoveHighlightFromSan(fenBefore, played.san || san));
      setLastActionMs(Date.now());
      setBoardArrows([]);
      setCircleMarks({});
      setOptionSquares({});
      setClickMoveSquares({});
      setMoveFrom(null);
      logStudyEvent({
        studyId: selectedStudy?.id,
        chapterId: effectiveChapter?.id ?? selectedChapter?.id,
        studentId,
        moveIndex: currentMoveIndex,
        expectedMove: COMPUTER_MOVE_LABEL,
        playedMove: played.san || san,
        result: 'correct',
        thinkMs: 0,
      });
      if (nextIdx >= totalMoves) {
        const outcome = describeGameOutcomeFromFen(game.fen());
        showFeedback(
          'solved',
          outcome
            ? `${outcome.title}! ${outcome.subtitle}`
            : 'Tebrikler! Bu bölümü tamamladınız.',
        );
        recordProgress(progressKey ?? '', 100);
      }
    }, 520);

    return () => {
      cancelled = true;
      if (autoReplyTimer.current) clearTimeout(autoReplyTimer.current);
    };
  }, [
    hideEngineForStudentPuzzle,
    puzzlePlayNorm,
    isComplete,
    currentMoveIndex,
    totalMoves,
    chapterMovesForUi,
    showFeedback,
    recordProgress,
    progressKey,
    selectedStudy?.id,
    effectiveChapter?.id,
    selectedChapter?.id,
    studentId,
  ]);

  const getBestMoveWithTimeout = useCallback(async (
    fen: string,
    level: number,
    timeoutMs: number,
    opts?: { movetimeMs?: number; searchDepth?: number },
  ) => {
    // Dış yarış zaman aşımı, motorun kendi iç sert zaman aşımından (bkz.
    // stockfishHardTimeoutMs) KISA olursa gerçek Stockfish sonucu her seferinde
    // boşa düşer: dış yarış kazanır, zayıf yerel motora düşülür, gerçek motor
    // ise arka planda askıda kalmaya devam eder. Çağıranın verdiği süre ile
    // motorun gerçekte ihtiyaç duyacağı süreden büyük olanını kullanıyoruz.
    const safeTimeoutMs = Math.max(
      timeoutMs,
      stockfishHardTimeoutMs(opts?.movetimeMs ?? timeoutMs, opts?.searchDepth) + 500,
    );
    const timeout = new Promise<string | null>((resolve) => setTimeout(() => resolve(null), safeTimeoutMs));
    try {
      const g = makeBuilderGame(fen);
      const best = await Promise.race([getBestMoveAsync(g, level, opts), timeout]);
      if (best) return best;
    } catch {}
    try {
      return getBestMove(makeBuilderGame(fen), level) ?? null;
    } catch {
      return null;
    }
  }, []);

  const estimateMoveQuality = useCallback(async (fenBefore: string, playedSan: string) => {
    if (!effectiveChapter) return;
    setLaAnalyzing(true);
    try {
      const base = makeBuilderGame(fenBefore);
      const bestSan = await getBestMoveAsync(base, 8);
      if (!bestSan) { setLaMoveQuality(null); return; }
      const bestPos = makeBuilderGame(fenBefore);
      bestPos.move(bestSan);
      const playedPos = makeBuilderGame(fenBefore);
      playedPos.move(playedSan);
      const bestEval = await getEvaluationPawnsAsync(bestPos);
      const playedEval = await getEvaluationPawnsAsync(playedPos);
      const side = base.turn();
      const sign = side === 'w' ? 1 : -1;
      const cpLoss = Math.round((bestEval - playedEval) * 100 * sign);
      let label = 'İyi';
      let color = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
      if (cpLoss >= 250) { label = 'Blunder'; color = 'bg-rose-500/20 text-rose-300 border-rose-500/30'; }
      else if (cpLoss >= 120) { label = 'Hata'; color = 'bg-orange-500/20 text-orange-300 border-orange-500/30'; }
      else if (cpLoss >= 60) { label = 'İsabetsiz'; color = 'bg-amber-500/20 text-amber-300 border-amber-500/30'; }
      setLaMoveQuality({ label: `${label} (${cpLoss}cp)`, bestSan, color });
      setLaHint(`En iyi hamle: ${bestSan}`);
    } catch {
      setLaMoveQuality(null);
    } finally {
      setLaAnalyzing(false);
    }
  }, [effectiveChapter]);

  const requestHint = useCallback(async () => {
    if (!effectiveChapter) return;
    setLaHintThinking(true);
    try {
      setBoardArrows([]);
      setCircleMarks({});
      setOptionSquares({});
      setClickMoveSquares({});
      setMoveFrom(null);

      const fenForHint =
        hideEngineForStudentPuzzle && puzzlePlayNorm ? puzzlePlayFen : studyBoardFen;

      let highlightFrom: string | null = null;
      let highlightTo: string | null = null;
      let hintSan = '';

      if (effectiveChapter.interactiveType === 'liveAnalysis') {
        const g = makeBuilderGame(fenForHint);
        const legalVerbose = g.moves({ verbose: true }) as Array<{ from: string; to: string; san: string }>;
        if (!legalVerbose.length) {
          setLaHint('Hamle yok.');
          return;
        }
        const bestSan = await getBestMoveAsync(g, 8);
        if (!bestSan) {
          setLaHint('İpucu bulunamadı.');
          return;
        }
        const gBest = makeBuilderGame(fenForHint);
        const bestApplied = gBest.move(bestSan);
        highlightFrom = bestApplied?.from ?? null;
        highlightTo = bestApplied?.to ?? null;
        hintSan = bestApplied?.san ?? bestSan;
      } else {
        const expectedRaw = chapterMovesForUi[currentMoveIndex];
        if (!expectedRaw) {
          setLaHint('Beklenen hamle yok.');
          return;
        }
        const squares = resolveExpectedMoveSquares(fenForHint, expectedRaw);
        if (!squares) {
          setLaHint(`Bu pozisyonda "${expectedRaw}" oynanamıyor. Antrenörünüze bildirin.`);
          return;
        }
        highlightFrom = squares.from;
        highlightTo = squares.to;
        hintSan = squares.san;
      }

      if (!highlightFrom || !highlightTo) {
        setLaHint('İpucu bulunamadı.');
        return;
      }

      // İpucu cevabı vermez: yalnızca oynanacak taş gösterilir. Cevap için "Çözümü uygula" var.
      const piece = makeBuilderGame(fenForHint).get(highlightFrom as Square);
      const hintText = `İpucu: Oynamanız gereken taş ${PIECE_NAME_TR[piece?.type ?? ''] ?? ''} (${highlightFrom})`;
      setOptionSquares({
        [highlightFrom]: {
          backgroundColor: 'rgba(45, 212, 191, 0.42)',
          boxShadow: 'inset 0 0 0 3px rgba(45, 212, 191, 0.85)',
        },
      });
      setLaHint(hintText);
      logStudyEvent({
        studyId: selectedStudy?.id,
        chapterId: effectiveChapter?.id ?? selectedChapter?.id,
        studentId,
        moveIndex: currentMoveIndex,
        expectedMove: HINT_MOVE_LABEL,
        playedMove: hintSan || hintText,
        result: 'solution',
        thinkMs: Math.max(0, Date.now() - lastActionMs),
      });
    } catch {
      setLaHint('İpucu alınamadı.');
    } finally {
      setLaHintThinking(false);
    }
  }, [
    effectiveChapter,
    selectedChapter?.id,
    selectedStudy?.id,
    studentId,
    lastActionMs,
    studyBoardFen,
    puzzlePlayFen,
    hideEngineForStudentPuzzle,
    puzzlePlayNorm,
    currentMoveIndex,
    chapterMovesForUi,
  ]);

  const showSolution = useCallback(async () => {
    if (!effectiveChapter || isLiveAnalysis) return;
    const fenForHint =
      hideEngineForStudentPuzzle && puzzlePlayNorm ? puzzlePlayFen : studyBoardFen;
    const expectedRaw = chapterMovesForUi[currentMoveIndex];
    if (!expectedRaw) {
      setLaHint('Çözüm hamlesi yok.');
      return;
    }
    const squares = resolveExpectedMoveSquares(fenForHint, expectedRaw);
    if (!squares) {
      setLaHint(`Çözüm uygulanamadı (${expectedRaw}).`);
      await requestHint();
      return;
    }

    setBoardArrows([
      {
        startSquare: squares.from,
        endSquare: squares.to,
        color: 'rgba(52, 211, 153, 0.95)',
      },
    ]);
    setOptionSquares({
      [squares.from]: {
        backgroundColor: 'rgba(45, 212, 191, 0.42)',
        boxShadow: 'inset 0 0 0 3px rgba(45, 212, 191, 0.85)',
      },
      [squares.to]: {
        backgroundColor: 'rgba(52, 211, 153, 0.5)',
        boxShadow: 'inset 0 0 0 3px rgba(16, 185, 129, 0.95)',
      },
    });
    setCircleMarks({ [squares.to]: true });
    setLaHint(`Çözüm uygulanıyor: ${squares.san}`);

    window.setTimeout(() => {
      applyingSolutionRef.current = true;
      const ok = pieceDropRef.current({
        sourceSquare: squares.from,
        targetSquare: squares.to,
      });
      applyingSolutionRef.current = false;
      if (!ok) {
        setMoveFrom(squares.from);
        setLaHint(
          `Çözüm: ${squares.san} — önce ${squares.from.toUpperCase()} taşını, sonra ${squares.to.toUpperCase()} karesini tıklayın`,
        );
      }
    }, 60);
  }, [
    effectiveChapter,
    isLiveAnalysis,
    hideEngineForStudentPuzzle,
    puzzlePlayNorm,
    puzzlePlayFen,
    studyBoardFen,
    chapterMovesForUi,
    currentMoveIndex,
    requestHint,
  ]);

  const persistChapterPracticeLogs = useCallback((entries: ChapterMoveAnalysisItem[]) => {
    if (previewMode || !studentId || !selectedStudy?.id || !effectiveChapter?.id) return;
    const logEntries = entries.map((item) => ({
      id: item.id,
      chapterId: effectiveChapter.id,
      moveNo: item.moveNo,
      playedSan: item.played,
      expectedSan: item.expected,
      isCorrect: item.isCorrect,
      thinkMs: item.thinkMs,
      atIso: item.atIso,
    }));
    void appendStudyPracticeLogs({
      studyId: selectedStudy.id,
      studentId: String(studentId),
      chapterId: effectiveChapter.id,
      entries: logEntries,
    });
    setStudies((prev) => {
      const next = prev.map((study) => {
        if (study.id !== selectedStudy.id) return study;
        return {
          ...study,
          practiceLogs: {
            ...(study.practiceLogs ?? {}),
            [studentId]: mergePracticeLogEntries(study.practiceLogs?.[studentId], effectiveChapter.id, logEntries),
          },
        };
      });
      const updated = next.find((study) => study.id === selectedStudy.id);
      if (updated && canWriteSupabase()) void saveStudyAsync(updated);
      return next;
    });
  }, [previewMode, studentId, selectedStudy?.id, effectiveChapter?.id]);

  const pushStudyChatMessage = useCallback((studyId: string, msg: StudyChatMessage, opts?: { forceSync?: boolean }) => {
    setStudies(prev => {
      const next = prev.map(s => s.id === studyId
        ? {
            ...s,
            syncEnabled: opts?.forceSync ? true : s.syncEnabled,
            chatMessages: [...(s.chatMessages ?? []), msg],
          }
        : s
      );
      const updated = next.find(s => s.id === studyId);
      if (updated) void saveStudyAsync(updated);
      return next;
    });
  }, []);

  const canUseChat = useMemo(() => {
    if (!selectedStudy) return false;
    return selectedStudy.chat === 'everyone' || selectedStudy.chat === 'members';
  }, [selectedStudy]);

  const sendChat = useCallback(() => {
    if (!selectedStudy) return;
    const t = chatInput.trim();
    if (!t) return;
    const msg: StudyChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user: studentName,
      text: t,
      timestamp: new Date().toISOString(),
    };
    pushStudyChatMessage(selectedStudy.id, msg, { forceSync: true });
    setChatInput('');
  }, [selectedStudy, chatInput, pushStudyChatMessage, studentName]);

  const sendLiveAnalysisNote = useCallback(() => {
    if (!selectedStudy || !effectiveChapter) return;
    const t = replyToCoach.trim();
    if (!t) return;
    const chapterLabel = `Bölüm ${selectedChapterIndex + 1} · ${effectiveChapter.title || '—'}`;
    const msg: StudyChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user: `${studentName} (Canlı Analiz)`,
      text: `[LIVE_NOTE][CHAPTER:${effectiveChapter.id}][CHAPTER_LABEL:${chapterLabel}]\n${t}`,
      timestamp: new Date().toISOString(),
    };
    pushStudyChatMessage(selectedStudy.id, msg, { forceSync: true });
    setReplyToCoach('');
    setLiveAnalysisNote(selectedStudy.syncEnabled === false ? 'Not gönderildi (SYNC otomatik açıldı).' : 'Not gönderildi.');
    setTimeout(() => setLiveAnalysisNote(null), 2500);
  }, [selectedStudy, effectiveChapter, selectedChapterIndex, replyToCoach, pushStudyChatMessage, studentName]);

  const sendLiveNoteFromBottom = useCallback((text: string) => {
    if (!selectedStudy || !effectiveChapter) return;
    const t = text.trim();
    if (!t) return;
    const chapterLabel = `Bölüm ${selectedChapterIndex + 1} · ${effectiveChapter.title || '—'}`;
    const msg: StudyChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user: `${studentName} (Canlı Analiz)`,
      text: `[LIVE_NOTE][CHAPTER:${effectiveChapter.id}][CHAPTER_LABEL:${chapterLabel}]\n${t}`,
      timestamp: new Date().toISOString(),
    };
    pushStudyChatMessage(selectedStudy.id, msg, { forceSync: true });
    setLiveAnalysisNote('Not gönderildi.');
    setTimeout(() => setLiveAnalysisNote(null), 2500);
  }, [selectedStudy, effectiveChapter, selectedChapterIndex, pushStudyChatMessage, studentName]);

  const pushLiveSessionMove = useCallback((san: string, truncateFromIndex?: number) => {
    if (!selectedStudy?.id || !effectiveChapter?.id || !studentId) return;
    const next = appendLiveAnalysisMove(
      studentId,
      selectedStudy.id,
      effectiveChapter.id,
      san,
      truncateFromIndex,
    );
    setLiveSessionMoves(next.current.moves);
    setLiveAttemptHistory(next.attempts);
  }, [selectedStudy?.id, effectiveChapter?.id, studentId]);

  const restartLiveAnalysis = useCallback(() => {
    if (!selectedStudy?.id || !effectiveChapter?.id || !studentId) {
      setLiveSessionMoves([]);
      setCurrentMoveIndex(0);
      setFreePlayFen(null);
      return;
    }
    const next = startNewLiveAnalysisAttempt(studentId, selectedStudy.id, effectiveChapter.id);
    setLiveSessionMoves(next.current.moves);
    setLiveAttemptHistory(next.attempts);
    setCurrentMoveIndex(0);
    setFreePlayFen(null);
    setFeedback(null);
    setFeedbackText(null);
    setLaHint(null);
    setChapterMoveAnalysis([]);
  }, [selectedStudy?.id, effectiveChapter?.id, studentId]);

  useEffect(() => {
    if (!isLiveAnalysis || vsComputer) return;
    if (effectiveStudentTurnCode == null) return;
    const turnCode: 'w' | 'b' = sideToMove(studyBoardFen) === 'white' ? 'w' : 'b';
    if (turnCode === effectiveStudentTurnCode) return;
    if (laReplyThinking) return;
    if (laAutoReplyTimer.current) return;

    laAutoReplyTimer.current = setTimeout(() => {
      setLaReplyThinking(true);
      setLaHint('Motor en iyi hamleyi düşünüyor...');
      const sid = selectedStudy?.id;
      const cid = effectiveChapter?.id;
      (async () => {
        try {
          const best = await getBestMoveWithTimeout(studyBoardFen, 18, 3000);
          if (!best) return;
          const g2 = makeBuilderGame(studyBoardFen);
          const mv = g2.move(best);
          if (!mv) return;
          setFreePlayFen(g2.fen());
          pushLiveSessionMove(mv.san, liveSessionMoves.length);
          setCurrentMoveIndex(i => i + 1);
          setLastActionMs(Date.now());
          setLaHint(`En iyi hamle: ${best}`);
        } finally {
          setLaReplyThinking(false);
          laAutoReplyTimer.current = null;
        }
      })().catch(() => {
        setLaReplyThinking(false);
        laAutoReplyTimer.current = null;
      });
    }, 50);

    return () => {
      if (laAutoReplyTimer.current) {
        clearTimeout(laAutoReplyTimer.current);
        laAutoReplyTimer.current = null;
      }
    };
  }, [isLiveAnalysis, vsComputer, effectiveStudentTurnCode, studyBoardFen, laReplyThinking, pushLiveSessionMove, liveSessionMoves.length, getBestMoveWithTimeout]);

  const handlePieceDrop = useCallback(function self({ sourceSquare, targetSquare, piece }: { piece?: any; sourceSquare: string; targetSquare: string | null }): boolean {
    if (!sourceSquare || !targetSquare) return false;
    if (sourceSquare === targetSquare) return false;
    if (!effectiveChapter) return false;
    if (!puzzleBoardInteraction && !studentMoveEnabled) {
      showFeedback('wrong', 'Taş oynatma kapalı');
      return false;
    }
    if (isInteractivePuzzle && puzzlePlayNorm && totalMoves === 0) {
      showFeedback('wrong', 'Antrenör henüz çözüm hattını kaydetmedi');
      return false;
    }
    setBoardArrows([]);
    setCircleMarks({});
    setOptionSquares({});
    setClickMoveSquares({});
    setMoveFrom(null);

    // ── LIVE ANALYSIS ────────────────────────────────────────────────────────
    if (isLiveAnalysis) {
      if (effectiveStudentTurnCode != null) {
        const turnCode = sideToMove(studyBoardFen) === 'white' ? 'w' : 'b';
        if (turnCode !== effectiveStudentTurnCode) {
          showFeedback('wrong', 'Sıra sende değil');
          return false;
        }
      }
      const beforeFen = studyBoardFen;
      const now = Date.now();
      const thinkMs = Math.max(0, now - lastActionMs);
      if (promoGuard(beforeFen, sourceSquare, targetSquare, () => { self({ sourceSquare, targetSquare, piece }); })) return false;
      try {
        const game = makeBuilderGame(beforeFen);
        const result = game.move({ from: sourceSquare as any, to: targetSquare as any, promotion: promo() });
        if (!result) { showFeedback('wrong'); return false; }
        setLastActionMs(now);
        void estimateMoveQuality(beforeFen, result.san);

        setFreePlayFen(game.fen());
        pushLiveSessionMove(
          result.san ?? result.lan ?? `${sourceSquare}-${targetSquare}`,
          currentMoveIndex,
        );

        setCurrentMoveIndex(i => i + 1);
        logStudyEvent({
          studyId: selectedStudy?.id,
          chapterId: effectiveChapter?.id ?? selectedChapter?.id,
          studentId,
          moveIndex: currentMoveIndex,
          expectedMove: null,
          playedMove: result.san ?? result.lan ?? `${sourceSquare}-${targetSquare}`,
          result: 'correct',
          thinkMs,
        });
        showFeedback('correct');
        return true;
      } catch { showFeedback('wrong'); return false; }
    }

    // ── INTERACTIVE PUZZLE ─────────────────────────────────────────────────────
    if (isInteractivePuzzle && !isComplete && currentMoveIndex < totalMoves && puzzlePlayNorm) {
      const playFen = puzzlePlayFen;
      const turnCode = sideToMove(playFen) === 'white' ? 'w' : 'b';
      if (turnCode !== puzzlePlayNorm.studentColor) {
        setLaHint('Bu rengi bilgisayar oynatır. Sıra size gelince kendi taşınızı oynatın.');
        return false;
      }

      const expectedSan = chapterMovesForUi[currentMoveIndex] ?? '';
      
      if (promoGuard(playFen, sourceSquare, targetSquare, () => { self({ sourceSquare, targetSquare, piece }); })) return false;
      try {
        const match = dropMatchesSolutionMove(playFen, sourceSquare, targetSquare, expectedSan);
        if (!match.ok) {
          const now = Date.now();
          const thinkMs = Math.max(0, now - lastActionMs);
          setLastActionMs(now);
          let attemptedSan = `${sourceSquare}-${targetSquare}`;
          try {
            const attempted = makeBuilderGame(playFen).move({
              from: sourceSquare as any,
              to: targetSquare as any,
              promotion: promo(),
            });
            if (attempted?.san) attemptedSan = attempted.san;
          } catch { /* yasal olmayan deneme — kare çifti kalsın */ }
          setChapterMoveAnalysis((prev) => {
            const next = [
              ...prev,
              {
                id: `${now}-${prev.length}`,
                moveNo: Math.floor(currentMoveIndex / 2) + 1,
                played: attemptedSan,
                expected: expectedSan || 'variation',
                isCorrect: false,
                thinkMs,
                atIso: new Date(now).toISOString(),
              },
            ];
            persistChapterPracticeLogs(next);
            return next;
          });
          logStudyEvent({
            studyId: selectedStudy?.id,
            chapterId: effectiveChapter?.id ?? selectedChapter?.id,
            studentId,
            moveIndex: currentMoveIndex,
            expectedMove: expectedSan || 'variation',
            playedMove: attemptedSan,
            result: 'wrong',
            thinkMs,
          });
          showFeedback('wrong');
          return false;
        }

        const game = makeBuilderGame(playFen);
        const result = game.move({ from: sourceSquare as any, to: targetSquare as any, promotion: promo() });
        if (!result) { showFeedback('wrong'); return false; }
        const now = Date.now();
        const thinkMs = Math.max(0, now - lastActionMs);
        const playedSan = result.san ?? result.lan ?? `${sourceSquare}-${targetSquare}`;

        setLastActionMs(now);
        const nextIdx = currentMoveIndex + 1;
        const boardFenAfter = game.fen();
        setChapterMoveAnalysis((prev) => {
          const next = [
            ...prev,
            {
              id: `${now}-${prev.length}`,
              moveNo: Math.floor(currentMoveIndex / 2) + 1,
              played: playedSan,
              expected: expectedSan || 'variation',
              isCorrect: true,
              thinkMs,
              atIso: new Date(now).toISOString(),
            },
          ];
          persistChapterPracticeLogs(next);
          return next;
        });

        const appliedSolution = applyingSolutionRef.current;
        logStudyEvent({
          studyId: selectedStudy?.id,
          chapterId: effectiveChapter?.id ?? selectedChapter?.id,
          studentId,
          moveIndex: currentMoveIndex,
          expectedMove: appliedSolution ? SOLUTION_APPLY_LABEL : (expectedSan || 'variation'),
          playedMove: playedSan,
          result: appliedSolution || nextIdx >= totalMoves ? 'solution' : 'correct',
          thinkMs,
        });

        setFreePlayFen(null);
        setCurrentMoveIndex(nextIdx);
        setLastMoveSquares(lastMoveHighlightFromSan(playFen, playedSan));

        if (nextIdx >= totalMoves) {
          const outcome = describeGameOutcomeFromFen(boardFenAfter);
          showFeedback(
            'solved',
            outcome
              ? `${outcome.title}! ${outcome.subtitle}`
              : 'Tebrikler! Bu bölümü tamamladınız.',
          );
          recordProgress(progressKey ?? '', 100);
        } else {
          recordProgress(
            progressKey ?? '',
            Math.min(99, Math.round((nextIdx / Math.max(1, totalMoves)) * 100)),
          );
          showFeedback('correct');
        }
        return true;
      } catch (e) {
        console.error('Puzzle move error:', e);
        showFeedback('wrong');
        return false;
      }
    }

    // ── DIRECT / SANDBOX / TAMAMLANMIŞ ──────────────────────────────────────────
    if (effectiveStudentTurnCode != null) {
      const turnCode = sideToMove(studyBoardFen) === 'white' ? 'w' : 'b';
      if (turnCode !== effectiveStudentTurnCode) {
        showFeedback('wrong', 'Sıra sende değil');
        return false;
      }
    }
    if (promoGuard(studyBoardFen, sourceSquare, targetSquare, () => { self({ sourceSquare, targetSquare, piece }); })) return false;
    try {
      const game = makeBuilderGame(studyBoardFen);
      const result = game.move({ from: sourceSquare as any, to: targetSquare as any, promotion: promo() });
      if (!result) return false;
      setFreePlayFen(game.fen());
      setLastActionMs(Date.now());
      return true;
    } catch {
      return false;
    }
  }, [selectedStudy, effectiveChapter, selectedChapter, chapterMovesForUi, currentMoveIndex, totalMoves, isComplete, isInteractive, isLiveAnalysis, showFeedback, recordProgress, effectiveStudentTurnCode, lastActionMs, studentId, studyBoardFen, puzzlePlayFen, estimateMoveQuality, pushLiveSessionMove, progressKey, studentMoveEnabled, puzzlePlayNorm, isInteractivePuzzle, persistChapterPracticeLogs, hideEngineForStudentPuzzle, puzzleBoardInteraction, promoGuard]);
  pieceDropRef.current = handlePieceDrop;

  const boardFenForInteraction = useMemo(() => {
    if (hideEngineForStudentPuzzle && puzzlePlayNorm) return puzzlePlayFen;
    return studyBoardFen;
  }, [hideEngineForStudentPuzzle, puzzlePlayNorm, puzzlePlayFen, studyBoardFen]);

  const refreshClickMoveOptions = useCallback((square: string) => {
    try {
      const g = makeBuilderGame(boardFenForInteraction);
      const moves = g.moves({ square: square as any, verbose: true }) as Array<{ to: string }>;
      const styles: Record<string, React.CSSProperties> = {
        [square]: { backgroundColor: 'rgba(255, 255, 0, 0.42)' },
      };
      for (const m of moves) {
        styles[m.to] = {
          background: 'radial-gradient(circle, rgba(0,0,0,.18) 20%, transparent 20%)',
          borderRadius: '50%',
        };
      }
      setClickMoveSquares(styles);
    } catch {
      setClickMoveSquares({});
    }
  }, [boardFenForInteraction]);

  const handleStudyBoardClick = useCallback((square: string) => {
    if (!boardDraggingEnabled || !square) return;
    const studentColor = hideEngineForStudentPuzzle && puzzlePlayNorm
      ? puzzlePlayNorm.studentColor
      : null;
    const canSelectPiece = (piece: { color?: string } | null | undefined, turn: string) => {
      if (!piece || piece.color !== turn) return false;
      if (studentColor && (turn !== studentColor || piece.color !== studentColor)) return false;
      return true;
    };
    if (moveFrom) {
      const moved = vsComputer
        ? vcDropRef.current({ sourceSquare: moveFrom, targetSquare: square })
        : handlePieceDrop({ sourceSquare: moveFrom, targetSquare: square });
      if (moved) {
        setMoveFrom(null);
        setClickMoveSquares({});
        return;
      }
      try {
        const g = makeBuilderGame(boardFenForInteraction);
        const piece = g.get(square as any);
        const turn = g.turn();
        if (canSelectPiece(piece, turn)) {
          setMoveFrom(square);
          refreshClickMoveOptions(square);
          return;
        }
      } catch { /* ignore */ }
      setMoveFrom(null);
      setClickMoveSquares({});
      return;
    }
    try {
      const g = makeBuilderGame(boardFenForInteraction);
      const piece = g.get(square as any);
      const turn = g.turn();
      if (canSelectPiece(piece, turn)) {
        setMoveFrom(square);
        refreshClickMoveOptions(square);
      }
    } catch { /* ignore */ }
  }, [boardDraggingEnabled, moveFrom, handlePieceDrop, boardFenForInteraction, refreshClickMoveOptions, hideEngineForStudentPuzzle, puzzlePlayNorm, vsComputer]);

  const puzzleBranchChoices = useMemo(() => {
    // Öğrenci bulmacasında sync ağacındaki deneme varyasyonları gösterilmez.
    return [];
  }, []);

  const restartPuzzleChapter = useCallback(() => {
    setCurrentMoveIndex(0);
    setCurrentVariation(null);
    setFeedback(null);
    setFeedbackText(null);
    setChapterSolved(false);
    setFreePlayFen(null);
    setHoverPly(null);
    setLaHint(null);
    setChapterMoveAnalysis([]);
    setBoardArrows([]);
    setCircleMarks({});
    setOptionSquares({});
    setClickMoveSquares({});
    setMoveFrom(null);
    setLastMoveSquares({});
    const now = Date.now();
    setChapterStartMs(now);
    setLastActionMs(now);
    if (progressKey) {
      setProgress((prev) => {
        const cur = prev[progressKey] ?? 0;
        if (cur >= 100) return prev;
        const next = { ...prev, [progressKey]: 0 };
        saveProgress(next, studentId);
        return next;
      });
    }
  }, [progressKey, studentId]);

  const handlePuzzleBranchPick = useCallback((san: string) => {
    const exp = resolveExpectedMoveSquares(studyBoardFen, san);
    if (!exp) {
      showFeedback('wrong');
      return;
    }
    handlePieceDrop({ sourceSquare: exp.from, targetSquare: exp.to });
  }, [studyBoardFen, handlePieceDrop, showFeedback]);

  useEffect(() => () => {
    if (autoReplyTimer.current) clearTimeout(autoReplyTimer.current);
    if (laAutoReplyTimer.current) clearTimeout(laAutoReplyTimer.current);
  }, []);

  const goNextChapter = useCallback(() => {
    if (!selectedStudy) return;
    const next = selectedChapterIndex + 1;
    if (next < selectedStudy.chapters.length) selectChapterIndex(next);
  }, [selectedStudy, selectedChapterIndex, selectChapterIndex]);

  const restartVcGame = useCallback(() => {
    if (!effectiveChapter) return;
    setVcHistory([]);
    setVcFen(vcStartFen);
    setCurrentMoveIndex(0);
    setVcReviewPly(null);
    setVcManualGameOver(false);
    setLastMoveSquares({});
    setFeedback(null);
    setFeedbackText(null);
  }, [effectiveChapter, vcStartFen]);

  const goToMove = useCallback((idx: number) => {
    if (vsComputer && effectiveChapter) {
      // Oyun devam ederken geri alma yok; bitince geçmişte gezinmeye izin ver
      if (!isVcGameOver) {
        if (idx === 0) restartVcGame();
        return;
      }
      const target = Math.max(0, Math.min(vcHistory.length, idx));
      setVcReviewPly(target < vcHistory.length ? target : null);
      setCurrentMoveIndex(target);
      if (target > 0) {
        const before = fenAfterSans(vcStartFen, vcHistory.slice(0, target - 1));
        setLastMoveSquares(lastMoveHighlightFromSan(before, vcHistory[target - 1]));
      } else {
        setLastMoveSquares({});
      }
      setFeedback(null);
      setFeedbackText(null);
      return;
    }

    const ch = moveListChapter ?? effectiveChapter;
    let target = idx;
    if (hideEngineForStudentPuzzle) {
      target = target <= 0 ? 0 : Math.min(target, currentMoveIndex);
    }
    const nextIdx = Math.max(0, Math.min(totalMoves, target));
    if (ch && isLiveAnalysis) {
      setFreePlayFen(fenToCurrentFen(ch, nextIdx));
    } else if (ch && totalMoves === 0) {
      setFreePlayFen(fenToCurrentFen(ch, totalMoves));
    } else {
      setFreePlayFen(null);
    }
    setCurrentVariation(null);
    setCurrentMoveIndex(nextIdx);
    if (!isLiveAnalysis && !isInteractivePuzzle) void jumpToMoveIndex(nextIdx);
    setFeedback(null);
    setFeedbackText(null);
  }, [vsComputer, effectiveChapter, isVcGameOver, vcHistory, vcStartFen, restartVcGame, moveListChapter, totalMoves, isLiveAnalysis, isInteractivePuzzle, jumpToMoveIndex, hideEngineForStudentPuzzle, currentMoveIndex]);

  const navMaxPly = vsComputer ? vcHistory.length : totalMoves;

  const chapterForNav = moveListChapter ?? effectiveChapter;

  const goStudyPrev = useCallback(() => {
    if (currentVariation && chapterForNav) {
      const [mainLinePos, varGroupIdx, varMoveIdx] = currentVariation;
      if (varMoveIdx > 0) {
        setCurrentVariation([mainLinePos, varGroupIdx, varMoveIdx - 1]);
        void jumpToVariation(mainLinePos, varGroupIdx, varMoveIdx - 1);
      } else {
        setCurrentVariation(null);
        goToMove(mainLinePos);
      }
      return;
    }
    goToMove(currentMoveIndex - 1);
  }, [currentVariation, chapterForNav, jumpToVariation, goToMove, currentMoveIndex]);

  const goStudyNext = useCallback(() => {
    if (currentVariation && chapterForNav) {
      const [mainLinePos, varGroupIdx, varMoveIdx] = currentVariation;
      const line = chapterForNav.variations?.[mainLinePos]?.[varGroupIdx] ?? [];
      if (varMoveIdx < line.length - 1) {
        setCurrentVariation([mainLinePos, varGroupIdx, varMoveIdx + 1]);
        void jumpToVariation(mainLinePos, varGroupIdx, varMoveIdx + 1);
      } else {
        setCurrentVariation(null);
        goToMove(Math.min(totalMoves, mainLinePos + 1));
      }
      return;
    }
    goToMove(currentMoveIndex + 1);
  }, [currentVariation, chapterForNav, jumpToVariation, goToMove, totalMoves, currentMoveIndex]);

  const wheelPrev = useCallback(() => {
    if (vsComputer && !isVcGameOver) return;
    goStudyPrev();
  }, [vsComputer, isVcGameOver, goStudyPrev]);
  const wheelNext = useCallback(() => {
    if (vsComputer && !isVcGameOver) return;
    goStudyNext();
  }, [vsComputer, isVcGameOver, goStudyNext]);
  const studyBoardWheelRef = useChessWheelNavigation(
    wheelPrev,
    wheelNext,
    (vsComputer && isVcGameOver) || (!vsComputer && totalMoves > 0),
  );

  const goStudyStart = useCallback(() => goToMove(0), [goToMove]);
  const goStudyEnd = useCallback(() => goToMove(navMaxPly), [goToMove, navMaxPly]);

  const canPlayBestMove = analysisAllowed && !!engineTopMove && studentMoveEnabled && !vsComputer && !hideEngineForStudentPuzzle;

  const playBestMove = useCallback(() => {
    if (!engineTopMove || !canPlayBestMove) return;
    handlePieceDrop({
      sourceSquare: engineTopMove.from,
      targetSquare: engineTopMove.to,
      piece: '',
    });
  }, [engineTopMove, canPlayBestMove, handlePieceDrop]);

  const clearBoardDrawings = useCallback(() => {
    setCircleMarks({});
    setBoardArrows([]);
  }, []);

  useStudyKeyboardShortcuts({
    enabled: !!selectedStudyId && !!selectedStudy && !vsComputer,
    goPrev: goStudyPrev,
    goNext: goStudyNext,
    goStart: goStudyStart,
    goEnd: goStudyEnd,
    flipBoard: flipStudentBoard,
    toggleEngine: () => toggleBoardSetting('showEngineAnalysis'),
    toggleBestMoveArrows: () => toggleBoardSetting('showBestMoveArrows'),
    toggleVariationArrows: () => toggleBoardSetting('showVariationArrows'),
    toggleEvalBar: () => toggleBoardSetting('showEvalBar'),
    toggleThreats: () => toggleBoardSetting('showThreats'),
    toggleInlineNotation: () => toggleBoardSetting('inlineNotation'),
    toggleSettingsPanel: () => setShowStudySettings((v) => !v),
    openHelp: () => setShowStudyHelp(true),
    playBestMove,
    canPlayBestMove,
    clearDrawings: clearBoardDrawings,
    hasDrawings: Object.keys(circleMarks).length > 0 || boardArrows.length > 0,
  });

  const handleCopyText = useCallback((text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
  }, []);
  const canExportCurrentStudy = useMemo(
    () => (selectedStudy ? canExportStudy(selectedStudy, auth) : false),
    [selectedStudy, auth]
  );

  const handleDownloadPgn = useCallback(() => {
    if (!selectedStudy || !effectiveChapter) return;
    if (!canExportStudy(selectedStudy, auth)) return;
    if (hideEngineForStudentPuzzle) return;
    try {
      const g = makeBuilderGame(effectiveChapter.fen || DEFAULT_FEN);
      (effectiveChapter.moves ?? []).forEach((m) => { try { applyMove(g, m); } catch {} });
      const pgn = g.pgn();
      const blob = new Blob([pgn], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selectedStudy.title}-${effectiveChapter.title || 'chapter'}.pgn`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {}
  }, [selectedStudy, effectiveChapter, hideEngineForStudentPuzzle, auth]);

  const handleStopVc = useCallback(() => {
    setVsComputer(false);
    setVcManualGameOver(false);
    if (studentId && effectiveChapter) {
      const all = loadVcProgress(studentId);
      delete all[effectiveChapter.id];
      saveVcProgress(studentId, all);
    }
  }, [studentId, effectiveChapter]);

  const handleRestartVc = useCallback(() => {
    if (isInteractive && !isLiveAnalysis && effectiveChapter) {
      const fen = effectiveChapter.fen || DEFAULT_FEN;
      setVcFen(fen);
      setVcHistory([]);
      setCurrentMoveIndex(0);
      setVcManualGameOver(false);
      setVsComputer(true);
      if (studentId) {
        const all = loadVcProgress(studentId);
        all[effectiveChapter.id] = { fen, history: [], gameOver: false };
        saveVcProgress(studentId, all);
      }
    }
  }, [isInteractive, isLiveAnalysis, effectiveChapter, studentId]);

  /** Bilgisayar karşısı bölümü: öğretmende olduğu gibi açılışta doğrudan oyun modu (Motor Pratiği tıklamadan). */
  useEffect(() => {
    const ch = selectedChapter ?? effectiveChapter;
    const isVcChapter =
      !!ch && ch.lessonMode === 'interactive' && ch.interactiveType === 'vsComputer';
    if (!isVcChapter) {
      setVsComputer(false);
      return;
    }

    const all = loadVcProgress(studentId);
    const saved = all[ch.id];

    if (saved) {
      setVcFen(saved.fen);
      setVcHistory(saved.history);
      setCurrentMoveIndex(Array.isArray(saved.history) ? saved.history.length : 0);
      setVcManualGameOver(saved.gameOver);
      setVcOrientation(ch.orientation === 'black' ? 'black' : 'white');
      setVsComputer(true);
    } else {
      let fen = ch.fen || DEFAULT_FEN;
      try {
        fen = fenToCurrentFen(ch, 0);
      } catch {
        /* chapter fen */
      }
      const side = ch.orientation === 'black' ? 'black' : 'white';
      setVcFen(fen);
      setVcOrientation(side);
      setVcHistory([]);
      setCurrentMoveIndex(0);
      setVsComputer(true);
      setVcManualGameOver(false);
      if (studentId) {
        const cur = loadVcProgress(studentId);
        cur[ch.id] = { fen, history: [], gameOver: false };
        saveVcProgress(studentId, cur);
      }
    }

    setVcLevel(VS_COMPUTER_ENGINE_LEVEL);
  }, [
    selectedChapter?.id,
    selectedChapter?.lessonMode,
    selectedChapter?.interactiveType,
    effectiveChapter?.id,
    effectiveChapter?.lessonMode,
    effectiveChapter?.interactiveType,
    studentId,
  ]);

  // Persist vsComputer moves
  useEffect(() => {
    if (vsComputer && studentId && effectiveChapter) {
      const all = loadVcProgress(studentId);
      all[effectiveChapter.id] = { fen: vcFen, history: vcHistory, gameOver: vcManualGameOver };
      saveVcProgress(studentId, all);
    }
  }, [vsComputer, studentId, effectiveChapter?.id, vcFen, vcHistory, vcManualGameOver]);

  const doComputerMove = useCallback(async (fen: string) => {
     setVcThinking(true);
     setVcReviewPly(null);
     try {
       const san = await getBestMoveWithTimeout(
         fen,
         vcLevel,
         VS_COMPUTER_MAX_WAIT_MS + 500,
         {
           movetimeMs: VS_COMPUTER_MAX_WAIT_MS,
           searchDepth: VS_COMPUTER_SEARCH_DEPTH,
         },
       );
       if (san) {
         const game = makeBuilderGame(fen);
         // Motorun dönderdiği dize kanonik SAN olmayabilir ("e7e8q", eksik +/#).
         // Tahlerde ve kayıtta kullanılan biçim chess.js'in SAN'ı olsun.
         const played = game.move(san);
         const playedSan = played?.san ?? san;
         const nextFen = game.fen();
         // Rakibin hamlesinin ply indeksi = oynanmadan ÖNCEKİ geçmiş uzunluğu.
         // (setState güncelleyicisi ertelenirse aşağıdaki başlangıç değerleri geçerli kalır.)
         const currentHistory = vcHistoryRef.current;
         let plyIndex = currentHistory.length;
         let newHistory: string[] = [...currentHistory, playedSan];
         setVcHistory((prev) => {
           plyIndex = prev.length;
           newHistory = [...prev, playedSan];
           return newHistory;
         });
         // Rakibin hamlesini KALICI olay olarak kaydet. Daha önce hiç kaydedilmediği
         // için antrenörün hamle kaydı ekranı bu hamleleri tahminle kuruyordu.
         logStudyEvent({
           studyId: selectedStudy?.id,
           chapterId: effectiveChapter?.id ?? selectedChapter?.id,
           studentId,
           moveIndex: plyIndex,
           expectedMove: COMPUTER_MOVE_LABEL,
           playedMove: playedSan,
           result: 'correct',
           thinkMs: 0,
         });
         const vcGameOverNow = isVcGameOverFromHistory(effectiveChapter?.fen || DEFAULT_FEN, newHistory);
         if (vcGameOverNow) {
           logStudyEvent({
             studyId: selectedStudy?.id,
             chapterId: effectiveChapter?.id ?? selectedChapter?.id,
             studentId,
             moveIndex: plyIndex + 1,
             expectedMove: 'Bilgisayara karşı',
             playedMove: 'Oyun bitti',
             result: 'solution',
             thinkMs: 0,
           });
         }
         setVcFen(nextFen);         setCurrentMoveIndex(newHistory.length);
         setLastMoveSquares(lastMoveHighlightFromSan(fen, playedSan));
         const vcHistories = vcHistoriesForPresence();
         const vcChapterId = effectiveChapter?.id ?? selectedChapter?.id;
         if (vcChapterId) vcHistories[vcChapterId] = newHistory;
         void updatePresencePayload({
           vsComputer: true,
           fen: nextFen,
           vcHistory: newHistory,
           history: newHistory,
           thinking: false,
           gameOver: vcGameOverNow || vcManualGameOver,
           vcHistories,
         });
       }
     } finally { setVcThinking(false); }
   }, [vcLevel, vcManualGameOver, updatePresencePayload, getBestMoveWithTimeout, selectedStudy?.id, effectiveChapter?.id, selectedChapter?.id, studentId, vcHistoriesForPresence]);

  useEffect(() => {
    if (!vsComputer || vcThinking || isVcGameOver) return;
    const game = makeBuilderGame(vcFen);
    const currentTurn = game.turn();
    const studentTurn = vcOrientation === 'white' ? 'w' : 'b';
    if (currentTurn !== studentTurn) {
      const timer = setTimeout(() => {
        void doComputerMove(vcFen);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [vsComputer, vcFen, vcOrientation, vcThinking, isVcGameOver, doComputerMove]);

  useEffect(() => {
    if (!vsComputer) return;
    const timer = setTimeout(() => {
      const vcHistories = vcHistoriesForPresence();
      const vcChapterId = effectiveChapter?.id ?? selectedChapter?.id;
      if (vcChapterId) vcHistories[vcChapterId] = vcHistory;
      void updatePresencePayload({
        vsComputer: true,
        fen: vcFen,
        vcHistory: vcHistory,
        history: vcHistory,
        thinking: vcThinking,
        gameOver: isVcGameOver,
        vcHistories,
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [vsComputer, vcFen, vcHistory, vcThinking, isVcGameOver, updatePresencePayload, vcHistoriesForPresence, effectiveChapter?.id, selectedChapter?.id]);

  const claimDraw = useCallback(() => {
    setVcManualGameOver(true);
    const vcHistories = vcHistoriesForPresence();
    const vcChapterId = effectiveChapter?.id ?? selectedChapter?.id;
    if (vcChapterId) vcHistories[vcChapterId] = vcHistory;
    void updatePresencePayload({
      vsComputer: true,
      fen: vcFen,
      vcHistory: vcHistory,
      history: vcHistory,
      thinking: false,
      gameOver: true,
      vcHistories,
    });
  }, [vcFen, vcHistory, updatePresencePayload, vcHistoriesForPresence, effectiveChapter?.id, selectedChapter?.id]);

  const handleVcDrop = useCallback(function self({ sourceSquare, targetSquare, piece }: { piece?: any; sourceSquare: string; targetSquare: string | null }): boolean {
    if (!sourceSquare || !targetSquare) return false;
    if (sourceSquare === targetSquare) return false;
    if (vcThinking) return false;
    if (promoGuard(vcFen, sourceSquare, targetSquare, () => { self({ sourceSquare, targetSquare, piece }); })) return false;
    const game = makeBuilderGame(vcFen);
    try {
      const result = game.move({ from: sourceSquare as any, to: targetSquare as any, promotion: promo() });
      if (!result) return false;
      const nf = game.fen();
      const now = Date.now();
      const thinkMs = Math.max(0, now - lastActionMs);
      const playedSan = result.san ?? result.lan ?? `${sourceSquare}-${targetSquare}`;
      const nextHistory = [...vcHistory, playedSan];
      setVcFen(nf);
      setVcHistory(nextHistory);
      setCurrentMoveIndex(nextHistory.length);
      setVcReviewPly(null);
      setLastMoveSquares(lastMoveHighlightFromSan(vcFen, playedSan));
      setLastActionMs(now);

      setChapterMoveAnalysis((prev) => {
        const next = [
          ...prev,
          {
            id: `${now}-${prev.length}`,
            moveNo: Math.floor(vcHistory.length / 2) + 1,
            played: playedSan,
            expected: 'Bilgisayara karşı',
            isCorrect: true,
            thinkMs,
            atIso: new Date(now).toISOString(),
          },
        ];
        persistChapterPracticeLogs(next);
        return next;
      });

      const gameOver = isVcGameOverFromHistory(effectiveChapter?.fen || DEFAULT_FEN, nextHistory) || vcManualGameOver;
      logStudyEvent({
        studyId: selectedStudy?.id,
        chapterId: effectiveChapter?.id ?? selectedChapter?.id,
        studentId,
        moveIndex: vcHistory.length,
        expectedMove: 'Bilgisayara karşı',
        playedMove: playedSan,
        result: gameOver ? 'solution' : 'correct',
        thinkMs,
      });

      // Immediate sync
      void updatePresencePayload({
        vsComputer: true,
        fen: nf,
        vcHistory: nextHistory,
        history: nextHistory,
        thinking: true,
        gameOver,
      });

      if (!gameOver) doComputerMove(nf);
      return true;
    } catch { return false; }
  }, [vcFen, vcHistory, vcThinking, vcManualGameOver, doComputerMove, updatePresencePayload, lastActionMs, selectedStudy?.id, effectiveChapter?.id, selectedChapter?.id, studentId, persistChapterPracticeLogs, promoGuard]);
  vcDropRef.current = handleVcDrop;

  const canDragStudentPiece = useCallback(({ piece }: { piece?: { pieceType?: string } | string }) => {
    if (vsComputer) return true;
    const pieceType = typeof piece === 'string' ? piece : piece?.pieceType ?? '';
    let colorChar = typeof pieceType === 'string' ? pieceType.charAt(0) : '';
    if (colorChar !== 'w' && colorChar !== 'b') {
      const lower = String(pieceType).toLowerCase();
      if (lower.startsWith('white') || lower.startsWith('w')) colorChar = 'w';
      else if (lower.startsWith('black') || lower.startsWith('b')) colorChar = 'b';
    }
    if (!colorChar) return boardDraggingEnabled;
    if (hideEngineForStudentPuzzle && puzzlePlayNorm) {
      if (totalMoves === 0) return false;
      if (currentMoveIndex >= totalMoves) return false;
      const fenForTurn = puzzleSetupPreviewFen ? puzzlePlayFen : studyBoardFen;
      const turnCode = sideToMove(fenForTurn) === 'white' ? 'w' : 'b';
      if (turnCode !== puzzlePlayNorm.studentColor) return false;
      return colorChar === puzzlePlayNorm.studentColor;
    }
    return canStudentDragPieceOnFen(studentPlaysColor, studyBoardFen, colorChar);
  }, [vsComputer, studentPlaysColor, studyBoardFen, puzzlePlayFen, boardDraggingEnabled, hideEngineForStudentPuzzle, puzzlePlayNorm, totalMoves, puzzleSetupPreviewFen, currentMoveIndex]);

  if (!selectedStudyId || !selectedStudy) {
    if (previewMode && previewStudyId) {
      return (
        <div className="flex flex-col h-full items-center justify-center bg-[#0d0f12] gap-4 p-6">
          {studies.length === 0 || studies.every((s) => s.id !== previewStudyId) ? (
            <>
              <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
              <p className="text-sm text-slate-400">Çalışma yükleniyor…</p>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-400">Çalışma bulunamadı.</p>
              <button
                type="button"
                onClick={() => onExitPreview?.()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-bold text-white"
              >
                <ArrowLeft className="w-4 h-4" />
                Geri dön
              </button>
            </>
          )}
        </div>
      );
    }
    return (
      <div className="flex flex-col h-full bg-[#0d0f12] p-4 sm:p-6 lg:p-8 overflow-y-auto overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
           <h1 className="text-3xl font-black text-white uppercase tracking-tighter">Çalışmalar</h1>
           <div className="flex flex-wrap items-center gap-2">
             <div className="inline-flex rounded-xl border border-white/10 bg-slate-900/80 p-0.5">
               <button type="button" onClick={() => setStudyListCategory('teacher')} className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wide transition-colors ${studyListCategory === 'teacher' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'}`}>Öğretmenin paylaştıkları ({teacherStudies.length})</button>
               <button type="button" onClick={() => setStudyListCategory('mine')} className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wide transition-colors ${studyListCategory === 'mine' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'}`}>Çalışmalarım ({myStudies.length})</button>
             </div>
             {studyListCategory === 'mine' ? (
               <button type="button" onClick={createStudentStudy} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase tracking-wide"><Plus className="w-4 h-4" /> Yeni çalışma</button>
             ) : null}
             <div className="relative w-56">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input type="text" value={listSearch} onChange={e => setListSearch(e.target.value)} placeholder="Ara..." className="w-full bg-slate-900 border border-white/5 rounded-xl pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-teal-500/50" />
             </div>
           </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
           {displayedStudies.length === 0 ? (
             <div className="col-span-full py-16 text-center rounded-2xl border border-dashed border-white/10 bg-slate-900/30">
               <p className="text-slate-400 text-sm">
                 {studyListCategory === 'mine'
                   ? 'Henüz kendi çalışmanız yok. «Yeni çalışma» ile oluşturabilirsiniz.'
                   : 'Öğretmeniniz henüz sizinle çalışma paylaşmadı.'}
               </p>
             </div>
           ) : displayedStudies.map(s => (
              <div
                key={s.id}
                className="p-6 rounded-3xl bg-slate-800/40 border border-white/5 hover:border-teal-500/30 transition-all flex items-start gap-4 group"
              >
                <button
                  type="button"
                  onClick={() => {
                    const saved = loadStudySelection(studentId);
                    setSelectedStudyId(s.id);
                    setSelectedChapterIndex(saved.studyId === s.id ? saved.chapterIndex : 0);
                    setCurrentMoveIndex(0);
                  }}
                  className="flex items-start gap-4 flex-1 min-w-0 text-left"
                >
                  <span className="w-14 h-14 rounded-2xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-3xl shrink-0">{studyDisplayEmoji(s)}</span>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-white group-hover:text-teal-400 mb-1 truncate">{s.title}</h3>
                    <p className="text-xs text-slate-500">{s.chapters.length} Bölüm</p>
                    {studyListCategory === 'mine' ? (
                      <p className={`mt-1 text-[10px] font-bold uppercase tracking-wide ${s.sharedWithCoach ? 'text-teal-400' : 'text-slate-500'}`}>
                        {s.sharedWithCoach ? 'Antrenörle paylaşıldı' : 'Özel — antrenör göremez'}
                      </p>
                    ) : null}
                  </div>
                </button>
                {canDeleteOwnStudy(s) ? (
                  <button
                    type="button"
                    onClick={(e) => void deleteStudentStudy(s, e)}
                    className="shrink-0 p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="Çalışmayı sil"
                    aria-label="Çalışmayı sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : null}
              </div>
           ))}
        </div>
      </div>
    );
  }

  const activeStudy = selectedStudy;
  const studentGuide = (
    <>
          {(isInteractive || isLiveAnalysis) && (
            <div className={`${hideEngineForStudentPuzzle ? 'flex-1 min-h-0 overflow-y-auto' : ''} border-t border-white/[0.06] bg-gradient-to-b from-teal-950/20 to-transparent p-4 flex flex-col gap-3`}>
              {(() => {
                const turn = sideToMove(studyBoardFen) === 'white' ? 'white' as const : 'black' as const;
                const computerPlaysReply = hideEngineForStudentPuzzle && !isStudentTurnInPuzzle && !isComplete;
                const puzzleMoveInstruction = computerPlaysReply
                  ? 'Rakip hamleyi bilgisayar, antrenörün kaydettiği hatta göre oynuyor'
                  : turn === 'white'
                    ? 'Beyaz için en iyi hamleyi bulunuz'
                    : 'Siyah için en iyi hamleyi bulunuz';
                const puzzleStatusTitle = computerPlaysReply ? 'Bilgisayar oynuyor' : undefined;
                const showChapterComplete = chapterSolved || feedback === 'solved';
                const guideComment =
                  feedbackText
                  || (laHint && String(laHint))
                  || scenarioText
                  || (feedback === 'correct'
                    ? 'İyi hamle!'
                    : showChapterComplete
                      ? 'Tebrikler! Bu dersi tamamladınız.'
                      : feedback === 'wrong'
                        ? 'Yanlış hamle, tekrar dene.'
                        : 'Burada hangi hamleyi yapardınız?');

                const guideMode =
                  feedback === 'wrong' ? 'bad' as const
                  : showChapterComplete ? 'end' as const
                  : feedback === 'correct' ? 'good' as const
                  : 'play' as const;

                const actions: GamebookFloorAction[] = [];
                if (showChapterComplete) {
                  if (selectedChapterIndex < (selectedStudy?.chapters.length ?? 1) - 1) {
                    actions.push({
                      id: 'next',
                      label: 'Sonraki bölüm',
                      onClick: goNextChapter,
                      variant: 'primary',
                      icon: 'play',
                    });
                  }
                  actions.push({
                    id: 'retry',
                    label: 'Tekrar oyna',
                    onClick: restartPuzzleChapter,
                    variant: 'neutral',
                    icon: 'retry',
                  });
                } else if (feedback === 'wrong') {
                  actions.push({
                    id: 'retry-bad',
                    label: 'Tekrar dene',
                    onClick: () => {
                      setFeedback(null);
                      setFeedbackText(null);
                      restartPuzzleChapter();
                    },
                    variant: 'danger',
                    icon: 'retry',
                  });
                } else if (puzzleBranchChoices.length === 0) {
                  // play: aksiyon yok — şah + talimat floor'da
                }

                if (puzzleBranchChoices.length > 0 && !showChapterComplete) {
                  return (
                    <div className="space-y-3">
                      <StudyGamebookGuide
                        comment={guideComment}
                        feedback={guideMode}
                        turnColor={turn}
                        instruction={puzzleMoveInstruction}
                        statusTitle={puzzleStatusTitle}
                      />
                      <div className="flex flex-col gap-2">
                        {puzzleBranchChoices.map((choice) => (
                          <button
                            key={choice.nodeId}
                            type="button"
                            onClick={() => handlePuzzleBranchPick(choice.san)}
                            className={`w-full py-3 px-4 rounded-xl text-sm font-bold transition-all border active:scale-[0.98] ${
                              choice.isCorrect
                                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35'
                                : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {choice.san}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    <StudyGamebookGuide
                      comment={guideComment}
                      feedback={guideMode}
                      turnColor={turn}
                      instruction={puzzleMoveInstruction}
                      statusTitle={puzzleStatusTitle}
                      actions={actions}
                      hint={null}
                    />
                    {feedback !== 'solved' && feedback !== 'wrong' && puzzleBranchChoices.length === 0 ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => { void requestHint(); }}
                          disabled={computerPlaysReply || laHintThinking || laAnalyzing || laReplyThinking}
                          className="flex-1 py-2.5 px-3 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 rounded-xl text-xs font-bold transition-all border border-amber-500/25 disabled:opacity-40"
                        >
                          {laHintThinking ? 'Hazırlanıyor...' : 'İpucu göster'}
                        </button>
                        {isInteractive && !isLiveAnalysis && (
                          <button
                            type="button"
                            onClick={() => { void showSolution(); }}
                            disabled={computerPlaysReply}
                            className="flex-1 py-2.5 px-3 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 rounded-xl text-xs font-bold transition-all border border-emerald-500/30 disabled:opacity-40"
                          >
                            Çözümü uygula
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {isLiveAnalysis && (
                <div className="space-y-2 mt-2 pt-4 border-t border-white/5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      Canlı analiz oturumu
                      {liveAttemptHistory.length > 0 ? (
                        <span className="ml-2 text-teal-500/80 normal-case tracking-normal">
                          · {liveAttemptHistory.length} önceki deneme kayıtlı
                        </span>
                      ) : null}
                    </p>
                    <button
                      type="button"
                      onClick={restartLiveAnalysis}
                      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-bold text-slate-300 uppercase tracking-wide"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Yeniden başla
                    </button>
                  </div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Antrenöre Not</p>
                  <div className="flex gap-2">
                    <input
                      value={replyToCoach}
                      onChange={(e) => setReplyToCoach(e.target.value)}
                      placeholder="Hamle fikrin..."
                      className="flex-1 bg-black/40 border border-white/5 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/40"
                    />
                    <button
                      type="button"
                      onClick={sendLiveAnalysisNote}
                      disabled={!replyToCoach.trim()}
                      className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold transition-all"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {liveAnalysisNote && <p className="text-[10px] text-indigo-400 font-bold">{liveAnalysisNote}</p>}
                </div>
              )}
            </div>
          )}

          <div className="p-3 border-t border-white/[0.06] bg-[#0f172a]/80 shrink-0">
            <button
              onClick={goNextChapter}
              disabled={selectedChapterIndex >= (selectedStudy.chapters.length - 1)}
              className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-30 text-white text-xs font-black uppercase tracking-wider transition-colors shadow-lg shadow-teal-900/30"
            >
              Sonraki bölüm
            </button>
          </div>
    </>
  );


  return (
    <>
    {promoElement}
    <div className="flex flex-col h-full min-h-0 max-h-[100dvh] bg-[#0b1220] text-slate-200 overflow-hidden font-sans">
      {previewMode && (
        <div className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-4 py-2 border-b border-teal-500/25 bg-teal-500/10">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-teal-300 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] font-black text-teal-300 uppercase tracking-widest leading-none">Öğrenci önizlemesi</p>
              <p className="text-xs text-slate-300 truncate">{activeStudy.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onExitPreview?.()}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Düzenlemeye dön
          </button>
        </div>
      )}
      {false && studentId && selectedStudy && !hideEngineForStudentPuzzle && (
        <div className="shrink-0 px-3 sm:px-4 pt-3">
          <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-cyan-300">Canlı Platform Aktivitesi</p>
              <p className="text-xs text-slate-200 truncate">
                {platformActivityLoading && !platformActivitySummary
                  ? 'Platform aktivitesi kontrol ediliyor...'
                  : platformActivitySummary ?? platformActivityError ?? 'Henüz canlı platform aktivitesi bulunamadı.'}
              </p>
              <p className="text-[10px] text-slate-400 mt-1">
                {platformLiveFlags
                  ? `Lichess oyun ${platformLiveFlags.lichessLive ? 'açık' : 'yok'} · Lichess bulmaca ${platformLiveFlags.lichessPuzzleRecent ? 'aktif' : 'yok'} · Chess.com oyun ${platformLiveFlags.chesscomLive ? 'açık' : 'yok'} · Chess.com bulmaca ${platformLiveFlags.chesscomPuzzleRecent ? 'aktif' : 'yok'}`
                  : 'Lichess ve Chess.com durumu yükleniyor...'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {platformActivityUpdatedAt ? (
                <span className="text-[10px] text-slate-400 whitespace-nowrap">
                  Son güncelleme {new Date(platformActivityUpdatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => { void refreshPlatformActivity(); }}
                disabled={platformActivityLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 text-[11px] font-bold text-white transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${platformActivityLoading ? 'animate-spin' : ''}`} />
                Yenile
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-col lg:flex-row gap-2 lg:gap-3 flex-1 min-h-0 min-w-0 p-2 sm:p-3 pb-16 lg:pb-3">
        
        {/* ── LEFT: CHAPTERS / MEMBERS + CHAT ── */}
        <div className="hidden lg:flex w-[17.5rem] shrink-0 flex-col min-h-0 rounded-2xl bg-[#111827]/95 border border-white/[0.07] overflow-hidden shadow-xl shadow-black/20">
          <button
            onClick={() => (previewMode ? onExitPreview?.() : setSelectedStudyId(null))}
            className="flex items-center gap-2 px-3.5 py-3 text-xs font-bold text-slate-400 hover:text-white border-b border-white/[0.06] tracking-wide bg-[#0f172a]/80 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> {previewMode ? 'Düzenlemeye dön' : 'Tüm çalışmalar'}
          </button>
          <div className="px-2.5 py-2 border-b border-white/[0.06] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLeftTab('chapters')}
              className={`flex-1 py-2 rounded-xl text-[11px] font-bold tracking-wide transition-colors ${
                leftTab === 'chapters' ? 'bg-teal-600/25 text-teal-200 border border-teal-500/30' : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.04]'
              }`}
            >
              Bölümler ({selectedStudy.chapters.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('members')}
              className={`flex-1 py-2 rounded-xl text-[11px] font-bold tracking-wide transition-colors ${
                leftTab === 'members' ? 'bg-teal-600/25 text-teal-200 border border-teal-500/30' : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.04]'
              }`}
            >
              Üyeler ({selectedStudy.memberIds.length})
            </button>
          </div>

          {leftTab === 'chapters' && (
            <div className="p-2.5 border-b border-white/[0.06]">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                <input
                  value={chapterSearch}
                  onChange={(e) => setChapterSearch(e.target.value)}
                  placeholder="Bölüm ara..."
                  className="w-full bg-slate-950/70 border border-white/10 rounded-xl pl-8 pr-3 py-2 text-xs text-white outline-none focus:border-teal-500/40 placeholder:text-slate-600"
                />
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar p-2 space-y-1 min-h-0">
            {leftTab === 'chapters' ? (
              filteredChapters.map(({ ch, idx }) => {
                const titleOverride =
                  effectiveChapter && effectiveChapter.id === ch.id ? effectiveChapter.title : undefined;
                const line = formatChapterListLabel(ch, {
                  titleOverride,
                  allChapters: selectedStudy.chapters,
                });
                return (
                <button
                  key={ch.id}
                  title={`${ch.id}`}
                  onClick={() => { selectChapterIndex(idx); }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-xl text-left text-xs transition-all ${
                    selectedChapterIndex === idx
                      ? 'bg-teal-600/20 text-teal-100 ring-1 ring-teal-500/35 shadow-sm shadow-teal-900/20'
                      : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                  }`}
                >
                  <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-black text-[10px] shrink-0 ${
                    selectedChapterIndex === idx ? 'bg-teal-500 text-white' : 'bg-white/[0.06] text-slate-500'
                  }`}>{idx + 1}</span>
                  <span className="flex-1 truncate font-semibold leading-snug">{line}</span>
                </button>
                );
              })
            ) : (
              <div className="space-y-3">
                {canManageMembers ? (
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-teal-500/10 border border-teal-500/20 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedStudy.sharedWithCoach === true}
                      onChange={toggleShareWithCoach}
                      className="mt-0.5 accent-teal-500"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-teal-100">Antrenör ile paylaş</span>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                        Açıkken çalışmanız antrenör ve yönetici listesinde görünür.
                      </p>
                    </div>
                  </label>
                ) : null}

                {memberStudents.length === 0 ? (
                  <div className="p-4 text-slate-500 text-xs text-center">Henüz üye eklenmedi.</div>
                ) : (
                  memberStudents.map((m) => (
                    <div key={m.id} className="flex items-center gap-2 p-2.5 rounded-sm text-xs text-[#bababa] hover:bg-[rgba(255,255,255,0.05)] group">
                      <div className={`w-6 h-6 rounded-sm flex items-center justify-center text-[10px] font-black ${
                        m.kind === 'coach' ? 'bg-amber-500/20 text-amber-300' : 'bg-[rgba(255,255,255,0.05)] text-[#ddd]'
                      }`}>
                        {m.name.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="truncate flex items-center gap-1.5">
                          <span>{m.name}</span>
                          {m.kind === 'coach' ? (
                            <span className="text-[9px] font-bold uppercase text-amber-400/90">Antrenör</span>
                          ) : null}
                        </div>
                        {(() => {
                          const p = formatPresence(presenceByUserId[String(m.id)]);
                          if (!p) return null;
                          return (
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className={`text-[10px] font-bold ${p.sticky ? 'text-[#6366f1]' : 'text-[#777]'}`}>
                                {p.sticky ? 'SYNC' : 'FREE'}
                              </span>
                              <span className="text-[10px] text-[#777] truncate">
                                {p.chapterTitle} · ply {p.ply}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                      {canManageMembers && String(m.id) !== String(studentId) ? (
                        <button
                          type="button"
                          onClick={() => removeStudyMember(m.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="Üyeyi kaldır"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))
                )}

                {canManageMembers ? (
                  <div className="pt-2 border-t border-[rgba(255,255,255,0.05)] space-y-3">
                    <p className="px-1 text-[10px] text-slate-500 uppercase tracking-widest font-bold flex items-center gap-1.5">
                      <UserPlus className="w-3 h-3" />
                      Üye ekle
                    </p>

                    {availableCoachesToAdd.length > 0 ? (
                      <div>
                        <p className="px-1 pb-1.5 text-[10px] text-amber-400/80 font-semibold">Antrenör</p>
                        <div className="space-y-1">
                          {availableCoachesToAdd.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => addStudyMember(c.id)}
                              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/15 transition-all text-left"
                            >
                              <span className="text-xs text-amber-100 font-medium truncate">{c.name}</span>
                              <Plus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div>
                      <p className="px-1 pb-1.5 text-[10px] text-slate-500 font-semibold">
                        {currentStudent?.group ? `Grup: ${currentStudent.group}` : 'Öğrenciler'}
                      </p>
                      {availableStudentsToAdd.length === 0 ? (
                        <p className="px-1 text-[11px] text-slate-500">Eklenebilecek öğrenci yok.</p>
                      ) : (
                        <div className="space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
                          {availableStudentsToAdd.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => addStudyMember(m.id)}
                              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-black/30 border border-white/5 hover:border-indigo-500/40 hover:bg-indigo-500/5 transition-all text-left"
                            >
                              <span className="text-xs text-slate-200 font-medium truncate">{m.name}</span>
                              <Plus className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="px-2 text-[10px] text-slate-600 leading-relaxed">
                    Bu çalışmanın üyelerini yalnızca çalışmayı oluşturan öğrenci düzenleyebilir.
                  </p>
                )}
              </div>
            )}
          </div>

          {canUseChat && (
            <div className="border-t border-white/[0.06] flex flex-col min-h-[140px] max-h-[28vh] shrink-0">
              <div className="px-3 py-2 border-b border-white/[0.06] text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5"><MessageCircle className="w-3 h-3" /> Sohbet</span>
                <span className="text-slate-600 tabular-nums">{(selectedStudy.chatMessages ?? []).length}</span>
              </div>
              <div className="flex-1 overflow-y-auto custom-scrollbar p-2.5 space-y-1.5 bg-slate-950/40">
                {(selectedStudy.chatMessages ?? []).slice(-80).map((m) => (
                  <div key={m.id} className="text-[11px] leading-snug">
                    <span className="text-teal-400 font-bold">{m.user.replace(/\(Canlı Analiz\)/gi, '').trim()}:</span>{' '}
                    <span className="text-slate-300 whitespace-pre-wrap break-words">
                      {m.text
                        .replace(/\[LIVE_NOTE\]/gi, '')
                        .replace(/\[CHAPTER:[^\]]+\]/gi, '')
                        .replace(/\[CHAPTER_LABEL:[^\]]+\]/gi, '')
                        .trim()}
                    </span>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <form
                onSubmit={(e) => { e.preventDefault(); sendChat(); }}
                className="p-2 border-t border-white/[0.06] flex gap-2"
              >
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Mesaj yaz..."
                  className="flex-1 bg-slate-950/70 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-teal-500/40"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-bold transition-colors"
                >
                  Gönder
                </button>
              </form>
            </div>
          )}

          <div className="p-2.5 border-t border-white/[0.06] bg-[#0f172a]/60 shrink-0">
             <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                   <Video className="w-3.5 h-3.5 text-teal-400" />
                   <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Canlı yayın</span>
                </div>
                {showCallPanel && (
                  <button onClick={() => setShowCallPanel(false)} className="text-[10px] text-slate-500 hover:text-slate-300 font-bold">Kapat</button>
                )}
             </div>
             {!showCallPanel ? (
               <button onClick={() => setShowCallPanel(true)} className="w-full py-2 rounded-xl bg-teal-600/15 hover:bg-teal-600/25 text-teal-300 text-[11px] font-bold tracking-wide transition-colors border border-teal-500/20">Katıl</button>
             ) : (
               <div className="mt-1">
                 <StudyCallPanel
                   role="student"
                   onClose={() => setShowCallPanel(false)}
                   status={callStatus}
                   localStream={callLocalStream}
                   remoteStream={callRemoteStream}
                   incomingOffer={callIncomingOffer}
                   error={callError}
                   startCall={callStartCall}
                   acceptCall={callAcceptCall}
                   endCall={callEndCall}
                 />
               </div>
             )}
          </div>
        </div>

        {/* ── CENTER: BOARD ── */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 rounded-2xl bg-[#111827]/90 border border-white/[0.07] overflow-hidden shadow-xl shadow-black/20">
          <div className="px-3 sm:px-4 py-2.5 border-b border-white/[0.06] bg-[#0f172a]/70 flex flex-wrap items-center justify-between gap-2">
             <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSelectedStudyId(null)}
                  className="lg:hidden shrink-0 p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                  aria-label="Tüm çalışmalar"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <span className="text-lg shrink-0">{studyDisplayEmoji(activeStudy)}</span>
               <h2 className="font-bold text-slate-200 tracking-tight text-xs sm:text-sm truncate min-w-0">
                 <span className="truncate">{activeStudy.title}</span>
                 <span className="mx-1 sm:mx-2 text-slate-600">/</span>
                 <span className="text-teal-300 truncate">{effectiveChapter?.title ?? selectedChapter?.title}</span>
               </h2>
             </div>
             <select
               className="lg:hidden w-full sm:w-auto max-w-full text-xs bg-slate-800 border border-white/10 rounded-xl px-2 py-1.5 text-slate-200"
               value={selectedChapterIndex}
               onChange={(e) => { selectChapterIndex(Number(e.target.value)); }}
             >
               {selectedStudy.chapters.map((ch, i) => (
                 <option key={ch.id} value={i}>{i + 1}. {ch.title}</option>
               ))}
             </select>
             {selectedStudy.syncEnabled && !isInteractivePuzzle ? (
               <button
                 type="button"
                 onClick={() => {
                   if (sticky) {
                     void setSticky(false);
                     return;
                   }
                   void (async () => {
                     await setSticky(true);
                     for (const row of Object.values(presenceByUserId)) {
                       if (!shouldFollowPresenceRow(row)) continue;
                       followCoachChapter(String(row.chapter_id));
                       break;
                     }
                   })();
                 }}
                 className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                   sticky
                     ? 'text-teal-200 bg-teal-500/15 border-teal-500/30'
                     : 'text-slate-400 bg-white/5 border-white/10 hover:text-slate-200'
                 }`}
                 title={sticky ? 'Serbest çalış (bölüm seçimi kilidi kalkar)' : 'Antrenörü takip et (SYNC)'}
               >
                 {sticky ? 'SYNC' : 'Serbest'}
               </button>
             ) : null}
             {!sticky && behind > 0 && !isInteractivePuzzle && (
               <button
                 type="button"
                 onClick={() => { void catchUp(); }}
                 className="px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 transition-colors"
                 title="Canlı konuma yetiş"
               >
                 Geride: {behind}
               </button>
             )}
             {studentPlaysColor !== 'both' && (
               <span
                 className={`shrink-0 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                   studentMoveEnabled
                     ? 'text-teal-200 bg-teal-500/10 border-teal-500/25'
                     : 'text-slate-400 bg-white/5 border-white/10'
                 }`}
                 title="Antrenörün belirlediği taş oynatma izni"
               >
                 {studentPlaysColorLabel(studentPlaysColor)}
               </span>
             )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 flex flex-col items-center justify-start gap-3 sm:gap-4 custom-scrollbar overflow-x-hidden">
             {hideEngineForStudentPuzzle ? (
               <div className="w-full max-w-full sm:max-w-[min(66vh,66vw)] flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-500/20 bg-gradient-to-r from-teal-500/10 via-slate-900/40 to-transparent px-3.5 py-2.5">
                 <div className="min-w-0 flex items-center gap-2.5">
                   <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-lg bg-teal-500/20 text-teal-200 text-[10px] font-black uppercase tracking-wider">
                     Hamle bul
                   </span>
                   <p className="text-sm font-semibold text-white truncate">
                     {isStudentTurnInPuzzle
                       ? `${puzzlePlayNorm?.studentColor === 'b' ? 'Siyah' : 'Beyaz'} sırası · Kendi taşını sürükle`
                       : `${sideToMove(studyBoardFen) === 'white' ? 'Beyaz' : 'Siyah'} sırası · Bilgisayar oynuyor`}
                   </p>
                 </div>
                 <div className="shrink-0 flex items-center gap-3">
                   <div className="text-right">
                     <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">İlerleme</p>
                     <p className="text-sm font-black tabular-nums text-teal-200 leading-none mt-0.5">
                       {Math.min(currentMoveIndex, totalMoves)}/{totalMoves || '—'}
                     </p>
                   </div>
                 </div>
               </div>
             ) : null}
             <div className="w-full max-w-full sm:max-w-[min(66vh,66vw)] relative">
                <div className="flex justify-end items-center gap-1.5 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setShowStudyHelp(true)}
                    className="p-2 rounded-lg text-slate-500 hover:text-indigo-300 hover:bg-white/5 border border-transparent hover:border-white/10 transition-all"
                    title="Klavye kısayolları (?)"
                  >
                    <Keyboard className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStudySettings((v) => !v)}
                    className={`p-2 rounded-lg border transition-all ${
                      showStudySettings
                        ? 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30'
                        : 'text-slate-500 hover:text-indigo-300 hover:bg-white/5 border-transparent hover:border-white/10'
                    }`}
                    title="Tahta ayarları (h)"
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                </div>
                {boardPgnDisplay ? (
                  <StudyBoardPgnHeader
                    display={boardPgnDisplay}
                    boardOrientation={studentBoardOrientation}
                    variant="player-top"
                    className="w-full"
                  />
                ) : null}
                <ChessBoardFrame
                  boardOrientation={studentBoardOrientation}
                  boardClassName="rounded-sm overflow-visible ring-1 ring-[rgba(255,255,255,0.05)]"
                  evalBar={
                    showEvalBar ? (
                      <ChessEvalBar
                        whitePercent={evalBar.whitePercent}
                        label={evalBar.label}
                        pending={evalBar.pending}
                        orientation={studentBoardOrientation}
                      />
                    ) : undefined
                  }
                >
                <div ref={studyBoardWheelRef} className="absolute inset-0 overflow-visible">
                    <Chessboard
                      key={chessboardDomId('student-board', effectiveChapter?.id || 'main', currentMoveIndex)}
                      options={{
                        id: chessboardDomId('student-board', effectiveChapter?.id || 'main'),
                        position: studyBoardFen,
                        boardOrientation: studentBoardOrientation,
                        darkSquareStyle: { backgroundColor: '#5d768e' },
                        lightSquareStyle: { backgroundColor: '#c1c9d2' },
                        ...CHESSBOARD_ANIMATION,
                        ...CHESSBOARD_NO_NOTATION,
                        allowDragging: boardDraggingEnabled,
                        canDragPiece: canDragStudentPiece,
                        onPieceDrop: ({ sourceSquare, targetSquare, piece }) => {
                          if (!sourceSquare || !targetSquare) return false;
                          // Taş kaldırılıp aynı kareye bırakılırsa hamle sayılmaz (yanlış işaretlenmesin).
                          if (sourceSquare === targetSquare) return false;
                          const args = { sourceSquare, targetSquare, piece };
                          const ok = vsComputer ? handleVcDrop(args) : handlePieceDrop(args);
                          if (ok) {
                            setMoveFrom(null);
                            setClickMoveSquares({});
                          }
                          return ok;
                        },
                        onSquareClick: boardDraggingEnabled
                          ? ({ square }: { square: string }) => handleStudyBoardClick(square)
                          : undefined,
                        // onPieceClick bilerek yok: taş tıklaması kareye yayılır; ikisi birden bağlıyken
                        // taş alırken hamle iki kez deneniyordu (bulmacada yanlış sayılabiliyordu).
                        squareStyles: studentMainMergedSquareStyles,
                        allowDrawingArrows: true,
                        arrows: (() => {
                          const seen = new Set<string>();
                          const merged: Array<{ startSquare: string; endSquare: string; color: string }> = [];
                          
                          for (const a of boardArrows) {
                            const k = `${a.startSquare.toLowerCase()}-${a.endSquare.toLowerCase()}`;
                            if (!seen.has(k)) {
                              seen.add(k);
                              merged.push({
                                ...a,
                                startSquare: a.startSquare.toLowerCase(),
                                endSquare: a.endSquare.toLowerCase()
                              });
                            }
                          }

                          if (analysisAllowed && !vcInProgress) {
                            if (!hideEngineForStudentPuzzle && boardSettings.showVariationArrows && engineHoverMove) {
                              const k = `${engineHoverMove.from.toLowerCase()}-${engineHoverMove.to.toLowerCase()}`;
                              if (!seen.has(k)) {
                                seen.add(k);
                                merged.push({ startSquare: engineHoverMove.from.toLowerCase(), endSquare: engineHoverMove.to.toLowerCase(), color: 'rgba(99,102,241,0.85)' });
                              }
                            } else if (
                              !hideEngineForStudentPuzzle
                              && boardSettings.showBestMoveArrows
                              && engineEnabled
                              && engineTopMove
                            ) {
                              const k = `${engineTopMove.from.toLowerCase()}-${engineTopMove.to.toLowerCase()}`;
                              if (!seen.has(k)) {
                                seen.add(k);
                                merged.push({ startSquare: engineTopMove.from.toLowerCase(), endSquare: engineTopMove.to.toLowerCase(), color: 'rgba(99,102,241,0.4)' });
                              }
                            }
                          }
                          for (const a of studentThreatArrows) {
                            const k = `${a.startSquare}-${a.endSquare}`;
                            if (!seen.has(k)) {
                              seen.add(k);
                              merged.push(a);
                            }
                          }
                          return merged;
                        })(),
                        onArrowsChange: (payload: unknown) => {
                          const raw = Array.isArray(payload)
                            ? (payload as Array<{ startSquare: string; endSquare: string; color: string }>)
                            : ((payload as { arrows?: Array<{ startSquare: string; endSquare: string; color: string }> } | null)?.arrows ?? []);
                          
                          const seen = new Set<string>();
                          const filtered: Array<{ startSquare: string; endSquare: string; color: string }> = [];
                          for (const a of raw) {
                            if (!a.startSquare || !a.endSquare) continue;
                            const k = `${a.startSquare.toLowerCase()}-${a.endSquare.toLowerCase()}`;
                            if (seen.has(k)) continue;
                            if (a.color === 'rgba(99,102,241,0.85)' || a.color === 'rgba(99,102,241,0.4)' || a.color === 'rgba(239,68,68,0.72)') continue;
                            seen.add(k);
                            filtered.push({
                              ...a,
                              startSquare: a.startSquare.toLowerCase(),
                              endSquare: a.endSquare.toLowerCase()
                            });
                          }
                          setBoardArrows(filtered);
                        }
                      }}
                    />
                    {vsComputer && vcThinking && (
                      <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/10 backdrop-blur-[2px] rounded-sm animate-in fade-in duration-300">
                        <div className="bg-[#1e293b]/90 border border-white/10 px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3">
                          <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                          <span className="text-xs font-bold text-white uppercase tracking-widest">Bilgisayar Düşünüyor...</span>
                        </div>
                      </div>
                    )}
                </div>
                </ChessBoardFrame>
                {boardGameOutcome && (!vsComputer || isVcGameOver) && !vcThinking ? (
                  <div
                    className={`mt-2 w-full rounded-xl border px-3 py-2.5 shadow-lg ${
                      boardGameOutcome.kind === 'checkmate'
                        ? 'bg-rose-950/92 border-rose-400/45 text-rose-50'
                        : boardGameOutcome.kind === 'stalemate'
                          ? 'bg-amber-950/88 border-amber-400/40 text-amber-50'
                          : 'bg-slate-900/92 border-slate-500/40 text-slate-100'
                    }`}
                  >
                    <p className="text-sm font-black tracking-wide">{boardGameOutcome.title}</p>
                    <p className="text-[11px] font-medium opacity-95 mt-0.5 leading-snug">{boardGameOutcome.subtitle}</p>
                  </div>
                ) : null}
                {boardPgnDisplay ? (
                  <StudyBoardPgnHeader
                    display={boardPgnDisplay}
                    boardOrientation={studentBoardOrientation}
                    variant="player-bottom"
                    className="w-full"
                  />
                ) : null}
             </div>

             <div className="lg:hidden w-full min-w-0">{studentGuide}</div>
             {!isLgUp && enginePanel ? (
               <div className={vcInProgress ? 'hidden' : 'w-full min-w-0 rounded-xl border border-white/[0.07] bg-[#111827] overflow-hidden'}>{enginePanel}</div>
             ) : null}

             <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 bg-slate-950/50 p-1.5 rounded-2xl border border-white/[0.06]">
                <div className="flex items-center justify-center gap-0.5">
                  <button type="button" title="Tahtayı çevir (F)" onClick={() => setStudentBoardOrientation(o => o === 'white' ? 'black' : 'white')} className="p-2.5 sm:p-2 rounded-xl hover:bg-white/[0.06] text-slate-500 hover:text-slate-200 transition-colors"><FlipHorizontal className="w-4 h-4" /></button>
                  <div className="w-px h-5 bg-white/[0.06] mx-0.5" />
                  <button 
                     disabled={vsComputer && !isVcGameOver} 
                     onClick={() => goToMove(0)} 
                     className={`p-2.5 sm:p-2 rounded-xl text-slate-500 transition-colors ${vsComputer && !isVcGameOver ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/[0.06] hover:text-slate-200'}`}
                     title={vsComputer && isVcGameOver ? 'Başa git (inceleme)' : 'Başa git'}
                   >
                     <SkipBack className="w-4 h-4" />
                   </button>
                   <button 
                     disabled={vsComputer && !isVcGameOver} 
                     onClick={() => goToMove(currentMoveIndex - 1)} 
                     className={`p-2.5 sm:p-2 rounded-xl text-slate-500 transition-colors ${vsComputer && !isVcGameOver ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/[0.06] hover:text-slate-200'}`}
                   >
                     <ChevronLeft className="w-4 h-4" />
                   </button>
                   <button 
                     disabled={vsComputer && !isVcGameOver} 
                     onClick={() => goToMove(currentMoveIndex + 1)} 
                     className={`p-2.5 sm:p-2 rounded-xl text-slate-500 transition-colors ${vsComputer && !isVcGameOver ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/[0.06] hover:text-slate-200'}`}
                   >
                     <ChevronRight className="w-4 h-4" />
                   </button>
                   <button 
                     disabled={vsComputer && !isVcGameOver} 
                     onClick={() => goToMove(navMaxPly)} 
                     className={`p-2.5 sm:p-2 rounded-xl text-slate-500 transition-colors ${vsComputer && !isVcGameOver ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/[0.06] hover:text-slate-200'}`}
                   >
                     <SkipForward className="w-4 h-4" />
                   </button>
                  <div className="w-px h-5 bg-white/[0.06] mx-0.5" />
                  <button
                    type="button"
                    title={vsComputer ? 'Tekrar oyna' : 'Başa dön'}
                    onClick={() => (vsComputer ? restartVcGame() : goToMove(0))}
                    className="p-2.5 sm:p-2 rounded-xl hover:bg-white/[0.06] text-slate-500 hover:text-slate-200 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
             </div>
             <div className="w-full sm:max-w-[min(66vh,66vw)] min-w-0">
               <StudyBottomTools
                 study={selectedStudy}
                   chapter={moveListChapter ?? effectiveChapter ?? selectedChapter}
                 activeTab={bottomTab}
                 currentMoveIndex={currentMoveIndex}
                 currentFen={studyBoardFen}
                 chatMessages={selectedStudy.chatMessages ?? []}
                 moveAnalysisEntries={studentBottomAnalysisEntries}
                 totalThinkLabel={formatDuration(totalThinkMs)}
                 totalCorrectThinkLabel={formatDuration(totalCorrectThinkMs)}
                 totalWrongThinkLabel={formatDuration(totalWrongThinkMs)}
                 onTabChange={setBottomTab}
                 onSetPgnTag={() => {}}
                 onSaveComment={() => {}}
                 onAddAnnotation={() => {}}
                 onSelectChapter={(idx) => { selectChapterIndex(idx); }}
                 onDownloadPgn={handleDownloadPgn}
                 canExportPgn={canExportCurrentStudy}
                 onCopyText={handleCopyText}
                 currentUserName={studentName}
                 studentsData={[]}
                 isAdminView={false}
                 readOnly
                 onSendLiveNote={sendLiveNoteFromBottom}
               />
             </div>
          </div>
        </div>

        {/* ── RIGHT ── */}
        <div className="hidden lg:flex w-[22rem] shrink-0 flex-col min-h-0 rounded-2xl bg-[#111827]/95 border border-white/[0.07] overflow-hidden shadow-xl shadow-black/20">
          {isLgUp ? enginePanel : null}

          <div className={`${hideEngineForStudentPuzzle ? 'shrink-0' : 'flex-1 min-h-0'} overflow-y-auto bg-[#0f172a]/40 border-t border-white/[0.06]`}>
            {!vsComputer ? (
              hideEngineForStudentPuzzle ? (
                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-2xl border border-white/[0.07] bg-slate-950/50 px-3 py-2.5">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">İlerleme</p>
                      <p className="text-lg font-black tabular-nums text-white mt-0.5 leading-none">
                        {Math.min(currentMoveIndex, totalMoves)}
                        <span className="text-slate-500 font-semibold text-sm"> / {totalMoves || 0}</span>
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/[0.07] bg-slate-950/50 px-3 py-2.5">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Sıra</p>
                      <p className="text-lg font-black text-teal-200 mt-0.5 leading-none">
                        {sideToMove(studyBoardFen) === 'white' ? 'Beyaz' : 'Siyah'}
                      </p>
                    </div>
                  </div>
                  {puzzlePlayNorm?.setupMoveSan
                    && puzzlePlayNorm.startFen !== (effectiveChapter?.fen?.trim() || DEFAULT_FEN) ? (
                    <p className="text-xs text-sky-300/90 rounded-xl border border-sky-500/20 bg-sky-500/10 px-3 py-2">
                      Kurulum: <span className="font-mono font-bold">{puzzlePlayNorm.setupMoveSan}</span>
                    </p>
                  ) : null}
                </div>
              ) : (
                <StudyMoveTree
                  chapter={moveListChapter ?? effectiveChapter ?? selectedChapter}
                  currentMoveIndex={currentMoveIndex}
                  currentVariation={currentVariation}
                  inlineNotation={boardSettings.inlineNotation}
                  figurineNotation={boardSettings.figurineNotation}
                  showMoveAnnotations={boardSettings.showMoveAnnotations}
                  tree={syncState?.tree}
                  currentPath={syncState?.currentPath}
                  onSelectPath={(path) => { void jumpToNodePath(path); }}
                  onSelectMove={(idx, varData) => {
                    if (varData) {
                      setCurrentVariation(varData);
                      setCurrentMoveIndex(varData[0]);
                      void jumpToVariation(varData[0], varData[1], varData[2]);
                    } else {
                      setCurrentVariation(null);
                      goToMove(idx);
                    }
                  }}
                  onHoverMove={(idx, varInfo) => {
                    if (varInfo && moveListChapter) {
                      setHoverPly(null);
                      const previewFen = liveLessonFenAt(
                        moveListChapter.fen || DEFAULT_FEN,
                        moveListChapter.moves ?? [],
                        moveListChapter.variations ?? {},
                        varInfo[0],
                        varInfo,
                      );
                      if (isComplete) setHoverPly(varInfo[2]);
                      else setFreePlayFen(previewFen);
                    } else if (idx !== null) {
                      setHoverPly(idx);
                      if (!isComplete && (totalMoves === 0 || isLiveAnalysis)) {
                        const ch = moveListChapter ?? effectiveChapter;
                        if (ch) setFreePlayFen(fenToCurrentFen(ch, idx));
                      }
                    } else {
                      setHoverPly(null);
                      if (!isComplete && (totalMoves === 0 || isLiveAnalysis)) {
                        const ch = moveListChapter ?? effectiveChapter;
                        if (ch) setFreePlayFen(fenToCurrentFen(ch, totalMoves));
                      }
                    }
                  }}
                />
              )
            ) : (
              <div className="p-4 flex flex-col h-full">
                {isVcGameOver && (
                  <div className="mb-4 bg-emerald-500/20 border border-emerald-500/50 rounded-lg p-3 text-center shadow-lg flex flex-col items-center justify-center gap-2">
                    <div>
                      <span className="text-emerald-400 font-bold text-sm tracking-wide">
                        {vcOutcome ? vcOutcome.title : 'Oyun Bitti!'}
                      </span>
                      {vcOutcome && (
                        <p className="text-[10px] text-emerald-400/80 mt-1">{vcOutcome.subtitle}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={restartVcGame}
                      className="mt-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs active:scale-95 transition-all shadow-md shadow-emerald-500/20"
                    >
                      Tekrar Oyna
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-3 mb-5 px-1">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 font-bold text-sm shadow-inner">
                    {studentName?.[0] || 'Ö'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] leading-tight mb-0.5">Katılımcı</p>
                    <p className="text-sm font-bold text-slate-200 truncate">{studentName || 'Öğrenci'}</p>
                  </div>
                </div>

                <div className="flex-1 overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between mb-2 px-1">
                    <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Hamle Geçmişi</div>
                    <div className="text-[10px] font-bold text-indigo-400/70 bg-indigo-500/10 px-2 py-0.5 rounded-full uppercase tracking-tighter">Bilgisayara Karşı</div>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                    <ResponsiveTable minWidth={280}>
                    <table className="w-full text-xs text-slate-300 border-separate border-spacing-y-1">
                      <thead>
                        <tr className="text-[9px] text-slate-600 uppercase tracking-[0.1em] font-black">
                          <th className="w-8 text-left pb-1 pl-2">#</th>
                          <th className="text-left pb-1">BEYAZ</th>
                          <th className="text-left pb-1">SİYAH</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: Math.ceil(vcHistory.length / 2) }).map((_, i) => {
                          const wPly = i * 2 + 1;
                          const bPly = i * 2 + 2;
                          const isWActive = currentMoveIndex === wPly;
                          const isBActive = currentMoveIndex === bPly;
                          
                          return (
                            <tr key={i} className="group transition-all">
                              <td data-label="#" className="py-2.5 pl-2 text-slate-600 font-bold bg-white/[0.02] rounded-l-lg group-hover:text-slate-400 transition-colors">{i + 1}.</td>
                              <td 
                                data-label="BEYAZ"
                                onClick={() => (isVcGameOver || !vsComputer) && goToMove(wPly)}
                                className={`py-2.5 px-2 font-bold transition-all bg-white/[0.02] ${
                                  vsComputer && !isVcGameOver
                                    ? 'cursor-default text-slate-400' 
                                    : 'cursor-pointer text-slate-200 hover:bg-white/[0.05]'
                                } ${
                                  isWActive ? 'text-white bg-indigo-500/40 shadow-[inset_0_0_10px_rgba(99,102,241,0.3)]' : ''
                                }`}
                              >
                                {vcHistory[i * 2]}
                              </td>
                              <td 
                                data-label="SİYAH"
                                onClick={() => (isVcGameOver || !vsComputer) && vcHistory[i * 2 + 1] && goToMove(bPly)}
                                className={`py-2.5 px-2 font-bold transition-all bg-white/[0.02] rounded-r-lg ${
                                  vsComputer && !isVcGameOver
                                    ? 'cursor-default text-slate-500' 
                                    : 'cursor-pointer text-indigo-400 hover:bg-white/[0.05]'
                                } ${
                                  isBActive ? 'text-white bg-indigo-500/40 shadow-[inset_0_0_10px_rgba(99,102,241,0.3)]' : ''
                                }`}
                              >
                                {vcHistory[i * 2 + 1] || ''}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    </ResponsiveTable>
                    
                    {vcHistory.length === 0 && (
                      <div className="flex flex-col items-center justify-center py-12 opacity-30 grayscale pointer-events-none">
                        <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center mb-3">
                          <MousePointer2 className="w-6 h-6 text-slate-400" />
                        </div>
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Henüz hamle yapılmadı</span>
                      </div>
                    )}
                  </div>

                  {canClaimDraw && (
                    <button 
                      onClick={claimDraw}
                      className="shrink-0 mt-4 py-3.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-400 text-xs font-black uppercase tracking-wider rounded-2xl transition-all active:scale-95 flex items-center justify-center gap-2 shadow-lg animate-pulse"
                    >
                      🤝 BERABERLİK İSTE (3 KONUM / 50 HAMLE)
                    </button>
                  )}

                  {!isVcGameOver && (
                    <button 
                      onClick={() => setVcManualGameOver(true)}
                      className="shrink-0 mt-4 py-3.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-[10px] font-black uppercase tracking-[0.2em] rounded-2xl transition-all active:scale-95 flex items-center justify-center gap-2 shadow-lg"
                    >
                      <X className="w-3.5 h-3.5" />
                      OYUNU BİTİR
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {studentGuide}
        </div>
      </div>

      <StudyKeyboardHelpModal open={showStudyHelp} onClose={() => setShowStudyHelp(false)} />
      <StudyBoardSettingsPanel
        open={showStudySettings}
        onClose={() => setShowStudySettings(false)}
        settings={boardSettings}
        onToggle={toggleBoardSetting}
        hideEngineControls
      />
    </div>
    </>
  );
};

export default StudentStudyView;
