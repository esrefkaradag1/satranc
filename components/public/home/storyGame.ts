import { Chess, type Square } from 'chess.js';

/**
 * Ana sayfadaki parti: Morphy – Brunswick Dükü ve Kont Isouard, Paris Operası, 1858.
 * Metinlerdeki değerlendirmeler Stockfish 18 (derinlik 20) çıktısıdır; konum değişirse yeniden hesaplanmalı.
 */
const PGN =
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 ' +
  '10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#';

export type PieceKind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type StoryPiece = { id: string; kind: PieceKind; white: boolean; square: Square };
export type Arc = { from: Square; to: Square; label?: string };

export const LESSON_END = 12;
export const MISTAKE_PLY = 18;
export const PUZZLE_PLY = 30;
export const MATE_PLY = 33;

function buildTimeline() {
  const game = new Chess();
  game.loadPgn(PGN);
  const moves = game.history({ verbose: true });
  const start = new Chess();
  let pieces: StoryPiece[] = start
    .board()
    .flat()
    .flatMap((p) => (p ? [{ id: p.square, kind: p.type, white: p.color === 'w', square: p.square }] : []));
  const plies: StoryPiece[][] = [pieces];
  const fens = [start.fen()];
  for (const m of moves) {
    const rookMove = m.isQueensideCastle() ? { from: 'a1', to: 'd1' } : null; // partide yalnız beyaz uzun rok var
    pieces = pieces
      .filter((p) => !(m.captured && p.square === m.to))
      .map((p) =>
        p.square === m.from
          ? { ...p, square: m.to }
          : rookMove && p.square === rookMove.from
            ? { ...p, square: rookMove.to as Square }
            : p,
      );
    plies.push(pieces);
    fens.push(m.after);
  }
  return { plies, fens };
}

export const { plies: PLIES, fens: FENS } = buildTimeline();
export const ALL_PIECES = PLIES[0];

/** Canlı ders bölümünde antrenörün çizdiği oklar: vezir ve fil birlikte f7'ye bakar. */
export const LESSON_ARCS: Arc[] = [
  { from: 'c4', to: 'f7', label: 'Antrenör' },
  { from: 'f3', to: 'b3' },
];

const TR_PIECE: Record<string, string> = { K: 'Ş', Q: 'V', R: 'K', B: 'F', N: 'A' };
/** Hamleyi Türkçe taş harfleriyle yazar (Qb8+ → Vb8+). */
export const trSan = (san: string) => san.replace(/[KQRBN]/g, (c) => TR_PIECE[c]);

export const smooth = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ── Hamle ağacı: 9. hamlede siyahın bütün seçenekleri ─────── */
export const TREE_PLY = MISTAKE_PLY - 1;
/** Beyaz açısından piyon değeri (Stockfish 18 lite, derinlik 19). Mat için 9 yazıldı. */
const TREE_EVAL: Record<string, number> = {
  Kd8: 1.9, Na6: 2.09, Qb4: 2.41, h6: 2.48, a6: 2.76, Qc7: 2.77, b5: 2.87, Rg8: 3.02, b6: 3.11, a5: 3.16, Qd7: 3.45,
  h5: 3.65, Nbd7: 3.75, g6: 4.43, c5: 5.73, Qd6: 6.37, Nfd7: 6.42, Qc5: 6.84, Kd7: 6.95, Nd5: 7.27, Nxe4: 7.31,
  Qa3: 7.75, Qe6: 7.86, Ng4: 7.97, Ng8: 8.12, Nh5: 9.02, Qd8: 9,
};
export type Branch = { san: string; to: Square; score: number; replies: number };
export const BRANCHES: Branch[] = (() => {
  const game = new Chess(FENS[TREE_PLY]);
  return game.moves({ verbose: true }).map((m) => ({
    san: m.san,
    to: m.to,
    score: TREE_EVAL[m.san] ?? 9,
    replies: new Chess(m.after).moves().length,
  }));
})();
export const REPLY_COUNT = BRANCHES.reduce((n, b) => n + b.replies, 0);
