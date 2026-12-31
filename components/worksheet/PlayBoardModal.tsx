import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import { RotateCcw, Undo2, X } from 'lucide-react';
import { CHESSBOARD_ANIMATION } from '../../lib/chessBoardUi';
import { promo, usePromotionPicker } from '../../lib/promotion';
import { buildFen, hasCastling, parseBoard, type WorksheetQuestion } from '../../lib/worksheet';
import './worksheet.css';

type Mark = { from: string; to: string; color: string };
const markColor = (e: React.PointerEvent) => (e.shiftKey ? '#ef4444' : e.altKey ? '#3b82f6' : e.ctrlKey ? '#eab308' : '#22c55e');

/** Soruyu büyük tahtada gösterip oynatma; sağ tıkla daire ve ok. Kağıttaki soru değişmez. */
export const PlayBoardModal: React.FC<{
  question: WorksheetQuestion;
  number: number;
  /** Telefonda kağıttaki küçük düğmelerin karşılığı */
  actions: React.ReactNode;
  onClose: () => void;
}> = ({ question, number, actions, onClose }) => {
  const [history, setHistory] = useState<string[]>([question.fen]);
  const [selected, setSelected] = useState<string | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ from: string; color: string } | null>(null);
  const promotion = usePromotionPicker();
  const fen = history[history.length - 1]!;
  const board = parseBoard(fen) ?? {};

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const play = (from: string, to: string): boolean => {
    const piece = board[from];
    if (!piece || from === to) return false;
    if (promotion.guard(fen, from, to, () => { play(from, to); })) return false;
    let next: string;
    try {
      // Kurallı hamlede rok, geçerken alma ve terfi doğru işlenir.
      const game = new Chess(fen);
      game.move({ from, to, promotion: promo() });
      next = game.fen();
    } catch {
      // Anlatım için serbest hamle: aynı taraf üst üste oynayabilir, şahsız konum da olur.
      const white = piece === piece.toUpperCase();
      const moved = { ...board, [to]: piece === 'P' && to[1] === '8' ? 'Q' : piece === 'p' && to[1] === '1' ? 'q' : piece };
      delete moved[from];
      next = buildFen(moved, white ? 'b' : 'w', hasCastling(fen));
    }
    setHistory((h) => [...h, next]);
    setSelected(null);
    return true;
  };

  const squareAt = (e: React.PointerEvent): string | null => {
    const box = boardRef.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * 8);
    const y = Math.floor(((e.clientY - box.top) / box.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return question.flipped ? `${'hgfedcba'[x]}${y + 1}` : `${'abcdefgh'[x]}${8 - y}`;
  };
  const center = (square: string) => {
    const x = 'abcdefgh'.indexOf(square[0]!);
    const y = 8 - Number(square[1]);
    return question.flipped ? { x: (7 - x) * 10 + 5, y: (7 - y) * 10 + 5 } : { x: x * 10 + 5, y: y * 10 + 5 };
  };

  return createPortal(
    <div className="ws ws-overlay" data-chess-pointer-root>
      <div role="dialog" aria-modal="true" aria-label={`Soru ${number}`} className="ws-modal" style={{ maxWidth: 'min(100%, max(20rem, calc(100dvh - 11rem)))' }}>
        <div className="ws-modal-head flex-wrap">
          <h2>Soru {number}</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ws-btn ws-small" disabled={marks.length === 0} onClick={() => setMarks([])}>Okları temizle</button>
            <button type="button" className="ws-btn ws-small" disabled={history.length === 1} onClick={() => { setHistory((h) => h.slice(0, -1)); setSelected(null); }}><Undo2 className="h-4 w-4" />Geri al</button>
            <button type="button" className="ws-btn ws-small" disabled={history.length === 1} onClick={() => { setHistory([question.fen]); setSelected(null); }}><RotateCcw className="h-4 w-4" />Sıfırla</button>
            <button type="button" className="ws-icon" onClick={onClose} aria-label="Kapat"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="p-3 sm:p-5">
          <div
            ref={boardRef}
            className="relative touch-none"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDownCapture={(e) => {
              // Mac'te Ctrl + sol tık da sağ tık sayılır.
              if (e.button !== 2 && !(e.button === 0 && e.ctrlKey)) return;
              e.stopPropagation();
              const from = squareAt(e);
              drawing.current = from ? { from, color: markColor(e) } : null;
            }}
            onPointerUpCapture={(e) => {
              const start = drawing.current;
              if (!start) return;
              drawing.current = null;
              e.stopPropagation();
              const to = squareAt(e);
              if (!to) return;
              setMarks((prev) => {
                const rest = prev.filter((m) => m.from !== start.from || m.to !== to);
                return rest.length < prev.length ? rest : [...prev, { ...start, to }];
              });
            }}
          >
            <Chessboard
              options={{
                id: 'worksheet-play',
                position: fen,
                boardOrientation: question.flipped ? 'black' : 'white',
                allowDrawingArrows: false,
                allowDragOffBoard: false,
                squareStyles: selected ? { [selected]: { backgroundColor: 'rgba(250, 204, 21, 0.55)' } } : {},
                ...CHESSBOARD_ANIMATION,
                onSquareClick: ({ square }) => {
                  if (selected && selected !== square) { if (!play(selected, square)) setSelected(null); }
                  else setSelected(selected || !board[square] ? null : square);
                },
                onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && play(sourceSquare, targetSquare),
              }}
            />
            <svg viewBox="0 0 80 80" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden data-marks={marks.length}>
              {marks.map((m) => {
                const a = center(m.from);
                if (m.from === m.to) return <circle key={m.from} cx={a.x} cy={a.y} r={4.3} fill="none" stroke={m.color} strokeWidth={0.8} opacity={0.85} />;
                const b = center(m.to);
                const length = Math.hypot(b.x - a.x, b.y - a.y);
                return (
                  <g key={`${m.from}${m.to}`} opacity={0.82} fill={m.color} transform={`translate(${a.x} ${a.y}) rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI})`}>
                    <rect x={0} y={-0.8} width={length - 3.5} height={1.6} rx={0.8} />
                    <path d={`M${length - 4} -2.4 L${length} 0 L${length - 4} 2.4 Z`} />
                  </g>
                );
              })}
            </svg>
          </div>
          {promotion.element}
          <p className="mt-3 hidden text-center text-sm text-slate-600 sm:block">Sol tık: oyna / sürükle · Sağ tık: daire / ok çiz (Shift: kırmızı, Alt: mavi, Ctrl: sarı)</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2 sm:hidden">{actions}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
