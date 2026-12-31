import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chessboard, defaultPieces } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import { Eraser, FlipVertical2, Hand, RotateCcw, Undo2, X } from 'lucide-react';
import { CHESSBOARD_ANIMATION } from '../../lib/chessBoardUi';
import { promo, usePromotionPicker } from '../../lib/promotion';
import {
  EMPTY_FEN, START_FEN, answerProblem, buildFen, fenTurn, formatMoves, hasCastling, parseBoard, type WorksheetQuestion,
} from '../../lib/worksheet';

const INPUT = 'w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-400';
const LABEL = 'mb-1.5 block text-xs font-bold text-slate-300';
const BUTTON = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-slate-700 px-3 text-xs font-bold text-white hover:bg-slate-600 disabled:opacity-50';
const NAMES: Record<string, string> = { K: 'şah', Q: 'vezir', R: 'kale', B: 'fil', N: 'at', P: 'piyon' };

/** Konum dizme + kurallı hamleyle cevap kaydı. */
export const QuestionEditor: React.FC<{
  question: WorksheetQuestion;
  isNew: boolean;
  onSave: (question: WorksheetQuestion) => void;
  onClose: () => void;
}> = ({ question, isNew, onSave, onClose }) => {
  const [mode, setMode] = useState<'setup' | 'answer'>('setup');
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
  const recording = mode === 'answer' && !!game;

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

  // Üst çubuğun altında kalmaması için panel düzeninin dışında açılır.
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-start justify-center overflow-y-auto bg-slate-950/80 p-3 sm:p-6" data-chess-pointer-root>
      <div role="dialog" aria-modal="true" aria-label={isNew ? 'Yeni soru' : 'Soruyu düzenle'} className="w-full max-w-4xl rounded-2xl border border-white/10 bg-slate-800 p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">{isNew ? 'Yeni soru' : 'Soruyu düzenle'}</h2>
          <button type="button" onClick={onClose} aria-label="Kapat" className="p-2 text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="mx-auto w-full max-w-[min(100%,62vh)]">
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
            {promotion.element}
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1">
              {([['setup', '1. Konumu diz'], ['answer', '2. Cevabı oyna']] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={mode === key} onClick={() => { setMode(key); setSelected(null); }}
                  className={`rounded-lg px-2 py-2.5 text-xs font-bold ${mode === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                  {label}
                </button>
              ))}
            </div>

            {mode === 'setup' ? (
              <>
                <div className="space-y-1.5">
                  {(['KQRBNP', 'kqrbnp'] as const).map((row) => (
                    <div key={row} className="grid grid-cols-6 gap-1.5">
                      {[...row].map((p) => {
                        const white = p === p.toUpperCase();
                        return (
                          <button key={p} type="button" aria-pressed={tool === p} aria-label={`${white ? 'Beyaz' : 'Siyah'} ${NAMES[p.toUpperCase()]}`}
                            onClick={() => { setTool(p); setSelected(null); }}
                            className={`aspect-square rounded-lg p-1 ${tool === p ? 'bg-amber-300 ring-2 ring-amber-500' : 'bg-slate-300 hover:bg-white'}`}>
                            {defaultPieces[`${white ? 'w' : 'b'}${p.toUpperCase()}`]?.()}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" aria-pressed={tool === 'move'} onClick={() => setTool('move')} className={`${BUTTON} ${tool === 'move' ? '!bg-indigo-600' : ''}`}><Hand className="w-4 h-4" />Taşı</button>
                    <button type="button" aria-pressed={tool === 'erase'} onClick={() => { setTool('erase'); setSelected(null); }} className={`${BUTTON} ${tool === 'erase' ? '!bg-indigo-600' : ''}`}><Eraser className="w-4 h-4" />Sil</button>
                    <button type="button" onClick={() => changeFen(EMPTY_FEN)} className={BUTTON}>Boş tahta</button>
                    <button type="button" onClick={() => changeFen(START_FEN)} className={BUTTON}><RotateCcw className="w-4 h-4" />Başlangıç</button>
                  </div>
                </div>
                <div>
                  <span className={LABEL}>Hamle sırası</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([['w', 'Beyaz'], ['b', 'Siyah']] as const).map(([t, label]) => (
                      <button key={t} type="button" aria-pressed={fenTurn(fen) === t} onClick={() => changeFen(buildFen(board, t, hasCastling(fen)))}
                        className={`${BUTTON} ${fenTurn(fen) === t ? '!bg-indigo-600' : ''}`}>{label}</button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-white">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-500" checked={hasCastling(fen)} onChange={(e) => changeFen(buildFen(board, fenTurn(fen), e.target.checked))} />
                  Rok yapılabilir (şah ve kale yerindeyse)
                </label>
                <label className="block"><span className={LABEL}>FEN</span>
                  <input className={`${INPUT} font-mono text-xs`} value={fenText} spellCheck={false}
                    onChange={(e) => {
                      setFenText(e.target.value);
                      const b = parseBoard(e.target.value);
                      if (b) changeFen(buildFen(b, fenTurn(e.target.value), hasCastling(e.target.value)), true);
                    }} />
                  {parseBoard(fenText) ? null : <span className="mt-1 block text-xs text-rose-300">FEN geçersiz; son geçerli konum gösteriliyor.</span>}
                </label>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-300">{problem ?? 'Doğru hamleyi tahtada oynayın; cevap kendiliğinden yazılır. Devam hamlelerini de oynayabilirsiniz.'}</p>
                <button type="button" disabled={moves.length === 0} onClick={() => applyMoves(moves.slice(0, -1))} className={`${BUTTON} w-full`}><Undo2 className="w-4 h-4" />Son hamleyi geri al</button>
              </div>
            )}

            <label className="block"><span className={LABEL}>Cevap</span>
              <input className={INPUT} value={answer} maxLength={300} onChange={(e) => setAnswer(e.target.value)} placeholder="Ör. 1. Qxf7#" />
            </label>
            <label className="block"><span className={LABEL}>İpucu / not (kağıtta görünür)</span>
              <input className={INPUT} value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="Ör. 1 hamlede mat" />
            </label>
            <button type="button" onClick={() => setFlipped((v) => !v)} className={`${BUTTON} w-full`}><FlipVertical2 className="w-4 h-4" />{flipped ? 'Beyazın gözünden göster' : 'Siyahın gözünden göster'}</button>
            <button type="button" disabled={empty} onClick={() => onSave({ ...question, fen, answer: answer.trim(), note: note.trim(), flipped })}
              className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
              {isNew ? 'Kağıda ekle' : 'Değişikliği uygula'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
