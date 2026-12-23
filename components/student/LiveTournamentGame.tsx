import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import { Flag, Handshake, X } from 'lucide-react';
import { supabase } from '../../services/supabase';
import { ChessBoardFrame } from '../chess/ChessBoardFrame';
import { useClickToMove } from '../../hooks/useClickToMove';
import { gameElapsedMs } from '../tournament/liveGameUtils';
import { CHESSBOARD_ANIMATION, CHESSBOARD_NO_NOTATION, chessboardDomId } from '../../lib/chessBoardUi';
import {
  finishTournamentGame,
  parseTimeControl,
  pushTournamentGameMove,
  resignTournamentGame,
  setTournamentGameDrawOffer,
  subscribeToTournamentGame,
  TOURNAMENT_GAME_START_FEN,
  type TournamentGame,
  type TournamentGameResult,
} from '../../lib/tournamentGames';

interface LiveTournamentGameProps {
  game: TournamentGame;
  studentId: string;
  whiteName: string;
  blackName: string;
  /** Turnuvanın süre denetimi ("15+10" = 15 dk + hamle başına 10 sn). */
  timeControl?: string;
  onClose: () => void;
  /** Maç bitince (otomatik veya düğmeyle) turnuva sayfasına dönmek için */
  onFinished?: () => void;
}

function formatClock(ms: number): string {
  const clamped = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Oyun bitişini tespit eder (mat/berabere) — chess.js'in kendi oyun sonu kurallarıyla. */
function detectGameOverResult(chess: Chess): TournamentGameResult | null {
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) return chess.turn() === 'w' ? '0-1' : '1-0';
  return '1/2-1/2'; // pat, yetersiz materyal, 3 tekrar, 50 hamle kuralı
}

/**
 * Turnuva içi canlı (gerçek zamanlı) satranç maçı — lichess Arena'daki gibi, eşleşen
 * iki öğrenci burada gerçekten hamle oynar. Hamle meşruiyeti ve oyun sonu tespiti
 * istemci tarafında `chess.js` ile yapılır (bu projenin diğer gerçek zamanlı
 * özellikleriyle aynı güven modeli); sonuç `tournament_games` tablosuna yazılır ve
 * turnuvanın sıralaması oradan otomatik senkronlanır (bkz. Tournaments.tsx).
 */
export const LiveTournamentGame: React.FC<LiveTournamentGameProps> = ({ game: initialGame, studentId, whiteName, blackName, timeControl, onClose, onFinished }) => {
  const [game, setGame] = useState(initialGame);
  // Süre kontrolü üst bileşenden gelmezse (ör. başka kulübün genel turnuvası) turnuva kaydından okunur;
  // aksi halde artış (15+10 → +10 sn) sessizce 0 sayılırdı.
  const [fetchedTimeControl, setFetchedTimeControl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (timeControl) return;
    let cancelled = false;
    void supabase
      .from('tournaments')
      .select('time_control')
      .eq('id', initialGame.tournamentId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data?.time_control) setFetchedTimeControl(String(data.time_control));
      });
    return () => { cancelled = true; };
  }, [timeControl, initialGame.tournamentId]);
  const incrementMs = useMemo(
    () => parseTimeControl(timeControl || fetchedTimeControl || '').incrementMs,
    [timeControl, fetchedTimeControl],
  );
  const [now, setNow] = useState(() => Date.now());
  // Motor, başlangıçtan kayıtlı hamleler tekrar oynatılarak kurulur; böylece history() TÜM
  // hamleleri verir. Eski hata: yalnızca FEN'den kuruluyordu → her hamlede kayda sadece son hamle
  // yazılıyor (izleme ekranında tek hamle görünüyordu) ve 3 tekrar beraberliği tespit edilemiyordu.
  const chess = useMemo(() => {
    const placement = (f: string) => f.split(' ').slice(0, 4).join(' ');
    try {
      const replay = new Chess(TOURNAMENT_GAME_START_FEN);
      for (const san of game.moves) replay.move(san);
      if (placement(replay.fen()) === placement(game.fen)) return replay;
    } catch {
      /* kayıtlı hamleler pozisyonla uyuşmuyor (eski maç) — FEN'e düş */
    }
    return new Chess(game.fen);
  }, [game.fen, game.moves]);
  const myColor: 'white' | 'black' = game.whiteStudentId === studentId ? 'white' : 'black';
  const opponentColor: 'white' | 'black' = myColor === 'white' ? 'black' : 'white';
  const isMyTurn = chess.turn() === myColor[0] && game.status === 'active';

  // Üst bileşen aynı bileşen örneğine yeni maç (2. tur) verirse durumu yeni maça sıfırla.
  useEffect(() => {
    if (initialGame.id !== game.id) {
      flaggedRef.current = false;
      setDrawState('none');
      setGame(initialGame);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGame.id]);

  useEffect(() => {
    const unsub = subscribeToTournamentGame(game.id, setGame);
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  // Saat hesapları: son senkron noktasından (turnStartedAt) bu yana geçen süre, sırası gelen
  // tarafın kalan süresinden düşülür. Her iki istemci de aynı hesaplamayı bağımsız yapar;
  // kim önce tespit ederse zaman aşımını o yazar (finishTournamentGame'deki status='active'
  // koruması sayesinde ikinci yazma zararsızca hiçbir şey değiştirmez).
  const elapsedSinceSync = gameElapsedMs(game, now);
  const whiteTimeMs = game.status === 'active' && chess.turn() === 'w' ? Math.max(0, game.whiteTimeMs - elapsedSinceSync) : game.whiteTimeMs;
  const blackTimeMs = game.status === 'active' && chess.turn() === 'b' ? Math.max(0, game.blackTimeMs - elapsedSinceSync) : game.blackTimeMs;

  const flaggedRef = useRef(false);
  useEffect(() => {
    if (game.status !== 'active' || flaggedRef.current) return;
    if (whiteTimeMs <= 0) {
      flaggedRef.current = true;
      void finishTournamentGame({ gameId: game.id, result: '0-1' });
    } else if (blackTimeMs <= 0) {
      flaggedRef.current = true;
      void finishTournamentGame({ gameId: game.id, result: '1-0' });
    }
  }, [whiteTimeMs, blackTimeMs, game.status, game.id]);

  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);
  const [drawState, setDrawState] = useState<'none' | 'sent' | 'received' | 'declined'>('none');
  const drawChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const playMove = useCallback(
    (args: { sourceSquare: string; targetSquare: string }, promotion: string) => {
      if (!isMyTurn) return false;
      try {
        const move = chess.move({ from: args.sourceSquare, to: args.targetSquare, promotion });
        if (!move) return false;
      } catch {
        return false;
      }

      const turnStartedAt = new Date().toISOString();
      // Şu anki (hamleyi oynayan tarafın kalan süresi düşülmüş) saatler buradan itibaren geçerli.
      // Hamleyi oynayan taraf süre denetimindeki artışı (ör. 15+10 → +10 sn) kazanır.
      const nextWhiteMs = myColor === 'white' ? whiteTimeMs + incrementMs : whiteTimeMs;
      const nextBlackMs = myColor === 'black' ? blackTimeMs + incrementMs : blackTimeMs;

      const result = detectGameOverResult(chess);
      const movesArr = chess.history();
      if (result) {
        void finishTournamentGame({ gameId: game.id, result, fen: chess.fen(), moves: movesArr });
      } else {
        void pushTournamentGameMove({
          gameId: game.id,
          fen: chess.fen(),
          moves: movesArr,
          whiteTimeMs: nextWhiteMs,
          blackTimeMs: nextBlackMs,
          turnStartedAt,
        });
      }
      setDrawState('none'); // oynanan hamle bekleyen beraberlik teklifini reddetmiş sayılır
      setGame((g) => ({
        ...g,
        fen: chess.fen(),
        moves: movesArr,
        whiteTimeMs: nextWhiteMs,
        blackTimeMs: nextBlackMs,
        turnStartedAt,
        ...(result ? { status: 'finished', result, finishedAt: new Date().toISOString() } : {}),
      }));
      return true;
    },
    [chess, isMyTurn, myColor, whiteTimeMs, blackTimeMs, incrementMs, game.id],
  );

  /** Piyon son sıraya ulaşıyorsa taş seçimi sorulur; aksi halde hamle doğrudan oynanır. */
  const handleDrop = useCallback(
    (args: { sourceSquare: string; targetSquare: string }) => {
      if (!isMyTurn) return false;
      try {
        const needsPromotion = chess
          .moves({ square: args.sourceSquare as Square, verbose: true })
          .some((m) => m.to === args.targetSquare && !!m.promotion);
        if (needsPromotion) {
          setPendingPromo({ from: args.sourceSquare, to: args.targetSquare });
          return false;
        }
      } catch {
        return false;
      }
      return playMove(args, 'q');
    },
    [chess, isMyTurn, playMove],
  );

  const choosePromotion = (piece: 'q' | 'r' | 'b' | 'n') => {
    const pending = pendingPromo;
    setPendingPromo(null);
    if (pending) playMove({ sourceSquare: pending.from, targetSquare: pending.to }, piece);
  };

  // Beraberlik teklifi: maça özel anlık (broadcast) kanal. Canlı DB'de `draw_offer` sütunu
  // yoksa (SQL çalıştırılmamışsa) tek yol budur; bu yüzden teklif karşı taraf onaylayana ya da
  // hamle oynanana dek yeniden gönderilir (karşı taraf kanala sonradan bağlansa da kaçırmaz).
  const lastDeclineAtRef = useRef(0);
  useEffect(() => {
    const shared = supabase.channel(`tg_draw_${game.id}`, { config: { broadcast: { self: false, ack: false } } });
    shared
      .on('broadcast', { event: 'draw' }, ({ payload }) => {
        if (!payload || payload.from === myColor) return;
        if (payload.type === 'offer') {
          if (Date.now() - lastDeclineAtRef.current < 2500) return; // yeni reddettiğimiz teklifin tekrarı
          setDrawState((d) => (d === 'none' || d === 'sent' ? 'received' : d));
        } else if (payload.type === 'decline') {
          setDrawState('declined');
          window.setTimeout(() => setDrawState((d) => (d === 'declined' ? 'none' : d)), 3000);
        }
      })
      .subscribe();
    drawChannelRef.current = shared;
    return () => {
      drawChannelRef.current = null;
      void supabase.removeChannel(shared);
    };
  }, [game.id, myColor]);

  const sendDraw = (type: 'offer' | 'decline') => {
    const ch = drawChannelRef.current;
    const push = () => { void ch?.send({ type: 'broadcast', event: 'draw', payload: { type, from: myColor } }); };
    push();
    if (type === 'decline') {
      lastDeclineAtRef.current = Date.now();
      window.setTimeout(push, 1200);
    }
    // Kalıcı yol: satıra yazılır, rakip zaten dinlediği güncelleme akışından alır.
    const at = game.moves.length;
    void setTournamentGameDrawOffer(game.id, type === 'offer' ? `${myColor}@${at}` : `declined:${opponentColor}@${at}`);
  };

  // Gönderilmiş teklif yanıtlanana (veya hamle oynanana) dek her 2 sn yeniden yayınlanır.
  useEffect(() => {
    if (drawState !== 'sent' || game.status !== 'active') return;
    const id = window.setInterval(() => {
      void drawChannelRef.current?.send({ type: 'broadcast', event: 'draw', payload: { type: 'offer', from: myColor } });
    }, 2000);
    return () => window.clearInterval(id);
  }, [drawState, game.status, myColor]);

  // DB'den gelen teklif (broadcast ulaşmasa da çalışır). Yalnızca aynı hamle sayısında geçerli.
  const movesLen = game.moves.length;
  useEffect(() => {
    const raw = game.drawOffer;
    if (!raw) return;
    const m = raw.match(/^(declined:)?(white|black)@(\d+)$/);
    if (!m || Number(m[3]) !== movesLen) return;
    const isDeclined = !!m[1];
    const color = m[2];
    if (isDeclined) {
      if (color === myColor) {
        setDrawState('declined');
        const id = window.setTimeout(() => setDrawState((d) => (d === 'declined' ? 'none' : d)), 3000);
        return () => window.clearTimeout(id);
      }
    } else if (color === myColor) {
      setDrawState((d) => (d === 'none' ? 'sent' : d));
    } else {
      setDrawState((d) => (d === 'none' || d === 'sent' ? 'received' : d));
    }
  }, [game.drawOffer, movesLen, myColor]);

  const offerDraw = () => {
    if (game.status !== 'active' || drawState === 'sent') return;
    setDrawState('sent');
    sendDraw('offer');
  };

  const acceptDraw = () => {
    if (game.status !== 'active') return;
    void finishTournamentGame({ gameId: game.id, result: '1/2-1/2', fen: chess.fen(), moves: chess.history() });
    setGame((g) => ({ ...g, status: 'finished', result: '1/2-1/2', finishedAt: new Date().toISOString() }));
    setDrawState('none');
  };

  const declineDraw = () => {
    setDrawState('none');
    sendDraw('decline');
  };

  // Rakip hamle oynayınca gönderilmiş teklif düşer.
  const movesCount = game.moves.length;
  useEffect(() => {
    setDrawState((d) => (d === 'sent' ? 'none' : d));
  }, [movesCount]);

  // Maç bitince birkaç saniye sonuç gösterilir, sonra turnuva sayfasına dönülür.
  useEffect(() => {
    if (game.status !== 'finished' || !onFinished) return;
    const id = window.setTimeout(onFinished, 4000);
    return () => window.clearTimeout(id);
  }, [game.status, onFinished]);

  const handleResign = () => {
    if (game.status !== 'active') return;
    if (!window.confirm('Maçı pes etmek istediğinize emin misiniz?')) return;
    void resignTournamentGame(game.id, myColor);
    setGame((g) => ({ ...g, status: 'finished', result: myColor === 'white' ? '0-1' : '1-0', finishedAt: new Date().toISOString() }));
  };

  const resultLabel = (() => {
    if (!game.result) return null;
    if (game.result === '1/2-1/2') return 'Berabere';
    const winnerIsMe = (game.result === '1-0' && myColor === 'white') || (game.result === '0-1' && myColor === 'black');
    return winnerIsMe ? 'Kazandınız! 🏆' : 'Kaybettiniz';
  })();

  const topName = myColor === 'white' ? blackName : whiteName;
  const bottomName = myColor === 'white' ? whiteName : blackName;
  const topTimeMs = myColor === 'white' ? blackTimeMs : whiteTimeMs;
  const bottomTimeMs = myColor === 'white' ? whiteTimeMs : blackTimeMs;
  const topIsTurn = (myColor === 'white' ? chess.turn() === 'b' : chess.turn() === 'w') && game.status === 'active';
  const bottomIsTurn = !topIsTurn && game.status === 'active';

  // Tıkla-oynat: sürükle-bırak ile aynı işleyici (handleDrop) — saat ve sonuç aynı şekilde yazılır.
  const clickMove = useClickToMove({
    fen: chess.fen(),
    enabled: isMyTurn,
    playerColor: myColor === 'white' ? 'w' : 'b',
    onMove: (from, to) => handleDrop({ sourceSquare: from, targetSquare: to }),
  });

  const boardOptions = {
    id: chessboardDomId('tournament-live', game.id),
    position: chess.fen(),
    boardOrientation: myColor,
    squareStyles: clickMove.squareStyles,
    onSquareClick: clickMove.onSquareClick,
    darkSquareStyle: { backgroundColor: '#779952' },
    lightSquareStyle: { backgroundColor: '#edeed1' },
    ...CHESSBOARD_ANIMATION,
    allowDragging: isMyTurn,
    onPieceDrop: handleDrop,
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/60">
          <h3 className="text-sm font-bold text-white">Canlı Turnuva Maçı</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className={`flex items-center justify-between px-3 py-2 rounded-xl ${topIsTurn ? 'bg-indigo-500/15 border border-indigo-500/30' : 'bg-slate-800/50'}`}>
            <span className="text-sm font-semibold text-slate-200 truncate">{topName}</span>
            <span className="font-mono font-bold text-white tabular-nums">{formatClock(topTimeMs)}</span>
          </div>

          <ChessBoardFrame boardOrientation={myColor} className="max-w-full mx-auto relative">
            <Chessboard options={{ ...boardOptions, ...CHESSBOARD_NO_NOTATION }} />
            {pendingPromo ? (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 rounded-lg">
                <div className="rounded-xl bg-slate-900 border border-slate-600 p-3 shadow-2xl">
                  <p className="text-xs font-bold text-slate-300 text-center mb-2">Piyon neye dönüşsün?</p>
                  <div className="flex gap-2">
                    {([['q', 'Vezir'], ['r', 'Kale'], ['b', 'Fil'], ['n', 'At']] as const).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => choosePromotion(k)}
                        className="w-16 rounded-lg bg-slate-800 hover:bg-indigo-600 border border-slate-600 p-1.5 flex flex-col items-center gap-1 transition-colors"
                      >
                        <img
                          src={`https://lichess1.org/assets/piece/cburnett/${myColor === 'white' ? 'w' : 'b'}${k.toUpperCase()}.svg`}
                          alt={label}
                          className="w-10 h-10"
                          draggable={false}
                        />
                        <span className="text-[10px] font-bold text-slate-200">{label}</span>
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setPendingPromo(null)} className="mt-2 w-full text-[11px] text-slate-400 hover:text-white">İptal</button>
                </div>
              </div>
            ) : null}
          </ChessBoardFrame>

          <div className={`flex items-center justify-between px-3 py-2 rounded-xl ${bottomIsTurn ? 'bg-indigo-500/15 border border-indigo-500/30' : 'bg-slate-800/50'}`}>
            <span className="text-sm font-semibold text-slate-200 truncate">{bottomName} (siz)</span>
            <span className="font-mono font-bold text-white tabular-nums">{formatClock(bottomTimeMs)}</span>
          </div>

          {game.status === 'finished' ? (
            <div className="text-center py-3">
              <p className="text-lg font-black text-white">{resultLabel}</p>
              <button type="button" onClick={onFinished ?? onClose} className="mt-3 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors">
                {onFinished ? 'Turnuvaya dön' : 'Kapat'}
              </button>
              {onFinished ? <p className="mt-2 text-[11px] text-slate-500">Birkaç saniye içinde turnuva sayfasına yönlendirileceksiniz…</p> : null}
            </div>
          ) : (
            <div className="space-y-2">
              {drawState === 'received' ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                  <span className="flex-1 text-sm font-semibold text-amber-200">Rakibiniz beraberlik teklif ediyor</span>
                  <button type="button" onClick={acceptDraw} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Kabul</button>
                  <button type="button" onClick={declineDraw} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold">Reddet</button>
                </div>
              ) : null}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={offerDraw}
                  disabled={drawState === 'sent'}
                  className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl bg-slate-700/40 hover:bg-slate-700/70 disabled:opacity-60 text-slate-200 text-sm font-semibold transition-colors"
                >
                  <Handshake className="w-4 h-4" />
                  {drawState === 'sent' ? 'Teklif gönderildi…' : drawState === 'declined' ? 'Teklif reddedildi' : 'Beraberlik Teklif Et'}
                </button>
                <button
                  type="button"
                  onClick={handleResign}
                  className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-sm font-semibold transition-colors"
                >
                  <Flag className="w-4 h-4" /> Pes Et
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LiveTournamentGame;
