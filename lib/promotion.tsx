import React, { useCallback, useRef, useState } from 'react';
import { Chess } from 'chess.js';

export type PromoPiece = 'q' | 'r' | 'b' | 'n';

let forced: PromoPiece | null = null;

/** Hamle çağrılarında `promotion:` değeri. Kullanıcı seçim yaptıysa o, yoksa vezir. */
export function promo(): PromoPiece {
  return forced ?? 'q';
}

function runWithPromotion<T>(p: PromoPiece, fn: () => T): T {
  const prev = forced;
  forced = p;
  try {
    return fn();
  } finally {
    forced = prev;
  }
}

/** FEN'e göre from→to hamlesi bir piyon terfisi mi? */
export function isPromotionMove(fen: string, from: string, to: string): boolean {
  try {
    const g = new Chess(fen);
    const piece = g.get(from as any);
    if (!piece || piece.type !== 'p') return false;
    const rank = to[1];
    if (!((piece.color === 'w' && rank === '8') || (piece.color === 'b' && rank === '1'))) return false;
    return g.moves({ square: from as any, verbose: true }).some((m: any) => m.to === to);
  } catch {
    return false;
  }
}

const PIECES: { p: PromoPiece; label: string; letter: string }[] = [
  { p: 'q', label: 'Vezir', letter: 'Q' },
  { p: 'r', label: 'Kale', letter: 'R' },
  { p: 'b', label: 'Fil', letter: 'B' },
  { p: 'n', label: 'At', letter: 'N' },
];

export function PromotionDialog({
  color,
  onPick,
  onCancel,
}: {
  color: 'w' | 'b';
  onPick: (p: PromoPiece) => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4"
      onClick={onCancel}
      role="dialog"
      aria-label="Terfi taşı seç"
    >
      <div
        className="rounded-2xl bg-slate-800 p-4 shadow-2xl border border-slate-600"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 text-center text-sm font-bold text-white">Piyon neye dönüşsün?</div>
        <div className="flex gap-2">
          {PIECES.map((x) => (
            <button
              key={x.p}
              type="button"
              onClick={() => onPick(x.p)}
              className="flex flex-col items-center gap-1 rounded-xl bg-slate-700 px-3 py-2 hover:bg-amber-500/30 active:scale-95 transition"
            >
              <img
                src={`https://lichess1.org/assets/piece/cburnett/${color}${x.letter}.svg`}
                alt={x.label}
                className="h-14 w-14 sm:h-16 sm:w-16"
                draggable={false}
              />
              <span className="text-xs font-semibold text-slate-200">{x.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Terfi seçimi: sürükle-bırak/tıkla-taşı işleyicisinin başında çağırın.
 * `guard` true dönerse diyalog açıldı; işleyici false dönmeli (taş geri döner).
 * Seçimden sonra `retry` aynı hamleyle, seçilen taşla yeniden çalıştırılır.
 */
export function usePromotionPicker() {
  const [pending, setPending] = useState<{ color: 'w' | 'b'; retry: () => void } | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const guard = useCallback((fen: string, from: string, to: string, retry: () => void): boolean => {
    if (forced) return false;
    if (!isPromotionMove(fen, from, to)) return false;
    const color = (fen.split(' ')[1] === 'b' ? 'b' : 'w') as 'w' | 'b';
    setPending({ color, retry });
    return true;
  }, []);

  const element = pending ? (
    <PromotionDialog
      color={pending.color}
      onCancel={() => setPending(null)}
      onPick={(p) => {
        const r = pending.retry;
        setPending(null);
        runWithPromotion(p, r);
      }}
    />
  ) : null;

  return { guard, element };
}
