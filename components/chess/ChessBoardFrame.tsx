import React, { useEffect, useRef, useState } from 'react';
import { EVAL_BAR_DECISIVE_SCORE, evalBarWhitePercent, formatEvalLabel } from '../../lib/chessBoardUi';

const RANK_SIZE = '1.25rem';
const FILE_SIZE = '1.25rem';
const EVAL_WIDTH = '1.375rem';

export type BoardOrientation = 'white' | 'black';

export { EVAL_BAR_DECISIVE_SCORE, evalBarWhitePercent, formatEvalLabel };

export type EvalBarProps = {
  /** 0–100 beyaz pay (Lichess kazanma şansı çubuğu) */
  whitePercent?: number;
  /** Legacy: kazanma şansı (-1..1) veya eski puan skoru */
  score?: number;
  orientation?: BoardOrientation;
  label?: string;
  className?: string;
  darkClassName?: string;
  lightClassName?: string;
  labelClassName?: string;
  pending?: boolean;
};

/** Tahta yüksekliğiyle hizalı dikey eval çubuğu (üst etiket + iki segment) */
export function ChessEvalBar({
  whitePercent,
  score = 0,
  orientation = 'white',
  label,
  className = '',
  darkClassName = 'bg-[#334155]',
  lightClassName = 'bg-[#f8fafc]',
  labelClassName = 'text-[9px] font-extrabold text-white bg-indigo-600',
  pending = false,
}: EvalBarProps) {
  const targetH = whitePercent ?? evalBarWhitePercent(score);
  // Lichess (lila) ile birebir: siyah segment yüksekliği CSS geçişiyle (transition: height 1s)
  // yumuşakça kayar. JS lerp yok — motor değeri güncellenince bar ~1sn içinde hedefe akar.
  const blackH = 100 - targetH;
  const flipped = orientation === 'black';
  const display = label ?? formatEvalLabel(score);
  return (
    <div className={`flex flex-col h-full min-h-0 w-full overflow-hidden ${className}`}>
      <span
        className={`shrink-0 w-full text-center py-1 border-b border-white/10 uppercase tracking-tighter tabular-nums leading-tight ${labelClassName}`}
        title={display}
      >
        {display.replace(/^(\d+) hamlede mat$/, 'M$1')}
      </span>
      <div className={`flex-1 min-h-0 w-full flex ${flipped ? 'flex-col-reverse' : 'flex-col'}`}>
        <div
          className={`${darkClassName} shrink-0`}
          style={{
            height: `${blackH}%`,
            transition: pending ? 'none' : 'height 1s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
          title="Siyah avantajı"
          aria-hidden
        />
        <div
          className={`${lightClassName} flex-1 min-h-0`}
          title="Beyaz avantajı"
          aria-hidden
        />
      </div>
    </div>
  );
}

export type ChessBoardFrameProps = {
  boardOrientation?: BoardOrientation;
  children: React.ReactNode;
  /** Eval çubuğu — yalnızca tahta satırı yüksekliğinde uzanır */
  evalBar?: React.ReactNode;
  /** Eval sütun genişliği (varsayılan 1.375rem) */
  evalColumnWidth?: string;
  /** true: dış koordinatlar gizlenir (küçük önizlemeler) */
  hideCoordinates?: boolean;
  className?: string;
  boardClassName?: string;
  shellClassName?: string;
  /** Boş alana (tahta dışı: koordinatlar, eval bar) sol tıklandığında çağrılır */
  onShellClick?: () => void;
};

/**
 * Tahta + dış koordinatlar (rakam/harf) + isteğe bağlı eval çubuğu.
 * react-chessboard iç notasyonu kapalı kalmalı (showNotation: false).
 */
export function ChessBoardFrame({
  boardOrientation = 'white',
  children,
  evalBar,
  evalColumnWidth = EVAL_WIDTH,
  hideCoordinates = false,
  className = '',
  boardClassName = '',
  shellClassName = '',
  onShellClick,
}: ChessBoardFrameProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const boardContainerRef = useRef<HTMLDivElement>(null);
  // Tablet tarayıcılarda (Android WebView, iPadOS Safari) CSS Grid'in esnek (fr) bir
  // sütununda `aspect-square` bazı reflow'larda (yön değişimi, adres çubuğu kayması)
  // 0 boyuta çözülüp tahtayı tamamen görünmez bırakabiliyor. Bunu önlemek için tahta
  // boyutunu JS ile ölçüp piksel cinsinden açıkça veriyoruz; aspect-square yalnızca
  // ilk render'daki (ölçüm gelene kadar) geçici görünüm için kalıyor.
  const [measuredBoardPx, setMeasuredBoardPx] = useState<number | null>(null);
  const ranks = boardOrientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const files = boardOrientation === 'white'
    ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'];
  const hasEval = !!evalBar;
  const showCoords = !hideCoordinates;
  const evalW = evalColumnWidth;

  const gridCols = (() => {
    if (!showCoords && !hasEval) return 'minmax(0, 1fr)';
    if (!showCoords && hasEval) return `${evalW} minmax(0, 1fr)`;
    if (showCoords && !hasEval) return `${RANK_SIZE} minmax(0, 1fr)`;
    return `${evalW} ${RANK_SIZE} minmax(0, 1fr)`;
  })();

  const boardCol = hasEval && showCoords ? 3 : hasEval ? 2 : showCoords ? 2 : 1;
  const rankCol = hasEval ? 2 : 1;
  const fileRow = showCoords ? 2 : 1;

  useEffect(() => {
    const outerEl = outerRef.current;
    if (!outerEl) return;

    const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const remToPx = (rem: string) => parseFloat(rem) * rootFontPx;
    const fixedColsPx = (showCoords ? remToPx(RANK_SIZE) : 0) + (hasEval ? remToPx(evalW) : 0);

    const recompute = () => {
      const totalW = outerEl.clientWidth;
      if (!totalW) return;
      const px = Math.max(Math.round(totalW - fixedColsPx), 0);
      if (px > 0) setMeasuredBoardPx(px);
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(outerEl);
    return () => ro.disconnect();
  }, [showCoords, hasEval, evalW]);

  return (
    <div
      ref={outerRef}
      data-chess-pointer-root
      className={`w-full min-w-0 ${className}`}
      style={{
        display: 'grid',
        gridTemplateColumns: gridCols,
        gridTemplateRows: showCoords ? 'auto auto' : 'auto',
        alignItems: 'stretch',
      }}
      onClick={(e) => {
        if (onShellClick && boardContainerRef.current && !boardContainerRef.current.contains(e.target as HTMLElement)) {
          onShellClick();
        }
      }}
    >
      {hasEval && (
        <div
          className={`col-start-1 row-start-1 flex flex-col min-h-0 self-stretch overflow-hidden ${shellClassName}`}
          style={{ gridColumn: 1, gridRow: 1 }}
        >
          {evalBar}
        </div>
      )}

      {showCoords && (
        <div
          className="row-start-1 flex flex-col justify-between items-center self-stretch min-h-0 text-[11px] font-bold text-slate-500 select-none py-px"
          style={{ gridColumn: rankCol, gridRow: 1 }}
          aria-hidden
        >
          {ranks.map((r) => (
            <span key={r} className="leading-none tabular-nums">
              {r}
            </span>
          ))}
        </div>
      )}

      <div
        ref={boardContainerRef}
        className={`relative w-full min-w-0 ${measuredBoardPx ? '' : 'aspect-square'} ${boardClassName}`}
        style={{
          gridColumn: boardCol,
          gridRow: 1,
          ...(measuredBoardPx ? { width: measuredBoardPx, height: measuredBoardPx } : null),
        }}
      >
        {children}
      </div>

      {showCoords && (
        <>
          <div style={{ gridColumn: rankCol, gridRow: fileRow, height: FILE_SIZE }} className="shrink-0" aria-hidden />
          <div
            className="flex items-center justify-around text-[11px] font-bold text-slate-500 select-none px-0.5"
            style={{ gridColumn: boardCol, gridRow: fileRow, height: FILE_SIZE }}
            aria-hidden
          >
            {files.map((f) => (
              <span key={f} className="flex-1 text-center leading-none">
                {f}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
