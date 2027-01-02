import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  FileDown,
  Loader2,
  Medal,
  RefreshCw,
  Swords,
  Trophy,
  Target,
  Gamepad2,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import ChessDuelloClanLeaderboard from '../chessduello/ChessDuelloClanLeaderboard';
import ChessDuelloRosterModal from '../chessduello/ChessDuelloRosterModal';
import { useActiveClubId } from '../../hooks/useActiveClubId';
import type { HomeworkPuzzleAttempt, Student } from '../../types';
import type { LeaderboardEntry, LeaderboardPeriod, LeaderboardPointSettings, LeaderboardRankMode } from '../../lib/leaderboardUtils';
import {
  LEADERBOARD_RANK_MODES,
  clubDisplayName,
  formatLeaderboardPointsSummary,
  getClubPeerStudents,
  getPeriodBounds,
  leaderboardModeLabel,
  leaderboardModeProg,
  leaderboardModeRating,
  mergeLeaderboardEntryRows,
} from '../../lib/leaderboardUtils';
import {
  buildClubLeaderboard,
  buildCachedClubLeaderboardPreview,
  buildClubLeaderboardFromPeriodStats,
  fillClubMissingGameResults,
  harvestClubLeaderboardDaily,
} from '../../services/leaderboardService';
import { scheduleDailyLeaderboardRefresh } from '../../lib/scheduleHourlyRefresh';
import {
  formatLeaderboardSnapshotAge,
  findBestLeaderboardSnapshot,
  isLeaderboardSnapshotFresh,
  leaderboardSnapshotKey,
  writeLeaderboardSnapshot,
  entriesHaveActivity,
} from '../../lib/leaderboardSnapshotCache';
import {
  loadRemoteLeaderboardSnapshot,
  saveRemoteLeaderboardSnapshot,
  listRemoteLeaderboardMonths,
  type RemoteLeaderboardMonthOption,
} from '../../lib/leaderboardRemoteStore';
import ClubLeaderboardPrintView from './ClubLeaderboardPrintView';
import { ResponsiveTable } from '../ui/ResponsiveTable';
import { useApp } from '../../AppContext';
import { normalizeClubKey } from '../../lib/clubScope';
import { resolveClubLeaderboardPointSettings } from '../../lib/leaderboardPointSettings';
import { canShowStudentCounts } from '../../lib/studentCountVisibility';

type Props = {
  allStudents: Student[];
  anchorStudent: Student | null;
  homeworkAttempts: HomeworkPuzzleAttempt[];
  highlightStudentId?: string;
  /** Verilirse kulüp filtresi yerine bu liste kullanılır (admin paneli) */
  peerStudentsOverride?: Student[];
  compact?: boolean;
  pointSettings?: LeaderboardPointSettings;
};

function PlatformBadges({ entry }: { entry: LeaderboardEntry }) {
  const { platform } = entry;
  if (platform.primaryPlatform === 'none' && !platform.chessDuelloMemberId) {
    return <span className="text-[9px] text-slate-600">—</span>;
  }
  return (
    <div className="flex items-center gap-1">
      {platform.lichessUsername ? (
        <span title="Lichess" className="text-[8px] px-1 py-0.5 rounded bg-sky-500/20 text-sky-400 font-black">L</span>
      ) : null}
      {platform.chessComUsername ? (
        <span title="Chess.com" className="text-[8px] px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-black">C</span>
      ) : null}
      {platform.chessDuelloMemberId ? (
        <span
          title="ChessDuello — çözülen bulmacalar bulmaca sayısına dahil"
          className="text-[8px] px-1 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-400 font-black"
        >
          D
        </span>
      ) : null}
    </div>
  );
}

function MetricCell({ entry, rankMode }: { entry: LeaderboardEntry; rankMode: LeaderboardRankMode }) {
  if (rankMode === 'activity') {
    return (
      <div className="text-center">
        <div className="font-black text-white tabular-nums">{entry.score}</div>
        <div className="text-[9px] text-slate-500">puan</div>
      </div>
    );
  }

  const modeRating = leaderboardModeRating(entry.platform, rankMode);
  const prog = leaderboardModeProg(entry.platform, rankMode);
  const value =
    rankMode === 'ukd'
      ? entry.platform.ukd
      : rankMode === 'fide'
        ? entry.platform.fideElo
        : modeRating?.rating;

  if (value == null || value <= 0) {
    return <span className="text-slate-600 text-xs">—</span>;
  }

  return (
    <div className="text-center">
      <div className="font-black text-white tabular-nums">{value}</div>
      {prog != null && prog !== 0 ? (
        <div className={`text-[10px] font-bold flex items-center justify-center gap-0.5 ${prog > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
          {prog > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {prog > 0 ? '+' : ''}
          {prog}
        </div>
      ) : modeRating?.games ? (
        <div className="text-[9px] text-slate-500">{modeRating.games.toLocaleString('tr-TR')} oyun</div>
      ) : null}
    </div>
  );
}

function winRatePercent(wins: number, draws: number, losses: number): number | null {
  const total = wins + draws + losses;
  if (total <= 0) return null;
  return Math.round((wins / total) * 100);
}

/** G/B/M + kazanma oranı — podyum ve tablo ortak */
function RecordCell({
  wins,
  draws,
  losses,
  games = 0,
  layout = 'stack',
}: {
  wins: number;
  draws: number;
  losses: number;
  /** Toplam maç; sonucu henüz alınmamış maç varsa fark ayrıca yazılır. */
  games?: number;
  layout?: 'stack' | 'inline';
}) {
  const rate = winRatePercent(wins, draws, losses);
  const wdl = (
    <span className="tabular-nums">
      <span className="text-emerald-400 font-bold">{wins}</span>
      <span className="text-slate-600 mx-0.5">/</span>
      <span className="text-slate-400 font-bold">{draws}</span>
      <span className="text-slate-600 mx-0.5">/</span>
      <span className="text-rose-400 font-bold">{losses}</span>
    </span>
  );
  const pct =
    rate != null ? (
      <span className="text-emerald-400 font-bold tabular-nums">%{rate} G</span>
    ) : (
      <span className="text-slate-600">—</span>
    );

  const waiting = Math.max(0, games - wins - draws - losses);
  const waitingNote = waiting > 0 ? (
    <span className="text-[10px] text-slate-500">{waiting} maçın sonucu bekleniyor</span>
  ) : null;

  if (layout === 'inline') {
    return (
      <div className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-xs">
        {wdl}
        {rate != null ? <span className="text-slate-600">·</span> : null}
        {pct}
        {waitingNote}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-0.5 text-xs">
      {wdl}
      {pct}
      {waitingNote}
    </div>
  );
}

export const ClubLeaderboard: React.FC<Props> = ({
  allStudents,
  anchorStudent,
  homeworkAttempts,
  highlightStudentId,
  peerStudentsOverride,
  compact = false,
  pointSettings: pointSettingsProp,
}) => {
  const { auth, clubs } = useApp();
  const activeClubId = useActiveClubId();
  const [duelloMemberId, setDuelloMemberId] = useState<string | null>(null);
  const [period, setPeriod] = useState<LeaderboardPeriod>('week');
  const [rankMode, setRankMode] = useState<LeaderboardRankMode>('activity');
  const [showClanBoard, setShowClanBoard] = useState(false);
  // Tüm kulüp satırları (önbellek/birleştirme için); ekranda yalnızca seçili hedefin öğrencileri gösterilir.
  const [rawEntries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [fetching, setFetching] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');

  // Rapor (Yazdır/PDF) — bu ayın GÜNCEL tablosu veya arşivlenmiş geçmiş aylardan biri.
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [monthOptions, setMonthOptions] = useState<RemoteLeaderboardMonthOption[]>([]);
  const [monthOptionsLoading, setMonthOptionsLoading] = useState(false);
  const [printReport, setPrintReport] = useState<{ periodLabel: string; entries: LeaderboardEntry[]; generatedAt: number } | null>(null);
  const [reportLoadingMs, setReportLoadingMs] = useState<number | null>(null);

  const peers = useMemo(
    () => peerStudentsOverride ?? getClubPeerStudents(allStudents, anchorStudent),
    [allStudents, anchorStudent, peerStudentsOverride],
  );

  // Şube/branş/grup/kişi filtresi: birleştirme mantığı eski satırları silmediği için görünümde süzülür ve yeniden sıralanır.
  const entries = useMemo(() => {
    if (!peerStudentsOverride) return rawEntries;
    const ids = new Set(peerStudentsOverride.map((st) => String(st.id)));
    return rawEntries
      .filter((e) => ids.has(String(e.studentId)))
      .map((e, i) => (e.rank === i + 1 ? e : { ...e, rank: i + 1 }));
  }, [rawEntries, peerStudentsOverride]);

  const clubName = useMemo(() => clubDisplayName(anchorStudent), [anchorStudent]);
  const bounds = useMemo(() => getPeriodBounds(period), [period]);

  const resolvedClubId = useMemo(() => {
    if (auth?.role === 'club' && auth.clubId) return auth.clubId;
    const office = anchorStudent?.branchOffice?.trim();
    if (office) {
      const club = clubs.find((c) => normalizeClubKey(c.name) === normalizeClubKey(office));
      if (club) return club.id;
    }
    return activeClubId;
  }, [auth, anchorStudent, clubs, activeClubId]);

  const duelloRoster = useMemo(
    () => allStudents
      .filter((s) => s.chessDuelloMemberId?.trim())
      .map((s) => ({ memberId: s.chessDuelloMemberId!.trim(), name: s.name, sub: s.group || undefined }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [allStudents],
  );

  const pointSettings = useMemo(
    () => pointSettingsProp ?? resolveClubLeaderboardPointSettings(resolvedClubId, clubs),
    [pointSettingsProp, resolvedClubId, clubs],
  );

  const clubScope = useMemo(() => {
    if (resolvedClubId) return `club:${resolvedClubId}`;
    const office = (anchorStudent?.branchOffice || clubName || '').trim();
    return office ? `office:${normalizeClubKey(office)}` : 'club:default';
  }, [resolvedClubId, anchorStudent?.branchOffice, clubName]);

  const snapshotKey = useMemo(
    () => leaderboardSnapshotKey({
      clubScope,
      period,
      rankMode,
      periodStartMs: bounds.startMs,
      pointSettings,
    }),
    [clubScope, period, rankMode, bounds.startMs, pointSettings],
  );

  const showLoadProgressCount = canShowStudentCounts(auth);
  const initialLoading = fetching && entries.length === 0;
  const refreshing = fetching && entries.length > 0;

  const peersRef = useRef(peers);
  const homeworkAttemptsRef = useRef(homeworkAttempts);
  const entriesRef = useRef(entries);
  const snapshotKeyRef = useRef(snapshotKey);
  const clubScopeRef = useRef(clubScope);
  const resolvedClubIdRef = useRef(resolvedClubId);
  const pointSettingsRef = useRef(pointSettings);
  const periodRef = useRef(period);
  const rankModeRef = useRef(rankMode);
  const canRefreshLeaderboard = auth?.role === 'admin' || auth?.role === 'club' || auth?.role === 'coach';
  const canRefreshRef = useRef(canRefreshLeaderboard);
  const loadGenerationRef = useRef(0);
  const inFlightRef = useRef(false);
  const lastUpdatedAtRef = useRef<number | null>(null);
  const displayedKeyRef = useRef('');
  const harvestAbortRef = useRef(false);

  const keepBestEntries = useCallback((next: LeaderboardEntry[], key = snapshotKeyRef.current) => {
    const mode = rankModeRef.current;
    const settings = pointSettingsRef.current;
    const live = displayedKeyRef.current === key ? entriesRef.current : [];
    const merged = live.length > 0
      ? mergeLeaderboardEntryRows(live, next, mode, settings)
      : next;
    displayedKeyRef.current = key;
    // entriesRef, `entries` state'ine bağlı bir useEffect ile güncellenir — bu da bir
    // render turu gecikmeye yol açar. Dönem değişince aynı tick içinde restoreCachedTable()
    // iki kez çağrılıyor (biri doğrudan, biri load() içinden); ikinci çağrı bu ref'i hemen
    // burada güncellemezsek hâlâ ÖNCEKİ dönemin verisini görür ve "aynı key" sanıp onunla
    // birleştirir — bir dönemin sayısı diğerine sızar.
    entriesRef.current = merged;
    setEntries(merged);
    return merged;
  }, []);

  useEffect(() => { peersRef.current = peers; }, [peers]);
  useEffect(() => { homeworkAttemptsRef.current = homeworkAttempts; }, [homeworkAttempts]);
  useEffect(() => { entriesRef.current = rawEntries; }, [rawEntries]);
  useEffect(() => { snapshotKeyRef.current = snapshotKey; }, [snapshotKey]);
  useEffect(() => { clubScopeRef.current = clubScope; }, [clubScope]);
  useEffect(() => { resolvedClubIdRef.current = resolvedClubId; }, [resolvedClubId]);
  useEffect(() => { canRefreshRef.current = canRefreshLeaderboard; }, [canRefreshLeaderboard]);
  useEffect(() => { pointSettingsRef.current = pointSettings; }, [pointSettings]);
  useEffect(() => { periodRef.current = period; }, [period]);
  useEffect(() => { rankModeRef.current = rankMode; }, [rankMode]);
  useEffect(() => {
    harvestAbortRef.current = false;
    return () => {
      harvestAbortRef.current = true;
    };
  }, [snapshotKey]);

  const restoreCachedTable = useCallback(() => {
    const currentPeers = peersRef.current;
    const key = snapshotKeyRef.current;
    const mode = rankModeRef.current;
    const settings = pointSettingsRef.current;
    const currentPeriod = periodRef.current;
    const boundsNow = getPeriodBounds(currentPeriod);

    const snapshot = findBestLeaderboardSnapshot({
      preferredKey: key,
      period: currentPeriod,
      rankMode: mode,
      periodStartMs: boundsNow.startMs,
    });

    if (snapshot?.entries.length) {
      // Peer listesi büyüdüyse yeni öğrencileri 0 ile ekle; eski skorları koru
      if (currentPeers.length > 0) {
        const preview = buildCachedClubLeaderboardPreview(
          currentPeers,
          homeworkAttemptsRef.current,
          currentPeriod,
          mode,
          settings,
        );
        const merged = preview.length
          ? mergeLeaderboardEntryRows(snapshot.entries, preview, mode, settings)
          : snapshot.entries;
        keepBestEntries(merged, key);
      } else {
        keepBestEntries(snapshot.entries, key);
      }
      lastUpdatedAtRef.current = snapshot.cachedAt;
      setLastUpdatedAt(snapshot.cachedAt);
      return snapshot;
    }

    // Dönem/mod değişince önceki tablonun saatini taşıma (ör. haftalık 12:10 ≠ aylık).
    lastUpdatedAtRef.current = null;
    setLastUpdatedAt(null);

    if (currentPeers.length === 0) {
      entriesRef.current = [];
      setEntries([]);
      return null;
    }

    const preview = buildCachedClubLeaderboardPreview(
      currentPeers,
      homeworkAttemptsRef.current,
      currentPeriod,
      mode,
      settings,
    );
    if (preview.length > 0) {
      keepBestEntries(preview, key);
    } else if (displayedKeyRef.current !== key) {
      entriesRef.current = [];
      setEntries([]);
    }
    return null;
  }, []);

  const load = useCallback(async (force = false) => {
    const currentPeers = peersRef.current;
    if (currentPeers.length === 0) {
      entriesRef.current = [];
      setEntries([]);
      lastUpdatedAtRef.current = null;
      setLastUpdatedAt(null);
      return;
    }

    const localSnapshot = restoreCachedTable();
    const key = snapshotKeyRef.current;
    const mode = rankModeRef.current;
    const settings = pointSettingsRef.current;
    const currentPeriod = periodRef.current;
    const boundsNow = getPeriodBounds(currentPeriod);
    // Her await sonrası dönem/mod değişmiş olabilir; o zaman entriesRef artık BAŞKA dönemin
    // satırlarını tutar ve onları bu key altında birleştirip yazmak dönemler arası sızıntı yapar.
    const isStale = () => snapshotKeyRef.current !== key;
    const liveEntries = () => (displayedKeyRef.current === key ? entriesRef.current : []);

    const remote = await Promise.race([
      loadRemoteLeaderboardSnapshot({
        preferredKey: key,
        clubScope: clubScopeRef.current,
        period: currentPeriod,
        rankMode: mode,
        periodStartMs: boundsNow.startMs,
      }),
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), 4000);
      }),
    ]);

    if (isStale()) return;

    let snapshot = localSnapshot;
    if (remote?.entries.length) {
      const mergedRemote = snapshot?.entries.length
        ? mergeLeaderboardEntryRows(snapshot.entries, remote.entries, mode, settings)
        : mergeLeaderboardEntryRows(liveEntries(), remote.entries, mode, settings);
      const keptRemote = keepBestEntries(mergedRemote, key);
      lastUpdatedAtRef.current = remote.cachedAt;
      setLastUpdatedAt(remote.cachedAt);
      writeLeaderboardSnapshot(key, keptRemote, currentPeers.length);
      snapshot = { entries: keptRemote, cachedAt: remote.cachedAt, peerCount: remote.peerCount };
    }

    // Tüm-tablo snapshot'ları "asla azalma" ile birleştirildiği için bir kez kirlenince
    // kendini korur. Öğrenci+dönem kayıtları ise doğru kapsamlı: onlarla birleştirmeden DEĞİŞTİR.
    if (mode === 'activity') {
      const authoritative = await buildClubLeaderboardFromPeriodStats(
        currentPeers,
        homeworkAttemptsRef.current,
        currentPeriod,
        settings,
      );
      if (isStale()) return;
      if (authoritative?.length) {
        displayedKeyRef.current = key;
        entriesRef.current = authoritative;
        setEntries(authoritative);
        writeLeaderboardSnapshot(key, authoritative, currentPeers.length);
        snapshot = {
          entries: authoritative,
          cachedAt: snapshot?.cachedAt ?? Date.now(),
          peerCount: currentPeers.length,
        };
      }
    }

    const snapshotFresh = snapshot ? isLeaderboardSnapshotFresh(snapshot.cachedAt) : false;
    const snapshotHasScores = entriesHaveActivity(snapshot?.entries) || (snapshot?.entries.length ?? 0) > 0;
    // Öğrenci/veli yalnızca "Aktivite"yi taramaz (Lichess aktivite limiti). Reyting sekmeleri
    // (Rapid/Blitz/Bullet/Klasik/Bulmaca/UKD/FIDE) döneme bağlı tarama gerektirmez; antrenör o
    // sekmeye hiç girmediyse paylaşılan tablo boş kalıyordu. Bunları izleyici de oluşturur;
    // sonuç paylaşılan tabloya yazılır, taze olduğu sürece sonraki izleyiciler yeniden taramaz.
    const allowScan = canRefreshRef.current || mode !== 'activity';

    if (mode === 'activity' && allowScan) {
      const refreshOpts = {
          shouldAbort: () => harvestAbortRef.current || isStale(),
          clubId: resolvedClubIdRef.current ?? undefined,
          onStudent: (row: LeaderboardEntry) => {
            if (harvestAbortRef.current || isStale()) return;
            const kept = keepBestEntries([row], key);
            lastUpdatedAtRef.current = Date.now();
            setLastUpdatedAt(lastUpdatedAtRef.current);
            writeLeaderboardSnapshot(key, kept, currentPeers.length);
            void saveRemoteLeaderboardSnapshot({
              snapshotKey: key,
              clubScope: clubScopeRef.current,
              period: currentPeriod,
              rankMode: mode,
              periodStartMs: boundsNow.startMs,
              entries: kept,
              peerCount: currentPeers.length,
            });
          },
      };
      // Önce toplamı tutup G/B/M'si eksik kalanlar tamamlanır, sonra günlük tarama yapılır.
      void fillClubMissingGameResults(currentPeers, homeworkAttemptsRef.current, currentPeriod, refreshOpts)
        .catch(() => undefined)
        .then(() => harvestClubLeaderboardDaily(
          currentPeers,
          homeworkAttemptsRef.current,
          currentPeriod,
          refreshOpts,
        ));
    }

    // Öğrenci/veli taramaz; antrenörde güncel snapshot varken Lichess tarama günde bir harvest'ta.
    if (!force && snapshotFresh && snapshotHasScores) {
      return;
    }
    if (
      !force
      && lastUpdatedAtRef.current
      && isLeaderboardSnapshotFresh(lastUpdatedAtRef.current)
      && entriesRef.current.length > 0
    ) {
      return;
    }
    if (!allowScan) {
      return;
    }
    if (inFlightRef.current && !force) {
      return;
    }

    const previewRows = buildCachedClubLeaderboardPreview(
      currentPeers,
      homeworkAttemptsRef.current,
      currentPeriod,
      mode,
      settings,
    );
    const live = liveEntries();
    const baseline = snapshot?.entries?.length
      ? snapshot.entries
      : live.length
        ? live
        : previewRows;

    const generation = loadGenerationRef.current + 1;
    loadGenerationRef.current = generation;
    inFlightRef.current = true;
    setFetching(true);
    setError('');
    setProgress({ done: 0, total: currentPeers.length });
    const watchdog = window.setTimeout(() => {
      if (generation !== loadGenerationRef.current) return;
      loadGenerationRef.current += 1;
      inFlightRef.current = false;
      setFetching(false);
      setProgress({ done: 0, total: 0 });
    }, 20_000);
    try {
      const result = await buildClubLeaderboard(
        currentPeers,
        homeworkAttemptsRef.current,
        currentPeriod,
        mode,
        (done, total, partial) => {
          if (generation !== loadGenerationRef.current || isStale()) return;
          setProgress({ done, total });
          if (!partial?.length) return;
          const merged = mergeLeaderboardEntryRows(
            baseline.length > 0 ? baseline : liveEntries(),
            partial,
            mode,
            settings,
          );
          keepBestEntries(merged, key);
        },
        settings,
      );
      if (generation !== loadGenerationRef.current || isStale()) return;

      // Mevcut tablo + API: yalnızca artışlar uygulanır (sıfırlama yok)
      const merged = baseline.length > 0
        ? mergeLeaderboardEntryRows(baseline, result, mode, settings)
        : mergeLeaderboardEntryRows(liveEntries(), result, mode, settings);

      const kept = keepBestEntries(merged, key);
      writeLeaderboardSnapshot(key, kept, currentPeers.length);
      void saveRemoteLeaderboardSnapshot({
        snapshotKey: key,
        clubScope: clubScopeRef.current,
        period: currentPeriod,
        rankMode: mode,
        periodStartMs: boundsNow.startMs,
        entries: kept,
        peerCount: currentPeers.length,
      });
      lastUpdatedAtRef.current = Date.now();
      setLastUpdatedAt(lastUpdatedAtRef.current);
    } catch {
      if (generation !== loadGenerationRef.current || isStale()) return;
      setError('Sıralama yüklenemedi. Lütfen tekrar deneyin.');
      if (snapshot?.entries.length) {
        keepBestEntries(snapshot.entries, key);
        lastUpdatedAtRef.current = snapshot.cachedAt;
        setLastUpdatedAt(snapshot.cachedAt);
      }
    } finally {
      window.clearTimeout(watchdog);
      if (generation === loadGenerationRef.current) {
        inFlightRef.current = false;
        setFetching(false);
        setProgress({ done: 0, total: 0 });
      }
    }
  }, [restoreCachedTable]);

  // Dönem / mod / kulüp değişince: önce paylaşılan tablo; Lichess günde bir kez çekilir
  useEffect(() => {
    restoreCachedTable();
    void load(false);
    if (!canRefreshLeaderboard) return undefined;
    return scheduleDailyLeaderboardRefresh(
      () => void load(true),
      () => lastUpdatedAtRef.current,
    );
  }, [snapshotKey, load, restoreCachedTable, canRefreshLeaderboard]);

  // Öğrenci listesi sonradan dolunca (Supabase): cache skorlarını koruyarak yeni satırları ekle — API yok
  useEffect(() => {
    if (peers.length === 0) return;
    restoreCachedTable();
  }, [peers, restoreCachedTable]);

  // Ödev çözülünce sadece yerel puanı yukarı birleştir — API tetikleme
  useEffect(() => {
    if (rankMode !== 'activity' || peers.length === 0) return;
    const preview = buildCachedClubLeaderboardPreview(
      peers,
      homeworkAttempts,
      period,
      rankMode,
      pointSettings,
    );
    if (preview.length === 0) return;
    setEntries((prev) => {
      if (prev.length === 0) return preview;
      return mergeLeaderboardEntryRows(prev, preview, rankMode, pointSettings);
    });
  }, [homeworkAttempts, peers, period, rankMode, pointSettings]);

  const top3 = entries.slice(0, 3);
  const highlightId = highlightStudentId || anchorStudent?.id;

  const tableEntries = useMemo(() => {
    if (!compact) return entries.length > 3 ? entries.slice(3) : entries;
    const top5 = entries.slice(0, 5);
    const hid = highlightId != null ? String(highlightId) : '';
    if (!hid || top5.some((e) => String(e.studentId) === hid)) return top5;
    const mine = entries.find((e) => String(e.studentId) === hid);
    return mine ? [...top5, mine] : top5;
  }, [entries, compact, highlightId]);

  const medalClass = (rank: number) =>
    rank === 1 ? 'text-amber-400' : rank === 2 ? 'text-slate-300' : 'text-amber-700';

  const ratingSummary = useMemo(() => {
    if (rankMode === 'activity' || rankMode === 'ukd' || rankMode === 'fide') return [];
    const withRating = entries
      .map((e) => ({
        entry: e,
        rating: leaderboardModeRating(e.platform, rankMode),
      }))
      .filter((r) => r.rating && r.rating.rating > 0)
      .sort((a, b) => b.rating!.rating - a.rating!.rating)
      .slice(0, 6);
    return withRating;
  }, [entries, rankMode]);

  const subtitle =
    rankMode === 'activity'
      ? `${bounds.label} · ${pointSettings ? formatLeaderboardPointsSummary(pointSettings) : 'bulmaca 1p, galibiyet 10p, beraberlik 5p, mağlubiyet 1p'}`
      : `${bounds.label} · ${leaderboardModeLabel(rankMode)} sıralaması · Lichess + Chess.com`;

  const openMonthPicker = useCallback(async () => {
    setShowMonthPicker((v) => !v);
    if (monthOptions.length > 0 || monthOptionsLoading) return;
    setMonthOptionsLoading(true);
    try {
      const months = await listRemoteLeaderboardMonths(clubScope, rankMode);
      setMonthOptions(months);
    } finally {
      setMonthOptionsLoading(false);
    }
  }, [clubScope, rankMode, monthOptions.length, monthOptionsLoading]);

  const openCurrentReport = useCallback(() => {
    setShowMonthPicker(false);
    setPrintReport({ periodLabel: `${bounds.label} (güncel)`, entries, generatedAt: Date.now() });
  }, [bounds.label, entries]);

  const openMonthReport = useCallback(async (opt: RemoteLeaderboardMonthOption) => {
    setShowMonthPicker(false);
    setReportLoadingMs(opt.periodStartMs);
    try {
      const snapshot = await loadRemoteLeaderboardSnapshot({
        preferredKey: '',
        clubScope,
        period: 'month',
        rankMode,
        periodStartMs: opt.periodStartMs,
      });
      setPrintReport({
        periodLabel: opt.label,
        entries: snapshot?.entries ?? [],
        generatedAt: snapshot?.cachedAt ?? opt.cachedAt,
      });
    } finally {
      setReportLoadingMs(null);
    }
  }, [clubScope, rankMode]);

  return (
    <div className={`space-y-5 ${compact ? '' : 'animate-in fade-in duration-300'}`}>
      {/* ChessDuello klan sıralaması — isteğe bağlı açılır (açılınca API'den çekilir). */}
      <div className="rounded-2xl bg-[#1e293b] border border-white/5 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowClanBoard((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-white/[0.02]"
        >
          <span className="flex items-center gap-2 text-sm font-black text-white">
            <Swords className="w-4 h-4 text-violet-400" />
            ChessDuello Klan Sıralaması
          </span>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${showClanBoard ? 'rotate-180' : ''}`} />
        </button>
        {showClanBoard ? (
          <div className="px-5 pb-5 border-t border-white/5 pt-4">
            <ChessDuelloClanLeaderboard
              clubId={resolvedClubId || undefined}
              highlightMemberId={anchorStudent?.chessDuelloMemberId}
              highlightUsername={anchorStudent?.chessDuelloUsername}
              students={canRefreshLeaderboard ? allStudents : undefined}
              onSelect={canRefreshLeaderboard ? setDuelloMemberId : undefined}
            />
            {duelloMemberId ? (
              <ChessDuelloRosterModal
                items={duelloRoster.some((i) => i.memberId === duelloMemberId)
                  ? duelloRoster
                  : [{ memberId: duelloMemberId, name: 'ChessDuello üyesi' }, ...duelloRoster]}
                initialMemberId={duelloMemberId}
                clubId={resolvedClubId || undefined}
                onClose={() => setDuelloMemberId(null)}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="rounded-2xl bg-[#1e293b] border border-white/5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              Kulüp Lider Tablosu
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              {clubName} · {subtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-black/30 p-1 rounded-xl">
              {(['week', 'month'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                    period === p
                      ? 'premium-gradient text-white shadow-lg shadow-indigo-500/20'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {p === 'week' ? 'Haftalık' : 'Aylık'}
                </button>
              ))}
            </div>
            {canRefreshLeaderboard ? (
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={fetching}
                className="p-2.5 rounded-xl bg-slate-800 border border-white/10 text-slate-400 hover:text-white disabled:opacity-50"
                title="Yenile (Lichess günde bir kez çekilir; mevcut puanlar korunur)"
              >
                <RefreshCw className={`w-4 h-4 ${fetching ? 'animate-spin' : ''}`} />
              </button>
            ) : null}
            {canRefreshLeaderboard ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => void openMonthPicker()}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 border border-white/10 text-slate-300 hover:text-white text-xs font-bold"
                  title="Lider tablosunu yazdır / PDF olarak al (bu ay veya geçmiş aylardan biri)"
                >
                  <FileDown className="w-4 h-4" />
                  Rapor Al
                </button>
                {showMonthPicker && (
                  <div className="absolute right-0 top-full mt-2 z-20 w-64 rounded-xl bg-slate-900 border border-white/10 shadow-2xl p-2">
                    <button
                      type="button"
                      onClick={openCurrentReport}
                      className="w-full text-left px-3 py-2 rounded-lg text-sm font-semibold text-white hover:bg-white/10"
                    >
                      {bounds.label} (güncel)
                    </button>
                    <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Geçmiş aylar</div>
                    {monthOptionsLoading ? (
                      <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Yükleniyor…
                      </div>
                    ) : monthOptions.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-slate-500">Henüz arşivlenmiş ay yok.</p>
                    ) : (
                      <div className="max-h-56 overflow-y-auto">
                        {monthOptions.map((opt) => (
                          <button
                            key={opt.periodStartMs}
                            type="button"
                            onClick={() => void openMonthReport(opt)}
                            disabled={reportLoadingMs === opt.periodStartMs}
                            className="w-full text-left px-3 py-2 rounded-lg text-sm text-slate-300 hover:bg-white/10 hover:text-white capitalize disabled:opacity-50 flex items-center justify-between gap-2"
                          >
                            {opt.label}
                            {reportLoadingMs === opt.periodStartMs && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {LEADERBOARD_RANK_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setRankMode(m.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                rankMode === m.id
                  ? 'bg-indigo-600/30 text-indigo-100 ring-1 ring-indigo-500/40'
                  : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {initialLoading && (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            {showLoadProgressCount && progress.total > 0
              ? `Lider tablosu hazırlanıyor… ${progress.done}/${progress.total}`
              : 'Lider tablosu hazırlanıyor…'}
          </div>
        )}
        {refreshing && (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400/80" />
            {showLoadProgressCount && progress.total > 0
              ? `Arka planda güncelleniyor… ${progress.done}/${progress.total}`
              : 'Arka planda güncelleniyor…'}
            {lastUpdatedAt ? (
              <span className="text-slate-600">· Son veri: {formatLeaderboardSnapshotAge(lastUpdatedAt)}</span>
            ) : null}
          </div>
        )}
        {!fetching && lastUpdatedAt ? (
          <p className="mt-3 text-[11px] text-slate-500">
            Son güncelleme: {formatLeaderboardSnapshotAge(lastUpdatedAt)}
            {isLeaderboardSnapshotFresh(lastUpdatedAt) ? ' · Güncel' : ''}
          </p>
        ) : null}
        {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
      </div>

      {!initialLoading && ratingSummary.length > 0 && (
        <div className="rounded-2xl bg-[#1e293b] border border-white/5 p-4">
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            {leaderboardModeLabel(rankMode)} özeti
          </div>
          <div className="flex flex-wrap gap-2">
            {ratingSummary.map(({ entry, rating }) => (
              <div
                key={entry.studentId}
                className="rounded-xl bg-slate-900/50 border border-slate-700/50 px-3 py-2 min-w-[120px]"
              >
                <div className="text-[10px] text-slate-500 font-bold truncate max-w-[110px]">{entry.name}</div>
                <div className="text-lg font-black text-white tabular-nums">{rating!.rating}</div>
                {rating!.prog != null && rating!.prog !== 0 ? (
                  <div className={`text-[10px] font-bold ${rating!.prog > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {rating!.prog > 0 ? '+' : ''}
                    {rating!.prog}
                  </div>
                ) : (
                  <div className="text-[9px] text-slate-600">
                    {(rating!.games ?? 0).toLocaleString('tr-TR')} oyun
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!initialLoading && entries.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-slate-500 text-sm">
          Bu dönem için henüz aktivite verisi yok.
        </div>
      )}

      {top3.length > 0 && !compact && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {top3.map((e) => (
            <div
              key={e.studentId}
              className={`rounded-2xl border p-5 text-center transition-all ${
                String(e.studentId) === String(highlightId ?? '')
                  ? 'border-indigo-500/50 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                  : 'border-white/5 bg-[#1e293b]'
              }`}
            >
              <Medal className={`w-8 h-8 mx-auto mb-2 ${medalClass(e.rank)}`} />
              <div className="w-12 h-12 mx-auto rounded-xl premium-gradient text-white flex items-center justify-center text-sm font-black mb-2">
                {e.initials}
              </div>
              <p className="text-sm font-bold text-white truncate">{e.name}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{e.group}</p>
              <div className="flex justify-center mt-2">
                <PlatformBadges entry={e} />
              </div>
              <div className="mt-3">
                <MetricCell entry={e} rankMode={rankMode} />
              </div>
              <div className="flex justify-center gap-4 mt-3 text-xs">
                <span className="text-violet-400 font-bold">{e.puzzles} bulmaca</span>
                <span className="text-indigo-400 font-bold">{e.games} maç</span>
              </div>
              <div className="mt-2 flex justify-center">
                <RecordCell wins={e.wins} draws={e.draws} losses={e.losses} games={e.games} layout="stack" />
              </div>
            </div>
          ))}
        </div>
      )}

      {entries.length > 0 && (
        <div className="rounded-2xl bg-[#1e293b] border border-white/5 overflow-hidden">
          <ResponsiveTable minWidth={720}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[10px] text-slate-500 uppercase tracking-wider border-b border-white/5">
                  <th className="px-4 py-3 w-12">#</th>
                  <th className="px-4 py-3">Öğrenci</th>
                  <th className="px-4 py-3 text-center">Platform</th>
                  <th className="px-4 py-3 text-center">{leaderboardModeLabel(rankMode)}</th>
                  <th className="px-4 py-3 text-center">
                    <span className="inline-flex items-center gap-1"><Target className="w-3 h-3" /> Bulmaca</span>
                  </th>
                  <th className="px-4 py-3 text-center">
                    <span className="inline-flex items-center gap-1"><Gamepad2 className="w-3 h-3" /> Maç</span>
                  </th>
                  <th className="px-4 py-3 text-center">G/B/M · %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {tableEntries.map((e) => (
                  <tr
                    key={e.studentId}
                    className={
                      String(e.studentId) === String(highlightId ?? '')
                        ? 'bg-indigo-500/10'
                        : 'hover:bg-white/[0.02]'
                    }
                  >
                    <td data-label="#" className="px-4 py-3">
                      <span className={`font-black ${e.rank <= 3 ? medalClass(e.rank) : 'text-slate-500'}`}>
                        {e.rank}
                      </span>
                    </td>
                    <td data-label="Öğrenci" className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-white/5 text-indigo-400 flex items-center justify-center text-[10px] font-black">
                          {e.initials}
                        </div>
                        <div>
                          <p className="font-bold text-white">{e.name}</p>
                          <p className="text-[10px] text-slate-500">{e.group}</p>
                        </div>
                        {String(e.studentId) === String(highlightId ?? '') && (
                          <span className="ml-1 px-2 py-0.5 rounded-full bg-indigo-600/30 text-indigo-300 text-[9px] font-bold uppercase">
                            Sen
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Platform" className="px-4 py-3 text-center">
                      <PlatformBadges entry={e} />
                    </td>
                    <td data-label={leaderboardModeLabel(rankMode)} className="px-4 py-3">
                      <MetricCell entry={e} rankMode={rankMode} />
                    </td>
                    <td data-label="Bulmaca" className="px-4 py-3 text-center font-black text-violet-400">{e.puzzles}</td>
                    <td data-label="Maç" className="px-4 py-3 text-center font-black text-indigo-400">{e.games}</td>
                    <td data-label="G/B/M · %" className="px-4 py-3 text-center text-xs">
                      <RecordCell wins={e.wins} draws={e.draws} losses={e.losses} games={e.games} layout="inline" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
          <p className="px-4 py-3 text-[10px] text-slate-500 border-t border-white/5">
            {compact
              ? 'İlk 5 öğrenci ve senin sıran gösterilir. Sıralama kulüp genelindeki son taramadan gelir; öğrenci/veli tarafında yeniden taranmaz.'
              : 'Sistem ödevleri + Lichess + Chess.com. Aynı tablo tüm panellerde paylaşılır. Lichess günde bir kez, öğrenci girişi beklemeden çekilir; puanlar sıfırlanmaz.'}
          </p>
        </div>
      )}
      {printReport && (
        <ClubLeaderboardPrintView
          clubName={clubName}
          periodLabel={printReport.periodLabel}
          entries={printReport.entries}
          generatedAt={printReport.generatedAt}
          onClose={() => setPrintReport(null)}
        />
      )}
    </div>
  );
};
