import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { HomeworkFilesPanel } from './homework/HomeworkFilesPanel';
import { Chessboard } from 'react-chessboard';
import { CHESSBOARD_ANIMATION, CHESSBOARD_NO_NOTATION } from '../lib/chessBoardUi';
import { ChessBoardFrame } from './chess/ChessBoardFrame';
import { MainlineMoveGrid } from './chess/MainlineMoveGrid';
import {
  CheckSquare, Clock, Target, ChevronRight, MoreHorizontal, RotateCcw,
  Plus, Award, BookOpen, Calendar, Users, Grid, Filter, ChevronDown,
  AlertCircle, Eye, Play, Trash2, X, User, Sparkles, Loader2, RefreshCw, LayoutGrid,
  Search, CheckCircle2, CircleDashed,
  FileText,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { canShowStudentCounts } from '../lib/studentCountVisibility';
import { analyzeStudentHomework } from '../services/geminiService';
import { resolveHomeworkAssignees } from '../homeworkUtils';
import type { HomeworkAssignment, Student, Puzzle, StudentDailyTarget } from '../types';
import { HomeworkTargetSelector } from './homework/HomeworkTargetSelector';
import { HomeworkAssignmentsList } from './homework/HomeworkAssignmentsList';
import { HomeworkAssignmentDetail } from './homework/HomeworkAssignmentDetail';
import { DailyProgramAssignmentDetail } from './homework/DailyProgramAssignmentDetail';
import { HomeworkScheduleEditModal, type HomeworkScheduleEditSave } from './homework/HomeworkScheduleEditModal';
import { WeeklyScheduleGrid } from './homework/WeeklyScheduleGrid';
import { StudentPuzzleDetailModal } from './homework/StudentPuzzleDetailModal';
import { StudentPlatformDetailModal } from './homework/StudentPlatformDetailModal';
import { StudyControlSection } from './homework/StudyControlSection';
import { writeStudyEditorHash } from '../lib/panelRouting';
import { ClubLeaderboard } from './leaderboard/ClubLeaderboard';
import { ResponsiveTable } from './ui/ResponsiveTable';
import {
  EMPTY_TARGET,
  filterStudentsByTarget,
  PROGRAM_BULK_EDIT_ID,
  type HomeworkPanelTab,
  type TargetFilter,
} from '../lib/homeworkPanelUtils';
import {
  evaluatePlatformDayGoalsFromStats,
  fetchStudentPlatformActivityTimeSeconds,
  fetchStudentPlatformDayStats,
  fetchStudentPlatformDaysStats,
  mergePlatformDayStats,
  platformSyncSummary,
  resolveDayTargets,
  type PlatformDayStats,
} from '../lib/homeworkPlatformUtils';
import {
  CHESSDUELLO_ANALYTICS_GAP_MS,
  CHESSDUELLO_BURST,
  CHESSDUELLO_REFRESH_MS,
  fetchChessDuelloDayPuzzles,
  overlayChessDuelloPuzzles,
  type ChessDuelloPuzzlesByStudent,
} from '../lib/chessduelloDayStats';
import { hasCachedDuelloAnalytics } from '../lib/chessduelloMemberCache';
import { useActiveClubId } from '../hooks/useActiveClubId';
import { fetchStudentsPlatformWeekStats } from '../services/platformWeekStatsService';
import {
  loadPlatformDayStatsFromDb,
  savePlatformDayStatsToDb,
  type PlatformDayCacheRow,
} from '../services/platformStatsCacheService';
import {
  mergePlatformActivitySeconds,
  mergePlatformWeekStatsStore,
  mergePlatformWeekTimeStore,
  readCoachPlatformCache,
  writeCoachPlatformCache,
} from '../lib/homeworkPlatformCache';
import { normalizeSearchText, searchIncludesText } from '../lib/searchText';
import {
  buildInternalHomeworkStats,
  buildPlatformHomeworkStats,
  homeworkHasPlatformGoals,
  isDailyProgramAssignment,
  isPuzzleTrackingAssignment,
  resolveProgramDailyTarget,
  type PlatformStudentStat,
} from '../lib/homeworkStatsBuilders';
import { isToday, homeworkDayKey, weekdayKeyFromIso, mondayOfWeek, isoDateForWeekday, resolveDayCompletionStatus, isDailyHomeworkDayClosed, type DayCompletionStatus } from '../lib/homeworkDayUtils';
import { syncStudentsPlatformDays } from '../lib/platformStatsClientSync';
import { puzzleBoardOrientationForFen, puzzleBoardOrientationForStudent, formatPuzzleHintText, puzzlePlayPreviewState } from '../lib/puzzlePlayUtils';

/** Platform API otomatik kontrol aralığı (manuel yenileme sonrası / sekme açıkken) */
const PLATFORM_IDLE_POLL_MS = 30 * 1000;
const PLATFORM_ACTIVE_POLL_MS = 10 * 1000;
/** Gün içi otomatik poll: yalnızca bugün, program sekmesinde */
const PLATFORM_TODAY_AUTO_REFRESH_ENABLED = true;
/** Çoklu öğrenci istemci yedeği: öğrenci başına tek batch (gün döngüsü yok) */
const STUDENT_PLATFORM_GAP_MS = 350;

function weekStatsForDate(
  weekStats: Record<string, Record<string, PlatformDayStats>>,
  studentIds: string[],
  iso: string,
): Record<string, PlatformDayStats | undefined> {
  const out: Record<string, PlatformDayStats | undefined> = {};
  for (const id of studentIds) {
    const stats = weekStats[id]?.[iso];
    if (stats) out[id] = stats;
  }
  return out;
}

function weekTimeForDate(
  weekTime: Record<string, Record<string, number>>,
  studentIds: string[],
  iso: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of studentIds) {
    const sec = weekTime[id]?.[iso];
    if (sec != null) out[id] = sec;
  }
  return out;
}
import {
  countPerPuzzleResults,
  studentTotalThinkSeconds,
  studentHasPlatformActivityInHomeworkRange,
  homeworkPlatformDaysForParticipation,
  type StudentHwStat,
} from '../lib/homeworkAnalysisUtils';

function numericTargetDisplay(v: number | undefined): number | '' {
  if (v === undefined) return '';
  return v;
}

function parseNumericTargetInput(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function clearZeroOnFocus(v: number | undefined): number | undefined {
  return (v ?? 0) === 0 ? undefined : v;
}

function formatTime(seconds: number): string {
  if (seconds === 0) return '-';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} dk ${s} sn`;
}

function thinkSecondsBetweenAttempts(
  sortedAsc: { id: string; timestamp: string }[],
  attemptId: string,
): number | null {
  const idx = sortedAsc.findIndex((a) => a.id === attemptId);
  if (idx <= 0) return null;
  const prev = sortedAsc[idx - 1];
  const cur = sortedAsc[idx];
  const sec = Math.round(
    (new Date(cur.timestamp).getTime() - new Date(prev.timestamp).getTime()) / 1000,
  );
  if (sec <= 0 || sec > 7200) return null;
  return sec;
}

const Homework: React.FC = () => {
  const {
    scopedStudents: students, scopedHomeworks: homeworks, puzzles, homeworkAttempts, homeworkSubmissions,
    addHomework, updateHomework, deleteHomework, refreshFromStorage,
    resetHomeworkAttemptsForStudent, removeHomeworkSubmission,
    branchOffices, disciplineBranches, trainingGroups, showToast, confirmDialog, auth,
  } = useApp();
  const showStudentCounts = canShowStudentCounts(auth);
  const ALL_HOMEWORKS_ID = '__all__';
  const [selectedHwId, setSelectedHwId] = useState<string>(ALL_HOMEWORKS_ID);
  const [showHwPicker, setShowHwPicker] = useState(false);
  const [detailStat, setDetailStat] = useState<StudentHwStat | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{ eksiklikler: string; hamleler: string } | null>(null);
  const initialPlatformCache = readCoachPlatformCache();
  const [studentPlatformWeekStats, setStudentPlatformWeekStats] = useState<
    Record<string, Record<string, PlatformDayStats>>
  >(() => initialPlatformCache?.stats ?? {});
  const [studentPlatformWeekTimeSeconds, setStudentPlatformWeekTimeSeconds] = useState<
    Record<string, Record<string, number>>
  >(() => initialPlatformCache?.timeSeconds ?? {});
  const [loadingProgramPlatformStats, setLoadingProgramPlatformStats] = useState(false);
  /** ChessDuello günlük bulmaca sayıları (öğrenci → gün); Lichess/Chess.com üstüne görünümde eklenir. */
  const [duelloPuzzlesByStudent, setDuelloPuzzlesByStudent] = useState<ChessDuelloPuzzlesByStudent>({});
  const duelloFetchedAtRef = useRef<Record<string, number>>({});
  const activeClubId = useActiveClubId();
  const platformStatsView = useMemo(
    () => overlayChessDuelloPuzzles(studentPlatformWeekStats, duelloPuzzlesByStudent),
    [studentPlatformWeekStats, duelloPuzzlesByStudent],
  );
  const [loadingDailyPlatformStats, setLoadingDailyPlatformStats] = useState(false);
  const dailyPlatformPollEnabledRef = useRef(false);
  const dailyPlatformRefreshInFlightRef = useRef(false);
  const dailyPlatformPendingForceRef = useRef(false);
  const studentPlatformWeekStatsRef = useRef<Record<string, Record<string, PlatformDayStats>>>(
    initialPlatformCache?.stats ?? {},
  );
  const studentPlatformWeekTimeSecondsRef = useRef<Record<string, Record<string, number>>>(
    initialPlatformCache?.timeSeconds ?? {},
  );
  const [dailyTargetDrafts, setDailyTargetDrafts] = useState<Record<string, StudentDailyTarget>>({});
  const [assignDailyTargetDrafts, setAssignDailyTargetDrafts] = useState<Record<string, StudentDailyTarget>>({});
  const [assignDefaultTargets, setAssignDefaultTargets] = useState<StudentDailyTarget>({
    dailyGameTarget: 0,
    dailyPuzzleTarget: 0,
    minPuzzleAccuracyPct: 60,
  });
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StudentHwStat['status']>('all');
  const [assignTitle, setAssignTitle] = useState('');
  const [assignDueDate, setAssignDueDate] = useState('');
  const [assignMode, setAssignMode] = useState<'groups' | 'students'>('groups');
  const [assignSelectedGroups, setAssignSelectedGroups] = useState<string[]>([]);
  const [assignExcludedStudentIds, setAssignExcludedStudentIds] = useState<string[]>([]);
  const [assignGroupSearches, setAssignGroupSearches] = useState<Record<string, string>>({});
  const [assignSelectedStudents, setAssignSelectedStudents] = useState<string[]>([]);
  const [assignSelectedPuzzles, setAssignSelectedPuzzles] = useState<string[]>([]);
  const [assignPuzzleSearch, setAssignPuzzleSearch] = useState('');
  const [showAssignStudentPicker, setShowAssignStudentPicker] = useState(false);
  const [assignStudentPickerSearch, setAssignStudentPickerSearch] = useState('');
  const [assignStudentPickerAddedCount, setAssignStudentPickerAddedCount] = useState(0);
  const [assignWeeklyEditId, setAssignWeeklyEditId] = useState<string | null>(null);
  const [assignGoalTab, setAssignGoalTab] = useState<'daily' | 'weekly'>('weekly');
  const [assignFieldErrors, setAssignFieldErrors] = useState<{ title?: string; targets?: string; goals?: string; puzzles?: string }>({});
  const [assignFormPurpose, setAssignFormPurpose] = useState<'puzzle' | 'program'>('puzzle');
  const [editingWeeklyStudentId, setEditingWeeklyStudentId] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<HomeworkPanelTab>('odev');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>(EMPTY_TARGET);
  const [programStudentId, setProgramStudentId] = useState<string | null>(null);
  const [programAnalysisView, setProgramAnalysisView] = useState<'list' | 'detail'>('list');
  const [programSelectedHwId, setProgramSelectedHwId] = useState<string | null>(null);
  const [programDetailStat, setProgramDetailStat] = useState<PlatformStudentStat | null>(null);
  const [viewDate, setViewDate] = useState(() => homeworkDayKey());
  const [dayCloseClock, setDayCloseClock] = useState(() => Date.now());
  const [analysisView, setAnalysisView] = useState<'list' | 'detail'>('list');

  useEffect(() => {
    const tick = () => {
      const today = homeworkDayKey();
      setViewDate((prev) => (isToday(prev) ? today : prev));
      setDayCloseClock(Date.now());
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const handleTargetChange = useCallback((patch: Partial<TargetFilter>) => {
    setTargetFilter((prev) => ({ ...prev, ...patch }));
  }, []);

  const targetStudents = useMemo(
    () => filterStudentsByTarget(students, targetFilter, trainingGroups),
    [students, targetFilter, trainingGroups],
  );

  const targetStudentIds = useMemo(() => new Set(targetStudents.map((s) => s.id)), [targetStudents]);

  const openHomeworkDetail = useCallback((homeworkId: string) => {
    setSelectedHwId(homeworkId);
    setAnalysisView('detail');
    setDetailStat(null);
    setStudentSearch('');
    setStatusFilter('all');
  }, []);

  const backToHomeworkList = useCallback(() => {
    setAnalysisView('list');
    setDetailStat(null);
  }, []);

  const openProgramDetail = useCallback((homeworkId: string) => {
    setProgramSelectedHwId(homeworkId);
    setProgramAnalysisView('detail');
    setProgramDetailStat(null);
  }, []);

  const backToProgramList = useCallback(() => {
    setProgramAnalysisView('list');
    setProgramDetailStat(null);
  }, []);

  const [scheduleEdit, setScheduleEdit] = useState<{
    homework: HomeworkAssignment;
    mode: 'extend' | 'edit';
  } | null>(null);

  const openExtendHomework = useCallback((homework: HomeworkAssignment) => {
    setScheduleEdit({ homework, mode: 'extend' });
  }, []);

  const openEditHomeworkSchedule = useCallback((homework: HomeworkAssignment) => {
    setScheduleEdit({ homework, mode: 'edit' });
  }, []);

  const handleSaveHomeworkSchedule = useCallback((patch: HomeworkScheduleEditSave) => {
    if (!scheduleEdit) return;
    const id = scheduleEdit.homework.id;
    updateHomework(id, {
      title: patch.title,
      startDate: patch.startDate,
      endDate: patch.endDate,
      dueDate: patch.dueDate,
    });
    showToast(
      scheduleEdit.mode === 'extend'
        ? `Süre uzatıldı · bitiş ${new Date(patch.endDate + 'T12:00:00').toLocaleDateString('tr-TR')}`
        : 'Program güncellendi',
      'success',
    );
    setScheduleEdit(null);
  }, [scheduleEdit, updateHomework, showToast]);

  const handleDeleteHomework = useCallback(async (homeworkId: string) => {
    const hw = homeworks.find((h) => h.id === homeworkId);
    const label = hw?.title?.trim() || 'Bu kayıt';
    const isProgram = hw ? isDailyProgramAssignment(hw) : false;
    const ok = await confirmDialog({
      title: isProgram ? 'Programı sil' : 'Ödevi sil',
      message: `"${label}" ${isProgram ? 'programı' : 'ödevi'} kalıcı olarak silinecek. Öğrenci panelinden de kalkar. Emin misiniz?`,
      confirmLabel: 'Sil',
      variant: 'danger',
    });
    if (!ok) return;
    deleteHomework(homeworkId);
    if (selectedHwId === homeworkId) {
      setSelectedHwId(ALL_HOMEWORKS_ID);
      setAnalysisView('list');
      setDetailStat(null);
    }
    if (programSelectedHwId === homeworkId) {
      setProgramSelectedHwId(null);
      setProgramAnalysisView('list');
      setProgramDetailStat(null);
    }
    showToast(isProgram ? 'Program silindi.' : 'Ödev silindi.', 'success');
  }, [homeworks, deleteHomework, selectedHwId, programSelectedHwId, showToast, confirmDialog]);

  /** Ödev Takibi sayfası açıldığında localStorage'dan güncel denemeleri ve teslimleri çek (öğrenci aynı/başka sekmede hamle yaptıysa admin görsün) */
  useEffect(() => {
    refreshFromStorage();
  }, [refreshFromStorage]);

  /** Supabase modunda teslim/deneme verileri açık ekranda da güncel kalsın. */
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshFromStorage();
    }, 60000);
    const onFocus = () => {
      refreshFromStorage();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshFromStorage]);

  useEffect(() => {
    setAiResult(null);
  }, [detailStat?.studentId]);

  const selectedHw = useMemo(() => {
    if (!selectedHwId || selectedHwId === ALL_HOMEWORKS_ID) return null;
    const hw = homeworks.find(h => h.id === selectedHwId) || null;
    if (hw && !isPuzzleTrackingAssignment(hw)) return null;
    return hw;
  }, [selectedHwId, homeworks]);

  const studentGroups = useMemo(
    () => [...new Set(students.map((s) => s.group).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'tr')),
    [students]
  );

  const assignSelectedStudentObjects = useMemo(
    () => students
      .filter((s) => assignSelectedStudents.includes(s.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [students, assignSelectedStudents],
  );

  const assignAvailableStudents = useMemo(
    () => students
      .filter((s) => !assignSelectedStudents.includes(s.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [students, assignSelectedStudents],
  );

  const filteredAssignAvailableStudents = useMemo(() => {
    const q = normalizeSearchText(assignStudentPickerSearch);
    if (!q) return assignAvailableStudents;
    return assignAvailableStudents.filter((s) =>
      searchIncludesText(s.name, q) ||
      searchIncludesText(s.group, q) ||
      searchIncludesText(String(s.id), q),
    );
  }, [assignAvailableStudents, assignStudentPickerSearch]);

  const assignAvailableStudentsByGroup = useMemo(() => {
    const groups = new Map<string, Student[]>();
    filteredAssignAvailableStudents.forEach((student) => {
      const key = (student.group || 'Diğer / Grupsuz').trim() || 'Diğer / Grupsuz';
      const existing = groups.get(key) ?? [];
      existing.push(student);
      groups.set(key, existing);
    });
    return [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'tr'))
      .map(([groupName, groupStudents]) => ({ groupName, students: groupStudents }));
  }, [filteredAssignAvailableStudents]);

  const assignExcludedStudentIdSet = useMemo(
    () => new Set(assignExcludedStudentIds),
    [assignExcludedStudentIds],
  );

  const getAssignees = useCallback((hw: HomeworkAssignment): Student[] => {
    return resolveHomeworkAssignees(hw, students);
  }, [students]);

  const filteredHomeworks = useMemo(() => {
    if (targetStudents.length === 0) return homeworks;
    return homeworks.filter((hw) => getAssignees(hw).some((s) => targetStudentIds.has(s.id)));
  }, [homeworks, targetStudents.length, targetStudentIds, getAssignees]);

  const trackingHomeworks = useMemo(
    () => filteredHomeworks.filter(isPuzzleTrackingAssignment),
    [filteredHomeworks],
  );

  const programHomeworks = useMemo(
    () => filteredHomeworks.filter(isDailyProgramAssignment),
    [filteredHomeworks],
  );

  /** Program sekmesi listesindeki tüm günlük programların öğrenci birleşimi */
  const allProgramAssignees = useMemo(() => {
    const seen = new Set<string>();
    const out: typeof students = [];
    for (const hw of programHomeworks) {
      for (const s of getAssignees(hw)) {
        if (!targetStudentIds.has(s.id) || seen.has(s.id)) continue;
        seen.add(s.id);
        out.push(s);
      }
    }
    return out;
  }, [programHomeworks, getAssignees, targetStudentIds]);

  const hwPuzzles = useMemo(() => {
    if (!selectedHw) return [];
    return puzzles.filter(p => selectedHw.puzzles.includes(p.id));
  }, [selectedHw, puzzles]);

  const totalPoints = useMemo(() => hwPuzzles.reduce((s, p) => s + p.points, 0), [hwPuzzles]);

  const assignees = useMemo(() => selectedHw ? getAssignees(selectedHw) : [], [selectedHw, getAssignees]);

  const buildStatsForHomework = useCallback((hw: HomeworkAssignment) => {
    return buildInternalHomeworkStats(
      hw,
      getAssignees(hw),
      homeworkAttempts,
      homeworkSubmissions,
      puzzles,
    );
  }, [getAssignees, homeworkAttempts, homeworkSubmissions, puzzles]);

  const programSelectedHw = useMemo(() => {
    if (!programSelectedHwId) return null;
    const hw = homeworks.find((h) => h.id === programSelectedHwId) ?? null;
    if (hw && !homeworkHasPlatformGoals(hw)) return null;
    return hw;
  }, [programSelectedHwId, homeworks]);

  const programHomework = useMemo(() => {
    if (programSelectedHw) return programSelectedHw;
    if (panelTab !== 'program') return null;
    return programHomeworks[0] ?? null;
  }, [programSelectedHw, panelTab, programHomeworks]);

  /** Liste: tüm program öğrencileri; detay: seçili ödevin öğrencileri */
  const programPlatformSyncAssignees = useMemo(() => {
    if (panelTab !== 'program') return [];
    if (programAnalysisView === 'list') return allProgramAssignees;
    const hw = programSelectedHw ?? programHomework;
    if (!hw) return allProgramAssignees;
    return getAssignees(hw).filter((s) => targetStudentIds.has(s.id));
  }, [
    panelTab,
    programAnalysisView,
    allProgramAssignees,
    programSelectedHw,
    programHomework,
    getAssignees,
    targetStudentIds,
  ]);

  const programPlatformSyncAssigneeIdsKey = useMemo(
    () => programPlatformSyncAssignees.map((s) => s.id).sort().join(','),
    [programPlatformSyncAssignees],
  );

  const programAssignees = useMemo(
    () => (programHomework ? getAssignees(programHomework) : []),
    [programHomework, getAssignees],
  );

  const programAssigneeIdsKey = useMemo(
    () => programAssignees.map((s) => s.id).sort().join(','),
    [programAssignees],
  );

  useEffect(() => {
    if (!programHomework) {
      setDailyTargetDrafts({});
      return;
    }
    const next: Record<string, StudentDailyTarget> = {};
    programAssignees.forEach((student) => {
      next[student.id] = resolveProgramDailyTarget(student.id, programHomework, homeworks, getAssignees);
    });
    setDailyTargetDrafts(next);
  }, [programHomework?.id, programAssigneeIdsKey, homeworks, getAssignees]);

  const persistPlatformPatchToDb = useCallback((
    statsPatch: Record<string, Record<string, number | PlatformDayStats>> | undefined,
    timePatch: Record<string, Record<string, number>> | undefined,
  ) => {
    const keys = new Set<string>();
    for (const [sid, byDate] of Object.entries(statsPatch ?? {})) {
      for (const iso of Object.keys(byDate)) keys.add(`${sid}\u0000${iso}`);
    }
    for (const [sid, byDate] of Object.entries(timePatch ?? {})) {
      for (const iso of Object.keys(byDate)) keys.add(`${sid}\u0000${iso}`);
    }
    if (keys.size === 0) return;
    const rows: PlatformDayCacheRow[] = [];
    for (const key of keys) {
      const [sid, iso] = key.split('\u0000');
      const stats = studentPlatformWeekStatsRef.current[sid]?.[iso];
      if (!stats) continue;
      rows.push({
        studentId: sid,
        day: iso,
        stats,
        timeSeconds: studentPlatformWeekTimeSecondsRef.current[sid]?.[iso] ?? 0,
      });
    }
    if (rows.length > 0) void savePlatformDayStatsToDb(rows);
  }, []);

  const applyPlatformStatsPatch = useCallback((
    patch: Record<string, Record<string, PlatformDayStats>>,
    opts?: { persistDb?: boolean },
  ) => {
    const persistDb = opts?.persistDb !== false;
    const nextStats = mergePlatformWeekStatsStore(studentPlatformWeekStatsRef.current, patch);
    studentPlatformWeekStatsRef.current = nextStats;
    setStudentPlatformWeekStats(nextStats);

    const timeFromStats: Record<string, Record<string, number>> = {};
    for (const [sid, byDate] of Object.entries(patch)) {
      for (const [iso, stats] of Object.entries(byDate)) {
        const sec = stats.activityTimeSeconds;
        if (sec != null && sec > 0) {
          if (!timeFromStats[sid]) timeFromStats[sid] = {};
          timeFromStats[sid][iso] = mergePlatformActivitySeconds(
            studentPlatformWeekTimeSecondsRef.current[sid]?.[iso],
            sec,
          );
        }
      }
    }
    if (Object.keys(timeFromStats).length > 0) {
      const nextTime = mergePlatformWeekTimeStore(studentPlatformWeekTimeSecondsRef.current, timeFromStats);
      studentPlatformWeekTimeSecondsRef.current = nextTime;
      setStudentPlatformWeekTimeSeconds(nextTime);
      writeCoachPlatformCache(nextStats, nextTime);
      if (persistDb) persistPlatformPatchToDb(patch, timeFromStats);
      return;
    }

    writeCoachPlatformCache(nextStats, studentPlatformWeekTimeSecondsRef.current);
    if (persistDb) persistPlatformPatchToDb(patch, undefined);
  }, [persistPlatformPatchToDb]);

  const applyPlatformTimePatch = useCallback((
    patch: Record<string, Record<string, number>>,
    opts?: { persistDb?: boolean },
  ) => {
    const persistDb = opts?.persistDb !== false;
    const nextTime = mergePlatformWeekTimeStore(studentPlatformWeekTimeSecondsRef.current, patch);
    studentPlatformWeekTimeSecondsRef.current = nextTime;
    setStudentPlatformWeekTimeSeconds(nextTime);
    writeCoachPlatformCache(studentPlatformWeekStatsRef.current, nextTime);
    if (persistDb) persistPlatformPatchToDb(undefined, patch);
  }, [persistPlatformPatchToDb]);

  const refreshDailyPlatformStats = useCallback(async (opts?: { silent?: boolean; force?: boolean }) => {
    const hw = programSelectedHw ?? programHomework;
    if (!hw || !homeworkHasPlatformGoals(hw)) {
      return;
    }
    const scopeAssignees = getAssignees(hw).filter((s) => targetStudentIds.has(s.id));
    if (scopeAssignees.length === 0) {
      return;
    }
    const force = Boolean(opts?.force) || !opts?.silent;
    if (dailyPlatformRefreshInFlightRef.current) {
      if (opts?.silent) return;
      dailyPlatformPendingForceRef.current = true;
      setLoadingDailyPlatformStats(true);
      showToast('Devam eden çekim bitince yeniden yenilenecek…', 'info');
      return;
    }
    dailyPlatformRefreshInFlightRef.current = true;
    setLoadingDailyPlatformStats(true);
    dailyPlatformPollEnabledRef.current = true;
    const dateKey = viewDate;
    const today = homeworkDayKey();
    const pause = (ms: number) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
    try {
      const hasMemoryCache = (studentId: string) =>
        studentPlatformWeekStatsRef.current[studentId]?.[dateKey] != null;

      if (
        !force
        && isDailyHomeworkDayClosed(dateKey)
        && scopeAssignees.every((s) => hasMemoryCache(s.id))
      ) {
        if (!opts?.silent) {
          showToast('Geçmiş gün verisi önbellekten gösteriliyor.', 'info');
        }
        return;
      }

      if (!force && isDailyHomeworkDayClosed(dateKey)) {
        const db = await loadPlatformDayStatsFromDb(
          scopeAssignees.map((s) => s.id),
          [dateKey],
        );
        if (db) {
          if (Object.keys(db.stats).length > 0) {
            applyPlatformStatsPatch(db.stats, { persistDb: false });
          }
          if (Object.keys(db.timeSeconds).length > 0) {
            applyPlatformTimePatch(db.timeSeconds, { persistDb: false });
          }
          if (scopeAssignees.every((s) => hasMemoryCache(s.id))) {
            if (!opts?.silent) {
              showToast('Geçmiş gün verisi veritabanından yüklendi.', 'info');
            }
            return;
          }
        }
      }

      const { byStudent: platformPatch, batchFailed } = await syncStudentsPlatformDays(
        scopeAssignees,
        [dateKey],
        [dateKey],
        { force },
      );
      let hadFreshData = false;
      if (Object.keys(platformPatch).length > 0) {
        for (const s of scopeAssignees) {
          const merged = platformPatch[s.id]?.[dateKey];
          const prevStats = studentPlatformWeekStatsRef.current[s.id]?.[dateKey];
          if (merged && (!prevStats || merged.games > prevStats.games || merged.puzzleSolved > prevStats.puzzleSolved)) {
            hadFreshData = true;
          }
        }
        applyPlatformStatsPatch(platformPatch);
      }

      const batchStats = dateKey === today ? platformPatch : null;

      const timePatch: Record<string, Record<string, number>> = {};
      if (batchStats) {
        for (const s of scopeAssignees) {
          const merged = platformPatch[s.id]?.[dateKey];
          const batchSec = batchStats[s.id]?.[dateKey]?.activityTimeSeconds;
          const sec = merged?.activityTimeSeconds ?? batchSec;
          if (sec != null && sec > 0) {
            const prevSec = studentPlatformWeekTimeSecondsRef.current[s.id]?.[dateKey];
            timePatch[s.id] = { [dateKey]: mergePlatformActivitySeconds(prevSec, sec) };
          }
        }
      }

      // Büyük gruplarda öğrenci başına süre çekimi tüm isteği kilitlemesin
      const needsSlowTimeFetch = dateKey === today
        && scopeAssignees.length <= 8
        && scopeAssignees.some((s) => {
          const merged = platformPatch[s.id]?.[dateKey];
          const hasActivity = (merged?.puzzleSolved ?? 0) > 0 || (merged?.games ?? 0) > 0;
          const sec = merged?.activityTimeSeconds ?? 0;
          return hasActivity && sec <= 0;
        });

      if (needsSlowTimeFetch) {
        for (const s of scopeAssignees) {
          const merged = platformPatch[s.id]?.[dateKey];
          const existing = timePatch[s.id]?.[dateKey]
            ?? studentPlatformWeekTimeSecondsRef.current[s.id]?.[dateKey]
            ?? 0;
          const hasActivity = (merged?.puzzleSolved ?? 0) > 0 || (merged?.games ?? 0) > 0;
          if (!hasActivity || existing > 0) continue;
          try {
            const sec = await fetchStudentPlatformActivityTimeSeconds(s, dateKey);
            timePatch[s.id] = {
              [dateKey]: mergePlatformActivitySeconds(existing, sec),
            };
          } catch {
            /* önceki süre korunur */
          }
          await pause(300);
        }
      }
      if (Object.keys(timePatch).length > 0) {
        applyPlatformTimePatch(timePatch);
      }

      if (!opts?.silent) {
        if (batchFailed) {
          showToast('Sunucu platform verisini alamadı; önbellekteki kayıtlar gösteriliyor. Biraz sonra tekrar deneyin.', 'warning');
        } else {
          const withUsernames = scopeAssignees.filter(
            (s) => Boolean(s.lichessUsername?.trim() || s.chessComUsername?.trim()),
          ).length;
          showToast(
            hadFreshData
              ? `Platform verileri güncellendi (${withUsernames}/${scopeAssignees.length} hesaplı öğrenci).`
              : withUsernames === 0
                ? 'Öğrencilerde Lichess/Chess.com kullanıcı adı yok.'
                : 'Yeni aktivite yok; önceki veriler korundu.',
            hadFreshData ? 'success' : withUsernames === 0 ? 'warning' : 'info',
          );
        }
      }
    } catch {
      if (!opts?.silent) showToast('Platform verisi alınamadı.', 'warning');
    } finally {
      setLoadingDailyPlatformStats(false);
      dailyPlatformRefreshInFlightRef.current = false;
      if (dailyPlatformPendingForceRef.current) {
        dailyPlatformPendingForceRef.current = false;
        window.setTimeout(() => {
          void refreshDailyPlatformStats({ force: true });
        }, 50);
      }
    }
  }, [
    programSelectedHw,
    programHomework,
    getAssignees,
    targetStudentIds,
    viewDate,
    showToast,
    applyPlatformStatsPatch,
    applyPlatformTimePatch,
  ]);

  const hasPlatformActivityInRange = useCallback(
    (
      studentId: string,
      range: { startDay: string | null; endDay: string | null; createdDay: string | null },
    ) => studentHasPlatformActivityInHomeworkRange(platformStatsView[studentId], range),
    [platformStatsView],
  );

  useEffect(() => {
    if (!PLATFORM_TODAY_AUTO_REFRESH_ENABLED) return;
    if (panelTab !== 'program' || programPlatformSyncAssignees.length === 0) return;
    if (loadingDailyPlatformStats || dailyPlatformRefreshInFlightRef.current) return;
    let cancelled = false;
    const today = homeworkDayKey();
    void syncStudentsPlatformDays(programPlatformSyncAssignees, [today], [today]).then(({ byStudent: patch }) => {
      if (cancelled || Object.keys(patch).length === 0) return;
      applyPlatformStatsPatch(patch);
    });
    return () => { cancelled = true; };
  }, [panelTab, programPlatformSyncAssigneeIdsKey, programPlatformSyncAssignees, applyPlatformStatsPatch, loadingDailyPlatformStats]);

  useEffect(() => {
    if (!PLATFORM_TODAY_AUTO_REFRESH_ENABLED) return;
    if (panelTab !== 'program' || programPlatformSyncAssignees.length === 0) return;
    const today = homeworkDayKey();
    const hasLiveActivity = programPlatformSyncAssignees.some((s) => {
      const stats = platformStatsView[s.id]?.[today];
      return (stats?.games ?? 0) > 0 || (stats?.puzzleSolved ?? 0) > 0;
    });
    const pollMs = hasLiveActivity ? PLATFORM_ACTIVE_POLL_MS : PLATFORM_IDLE_POLL_MS;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (loadingDailyPlatformStats || dailyPlatformRefreshInFlightRef.current) return;
      void syncStudentsPlatformDays(programPlatformSyncAssignees, [today], [today]).then(({ byStudent: patch }) => {
        if (Object.keys(patch).length > 0) applyPlatformStatsPatch(patch);
      });
    }, pollMs);
    return () => window.clearInterval(id);
  }, [
    panelTab,
    programPlatformSyncAssigneeIdsKey,
    programPlatformSyncAssignees,
    applyPlatformStatsPatch,
    platformStatsView,
    loadingDailyPlatformStats,
  ]);

  useEffect(() => {
    if (!PLATFORM_TODAY_AUTO_REFRESH_ENABLED) return;
    if (panelTab !== 'program' || programPlatformSyncAssignees.length === 0) return;
    const today = homeworkDayKey();
    const triggerRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (loadingDailyPlatformStats || dailyPlatformRefreshInFlightRef.current) return;
      void syncStudentsPlatformDays(programPlatformSyncAssignees, [today], [today]).then(({ byStudent: patch }) => {
        if (Object.keys(patch).length > 0) applyPlatformStatsPatch(patch);
      });
    };
    const handleVisibility = () => { if (document.visibilityState === 'visible') triggerRefresh(); };
    window.addEventListener('focus', triggerRefresh);
    window.addEventListener('online', triggerRefresh);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', triggerRefresh);
      window.removeEventListener('online', triggerRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [panelTab, programPlatformSyncAssigneeIdsKey, programPlatformSyncAssignees, applyPlatformStatsPatch, loadingDailyPlatformStats]);

  useEffect(() => {
    if (!PLATFORM_TODAY_AUTO_REFRESH_ENABLED) return;
    if (panelTab !== 'program' || programAnalysisView !== 'detail' || !programSelectedHw) return;
    if (viewDate === homeworkDayKey()) return;
    const scopeAssignees = getAssignees(programSelectedHw).filter((s) => targetStudentIds.has(s.id));
    if (scopeAssignees.length === 0) return;
    let cancelled = false;
    void syncStudentsPlatformDays(scopeAssignees, [viewDate], [viewDate]).then(({ byStudent: patch }) => {
      if (cancelled || Object.keys(patch).length === 0) return;
      applyPlatformStatsPatch(patch);
    });
    return () => { cancelled = true; };
  }, [panelTab, programAnalysisView, programSelectedHw?.id, viewDate, targetStudentIds, getAssignees, applyPlatformStatsPatch]);

  // DB önbelleği: listedeki her programın start→bugün aralığı (detaya girmeden katılım için).
  useEffect(() => {
    if (panelTab !== 'program') return;
    const assignees = programPlatformSyncAssignees;
    if (assignees.length === 0) return;

    const ids = assignees.map((s) => s.id);
    const today = homeworkDayKey();
    const days = new Set<string>([today, viewDate]);
    for (const hw of programHomeworks) {
      for (const day of homeworkPlatformDaysForParticipation(hw, today)) {
        days.add(day);
      }
    }
    // Haftanın kalan günleri (detay takvimi)
    const monday = mondayOfWeek();
    for (let d = 1; d <= 7; d++) {
      const iso = isoDateForWeekday(monday, d);
      if (iso <= today) days.add(iso);
    }

    let cancelled = false;
    void loadPlatformDayStatsFromDb(ids, [...days]).then((res) => {
      if (cancelled || !res) return;
      if (Object.keys(res.stats).length > 0) {
        applyPlatformStatsPatch(res.stats, { persistDb: false });
      }
      if (Object.keys(res.timeSeconds).length > 0) {
        applyPlatformTimePatch(res.timeSeconds, { persistDb: false });
      }
    });
    return () => { cancelled = true; };
  }, [
    panelTab,
    programHomeworks,
    programPlatformSyncAssigneeIdsKey,
    programPlatformSyncAssignees,
    viewDate,
    applyPlatformStatsPatch,
    applyPlatformTimePatch,
  ]);

  /** Liste görünümünde bugünkü platform verisini sessizce çek — detaya girmeden katılım güncellenir */
  useEffect(() => {
    if (panelTab !== 'program' || programAnalysisView !== 'list') return;
    if (programPlatformSyncAssignees.length === 0) return;
    if (loadingDailyPlatformStats || dailyPlatformRefreshInFlightRef.current) return;
    const today = homeworkDayKey();
    let cancelled = false;
    void syncStudentsPlatformDays(programPlatformSyncAssignees, [today], [today], { force: true })
      .then(({ byStudent: patch }) => {
        if (cancelled || Object.keys(patch).length === 0) return;
        applyPlatformStatsPatch(patch);
      });
    return () => { cancelled = true; };
  }, [
    panelTab,
    programAnalysisView,
    programPlatformSyncAssigneeIdsKey,
    programPlatformSyncAssignees,
    applyPlatformStatsPatch,
    loadingDailyPlatformStats,
  ]);

  /** Detay ekranı açılınca seçili gün için platform verisini sessizce çek (geçmiş günlerde önbellek varsa API yok) */
  useEffect(() => {
    if (panelTab !== 'program' || programAnalysisView !== 'detail' || !programSelectedHw) return;
    const scopeAssignees = getAssignees(programSelectedHw).filter((s) => targetStudentIds.has(s.id));
    if (
      isDailyHomeworkDayClosed(viewDate)
      && scopeAssignees.length > 0
      && scopeAssignees.every((s) => studentPlatformWeekStatsRef.current[s.id]?.[viewDate])
    ) {
      return;
    }
    void refreshDailyPlatformStats({ silent: true });
  }, [panelTab, programAnalysisView, programSelectedHw?.id, viewDate, refreshDailyPlatformStats, getAssignees, targetStudentIds]);

  useEffect(() => {
    studentPlatformWeekStatsRef.current = studentPlatformWeekStats;
  }, [studentPlatformWeekStats]);

  useEffect(() => {
    studentPlatformWeekTimeSecondsRef.current = studentPlatformWeekTimeSeconds;
  }, [studentPlatformWeekTimeSeconds]);

  const stats: StudentHwStat[] = useMemo(() => {
    if (!selectedHw) return [];
    const scoped = assignees.filter((s) => targetStudentIds.has(s.id));
    return buildInternalHomeworkStats(
      selectedHw,
      scoped,
      homeworkAttempts,
      homeworkSubmissions,
      puzzles,
    );
  }, [selectedHw, assignees, targetStudentIds, homeworkAttempts, homeworkSubmissions, puzzles]);

  const programAssigneesForStats = useMemo(() => {
    if (!programSelectedHw) return [];
    return getAssignees(programSelectedHw).filter((s) => targetStudentIds.has(s.id));
  }, [programSelectedHw, getAssignees, targetStudentIds]);

  const programHwForStats = useMemo(() => {
    if (!programSelectedHw) return null;
    const mergedTargets: Record<string, StudentDailyTarget> = {
      ...(programSelectedHw.studentDailyTargets ?? {}),
    };
    for (const s of programAssigneesForStats) {
      const draft = dailyTargetDrafts[s.id];
      if (draft) mergedTargets[s.id] = draft;
    }
    return { ...programSelectedHw, studentDailyTargets: mergedTargets };
  }, [programSelectedHw, programAssigneesForStats, dailyTargetDrafts]);

  const viewDatePlatformStats = useMemo(
    () => weekStatsForDate(
      platformStatsView,
      programAssigneesForStats.map((s) => s.id),
      viewDate,
    ),
    [platformStatsView, programAssigneesForStats, viewDate],
  );

  const viewDatePlatformTimeSeconds = useMemo(
    () => weekTimeForDate(
      studentPlatformWeekTimeSeconds,
      programAssigneesForStats.map((s) => s.id),
      viewDate,
    ),
    [studentPlatformWeekTimeSeconds, programAssigneesForStats, viewDate],
  );

  const programStats: PlatformStudentStat[] = useMemo(() => {
    if (!programHwForStats) return [];
    return buildPlatformHomeworkStats(
      programHwForStats,
      programAssigneesForStats,
      viewDate,
      viewDatePlatformStats,
      viewDatePlatformTimeSeconds,
    );
  }, [
    programHwForStats,
    programAssigneesForStats,
    viewDate,
    viewDatePlatformStats,
    viewDatePlatformTimeSeconds,
    dayCloseClock,
  ]);

  const liveProgramDetailStat = useMemo(() => {
    if (!programDetailStat || !programSelectedHw) return programDetailStat;
    return programStats.find((s) => s.studentId === programDetailStat.studentId) ?? programDetailStat;
  }, [programDetailStat, programStats, programSelectedHw]);

  const liveDetailStat = useMemo(() => {
    if (!detailStat || !selectedHw) return detailStat;
    return stats.find((s) => s.studentId === detailStat.studentId) ?? detailStat;
  }, [detailStat, stats, selectedHw]);

  const allModeStats: StudentHwStat[] = useMemo(() => {
    if (selectedHw != null) return [];
    const puzzleHomeworks = homeworks.filter(isPuzzleTrackingAssignment);
    if (puzzleHomeworks.length === 0) return [];
    const byStudent = new Map<string, { student: Student; hwStats: StudentHwStat[] }>();
    for (const hw of puzzleHomeworks) {
      const perHw = buildInternalHomeworkStats(
        hw,
        getAssignees(hw),
        homeworkAttempts,
        homeworkSubmissions,
        puzzles,
      );
      for (const s of perHw) {
        const existing = byStudent.get(s.studentId);
        if (existing) existing.hwStats.push(s);
        else {
          const st = students.find((x) => x.id === s.studentId);
          if (st) byStudent.set(s.studentId, { student: st, hwStats: [s] });
        }
      }
    }

    const out: StudentHwStat[] = [];
    for (const { student, hwStats } of byStudent.values()) {
      const total = hwStats.length;
      const completed = hwStats.filter((h) => h.status === 'Tamamlandı').length;
      const started = hwStats.some((h) => h.status !== 'Başlamadı');
      const status: StudentHwStat['status'] =
        total > 0 && completed === total ? 'Tamamlandı'
          : started ? 'Devam Ediyor'
          : 'Başlamadı';
      const correct = hwStats.reduce((s, h) => s + h.correct, 0);
      const wrong = hwStats.reduce((s, h) => s + h.wrong, 0);
      const skipped = hwStats.reduce((s, h) => s + (h.skipped ?? 0), 0);
      const points = hwStats.reduce((s, h) => s + h.points, 0);
      const timeSeconds = hwStats.reduce((s, h) => s + h.timeSeconds, 0);
      const progress = total > 0 ? Math.round(hwStats.reduce((s, h) => s + (h.progress ?? 0), 0) / total) : 0;
      const names = student.name.split(' ');
      const initials = names.length >= 2 ? (names[0][0] + names[names.length - 1][0]).toUpperCase() : student.name.substring(0, 2).toUpperCase();
      out.push({
        studentId: student.id,
        name: student.name,
        initials,
        correct,
        wrong,
        skipped,
        points,
        timeSeconds,
        progress,
        status,
      });
    }
    return out;
  }, [selectedHw, homeworks, getAssignees, homeworkAttempts, homeworkSubmissions, puzzles, students]);

  const effectiveStats = selectedHw ? stats : allModeStats;
  const sortedStats = useMemo(() => [...effectiveStats].sort((a, b) => b.points - a.points), [effectiveStats]);

  const filteredStats = useMemo(() => {
    if (targetStudents.length === 0) return sortedStats;
    return sortedStats.filter((s) => targetStudentIds.has(s.studentId));
  }, [sortedStats, targetStudents.length, targetStudentIds]);

  const displayStats = useMemo(() => {
    let list = filteredStats;
    if (statusFilter !== 'all') list = list.filter((s) => s.status === statusFilter);
    const q = normalizeSearchText(studentSearch);
    if (q) list = list.filter((s) => searchIncludesText(s.name, q));
    return list;
  }, [filteredStats, statusFilter, studentSearch]);

  const summaryCounts = useMemo(() => ({
    total: filteredStats.length,
    completed: filteredStats.filter((s) => s.status === 'Tamamlandı').length,
    inProgress: filteredStats.filter((s) => s.status === 'Devam Ediyor').length,
    notStarted: filteredStats.filter((s) => s.status === 'Başlamadı').length,
    missed: filteredStats.filter((s) => s.status === 'Yapılmadı').length,
    partial: filteredStats.filter((s) => s.status === 'Kısmi yaptı').length,
    avgProgress: filteredStats.length
      ? Math.round(filteredStats.reduce((sum, st) => sum + st.progress, 0) / filteredStats.length)
      : 0,
  }), [filteredStats]);

  const programStudents = useMemo(() => {
    if (!programHomework) return targetStudents;
    return targetStudents.filter((s) => programAssignees.some((a) => a.id === s.id));
  }, [programHomework, targetStudents, programAssignees]);

  const programPlatformPollEnabledRef = useRef(false);

  const refreshProgramPlatformStats = useCallback(async (opts?: { silent?: boolean }) => {
    if (programStudents.length === 0) return;
    setLoadingProgramPlatformStats(true);
    programPlatformPollEnabledRef.current = true;
    const today = homeworkDayKey();
    const monday = mondayOfWeek();
    const daysToFetch: string[] = [];
    for (let d = 1; d <= 7; d++) {
      const iso = isoDateForWeekday(monday, d);
      if (iso <= today) daysToFetch.push(iso);
    }
    const pause = (ms: number) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
    let hadFreshData = false;
    try {
      const platformPatch: Record<string, Record<string, PlatformDayStats>> = {};
      const batchStats = await fetchStudentsPlatformWeekStats(programStudents, daysToFetch);

      if (batchStats) {
        for (const student of programStudents) {
          const byDay = batchStats[student.id];
          if (!byDay) continue;
          for (const iso of daysToFetch) {
            const fresh = byDay[iso];
            if (!fresh) continue;
            const prevStats = studentPlatformWeekStatsRef.current[student.id]?.[iso];
            const merged = mergePlatformDayStats(prevStats, fresh);
            if (!platformPatch[student.id]) platformPatch[student.id] = {};
            platformPatch[student.id][iso] = merged;
            if (!prevStats || merged.games > prevStats.games || merged.puzzleSolved > prevStats.puzzleSolved) {
              hadFreshData = true;
            }
          }
        }
      } else {
        let requestIndex = 0;
        for (const student of programStudents) {
          if (requestIndex++ > 0) await pause(STUDENT_PLATFORM_GAP_MS);
          try {
            const freshByDay = await fetchStudentPlatformDaysStats(student, daysToFetch);
            for (const iso of daysToFetch) {
              const fresh = freshByDay[iso];
              if (!fresh) continue;
              const prevStats = studentPlatformWeekStatsRef.current[student.id]?.[iso];
              const merged = mergePlatformDayStats(prevStats, fresh);
              if (!platformPatch[student.id]) platformPatch[student.id] = {};
              platformPatch[student.id][iso] = merged;
              if (!prevStats || merged.games > prevStats.games || merged.puzzleSolved > prevStats.puzzleSolved) {
                hadFreshData = true;
              }
            }
          } catch {
            for (const iso of daysToFetch) {
              const prevStats = studentPlatformWeekStatsRef.current[student.id]?.[iso];
              if (prevStats) {
                if (!platformPatch[student.id]) platformPatch[student.id] = {};
                platformPatch[student.id][iso] = prevStats;
              }
            }
          }
        }
      }

      if (Object.keys(platformPatch).length > 0) {
        applyPlatformStatsPatch(platformPatch);
      }

      const timePatch: Record<string, Record<string, number>> = {};
      if (batchStats) {
        for (const student of programStudents) {
          for (const iso of daysToFetch) {
            const merged = platformPatch[student.id]?.[iso];
            const batchSec = batchStats[student.id]?.[iso]?.activityTimeSeconds;
            const sec = merged?.activityTimeSeconds ?? batchSec;
            if (sec != null && sec > 0) {
              const prevSec = studentPlatformWeekTimeSecondsRef.current[student.id]?.[iso];
              if (!timePatch[student.id]) timePatch[student.id] = {};
              timePatch[student.id][iso] = mergePlatformActivitySeconds(prevSec, sec);
            }
          }
        }
      }
      if (Object.keys(timePatch).length > 0) {
        applyPlatformTimePatch(timePatch);
      }

      if (!opts?.silent) {
        showToast(
          hadFreshData ? 'Lichess ve Chess.com verileri güncellendi.' : 'Yeni aktivite yok; önceki veriler korundu.',
          hadFreshData ? 'success' : 'info',
        );
      }
    } catch {
      if (!opts?.silent) showToast('Platform verisi alınamadı.', 'warning');
    } finally {
      setLoadingProgramPlatformStats(false);
    }
  }, [programStudents, showToast, applyPlatformStatsPatch]);

  const programPlatformForDay = useCallback((studentId: string, iso: string): PlatformDayStats | undefined => {
    return platformStatsView[studentId]?.[iso];
  }, [platformStatsView]);

  // ChessDuello bulmacaları: Coach API analizi dakikada 10 istekle sınırlı. İlk grup hemen, gerisi
  // aralıklı çekilir. Liste yenilense de gelen veri atılmaz; yalnızca ekrandan çıkınca durur.
  const duelloTargetsRef = useRef<Student[]>([]);
  duelloTargetsRef.current = useMemo(() => {
    const byId = new Map<string, Student>();
    for (const s of [...programStudents, ...programAssigneesForStats]) {
      if (s.chessDuelloMemberId?.trim()) byId.set(s.id, s);
    }
    return [...byId.values()];
  }, [programStudents, programAssigneesForStats]);
  const duelloStudentsKey = duelloTargetsRef.current.map((s) => `${s.id}:${s.chessDuelloMemberId}`).join(',');
  const duelloRunRef = useRef(0);
  useEffect(() => {
    if (panelTab !== 'program' || !duelloStudentsKey) return undefined;
    const run = ++duelloRunRef.current;
    const stopped = () => duelloRunRef.current !== run;
    const pull = async () => {
      let sent = 0;
      for (const student of duelloTargetsRef.current) {
        if (stopped()) return;
        const memberId = student.chessDuelloMemberId!.trim();
        if (Date.now() - (duelloFetchedAtRef.current[student.id] ?? 0) < CHESSDUELLO_REFRESH_MS * 0.8) continue;
        if (!hasCachedDuelloAnalytics(memberId)) {
          if (sent >= CHESSDUELLO_BURST) {
            await new Promise((r) => window.setTimeout(r, CHESSDUELLO_ANALYTICS_GAP_MS));
            if (stopped()) return;
          }
          sent += 1;
        }
        try {
          const byDay = await fetchChessDuelloDayPuzzles(memberId, student.clubId?.trim() || activeClubId || undefined);
          duelloFetchedAtRef.current[student.id] = Date.now();
          setDuelloPuzzlesByStudent((prev) => ({ ...prev, [student.id]: byDay }));
        } catch (err) {
          console.warn('[ChessDuello] günlük bulmaca sayısı alınamadı:', err instanceof Error ? err.message : err);
        }
      }
    };
    void pull();
    const timer = window.setInterval(() => { if (!document.hidden) void pull(); }, CHESSDUELLO_REFRESH_MS);
    return () => { duelloRunRef.current += 1; window.clearInterval(timer); };
  }, [panelTab, duelloStudentsKey, activeClubId]);

  const programDayCompletion = useMemo((): Record<number, DayCompletionStatus> => {
    if (!programHomework) return {};
    if (programStudentId === PROGRAM_BULK_EDIT_ID) return {};
    const studentId = programStudentId ?? programStudents[0]?.id;
    if (!studentId) return {};
    const draft = dailyTargetDrafts[studentId] ?? {};
    const monday = mondayOfWeek();
    const out: Record<number, DayCompletionStatus> = {};
    for (let day = 1; day <= 7; day++) {
      const { gameTarget, puzzleTarget, minAccuracy } = resolveDayTargets(draft, programHomework, day);
      if (gameTarget <= 0 && puzzleTarget <= 0) {
        out[day] = 'none';
        continue;
      }
      const iso = isoDateForWeekday(monday, day);
      const platform = programPlatformForDay(studentId, iso);
      const goalEval = evaluatePlatformDayGoalsFromStats(gameTarget, puzzleTarget, minAccuracy, platform);
      const hasActivity = goalEval.games > 0 || goalEval.puzzleSolved > 0;
      out[day] = resolveDayCompletionStatus(iso, goalEval.done, hasActivity);
    }
    return out;
  }, [programHomework, programStudentId, programStudents, dailyTargetDrafts, programPlatformForDay, dayCloseClock]);

  const programDayProgress = useMemo(() => {
    if (!programHomework) return {};
    if (programStudentId === PROGRAM_BULK_EDIT_ID) return {};
    const studentId = programStudentId ?? programStudents[0]?.id;
    const student = programStudents.find((s) => s.id === studentId);
    if (!studentId || !student) return {};
    const draft = dailyTargetDrafts[studentId] ?? {};
    const monday = mondayOfWeek();
    const today = homeworkDayKey();
    const out: Record<number, {
      games: number;
      gameTarget: number;
      puzzles: number;
      puzzleTarget: number;
      syncNote?: string | null;
    }> = {};
    for (let day = 1; day <= 7; day++) {
      const { gameTarget, puzzleTarget, minAccuracy } = resolveDayTargets(draft, programHomework, day);
      if (gameTarget <= 0 && puzzleTarget <= 0) continue;
      const iso = isoDateForWeekday(monday, day);
      const platform = programPlatformForDay(studentId, iso);
      const evalResult = evaluatePlatformDayGoalsFromStats(gameTarget, puzzleTarget, minAccuracy, platform);
      out[day] = {
        games: evalResult.games,
        gameTarget,
        puzzles: evalResult.puzzleSolved,
        puzzleTarget,
        syncNote: iso === today ? platformSyncSummary(platform, student) : null,
      };
    }
    return out;
  }, [programHomework, programStudentId, programStudents, dailyTargetDrafts, programPlatformForDay]);

  const handleResetStudent = useCallback(async (studentId: string) => {
    const ok = await confirmDialog({
      title: 'Denemeleri sıfırla',
      message: 'Bu öğrencinin ödev denemeleri sıfırlanacak. Emin misiniz?',
      confirmLabel: 'Sıfırla',
      variant: 'danger',
    });
    if (!ok) return;
    if (selectedHw) {
      void resetHomeworkAttemptsForStudent(studentId, selectedHw.id);
      void removeHomeworkSubmission(studentId, selectedHw.id);
    } else {
      for (const hw of homeworks) {
        if (getAssignees(hw).some((s) => s.id === studentId)) {
          void resetHomeworkAttemptsForStudent(studentId, hw.id);
          void removeHomeworkSubmission(studentId, hw.id);
        }
      }
    }
  }, [selectedHw, homeworks, getAssignees, resetHomeworkAttemptsForStudent, removeHomeworkSubmission, confirmDialog]);

  const handleProgramDayChange = useCallback((studentId: string, day: number, patch: Partial<NonNullable<StudentDailyTarget['weeklySchedule']>[number]>) => {
    setDailyTargetDrafts((prev) => {
      const cur = prev[studentId] ?? {};
      const schedule = { ...(cur.weeklySchedule ?? {}), [day]: { ...(cur.weeklySchedule?.[day] ?? {}), ...patch } };
      return { ...prev, [studentId]: { ...cur, weeklySchedule: schedule } };
    });
  }, []);

  const handleProgramDraftChange = useCallback((studentId: string, patch: Partial<StudentDailyTarget>) => {
    setDailyTargetDrafts((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
  }, []);

  const handleProgramBulkDraftChange = useCallback((patch: Partial<StudentDailyTarget>) => {
    setDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of programStudents) {
        next[s.id] = { ...next[s.id], ...patch };
      }
      return next;
    });
  }, [programStudents]);

  const handleProgramBulkDayChange = useCallback((
    day: number,
    patch: Partial<NonNullable<StudentDailyTarget['weeklySchedule']>[number]>,
  ) => {
    setDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of programStudents) {
        const cur = next[s.id] ?? {};
        const schedule = {
          ...(cur.weeklySchedule ?? {}),
          [day]: { ...(cur.weeklySchedule?.[day] ?? {}), ...patch },
        };
        next[s.id] = { ...cur, weeklySchedule: schedule };
      }
      return next;
    });
  }, [programStudents]);

  const copyProgramDraftToAll = useCallback((sourceStudentId: string) => {
    const source = dailyTargetDrafts[sourceStudentId];
    if (!source) {
      showToast('Kopyalanacak hedef bulunamadı.', 'warning');
      return;
    }
    setDailyTargetDrafts((prev) => {
      const next = { ...prev };
      const clonedSchedule = source.weeklySchedule
        ? Object.fromEntries(
          Object.entries(source.weeklySchedule).map(([k, v]) => [k, { ...v }]),
        )
        : undefined;
      for (const s of programStudents) {
        next[s.id] = {
          dailyGameTarget: source.dailyGameTarget,
          dailyPuzzleTarget: source.dailyPuzzleTarget,
          minPuzzleAccuracyPct: source.minPuzzleAccuracyPct,
          weeklySchedule: clonedSchedule,
        };
      }
      return next;
    });
    showToast(`Hedefler ${showStudentCounts ? `${programStudents.length} öğrenciye` : 'gruba'} kopyalandı. Kaydetmeyi unutmayın.`, 'success');
  }, [dailyTargetDrafts, programStudents, showToast]);

  const summary = useMemo(() => {
    const completed = effectiveStats.filter(s => s.status === 'Tamamlandı').length;
    const inProgress = effectiveStats.filter(s => s.status === 'Devam Ediyor').length;
    const notStarted = effectiveStats.filter(s => s.status === 'Başlamadı').length;
    const missed = effectiveStats.filter(s => s.status === 'Yapılmadı').length;
    const partial = effectiveStats.filter(s => s.status === 'Kısmi yaptı').length;
    const avgPoints = effectiveStats.length > 0 ? Math.round(effectiveStats.reduce((s, st) => s + st.points, 0) / effectiveStats.length) : 0;
    const avgProgress = effectiveStats.length > 0 ? Math.round(effectiveStats.reduce((s, st) => s + st.progress, 0) / effectiveStats.length) : 0;
    return { completed, inProgress, notStarted, missed, partial, avgPoints, avgProgress };
  }, [effectiveStats]);

  const loadedAttemptCount = homeworkAttempts.length;

  const isOverdue = selectedHw?.dueDate
    ? new Date(selectedHw.dueDate) < new Date()
    : false;

  const assignFormStudents = useMemo(() => {
    if (assignMode === 'groups') {
      if (assignSelectedGroups.length === 0) return [];
      return students
        .filter((s) => assignSelectedGroups.includes(s.group) && !assignExcludedStudentIdSet.has(s.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    }
    return assignSelectedStudentObjects;
  }, [students, assignMode, assignSelectedGroups, assignSelectedStudentObjects, assignExcludedStudentIdSet]);

  useEffect(() => {
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      const ids = new Set(assignFormStudents.map((s) => s.id));
      for (const id of Object.keys(next)) {
        if (!ids.has(id)) delete next[id];
      }
      for (const s of assignFormStudents) {
        if (!next[s.id]) {
          next[s.id] = { dailyGameTarget: 0, dailyPuzzleTarget: 0, minPuzzleAccuracyPct: 60 };
        }
      }
      return next;
    });
  }, [assignFormStudents]);

  const assignFilteredPuzzles = useMemo(() => {
    const q = assignPuzzleSearch.trim().toLowerCase();
    if (!q) return puzzles;
    return puzzles.filter((p) =>
      p.title.toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) ||
      (p.theme || '').toLowerCase().includes(q)
    );
  }, [puzzles, assignPuzzleSearch]);

  const toggleAssignPuzzle = useCallback((id: string) => {
    setAssignSelectedPuzzles((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const toggleAssignGroup = useCallback((group: string) => {
    const removing = assignSelectedGroups.includes(group);
    setAssignSelectedGroups((prev) => (prev.includes(group) ? prev.filter((x) => x !== group) : [...prev, group]));
    if (removing) {
      const groupStudentIds = new Set(students.filter((s) => s.group === group).map((s) => s.id));
      setAssignExcludedStudentIds((prev) => prev.filter((id) => !groupStudentIds.has(id)));
      setAssignGroupSearches((prev) => {
        const next = { ...prev };
        delete next[group];
        return next;
      });
    }
    setAssignFieldErrors((p) => (p.targets ? { ...p, targets: undefined } : p));
  }, [assignSelectedGroups, students]);

  const toggleAssignGroupStudent = useCallback((studentId: string) => {
    setAssignExcludedStudentIds((prev) => (
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    ));
    setAssignFieldErrors((p) => (p.targets ? { ...p, targets: undefined } : p));
  }, []);

  const addAssignStudent = useCallback((studentId: string) => {
    setAssignSelectedStudents((prev) => (prev.includes(studentId) ? prev : [...prev, studentId]));
    setAssignStudentPickerAddedCount((count) => count + 1);
    setAssignFieldErrors((p) => (p.targets ? { ...p, targets: undefined } : p));
  }, []);

  const addAssignStudents = useCallback((studentIds: string[]) => {
    setAssignSelectedStudents((prev) => {
      const merged = new Set(prev);
      studentIds.forEach((id) => merged.add(id));
      return [...merged];
    });
    setAssignStudentPickerAddedCount((count) => count + studentIds.length);
    setAssignFieldErrors((p) => (p.targets ? { ...p, targets: undefined } : p));
  }, []);

  const removeAssignStudent = useCallback((studentId: string) => {
    setAssignSelectedStudents((prev) => prev.filter((x) => x !== studentId));
  }, []);

  const resetAssignForm = useCallback(() => {
    setAssignTitle('');
    setAssignDueDate('');
    setAssignSelectedPuzzles([]);
    setAssignSelectedGroups([]);
    setAssignExcludedStudentIds([]);
    setAssignGroupSearches({});
    setAssignSelectedStudents([]);
    setAssignPuzzleSearch('');
    setAssignStudentPickerSearch('');
    setShowAssignStudentPicker(false);
    setAssignStudentPickerAddedCount(0);
    setAssignMode('groups');
    setAssignDailyTargetDrafts({});
    setAssignDefaultTargets({ dailyGameTarget: 0, dailyPuzzleTarget: 0, minPuzzleAccuracyPct: 60 });
    setAssignWeeklyEditId(null);
    setAssignGoalTab('weekly');
    setAssignFieldErrors({});
    setAssignFormPurpose('puzzle');
  }, []);

  const applyAssignDefaultsToAll = useCallback(() => {
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of assignFormStudents) {
        next[s.id] = {
          dailyGameTarget: assignDefaultTargets.dailyGameTarget ?? 0,
          dailyPuzzleTarget: assignDefaultTargets.dailyPuzzleTarget ?? 0,
          minPuzzleAccuracyPct: assignDefaultTargets.minPuzzleAccuracyPct ?? 60,
        };
      }
      return next;
    });
  }, [assignFormStudents, assignDefaultTargets]);

  const applyAssignDefaultsToWeek = useCallback(() => {
    const dailyGameTarget = assignDefaultTargets.dailyGameTarget ?? 0;
    const dailyPuzzleTarget = assignDefaultTargets.dailyPuzzleTarget ?? 0;
    const minPuzzleAccuracyPct = assignDefaultTargets.minPuzzleAccuracyPct ?? 60;
    const dayPatch = {
      dailyGameTarget: dailyGameTarget > 0 ? dailyGameTarget : undefined,
      dailyPuzzleTarget: dailyPuzzleTarget > 0 ? dailyPuzzleTarget : undefined,
      minPuzzleAccuracyPct,
    };
    const weeklySchedule = Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((day) => [day, { ...dayPatch }]),
    ) as NonNullable<StudentDailyTarget['weeklySchedule']>;
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of assignFormStudents) {
        next[s.id] = {
          ...next[s.id],
          dailyGameTarget,
          dailyPuzzleTarget,
          minPuzzleAccuracyPct,
          weeklySchedule,
        };
      }
      return next;
    });
  }, [assignFormStudents, assignDefaultTargets]);

  const handleAssignDraftChange = useCallback((studentId: string, patch: Partial<StudentDailyTarget>) => {
    setAssignDailyTargetDrafts((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
  }, []);

  const handleAssignDayChange = useCallback((
    studentId: string,
    day: number,
    patch: Partial<NonNullable<StudentDailyTarget['weeklySchedule']>[number]>,
  ) => {
    setAssignDailyTargetDrafts((prev) => {
      const cur = prev[studentId] ?? {};
      const schedule = { ...(cur.weeklySchedule ?? {}), [day]: { ...(cur.weeklySchedule?.[day] ?? {}), ...patch } };
      return { ...prev, [studentId]: { ...cur, weeklySchedule: schedule } };
    });
  }, []);

  const handleAssignBulkDraftChange = useCallback((patch: Partial<StudentDailyTarget>) => {
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of assignFormStudents) {
        next[s.id] = { ...next[s.id], ...patch };
      }
      return next;
    });
  }, [assignFormStudents]);

  const handleAssignBulkDayChange = useCallback((
    day: number,
    patch: Partial<NonNullable<StudentDailyTarget['weeklySchedule']>[number]>,
  ) => {
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of assignFormStudents) {
        const cur = next[s.id] ?? {};
        const schedule = { ...(cur.weeklySchedule ?? {}), [day]: { ...(cur.weeklySchedule?.[day] ?? {}), ...patch } };
        next[s.id] = { ...cur, weeklySchedule: schedule };
      }
      return next;
    });
  }, [assignFormStudents]);

  const copyAssignWeeklyToAll = useCallback((sourceStudentId: string) => {
    const source = assignDailyTargetDrafts[sourceStudentId];
    if (!source) return;
    const clonedSchedule = source.weeklySchedule
      ? Object.fromEntries(
          Object.entries(source.weeklySchedule).map(([k, v]) => [k, { ...v }]),
        ) as NonNullable<StudentDailyTarget['weeklySchedule']>
      : undefined;
    setAssignDailyTargetDrafts((prev) => {
      const next = { ...prev };
      for (const s of assignFormStudents) {
        next[s.id] = {
          ...next[s.id],
          dailyGameTarget: source.dailyGameTarget,
          dailyPuzzleTarget: source.dailyPuzzleTarget,
          minPuzzleAccuracyPct: source.minPuzzleAccuracyPct,
          weeklySchedule: clonedSchedule ? { ...clonedSchedule } : undefined,
        };
      }
      return next;
    });
  }, [assignDailyTargetDrafts, assignFormStudents]);

  const assignFormHasPlatformGoals = useCallback((): boolean => {
    return assignFormStudents.some((s) => {
      const t = assignDailyTargetDrafts[s.id];
      if (!t) return false;
      if ((t.dailyGameTarget ?? 0) > 0 || (t.dailyPuzzleTarget ?? 0) > 0) return true;
      return Object.values(t.weeklySchedule ?? {}).some(
        (day) => (day.dailyGameTarget ?? 0) > 0 || (day.dailyPuzzleTarget ?? 0) > 0,
      );
    });
  }, [assignFormStudents, assignDailyTargetDrafts]);

  const handleCreateAssignment = useCallback(() => {
    const errors: { title?: string; targets?: string; goals?: string; puzzles?: string } = {};
    if (!assignTitle.trim()) errors.title = 'Başlık zorunludur.';
    const selectedTargets =
      assignMode === 'groups'
        ? [
            ...assignSelectedGroups.map((g) => `group:${g}`),
            ...assignExcludedStudentIds.map((id) => `exclude:${id}`),
          ]
        : assignSelectedStudents;
    if (assignMode === 'groups') {
      if (assignSelectedGroups.length === 0) {
        errors.targets = 'En az bir grup seçin.';
      } else if (assignFormStudents.length === 0) {
        errors.targets = 'Grupta atanacak en az bir öğrenci bırakın.';
      }
    } else if (selectedTargets.length === 0) {
      errors.targets = 'En az bir öğrenci seçin.';
    }

    const isProgramForm = assignFormPurpose === 'program';
    if (isProgramForm && !assignFormHasPlatformGoals()) {
      errors.goals = 'Günlük program için en az bir maç veya bulmaca hedefi girin.';
    }
    if (!isProgramForm && assignSelectedPuzzles.length === 0) {
      errors.puzzles = 'Ödev takibi için en az bir bulmaca seçin.';
    }

    if (Object.keys(errors).length > 0) {
      setAssignFieldErrors(errors);
      const parts = [errors.title, errors.targets, errors.goals, errors.puzzles].filter(Boolean);
      showToast(`Kaydedilemedi: ${parts.join(' ')}`, 'warning');
      return;
    }

    setAssignFieldErrors({});

    const studentDailyTargets: Record<string, StudentDailyTarget> = {};
    for (const s of assignFormStudents) {
      const t = assignDailyTargetDrafts[s.id];
      if (!t) continue;
      const dailyGameTarget = Math.max(0, Number(t.dailyGameTarget) || 0);
      const dailyPuzzleTarget = Math.max(0, Number(t.dailyPuzzleTarget) || 0);
      const minPuzzleAccuracyPct = Math.max(0, Math.min(100, Number(t.minPuzzleAccuracyPct) || 60));
      if (dailyGameTarget > 0 || dailyPuzzleTarget > 0 || t.weeklySchedule) {
        studentDailyTargets[s.id] = {
          dailyGameTarget,
          dailyPuzzleTarget,
          minPuzzleAccuracyPct,
          weeklySchedule: t.weeklySchedule,
        };
      }
    }

    const today = homeworkDayKey();
    const due = assignDueDate.trim();
    const hwGameTarget = Math.max(0, Number(assignDefaultTargets.dailyGameTarget) || 0);
    const hwPuzzleTarget = Math.max(0, Number(assignDefaultTargets.dailyPuzzleTarget) || 0);
    const hwAccuracy = Math.max(0, Math.min(100, Number(assignDefaultTargets.minPuzzleAccuracyPct) || 60));
    addHomework({
      title: assignTitle.trim(),
      puzzles: isProgramForm ? [] : assignSelectedPuzzles,
      dueDate: due,
      startDate: today,
      endDate: due || undefined,
      createdAt: new Date().toISOString(),
      assignedTo: selectedTargets,
      dailyGameTarget: hwGameTarget > 0 ? hwGameTarget : undefined,
      dailyPuzzleTarget: hwPuzzleTarget > 0 ? hwPuzzleTarget : undefined,
      minPuzzleAccuracyPct: hwPuzzleTarget > 0 ? hwAccuracy : undefined,
      studentDailyTargets: Object.keys(studentDailyTargets).length > 0
        ? studentDailyTargets
        : undefined,
    });
    resetAssignForm();
    setShowAssignForm(false);
    if (isProgramForm) {
      setPanelTab('program');
      setProgramAnalysisView('list');
    }
    showToast(isProgramForm ? 'Günlük program oluşturuldu.' : 'Ödev ataması oluşturuldu.', 'success');
  }, [
    addHomework,
    assignDailyTargetDrafts,
    assignDueDate,
    assignFormHasPlatformGoals,
    assignFormPurpose,
    assignFormStudents,
    assignMode,
    assignExcludedStudentIds,
    assignSelectedGroups,
    assignSelectedPuzzles,
    assignSelectedStudents,
    assignTitle,
    assignDefaultTargets,
    resetAssignForm,
    showToast,
  ]);

  const saveStudentDailyTargets = useCallback(() => {
    if (!programSelectedHw) {
      showToast('Kaydetmek için günlük program ataması seçin.', 'warning');
      return;
    }
    const merged: Record<string, StudentDailyTarget> = {
      ...(programSelectedHw.studentDailyTargets ?? {}),
    };
    let touched = 0;
    for (const student of programStudents) {
      const t = dailyTargetDrafts[student.id];
      if (!t) continue;
      merged[student.id] = {
        dailyGameTarget: Math.max(0, Number(t.dailyGameTarget) || 0),
        dailyPuzzleTarget: Math.max(0, Number(t.dailyPuzzleTarget) || 0),
        minPuzzleAccuracyPct: Math.max(0, Math.min(100, Number(t.minPuzzleAccuracyPct) || 60)),
        weeklySchedule: t.weeklySchedule,
      };
      touched += 1;
    }
    if (touched === 0) {
      showToast('Kaydedilecek öğrenci hedefi bulunamadı.', 'warning');
      return;
    }
    updateHomework(programSelectedHw.id, { studentDailyTargets: merged });
    showToast(`Günlük program kaydedildi (${programSelectedHw.title}).`, 'success');
  }, [programSelectedHw, programStudents, dailyTargetDrafts, updateHomework, showToast]);

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Header */}
      <div className="relative z-30 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 rounded-2xl border border-white/[0.06] bg-[#0f172a]/50 backdrop-blur-sm px-5 py-4">
        <div className="flex items-start gap-4">
          <div className="hidden sm:flex w-11 h-11 rounded-xl premium-gradient items-center justify-center shadow-lg shadow-indigo-500/20 shrink-0">
            <CheckSquare className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ödev Yönetimi
            </h2>
            {analysisView === 'detail' && selectedHw ? (
              <p className="text-slate-400 text-sm mt-0.5 flex flex-wrap items-center gap-2">
                <button type="button" onClick={backToHomeworkList} className="text-indigo-400 hover:text-indigo-300 font-semibold">
                  ← Atama listesi
                </button>
                <span className="text-slate-600">·</span>
                <span>{selectedHw.title}</span>
                <span className="text-slate-600">·</span>
                <span className="text-indigo-300/80">{selectedHw.puzzles.length} bulmaca</span>
              </p>
            ) : selectedHw ? (
              <p className="text-slate-400 text-sm mt-0.5 flex flex-wrap items-center gap-2">
                <span>{selectedHw.title}</span>
                <span className="text-slate-600">·</span>
                <span className="text-indigo-300/80">{selectedHw.puzzles.length} soru</span>
                {isOverdue && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 text-[10px] font-bold uppercase">
                    Süresi doldu
                  </span>
                )}
              </p>
            ) : (
              <p className="text-slate-400 text-sm mt-0.5">
                {trackingHomeworks.length > 0 ? (
                  <>
                    <span className="text-slate-300">{trackingHomeworks.length} bulmaca ödevi</span>
                    <span className="text-slate-600 mx-1.5">·</span>
                    <span>{programHomeworks.length} günlük program</span>
                    <span className="text-slate-600 mx-1.5">·</span>
                    <span className="text-slate-500">{loadedAttemptCount} deneme kaydı</span>
                  </>
                ) : (
                  'Henüz ödev yok — yeni atama oluşturun'
                )}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => {
              if (!showAssignForm) {
                setAssignFormPurpose(panelTab === 'program' ? 'program' : 'puzzle');
              }
              setShowAssignForm((v) => !v);
            }}
            className="flex items-center gap-2 px-4 py-2.5 premium-gradient rounded-xl text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition-all hover:shadow-indigo-500/40"
          >
            <Plus className="w-4 h-4" />
            {showAssignForm
              ? 'Formu Kapat'
              : panelTab === 'program'
                ? 'Yeni Günlük Program'
                : 'Yeni Ödev Ata'}
          </button>
          <button
            type="button"
            onClick={() => refreshFromStorage()}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-white/[0.04] border border-white/[0.08] rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.08] transition-all"
            title="Öğrenci denemelerini ve teslimleri yeniden yükle"
          >
            <RefreshCw className="w-4 h-4" />
            <span className="hidden sm:inline">Yenile</span>
          </button>
          {trackingHomeworks.length > 0 && panelTab === 'odev' && (
          <div className="relative z-40 flex-1 sm:flex-none">
            <button onClick={() => setShowHwPicker(!showHwPicker)} className="flex items-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-white/[0.04] border border-white/[0.08] rounded-xl text-sm font-semibold text-white hover:bg-white/[0.08] transition-all">
              <Filter className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="truncate max-w-[140px]">{selectedHw?.title || 'Tüm Ödevler'}</span>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${showHwPicker ? 'rotate-180' : ''}`} />
            </button>
            {showHwPicker && (
              <div className="absolute right-0 top-full mt-2 w-80 bg-[#0f172a] border border-white/10 rounded-lg shadow-2xl z-50 overflow-hidden">
                <div className="max-h-[min(70vh,480px)] overflow-y-auto custom-scrollbar">
                  <button
                    onClick={() => { setSelectedHwId(ALL_HOMEWORKS_ID); setAnalysisView('list'); setShowHwPicker(false); }}
                    className={`w-full text-left p-4 border-b border-white/5 hover:bg-white/5 transition-colors ${selectedHwId === ALL_HOMEWORKS_ID && analysisView === 'list' ? 'bg-indigo-600/10' : ''}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-2 h-2 rounded-full flex-shrink-0 bg-indigo-500" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">Tüm Ödevler</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">{trackingHomeworks.length} bulmaca ödevi</p>
                      </div>
                      {selectedHwId === ALL_HOMEWORKS_ID && <CheckSquare className="w-4 h-4 text-indigo-400 flex-shrink-0" />}
                    </div>
                  </button>
                  {trackingHomeworks.map(hw => {
                    const active = selectedHwId === hw.id;
                    const hwAssignees = getAssignees(hw);
                    const overdue = !!hw.dueDate && new Date(hw.dueDate) < new Date();
                    return (
                      <button key={hw.id} onClick={() => { openHomeworkDetail(hw.id); setShowHwPicker(false); }} className={`w-full text-left p-4 border-b border-white/5 hover:bg-white/5 transition-colors ${active && analysisView === 'detail' ? 'bg-indigo-600/10' : ''}`}>
                        <div className="flex items-center gap-3">
                          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${overdue ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-white truncate">{hw.title}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {hw.puzzles.length} bulmaca
                              {showStudentCounts ? ` · ${hwAssignees.length} öğrenci` : ''}
                              {hw.dueDate
                                ? ` · ${new Date(hw.dueDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}`
                                : ' · Kalıcı ödev'}
                            </p>
                          </div>
                          {active && <CheckSquare className="w-4 h-4 text-indigo-400 flex-shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      {showAssignForm && (
        <>
        <div
          className="fixed inset-0 z-50 flex justify-center items-start sm:items-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm overflow-y-auto"
          onClick={() => setShowAssignForm(false)}
        >
        <div
          className="bg-[#1e293b] border border-white/10 rounded-2xl shadow-2xl w-full max-w-5xl flex flex-col max-h-[calc(100dvh-0.5rem)] sm:max-h-[min(90dvh,860px)] my-1 sm:my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 sm:py-4 border-b border-white/10 shrink-0">
            <div className="min-w-0">
              <h3 className="text-sm font-black text-white tracking-wide">
                {assignFormPurpose === 'program' ? 'Yeni Günlük Program' : 'Yeni Ödev Ataması'}
              </h3>
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-0.5 truncate">
                {assignFormPurpose === 'program'
                  ? `${assignMode === 'groups' ? assignSelectedGroups.length : assignSelectedStudents.length} Hedef · Platform`
                  : `${assignSelectedPuzzles.length} Bulmaca · ${assignMode === 'groups' ? assignSelectedGroups.length : assignSelectedStudents.length} Hedef`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAssignForm(false)}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
              aria-label="Kapat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">Ödev Başlığı</p>
              <input
                value={assignTitle}
                onChange={(e) => {
                  setAssignTitle(e.target.value);
                  if (assignFieldErrors.title) setAssignFieldErrors((p) => ({ ...p, title: undefined }));
                }}
                placeholder="Örn: Haftalık Taktik Ödevi"
                className={`input-base w-full ${assignFieldErrors.title ? 'border-rose-500/60 ring-1 ring-rose-500/30' : ''}`}
              />
              {assignFieldErrors.title ? (
                <p className="text-[11px] text-rose-400 mt-1">{assignFieldErrors.title}</p>
              ) : null}
            </div>
            <div>
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                Son Teslim Tarihi <span className="text-slate-600 font-bold normal-case">(isteğe bağlı)</span>
              </p>
              <input
                type="date"
                value={assignDueDate}
                onChange={(e) => setAssignDueDate(e.target.value)}
                className="input-base w-full [color-scheme:dark]"
              />
            </div>
          </div>

          <div className="flex bg-black/30 p-1 rounded-lg w-full sm:w-fit">
            <button
              type="button"
              onClick={() => setAssignMode('groups')}
              className={`px-4 py-2 rounded-lg text-xs font-black transition-all ${assignMode === 'groups' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Gruplara Ata
            </button>
            <button
              type="button"
              onClick={() => setAssignMode('students')}
              className={`px-4 py-2 rounded-lg text-xs font-black transition-all ${assignMode === 'students' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Öğrencilere Ata
            </button>
          </div>

          <div className={`grid grid-cols-1 ${assignFormPurpose === 'program' ? '' : 'lg:grid-cols-2'} gap-4`}>
            <div className={`bg-black/20 border rounded-lg p-4 space-y-2 ${assignFieldErrors.targets ? 'border-rose-500/40' : 'border-white/10'}`}>
              <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">Atanacaklar</p>
              {assignFieldErrors.targets ? (
                <p className="text-[11px] text-rose-400">{assignFieldErrors.targets}</p>
              ) : null}
              <div className="max-h-56 sm:max-h-64 overflow-y-auto space-y-1 pr-1">
                {assignMode === 'groups'
                  ? (
                    <div className="space-y-2">
                      {studentGroups.map((g) => {
                        const selected = assignSelectedGroups.includes(g);
                        const groupStudents = students
                          .filter((s) => s.group === g)
                          .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
                        const activeCount = groupStudents.filter((s) => !assignExcludedStudentIdSet.has(s.id)).length;
                        const search = assignGroupSearches[g] ?? '';
                        const normalizedSearch = normalizeSearchText(search);
                        const filteredGroupStudents = !normalizedSearch
                          ? groupStudents
                          : groupStudents.filter((student) =>
                              searchIncludesText(student.name, normalizedSearch) ||
                              searchIncludesText(String(student.id), normalizedSearch),
                            );
                        return (
                          <div key={g} className="space-y-1">
                            <button
                              type="button"
                              onClick={() => toggleAssignGroup(g)}
                              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                                selected ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30' : 'bg-slate-800/60 text-slate-300 border border-transparent hover:border-white/10'
                              }`}
                            >
                              {g}
                            </button>
                            {selected ? (
                              <div className="rounded-xl border border-indigo-500/15 bg-indigo-500/5 p-2.5">
                                <div className="flex items-center justify-between gap-2 px-1 pb-2">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300 truncate">
                                    {g}
                                  </span>
                                  <span className="text-[10px] text-slate-500 font-bold">
                                    {showStudentCounts ? `${activeCount}/${groupStudents.length} öğrenci` : 'Öğrenci listesi'}
                                  </span>
                                </div>
                                <div className="relative mb-2">
                                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                                  <input
                                    value={search}
                                    onChange={(e) => setAssignGroupSearches((prev) => ({ ...prev, [g]: e.target.value }))}
                                    placeholder="Grupta öğrenci ara..."
                                    className="w-full rounded-lg border border-white/10 bg-slate-900/70 py-2 pl-9 pr-3 text-[11px] font-medium text-white placeholder:text-slate-500 outline-none focus:border-indigo-500/40"
                                  />
                                </div>
                                <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                                  {filteredGroupStudents.length === 0 ? (
                                    <div className="rounded-lg border border-dashed border-white/10 bg-slate-900/30 px-3 py-4 text-center text-[11px] text-slate-500">
                                      Aramaya uygun öğrenci bulunamadı.
                                    </div>
                                  ) : filteredGroupStudents.map((student) => {
                                    const excluded = assignExcludedStudentIdSet.has(student.id);
                                    return (
                                      <div
                                        key={student.id}
                                        className={`flex items-center gap-2 rounded-lg px-2.5 py-2 border transition-colors ${
                                          excluded
                                            ? 'bg-slate-900/50 border-white/5'
                                            : 'bg-indigo-600/10 border-indigo-500/20'
                                        }`}
                                      >
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${
                                          excluded ? 'bg-slate-800 text-slate-500' : 'bg-indigo-500/20 text-indigo-200'
                                        }`}>
                                          {student.name.charAt(0)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <p className={`text-xs font-bold truncate ${excluded ? 'text-slate-500 line-through' : 'text-white'}`}>
                                            {student.name}
                                          </p>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => toggleAssignGroupStudent(student.id)}
                                          className={`p-1.5 rounded-lg shrink-0 ${
                                            excluded
                                              ? 'text-emerald-300 hover:bg-emerald-500/10'
                                              : 'text-rose-300 hover:bg-rose-500/10'
                                          }`}
                                          title={excluded ? 'Öğrenciyi tekrar ekle' : 'Öğrenciyi çıkar'}
                                        >
                                          {excluded ? <Plus className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )
                  : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">
                          Seçilen öğrenciler ({assignSelectedStudentObjects.length})
                        </p>
                        <button
                          type="button"
                          onClick={() => { setAssignStudentPickerAddedCount(0); setShowAssignStudentPicker(true); }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 text-[10px] font-black uppercase tracking-wider hover:bg-indigo-600/30"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Öğrenci Ekle
                        </button>
                      </div>
                      <div className="max-h-40 sm:max-h-44 overflow-y-auto space-y-1 pr-1">
                        {assignSelectedStudentObjects.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-white/10 bg-slate-900/30 px-3 py-6 text-center text-[11px] text-slate-500">
                            Henüz öğrenci seçilmedi.
                          </div>
                        ) : assignSelectedStudentObjects.map((s) => (
                          <div
                            key={s.id}
                            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg bg-indigo-600/10 text-slate-200 border border-indigo-500/20"
                          >
                            <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center font-black text-slate-300 text-xs shrink-0">
                              {s.name.charAt(0)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <span className="block truncate text-xs font-bold">{s.name}</span>
                              <span className="text-[10px] text-slate-500">{s.group || 'Grupsuz'}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeAssignStudent(s.id)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 shrink-0"
                              title="Öğrenciyi çıkar"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            </div>

            {assignFormPurpose !== 'program' ? (
            <div className={`bg-black/20 border rounded-lg p-4 space-y-2 ${assignFieldErrors.puzzles ? 'border-rose-500/40' : 'border-white/10'}`}>
              <p className="text-[10px] text-slate-500 font-black uppercase tracking-widest">
                Bulmacalar
              </p>
              {assignFieldErrors.puzzles ? (
                <p className="text-[11px] text-rose-400">{assignFieldErrors.puzzles}</p>
              ) : null}
              <input
                value={assignPuzzleSearch}
                onChange={(e) => setAssignPuzzleSearch(e.target.value)}
                placeholder="Bulmaca ara..."
                className="input-base w-full"
              />
              <div className="max-h-40 sm:max-h-44 overflow-y-auto space-y-1 pr-1">
                {assignFilteredPuzzles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleAssignPuzzle(p.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                      assignSelectedPuzzles.includes(p.id) ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800/60 text-slate-300 border border-transparent hover:border-white/10'
                    }`}
                  >
                    <span className="block truncate">{p.title}</span>
                    <span className="text-[10px] text-slate-500">{p.difficulty} · {p.points}p</span>
                  </button>
                ))}
              </div>
            </div>
            ) : null}
          </div>

          {assignFormPurpose === 'program' && assignFieldErrors.goals ? (
            <p className="text-[11px] text-rose-400">{assignFieldErrors.goals}</p>
          ) : null}

          {assignFormStudents.length > 0 && assignFormPurpose === 'program' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-white">Haftalık / Günlük Hedefler</h4>
                <div className="flex bg-black/30 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAssignGoalTab('weekly')}
                    className={`px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${assignGoalTab === 'weekly' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    Haftalık hedef
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignGoalTab('daily')}
                    className={`px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${assignGoalTab === 'daily' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    Günlük varsayılan
                  </button>
                </div>
              </div>

              {assignGoalTab === 'weekly' ? (
                <WeeklyScheduleGrid
                  variant="assign"
                  students={assignFormStudents}
                  drafts={assignDailyTargetDrafts}
                  onDraftChange={handleAssignDraftChange}
                  onDayChange={handleAssignDayChange}
                  onBulkDraftChange={handleAssignBulkDraftChange}
                  onBulkDayChange={handleAssignBulkDayChange}
                  onCopyToAll={copyAssignWeeklyToAll}
                  onSave={() => {}}
                  selectedStudentId={assignWeeklyEditId}
                  onSelectStudent={setAssignWeeklyEditId}
                />
              ) : (
            <div className="bg-black/20 border border-indigo-500/20 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] text-slate-500">
                  Maç ve bulmaca: sistem + Lichess + Chess.com · Min doğruluk yalnızca bulmaca için · Tüm günler için aynı varsayılan
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2 p-3 rounded-lg bg-slate-900/60 border border-white/5">
                <div>
                  <p className="text-[9px] text-slate-500 uppercase mb-1">Varsayılan maç</p>
                  <input
                    type="number"
                    min={0}
                    value={numericTargetDisplay(assignDefaultTargets.dailyGameTarget)}
                    onChange={(e) => setAssignDefaultTargets((p) => ({ ...p, dailyGameTarget: parseNumericTargetInput(e.target.value) }))}
                    onFocus={() => setAssignDefaultTargets((p) => ({ ...p, dailyGameTarget: clearZeroOnFocus(p.dailyGameTarget) }))}
                    onBlur={(e) => { if (e.target.value === '') setAssignDefaultTargets((p) => ({ ...p, dailyGameTarget: 0 })); }}
                    className="input-base w-20"
                  />
                </div>
                <div>
                  <p className="text-[9px] text-slate-500 uppercase mb-1">Varsayılan bulmaca</p>
                  <input
                    type="number"
                    min={0}
                    value={numericTargetDisplay(assignDefaultTargets.dailyPuzzleTarget)}
                    onChange={(e) => setAssignDefaultTargets((p) => ({ ...p, dailyPuzzleTarget: parseNumericTargetInput(e.target.value) }))}
                    onFocus={() => setAssignDefaultTargets((p) => ({ ...p, dailyPuzzleTarget: clearZeroOnFocus(p.dailyPuzzleTarget) }))}
                    onBlur={(e) => { if (e.target.value === '') setAssignDefaultTargets((p) => ({ ...p, dailyPuzzleTarget: 0 })); }}
                    className="input-base w-20"
                  />
                </div>
                <div>
                  <p className="text-[9px] text-slate-500 uppercase mb-1">Bulmaca min %</p>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={numericTargetDisplay(assignDefaultTargets.minPuzzleAccuracyPct)}
                    onChange={(e) => setAssignDefaultTargets((p) => ({ ...p, minPuzzleAccuracyPct: parseNumericTargetInput(e.target.value) }))}
                    onFocus={() => setAssignDefaultTargets((p) => ({ ...p, minPuzzleAccuracyPct: clearZeroOnFocus(p.minPuzzleAccuracyPct ?? 60) }))}
                    onBlur={(e) => { if (e.target.value === '') setAssignDefaultTargets((p) => ({ ...p, minPuzzleAccuracyPct: 60 })); }}
                    className="input-base w-20"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyAssignDefaultsToAll}
                  className="px-3 py-2 rounded-lg bg-indigo-600/30 text-indigo-300 text-xs font-bold hover:bg-indigo-600/50"
                >
                  Tüm öğrencilere uygula
                </button>
                <button
                  type="button"
                  onClick={applyAssignDefaultsToWeek}
                  className="px-3 py-2 rounded-lg bg-violet-600/30 text-violet-300 text-xs font-bold hover:bg-violet-600/50"
                >
                  Haftaya uygula
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto">
                <ResponsiveTable minWidth={480}>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 uppercase tracking-wider">
                      <th className="text-left py-2 pr-2">Öğrenci</th>
                      <th className="text-left py-2 px-2">Günlük maç</th>
                      <th className="text-left py-2 px-2">Günlük bulmaca</th>
                      <th className="text-left py-2 pl-2">Bulmaca min doğruluk %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignFormStudents.map((student) => {
                      const draft = assignDailyTargetDrafts[student.id] ?? {};
                      return (
                        <tr key={student.id} className="border-t border-white/5">
                          <td data-label="Öğrenci" className="py-2 pr-2 text-slate-200 font-medium">{student.name}</td>
                          <td data-label="Günlük maç" className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              value={numericTargetDisplay(draft.dailyGameTarget)}
                              onChange={(e) => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], dailyGameTarget: parseNumericTargetInput(e.target.value) },
                              }))}
                              onFocus={() => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], dailyGameTarget: clearZeroOnFocus(prev[student.id]?.dailyGameTarget) },
                              }))}
                              onBlur={(e) => {
                                if (e.target.value === '') setAssignDailyTargetDrafts((prev) => ({
                                  ...prev,
                                  [student.id]: { ...prev[student.id], dailyGameTarget: 0 },
                                }));
                              }}
                              className="input-base w-24"
                            />
                          </td>
                          <td data-label="Günlük bulmaca" className="py-2 px-2">
                            <input
                              type="number"
                              min={0}
                              value={numericTargetDisplay(draft.dailyPuzzleTarget)}
                              onChange={(e) => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], dailyPuzzleTarget: parseNumericTargetInput(e.target.value) },
                              }))}
                              onFocus={() => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], dailyPuzzleTarget: clearZeroOnFocus(prev[student.id]?.dailyPuzzleTarget) },
                              }))}
                              onBlur={(e) => {
                                if (e.target.value === '') setAssignDailyTargetDrafts((prev) => ({
                                  ...prev,
                                  [student.id]: { ...prev[student.id], dailyPuzzleTarget: 0 },
                                }));
                              }}
                              className="input-base w-24"
                            />
                          </td>
                          <td data-label="Bulmaca min doğruluk %" className="py-2 pl-2">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={numericTargetDisplay(draft.minPuzzleAccuracyPct)}
                              onChange={(e) => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], minPuzzleAccuracyPct: parseNumericTargetInput(e.target.value) },
                              }))}
                              onFocus={() => setAssignDailyTargetDrafts((prev) => ({
                                ...prev,
                                [student.id]: { ...prev[student.id], minPuzzleAccuracyPct: clearZeroOnFocus(prev[student.id]?.minPuzzleAccuracyPct ?? 60) },
                              }))}
                              onBlur={(e) => {
                                if (e.target.value === '') setAssignDailyTargetDrafts((prev) => ({
                                  ...prev,
                                  [student.id]: { ...prev[student.id], minPuzzleAccuracyPct: 60 },
                                }));
                              }}
                              className="input-base w-24"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </ResponsiveTable>
              </div>
            </div>
              )}
            </div>
          ) : null}
          </div>

          <div className="shrink-0 border-t border-white/10 px-4 sm:px-5 py-3 sm:py-4 space-y-3 bg-[#1e293b] rounded-b-2xl">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="bg-black/30 rounded-lg p-3 text-center border border-white/5">
              <p className="text-lg font-black text-indigo-400">{assignSelectedPuzzles.length}</p>
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Bulmaca</p>
            </div>
            <div className="bg-black/30 rounded-lg p-3 text-center border border-white/5">
              <p className="text-lg font-black text-emerald-400">
                {assignMode === 'groups'
                  ? assignFormStudents.length
                  : assignFormStudents.length}
              </p>
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Öğrenci</p>
            </div>
            <div className="bg-black/30 rounded-lg p-3 text-center border border-white/5">
              <p className="text-lg font-black text-amber-400">
                {puzzles
                  .filter((p) => assignSelectedPuzzles.includes(p.id))
                  .reduce((sum, p) => sum + p.points, 0)}
              </p>
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Toplam Puan</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={() => setShowAssignForm(false)} className="px-4 py-2.5 rounded-lg text-xs bg-slate-800 text-slate-300 font-bold hover:bg-slate-700">
              İptal
            </button>
            <button type="button" onClick={resetAssignForm} className="px-4 py-2.5 rounded-lg text-xs bg-slate-800 text-slate-300 font-bold hover:bg-slate-700">
              Temizle
            </button>
            <button
              type="button"
              onClick={handleCreateAssignment}
              className="px-5 py-2.5 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-black uppercase tracking-wider"
            >
              Ödevi Kaydet ve Ata
            </button>
          </div>
          </div>
        </div>
        </div>
        {assignMode === 'students' && showAssignStudentPicker && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-in fade-in" onClick={() => { setShowAssignStudentPicker(false); setAssignStudentPickerSearch(''); setAssignStudentPickerAddedCount(0); }}>
            <div className="bg-[#15181c] border border-white/10 rounded-3xl shadow-3xl w-full max-w-sm overflow-hidden animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
              <div className="p-6 border-b border-white/5 bg-slate-900/50 flex items-center justify-between">
                <h3 className="font-black text-white text-lg uppercase tracking-tight">Öğrenci Ekle</h3>
                <button type="button" onClick={() => { setShowAssignStudentPicker(false); setAssignStudentPickerSearch(''); setAssignStudentPickerAddedCount(0); }} className="text-slate-500 hover:text-white"><X className="w-6 h-6" /></button>
              </div>
              <div className="p-2 max-h-80 overflow-y-auto custom-scrollbar space-y-4">
                <div className="px-2 pt-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <input
                      value={assignStudentPickerSearch}
                      onChange={(e) => setAssignStudentPickerSearch(e.target.value)}
                      placeholder="Öğrenci ara..."
                      className="w-full rounded-xl border border-white/10 bg-slate-900/70 py-2.5 pl-10 pr-3 text-sm font-medium text-white placeholder:text-slate-500 outline-none focus:border-indigo-500/40"
                    />
                  </div>
                </div>
                <div>
                  <p className="px-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">Öğrenciler (Gruplara Göre)</p>
                  <div className="space-y-3">
                    {assignAvailableStudentsByGroup.map(({ groupName, students: groupStudents }) => (
                      <div key={groupName} className="border border-white/5 rounded-2xl p-2.5 bg-slate-900/30">
                        <div className="flex items-center justify-between px-1.5 pb-2 border-b border-white/5">
                          <span className="text-[11px] font-black text-teal-400 uppercase tracking-wider truncate max-w-[180px]">
                            {groupName} ({groupStudents.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => addAssignStudents(groupStudents.map((s) => s.id))}
                            className="px-2.5 py-1 rounded bg-teal-500/20 text-teal-300 text-[9px] font-black uppercase hover:bg-teal-500 hover:text-black transition-all active:scale-95 shadow-sm"
                          >
                            Hepsini Ekle
                          </button>
                        </div>
                        <div className="space-y-1 mt-2">
                          {groupStudents.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => addAssignStudent(s.id)}
                              className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-teal-500/10 group transition-all text-left"
                            >
                              <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center font-black text-slate-400 group-hover:bg-teal-500 group-hover:text-black transition-all text-xs shrink-0">
                                {s.name.charAt(0)}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-white leading-tight truncate">{s.name}</p>
                                <p className="text-[9px] text-slate-600 font-mono leading-none mt-0.5">#{s.id}</p>
                              </div>
                              <Plus className="w-3.5 h-3.5 text-slate-700 group-hover:text-teal-400 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  {filteredAssignAvailableStudents.length === 0 && (
                    <p className="text-center py-12 text-[11px] text-slate-600 italic">Eklenebilecek öğrenci kalmadı.</p>
                  )}
                </div>
              </div>
              <div className="p-4 border-t border-white/5 bg-black/40">
                <div className="space-y-3">
                  <p className="text-center text-[11px] font-medium text-slate-500">
                    {assignStudentPickerAddedCount > 0 ? `${assignStudentPickerAddedCount} öğrenci eklendi.` : 'Henüz öğrenci eklenmedi.'}
                  </p>
                  <button type="button" onClick={() => { setShowAssignStudentPicker(false); setAssignStudentPickerSearch(''); setAssignStudentPickerAddedCount(0); }} className="w-full py-3 rounded-xl bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 font-bold text-xs uppercase tracking-widest transition-all">Tamam</button>
                </div>
              </div>
            </div>
          </div>
        )}
        </>
      )}

      <div className="relative z-0 grid grid-cols-1 lg:grid-cols-[minmax(220px,260px)_minmax(0,1fr)] gap-5">
        <HomeworkTargetSelector
          target={targetFilter}
          onChange={handleTargetChange}
          branchOffices={branchOffices}
          disciplineBranches={disciplineBranches}
          trainingGroups={trainingGroups}
          filteredStudents={targetStudents}
        />

        <div className="min-w-0 rounded-2xl border border-white/[0.06] bg-[#0f172a]/40 backdrop-blur-sm overflow-y-auto max-h-[calc(100vh-12rem)]">
          <div className="flex overflow-x-auto border-b border-white/[0.05] bg-black/20 scrollbar-none">
            {([
              ['odev', 'Ödev Takibi', LayoutGrid],
              ['program', 'Günlük Program', Calendar],
              ['dosya', 'PDF & Video', FileText],
              ['calisma', 'Çalışmalar', BookOpen],
              ['lider', 'Lider Tablosu', Award],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPanelTab(key)}
                className={`relative flex items-center gap-2 px-5 py-3.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  panelTab === key
                    ? 'text-white'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className={`w-4 h-4 ${panelTab === key ? 'text-indigo-400' : ''}`} />
                {label}
                {panelTab === key && (
                  <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" />
                )}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5 space-y-4">
          {panelTab === 'odev' && (
            <>
              {analysisView === 'list' ? (
                <HomeworkAssignmentsList
                  homeworks={trackingHomeworks}
                  students={students}
                  attempts={homeworkAttempts}
                  submissions={homeworkSubmissions}
                  onOpenDetail={openHomeworkDetail}
                  onExtend={openExtendHomework}
                  onEditSchedule={openEditHomeworkSchedule}
                  onDelete={(hw) => void handleDeleteHomework(hw.id)}
                />
              ) : selectedHw ? (
                <HomeworkAssignmentDetail
                  homework={selectedHw}
                  students={students}
                  puzzles={puzzles}
                  stats={stats}
                  onBack={backToHomeworkList}
                  onSelectStudent={setDetailStat}
                  onResetStudent={handleResetStudent}
                  onDelete={() => handleDeleteHomework(selectedHw.id)}
                  onExtend={() => openExtendHomework(selectedHw)}
                  onEditSchedule={() => openEditHomeworkSchedule(selectedHw)}
                />
              ) : (
                <HomeworkAssignmentsList
                  homeworks={trackingHomeworks}
                  students={students}
                  attempts={homeworkAttempts}
                  submissions={homeworkSubmissions}
                  onOpenDetail={openHomeworkDetail}
                  onExtend={openExtendHomework}
                  onEditSchedule={openEditHomeworkSchedule}
                  onDelete={(hw) => void handleDeleteHomework(hw.id)}
                />
              )}
            </>
          )}

          {panelTab === 'program' && (
            <>
              {programAnalysisView === 'list' ? (
                programHomeworks.length > 0 ? (
                  <HomeworkAssignmentsList
                    homeworks={programHomeworks}
                    students={students}
                    attempts={homeworkAttempts}
                    submissions={homeworkSubmissions}
                    onOpenDetail={openProgramDetail}
                    onExtend={openExtendHomework}
                    onEditSchedule={openEditHomeworkSchedule}
                    onDelete={(hw) => void handleDeleteHomework(hw.id)}
                    hasPlatformActivityInRange={hasPlatformActivityInRange}
                    variant="platform"
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
                    <Calendar className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                    <p className="text-sm text-slate-400">Günlük program ataması bulunamadı</p>
                    <p className="text-xs text-slate-500 mt-2">Yeni Günlük Program ile Lichess/Chess.com hedeflerini tanımlayın</p>
                  </div>
                )
              ) : programSelectedHw && programAssigneesForStats.length > 0 ? (
                <DailyProgramAssignmentDetail
                  homework={programSelectedHw}
                  students={students}
                  stats={programStats}
                  viewDate={viewDate}
                  onViewDateChange={setViewDate}
                  onBack={backToProgramList}
                  onSelectStudent={setProgramDetailStat}
                  onRefreshPlatform={() => void refreshDailyPlatformStats({ force: true })}
                  loadingPlatform={loadingDailyPlatformStats}
                  scheduleStudents={programStudents}
                  drafts={dailyTargetDrafts}
                  onDraftChange={handleProgramDraftChange}
                  onDayChange={handleProgramDayChange}
                  onBulkDraftChange={handleProgramBulkDraftChange}
                  onBulkDayChange={handleProgramBulkDayChange}
                  onCopyToAll={copyProgramDraftToAll}
                  onSaveSchedule={saveStudentDailyTargets}
                  selectedStudentId={programStudentId}
                  onSelectScheduleStudent={setProgramStudentId}
                  dayCompletion={programDayCompletion}
                  dayProgress={programDayProgress}
                  onExtend={() => openExtendHomework(programSelectedHw)}
                  onEditScheduleMeta={() => openEditHomeworkSchedule(programSelectedHw)}
                  onDelete={() => void handleDeleteHomework(programSelectedHw.id)}
                />
              ) : (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
                  <Calendar className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                  <p className="text-sm text-slate-400">
                    {programSelectedHw ? 'Hedef seçiminde öğrenci bulunamadı' : 'Günlük program için ödev seçin'}
                  </p>
                  <button
                    type="button"
                    onClick={backToProgramList}
                    className="mt-4 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold"
                  >
                    Listeye dön
                  </button>
                </div>
              )}
            </>
          )}

          {panelTab === 'dosya' && <HomeworkFilesPanel visibleStudents={targetStudents} />}

          {panelTab === 'calisma' && (
            <StudyControlSection
              students={targetStudents}
              onOpenStudy={(studyId) => writeStudyEditorHash(studyId, 0)}
            />
          )}

          {panelTab === 'lider' && (
            <ClubLeaderboard
              allStudents={students}
              anchorStudent={targetStudents[0] ?? null}
              homeworkAttempts={homeworkAttempts}
              peerStudentsOverride={targetStudents}
            />
          )}
          </div>
        </div>
      </div>

      {/* Öğrenci bulmaca detayı — 3. seviye modal */}
      {liveDetailStat && selectedHw && (
        <StudentPuzzleDetailModal
          stat={liveDetailStat}
          homework={selectedHw}
          puzzles={puzzles}
          attempts={homeworkAttempts}
          onClose={() => setDetailStat(null)}
        />
      )}

      {liveProgramDetailStat && programSelectedHw && (() => {
        const student = students.find((s) => s.id === liveProgramDetailStat.studentId);
        if (!student) return null;
        return (
          <StudentPlatformDetailModal
            key={liveProgramDetailStat.studentId}
            stat={liveProgramDetailStat}
            homework={programSelectedHw}
            student={student}
            viewDate={viewDate}
            platformStats={viewDatePlatformStats[liveProgramDetailStat.studentId]}
            onClose={() => setProgramDetailStat(null)}
            onDiscoveredStats={(live) => {
              const prev = studentPlatformWeekStatsRef.current[student.id]?.[viewDate];
              const merged = mergePlatformDayStats(prev, live);
              applyPlatformStatsPatch({ [student.id]: { [viewDate]: merged } });
              const sec = merged.activityTimeSeconds ?? 0;
              if (sec > 0) {
                applyPlatformTimePatch({
                  [student.id]: {
                    [viewDate]: Math.max(
                      studentPlatformWeekTimeSecondsRef.current[student.id]?.[viewDate] ?? 0,
                      sec,
                    ),
                  },
                });
              }
            }}
          />
        );
      })()}

      {/* Genel öğrenci özeti (ödev seçilmeden — eski akış yedek) */}
      {detailStat && !selectedHw && (
        <div className="modal-overlay z-50" onClick={() => setDetailStat(null)}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-hidden />
          <div
            className="modal-panel relative max-w-[100vw] sm:max-w-4xl lg:max-w-5xl bg-[#1e293b] border border-white/10 sm:rounded-2xl rounded-t-2xl shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-white/10 flex items-center justify-between bg-slate-800/50 shrink-0">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 text-lg font-black shrink-0">
                  {detailStat.initials}
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg sm:text-xl font-bold text-white truncate">{detailStat.name}</h3>
                  <span className={`inline-block mt-1 px-3 py-1 rounded-lg text-xs font-bold uppercase ${detailStat.status === 'Tamamlandı' ? 'bg-emerald-500/20 text-emerald-400' : detailStat.status === 'Kısmi yaptı' ? 'bg-orange-500/20 text-orange-400' : detailStat.status === 'Devam Ediyor' ? 'bg-amber-500/20 text-amber-400' : detailStat.status === 'Yapılmadı' ? 'bg-rose-500/20 text-rose-400' : 'bg-slate-600/50 text-slate-400'}`}>
                    {detailStat.status}
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => setDetailStat(null)} className="p-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0" aria-label="Kapat">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0">
              <div className="p-4 sm:p-6 lg:p-8">
                {/* Özet kartları + İlerleme — üst kısım */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
                  <div className="bg-slate-800/60 rounded-xl p-4 sm:p-5 border border-white/5 text-center">
                    <p className="text-2xl sm:text-3xl font-black text-emerald-400">{detailStat.correct}</p>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mt-1">Doğru</p>
                  </div>
                  <div className="bg-slate-800/60 rounded-xl p-4 sm:p-5 border border-white/5 text-center">
                    <p className="text-2xl sm:text-3xl font-black text-rose-400">{detailStat.wrong}</p>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mt-1">Yanlış</p>
                  </div>
                  <div className="bg-slate-800/60 rounded-xl p-4 sm:p-5 border border-white/5 text-center">
                    <p className="text-2xl sm:text-3xl font-black text-indigo-400">{detailStat.points}</p>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mt-1">Puan</p>
                  </div>
                  <div className="bg-slate-800/60 rounded-xl p-4 sm:p-5 border border-white/5 text-center">
                    <p className="text-xl sm:text-2xl font-black text-white">{formatTime(detailStat.timeSeconds)}</p>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mt-1">Süre</p>
                  </div>
                </div>
                <div className="mb-6 sm:mb-8">
                  <div className="flex justify-between text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                    <span>İlerleme</span>
                    <span className="text-white">%{detailStat.progress}</span>
                  </div>
                  <div className="h-3 bg-white/5 rounded-full overflow-hidden border border-white/5">
                    <div className={`h-full rounded-full transition-all ${detailStat.status === 'Tamamlandı' ? 'bg-emerald-500' : detailStat.status === 'Kısmi yaptı' ? 'bg-orange-500' : detailStat.status === 'Devam Ediyor' ? 'bg-amber-500' : detailStat.status === 'Yapılmadı' ? 'bg-rose-500' : 'bg-slate-600'}`} style={{ width: `${Math.min(detailStat.progress, 100)}%` }} />
                  </div>
                </div>

                {/* İşlem geçmişi — iki sütun: sol hamleler, sağ tahta */}
                {selectedHw && (() => {
                  const studentAttempts = homeworkAttempts
                    .filter(a => a.studentId === detailStat.studentId && a.homeworkId === selectedHw.id)
                    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
                  const submission = homeworkSubmissions.find(
                    s => s.studentId === detailStat.studentId && s.homeworkId === selectedHw.id
                  );
                  if (studentAttempts.length > 0) {
                    const sortedAsc = studentAttempts;
                    return (
                      <div className="space-y-6">
                        <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider flex items-center gap-2">
                          <Eye className="w-4 h-4 text-indigo-400" />
                          Soru bazlı sonuçlar ({studentAttempts.length} deneme)
                        </h4>
                        <div className="rounded-xl border border-white/10 overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-black/30 text-[10px] text-slate-500 uppercase tracking-wider">
                                <th className="text-left py-2 px-3">Soru</th>
                                <th className="text-center py-2 px-2">Sonuç</th>
                                <th className="text-center py-2 px-2">Düşünme</th>
                                <th className="text-right py-2 px-3 hidden sm:table-cell">Zaman</th>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedAsc.map((a) => {
                                const think = thinkSecondsBetweenAttempts(sortedAsc, a.id);
                                return (
                                  <tr key={a.id} className="border-t border-white/5 hover:bg-white/[0.02]">
                                    <td className="py-2 px-3 font-medium text-white truncate max-w-[12rem]">{a.puzzleTitle}</td>
                                    <td className="py-2 px-2 text-center">
                                      <span className={`px-2 py-0.5 rounded font-bold ${a.correct ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                                        {a.correct ? 'Doğru' : 'Yanlış'}
                                      </span>
                                    </td>
                                    <td className="py-2 px-2 text-center text-slate-300 tabular-nums">
                                      {think != null ? formatTime(think) : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-right text-slate-500 hidden sm:table-cell">
                                      {new Date(a.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="space-y-6">
                          {studentAttempts.slice().reverse().map((a) => {
                            const puzzleMeta = hwPuzzles.find((p) => p.id === a.puzzleId);
                            const previewFen = a.finalFen || puzzleMeta?.fen;
                            const previewOrientation = previewFen
                              ? puzzleBoardOrientationForFen(previewFen)
                              : 'white';
                            return (
                            <div key={a.id} className="bg-slate-800/40 rounded-2xl border border-white/10 overflow-hidden">
                              <div className="p-4 sm:p-5 border-b border-white/5 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-base font-bold text-white">{a.puzzleTitle}</span>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-slate-500">
                                    {new Date(a.timestamp).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
                                  </span>
                                  <span className={`px-3 py-1 rounded-lg text-xs font-bold ${a.correct ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                                    {a.correct ? 'Doğru' : 'Yanlış'}
                                  </span>
                                </div>
                              </div>
                              <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[1fr,280px] gap-6">
                                <div className="space-y-4 min-w-0">
                                  {(() => {
                                    const hintLabel = puzzleMeta ? formatPuzzleHintText(puzzleMeta) : null;
                                    return hintLabel ? (
                                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5">
                                      <p className="text-[10px] font-bold text-amber-400/90 uppercase tracking-wider mb-1">Bulmaca ipucu</p>
                                      <p className="text-sm text-amber-100/90">{hintLabel}</p>
                                    </div>
                                    ) : null;
                                  })()}
                                  <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Öğrencinin oynadığı hamleler</p>
                                    <MainlineMoveGrid moves={a.movesPlayed} compact showHeader />
                                  </div>
                                  <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Doğru çözüm</p>
                                    <MainlineMoveGrid moves={a.solutionMoves} compact showHeader />
                                  </div>
                                </div>
                                {previewFen && (
                                  <div className="lg:place-self-center">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Tahtanın son hali</p>
                                    <ChessBoardFrame boardOrientation={previewOrientation} hideCoordinates className="w-full max-w-[260px] sm:max-w-[280px] mx-auto lg:mx-0 rounded-xl overflow-hidden border border-white/10 shadow-lg">
                                      <Chessboard
                                        options={{
                                          id: `hw-attempt-${a.id}`,
                                          position: previewFen,
                                          allowDragging: false,
                                          boardOrientation: previewOrientation,
                                          darkSquareStyle: { backgroundColor: '#779952' },
                                          lightSquareStyle: { backgroundColor: '#edeed1' },
                                          ...CHESSBOARD_ANIMATION,
                                          ...CHESSBOARD_NO_NOTATION,
                                        }}
                                      />
                                    </ChessBoardFrame>
                                  </div>
                                )}
                              </div>
                            </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                  if (submission) {
                    return (
                      <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-5 sm:p-6">
                        <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider flex items-center gap-2 mb-3">
                          <Eye className="w-4 h-4" /> Teslim bilgisi
                        </h4>
                        <p className="text-slate-300">Ödev <strong className="text-white">Ödevi bitir</strong> ile teslim edildi.</p>
                        <p className="text-sm text-slate-500 mt-1">Teslim: {new Date(submission.submittedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                        <p className="text-sm text-amber-400/90 mt-3">Hamle kaydı yok — öğrenci bulmacaları oynadığında burada görünecek.</p>
                      </div>
                    );
                  }
                  return (
                    <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-5 sm:p-6">
                      <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider flex items-center gap-2 mb-3">
                        <Eye className="w-4 h-4" /> İşlem geçmişi
                      </h4>
                      <p className="text-slate-400">Henüz deneme yok. Öğrenci bulmacaya tıklayıp oynadığında hamleler ve tahta burada görünecek.</p>
                    </div>
                  );
                })()}
                {!selectedHw && (
                  <div className="rounded-2xl border border-white/10 bg-slate-800/40 p-5 sm:p-6">
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider flex items-center gap-2 mb-3">
                      <Eye className="w-4 h-4" /> Ödev özeti (tümü)
                    </h4>
                    <div className="space-y-2">
                      {homeworks.map((hw) => {
                        const perHw = buildStatsForHomework(hw).find(s => s.studentId === detailStat.studentId);
                        if (!perHw) return null;
                        const color = perHw.status === 'Tamamlandı' ? 'text-emerald-400' : perHw.status === 'Devam Ediyor' ? 'text-amber-400' : 'text-slate-400';
                        return (
                          <div key={hw.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-white/10 bg-black/20">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white truncate">{hw.title}</div>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {hw.puzzles.length} soru
                                {hw.dueDate
                                  ? ` · son tarih ${new Date(hw.dueDate).toLocaleDateString('tr-TR')}`
                                  : ' · son tarih yok'}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className={`text-xs font-black ${color}`}>{perHw.status}</div>
                              <div className="text-[10px] text-slate-500">%{perHw.progress}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-500 mt-3">
                      Not: Bu ekran ödev seçmeden genel durumu gösterir. Tek bir ödevin hamle/tahta detayını görmek için üstten ilgili ödevi seçip öğrenciye tıklayın.
                    </p>
                  </div>
                )}

                {/* AI analiz + Öğrenci sayfası */}
                <div className="mt-6 sm:mt-8 space-y-4">
                  {selectedHw && (
                    <button
                      type="button"
                      disabled={aiLoading || homeworkAttempts.filter(a => a.studentId === detailStat.studentId && a.homeworkId === selectedHw.id).length === 0}
                      onClick={async () => {
                        if (!selectedHw) return;
                        setAiResult(null);
                        setAiLoading(true);
                        try {
                          const attempts = homeworkAttempts
                            .filter(a => a.studentId === detailStat.studentId && a.homeworkId === selectedHw.id)
                            .map(a => ({ puzzleTitle: a.puzzleTitle, correct: a.correct, movesPlayed: a.movesPlayed, solutionMoves: a.solutionMoves }));
                          const res = await analyzeStudentHomework(detailStat.name, selectedHw.title, attempts);
                          setAiResult(res);
                        } catch {
                          setAiResult({ eksiklikler: 'Analiz alınamadı.', hamleler: '-' });
                        } finally {
                          setAiLoading(false);
                        }
                      }}
                      className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors"
                    >
                      {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      {aiLoading ? 'AI analiz ediyor...' : 'AI ile ödev analizi'}
                    </button>
                  )}

                  {aiResult && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-xl border border-white/10 bg-slate-800/40 p-4">
                        <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Eksiklikler (antrenöre özet)</h4>
                        <div className="text-sm text-slate-300 whitespace-pre-wrap max-h-44 overflow-y-auto">{aiResult.eksiklikler}</div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-slate-800/40 p-4">
                        <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Hamleler & karşılaştırma</h4>
                        <div className="text-sm text-slate-300 whitespace-pre-wrap max-h-44 overflow-y-auto">{aiResult.hamleler}</div>
                      </div>
                    </div>
                  )}

                  <a
                    href={`#/ogrenci-detay/${detailStat.studentId}`}
                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition-colors"
                  >
                    <User className="w-4 h-4" />
                    Öğrenci sayfasına git
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {scheduleEdit ? (
        <HomeworkScheduleEditModal
          homework={scheduleEdit.homework}
          mode={scheduleEdit.mode}
          onClose={() => setScheduleEdit(null)}
          onSave={handleSaveHomeworkSchedule}
        />
      ) : null}
    </div>
  );
};

export default Homework;
