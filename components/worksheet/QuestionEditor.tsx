import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chessboard, defaultPieces } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import { ArrowUpDown, Eraser, Hand, Play, RotateCcw, RotateCw, Save, Undo2, X } from 'lucide-react';
import { CHESSBOARD_ANIMATION } from '../../lib/chessBoardUi';
import { promo, usePromotionPicker } from '../../lib/promotion';
import {
  EMPTY_FEN, START_FEN, answerProblem, buildFen, fenTurn, flipCoordinates, formatMoves, hasCastling, parseBoard, type WorksheetQuestion,
} from '../../lib/worksheet';
import './worksheet.css';

const NAMES: Record<string, string> = { K: 'şah', Q: 'vezir', R: 'kale', B: 'fil', N: 'at', P: 'piyon' };

/** Konum dizme + kurallı hamleyle cevap kaydı. */
export const QuestionEditor: React.FC<{
  question: WorksheetQuestion;
  /** Yeni soruda boş */
  number?: number;
  onSave: (question: WorksheetQuestion) => void;
  onClose: () => void;
}> = ({ question, number, onSave, onClose }) => {
  const [playing, setPlaying] = useState(false);
  const [fen, setFen] = useState(question.fen);
  const [fenText, setFenText] = useState(question.fen);
  const [answer, setAnswer] = useState(question.answer);
  const [note, setNote] = useState(question.note);
  const [flipped, setFlipped] = useState(question.flipped);
  /** 'move' | 'erase' | taş harfi */
  const [tool, setTool] = useState('move');
  const [selected, setSelected] = useState<string | null>(null);
  const [moves, setMoves] = useState<string[]>([]);
  const promotion = usePromotionPicker();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const board = useMemo(() => parseBoard(fen) ?? {}, [fen]);
  const problem = useMemo(() => answerProblem(fen), [fen]);
  const game = useMemo(() => {
    if (problem) return null;
    const g = new Chess(fen);
    for (const san of moves) g.move(san);
    return g;
  }, [fen, moves, problem]);
  const recording = playing && !!game;

  const changeFen = (next: string, keepText = false) => {
    if (next !== fen) {
      setMoves([]);
      // Konum değişince eski cevap artık bu soruya ait değildir.
      if (next.split(' ')[0] !== fen.split(' ')[0] || fenTurn(next) !== fenTurn(fen)) setAnswer('');
    }
    setFen(next);
    if (!keepText) setFenText(next);
    setSelected(null);
  };
  const place = (changes: Record<string, string | undefined>) => {
    const next = { ...board, ...changes };
    for (const key of Object.keys(next)) if (!next[key]) delete next[key];
    changeFen(buildFen(next as Record<string, string>, fenTurn(fen), hasCastling(fen)));
  };

  const applyMoves = (next: string[]) => {
    setMoves(next);
    setAnswer(formatMoves(next, fenTurn(fen)));
    setSelected(null);
  };
  const tryMove = (from: string, to: string): boolean => {
    if (!game) return false;
    if (promotion.guard(game.fen(), from, to, () => { tryMove(from, to); })) return false;
    try {
      const move = new Chess(game.fen()).move({ from, to, promotion: promo() });
      applyMoves([...moves, move.san]);
      return true;
    } catch {
      return false;
    }
  };

  const onSquare = (square: string) => {
    if (recording) {
      if (selected && selected !== square && tryMove(selected, square)) return;
      const piece = game!.get(square as Square);
      setSelected(piece && piece.color === game!.turn() && selected !== square ? square : null);
      return;
    }
    if (tool === 'erase') place({ [square]: undefined });
    else if (tool !== 'move') place({ [square]: board[square] === tool ? undefined : tool });
    else if (selected) {
      if (selected === square) setSelected(null);
      else place({ [selected]: undefined, [square]: board[selected] });
    } else if (board[square]) setSelected(square);
  };

  const targets = recording && selected ? game!.moves({ square: selected as Square, verbose: true }).map((m) => m.to) : [];
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (selected) squareStyles[selected] = { backgroundColor: 'rgba(250, 204, 21, 0.55)' };
  for (const t of targets) squareStyles[t] = { background: 'radial-gradient(circle, rgba(15,23,42,.45) 22%, transparent 24%)' };

  const empty = Object.keys(board).length === 0;

  const pickTool = (next: string) => { setTool(next); setSelected(null); setPlaying(false); };
  const title = number ? `Soru ${number} düzenle` : 'Yeni Soru Ekle';

  // Üst çubuğun altında kalmaması için panel düzeninin dışında açılır.
  return createPortal(
    <div className="ws ws-overlay" data-chess-pointer-root>
      <div role="dialog" aria-modal="true" aria-label={title} className="ws-modal max-w-4xl">
        <div className="ws-modal-head"><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Kapat" className="ws-icon"><X className="h-4 w-4" /></button></div>

        <div className="grid gap-5 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="mx-auto w-full max-w-[min(100%,58vh)]">
            {/* Tahta yüksekliği %100 aldığından ayrı kutuda durur; yoksa sütun boyuna esner. */}
            <div>
              <Chessboard
                options={{
                  id: 'worksheet-editor',
                  position: recording ? game!.fen() : fen,
                  boardOrientation: flipped ? 'black' : 'white',
                  allowDrawingArrows: false,
                  allowDragOffBoard: !recording,
                  squareStyles,
                  ...CHESSBOARD_ANIMATION,
                  onSquareClick: ({ square }) => onSquare(square),
                  onPieceDrop: ({ sourceSquare, targetSquare }) => {
                    if (recording) return !!targetSquare && tryMove(sourceSquare, targetSquare);
                    if (sourceSquare === targetSquare) return false;
                    place(targetSquare ? { [sourceSquare]: undefined, [targetSquare]: board[sourceSquare] } : { [sourceSquare]: undefined });
                    return true;
                  },
                }}
              />
            </div>
            {promotion.element}
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" className="ws-btn ws-small" title="Tahtayı taşlarla birlikte çevirir" onClick={() => setFlipped((v) => !v)}><RotateCw className="h-4 w-4" />180° döndür</button>
              <button type="button" className="ws-btn ws-small" title="Taşlar yerinde kalır, kare adları ters döner" onClick={() => {
                const next = flipCoordinates({ ...question, fen, flipped });
                changeFen(next.fen);
                setFlipped(next.flipped);
              }}><ArrowUpDown className="h-4 w-4" />Bakış çevir</button>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block"><span className="ws-label">FEN kodu</span>
              <input className="ws-input font-mono" value={fenText} spellCheck={false}
                onChange={(e) => {
                  setFenText(e.target.value);
                  const b = parseBoard(e.target.value);
                  if (b) changeFen(buildFen(b, fenTurn(e.target.value), hasCastling(e.target.value)), true);
                }} />
              {parseBoard(fenText) ? null : <span className="mt-1 block text-sm text-rose-300">FEN geçersiz; son geçerli konum gösteriliyor.</span>}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label><span className="ws-label">Hamle sırası</span>
                <select className="ws-input" value={fenTurn(fen)} onChange={(e) => changeFen(buildFen(board, e.target.value as 'w' | 'b', hasCastling(fen)))}><option value="w">Beyaz</option><option value="b">Siyah</option></select></label>
              <label><span className="ws-label">Bakış açısı</span>
                <select className="ws-input" value={flipped ? 'b' : 'w'} onChange={(e) => setFlipped(e.target.value === 'b')}><option value="w">Beyaz</option><option value="b">Siyah</option></select></label>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="ws-answer" className="ws-label !mb-0">Cevap / Çözüm</label>
                <span className="flex gap-1.5">
                  <button type="button" aria-pressed={playing} className="ws-btn ws-small" onClick={() => { setPlaying((v) => !v); setMoves([]); setSelected(null); }}><Play className="h-4 w-4" />Oynatarak gir</button>
                  {playing ? <button type="button" className="ws-icon !h-[34px]" aria-label="Son hamleyi geri al" title="Son hamleyi geri al" disabled={moves.length === 0} onClick={() => applyMoves(moves.slice(0, -1))}><Undo2 className="h-4 w-4" /></button> : null}
                  <button type="button" className="ws-icon !h-[34px]" aria-label="Cevabı temizle" title="Cevabı temizle" onClick={() => applyMoves([])}><X className="h-4 w-4" /></button>
                </span>
              </div>
              <input id="ws-answer" className="ws-input" value={answer} maxLength={300} onChange={(e) => setAnswer(e.target.value)} placeholder="Ör. 1. Qxf7#" />
              {playing ? <p className={`mt-1.5 text-sm ${problem ? 'text-rose-300' : 'text-slate-300'}`}>{problem ?? 'Doğru hamleleri tahtada oynayın; cevap kendiliğinden yazılır.'}</p> : null}
            </div>
            <label className="block"><span className="ws-label">Açıklama / Not (kağıtta Hamle satırında görünür)</span>
              <input className="ws-input" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="Ör. 2 hamlede mat, çatalı bul" />
            </label>

            <details className="rounded-xl border border-white/10 bg-slate-900/40 p-3">
              <summary className="cursor-pointer text-sm font-bold">Tahta dizme</summary>
              <div className="mt-3 space-y-1.5">
                {(['KQRBNP', 'kqrbnp'] as const).map((row) => (
                  <div key={row} className="grid grid-cols-6 gap-1.5">
                    {[...row].map((p) => {
                      const white = p === p.toUpperCase();
                      return (
                        <button key={p} type="button" aria-pressed={!playing && tool === p} aria-label={`${white ? 'Beyaz' : 'Siyah'} ${NAMES[p.toUpperCase()]}`}
                          onClick={() => pickTool(p)}
                          className={`mx-auto aspect-square w-full max-w-[3.25rem] rounded-lg border p-1 ${!playing && tool === p ? 'border-amber-400 bg-amber-300' : 'border-transparent bg-slate-300 hover:bg-white'}`}>
                          {defaultPieces[`${white ? 'w' : 'b'}${p.toUpperCase()}`]?.()}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button type="button" aria-pressed={!playing && tool === 'move'} onClick={() => pickTool('move')} className="ws-btn ws-small"><Hand className="h-4 w-4" />Taşı</button>
                  <button type="button" aria-pressed={!playing && tool === 'erase'} onClick={() => pickTool('erase')} className="ws-btn ws-small"><Eraser className="h-4 w-4" />Sil</button>
                  <button type="button" onClick={() => { setPlaying(false); changeFen(EMPTY_FEN); }} className="ws-btn ws-small">Boş tahta</button>
                  <button type="button" onClick={() => { setPlaying(false); changeFen(START_FEN); }} className="ws-btn ws-small"><RotateCcw className="h-4 w-4" />Başlangıç</button>
                </div>
                <label className="flex items-center gap-2 pt-1 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-500" checked={hasCastling(fen)} onChange={(e) => changeFen(buildFen(board, fenTurn(fen), e.target.checked))} />
                  Rok yapılabilir (şah ve kale yerindeyse)
                </label>
              </div>
            </details>
          </div>
        </div>

        <div className="ws-modal-foot">
          <button type="button" className="ws-btn" onClick={onClose}>İptal</button>
          <button type="button" className="ws-btn ws-primary" disabled={empty} onClick={() => onSave({ ...question, fen, answer: answer.trim(), note: note.trim(), flipped })}><Save className="h-4 w-4" />Kaydet</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
