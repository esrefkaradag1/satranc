import { Chess, validateFen } from 'chess.js';
import type { Puzzle } from '../types';
import { expectedMoveSan, initCoachStyleSession } from './puzzlePlayUtils';

export type WorksheetPaper = 'a4' | 'a5';
export type WorksheetLayout = '2x2' | '2x3' | '3x3';
/** Cevaplar: yazılmaz / sorunun altında / en sonda ayrı sayfada */
export type WorksheetAnswers = 'none' | 'inline' | 'page';

export interface WorksheetQuestion {
  id: string;
  fen: string;
  answer: string;
  note: string;
  /** Tahta siyahın gözünden */
  flipped: boolean;
}

export interface Worksheet {
  id: string;
  clubId?: string;
  /** Ör. "Oyunortası / Çatal" */
  folder: string;
  title: string;
  paper: WorksheetPaper;
  layout: WorksheetLayout;
  answers: WorksheetAnswers;
  /** Kapalıysa bağlantı saklanır ama kağıda basılmaz */
  qrOn: boolean;
  qrUrl: string;
  qrLabel: string;
  questions: WorksheetQuestion[];
  updatedAt?: string;
}

export const LAYOUTS: Record<WorksheetLayout, { cols: number; rows: number }> = {
  '2x2': { cols: 2, rows: 2 },
  '2x3': { cols: 2, rows: 3 },
  '3x3': { cols: 3, rows: 3 },
};

export const PAPERS: Record<WorksheetPaper, { width: number; height: number; margin: number }> = {
  a4: { width: 210, height: 297, margin: 12 },
  a5: { width: 148, height: 210, margin: 8 },
};

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

export const newQuestion = (fields: Partial<WorksheetQuestion> & { fen: string }): WorksheetQuestion => ({
  answer: '',
  note: '',
  flipped: false,
  ...fields,
  id: crypto.randomUUID(),
});

export const newWorksheet = (): Worksheet => ({
  id: crypto.randomUUID(),
  folder: '',
  title: 'Satranç Çalışma Kağıdı',
  paper: 'a4',
  layout: '2x3',
  answers: 'none',
  qrOn: false,
  qrUrl: '',
  qrLabel: '',
  questions: [],
});

export function normalizeQuestion(q: Partial<WorksheetQuestion> | null | undefined): WorksheetQuestion | null {
  if (!q || !parseBoard(String(q.fen ?? ''))) return null;
  return {
    id: String(q.id || crypto.randomUUID()),
    fen: String(q.fen),
    answer: String(q.answer ?? ''),
    note: String(q.note ?? ''),
    flipped: !!q.flipped,
  };
}

/** Kayıttan/taslaktan gelen veriyi bilinen alanlarla sınırlar. */
export function normalizeWorksheet(raw: unknown): Worksheet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Worksheet>;
  if (!r.id) return null;
  const base = newWorksheet();
  return {
    id: String(r.id),
    clubId: r.clubId || undefined,
    folder: String(r.folder ?? ''),
    title: String(r.title ?? base.title),
    paper: r.paper && r.paper in PAPERS ? r.paper : base.paper,
    layout: r.layout && r.layout in LAYOUTS ? r.layout : base.layout,
    answers: r.answers === 'inline' || r.answers === 'page' ? r.answers : 'none',
    qrOn: r.qrOn ?? !!r.qrUrl,
    qrUrl: String(r.qrUrl ?? ''),
    qrLabel: String(r.qrLabel ?? ''),
    questions: (Array.isArray(r.questions) ? r.questions : [])
      .flatMap((q) => normalizeQuestion(q) ?? []),
    updatedAt: r.updatedAt,
  };
}

export type BoardMap = Record<string, string>;

/** FEN taş dizilimi → { e4: 'P' }. Şahsız öğretim konumları da geçerlidir; bozuksa null. */
export function parseBoard(fen: string): BoardMap | null {
  const rows = fen.trim().split(/\s+/)[0]?.split('/') ?? [];
  if (rows.length !== 8) return null;
  const board: BoardMap = {};
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]!) {
      if (/[1-8]/.test(ch)) file += Number(ch);
      else if (/[prnbqk]/i.test(ch) && file < 8) board[`${'abcdefgh'[file++]}${8 - r}`] = ch;
      else return null;
    }
    if (file !== 8) return null;
  }
  return board;
}

export const fenTurn = (fen: string): 'w' | 'b' => (fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w');
export const hasCastling = (fen: string): boolean => /[kq]/i.test(fen.trim().split(/\s+/)[2] ?? '');

/** Rok hakkı yalnızca şah ve kale başlangıç karesindeyse yazılır. */
export function buildFen(board: BoardMap, turn: 'w' | 'b', castling: boolean): string {
  const rows: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = '';
    let empty = 0;
    for (const file of 'abcdefgh') {
      const piece = board[`${file}${rank}`];
      if (!piece) {
        empty++;
        continue;
      }
      row += (empty || '') + piece;
      empty = 0;
    }
    rows.push(row + (empty || ''));
  }
  const rights = castling
    ? [
        board.e1 === 'K' && board.h1 === 'R' ? 'K' : '',
        board.e1 === 'K' && board.a1 === 'R' ? 'Q' : '',
        board.e8 === 'k' && board.h8 === 'r' ? 'k' : '',
        board.e8 === 'k' && board.a8 === 'r' ? 'q' : '',
      ].join('')
    : '';
  return `${rows.join('/')} ${turn} ${rights || '-'} - 0 1`;
}

/** Taşlar ekranda yerinde kalır, kare adları ters döner (ters okunmuş fotoğrafı düzeltir). */
export function flipCoordinates(q: WorksheetQuestion): WorksheetQuestion {
  const board: BoardMap = {};
  for (const [square, piece] of Object.entries(parseBoard(q.fen) ?? {})) {
    board[`${'hgfedcba'['abcdefgh'.indexOf(square[0]!)]}${9 - Number(square[1])}`] = piece;
  }
  return { ...q, fen: buildFen(board, fenTurn(q.fen), hasCastling(q.fen)), flipped: !q.flipped };
}

/** Kurallı hamle kaydı yapılabilir mi? Uygunsa null, değilse neden. */
export function answerProblem(fen: string): string | null {
  if (!validateFen(fen).ok) return 'Hamleyle cevap kaydetmek için iki tarafın da birer şahı olmalı ve piyonlar ilk/son yatayda olmamalı.';
  // Sırası olmayan taraf şah altındaysa konum oynanamaz.
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    if (new Chess(parts.join(' ')).inCheck()) return 'Hamle sırası olmayan şah tehdit altında. Hamle sırasını kontrol edin.';
  } catch {
    return 'Konum geçersiz.';
  }
  return null;
}

/** ['Qxf7#'] → "1. Qxf7#" ; siyah başlarsa "1... Qh4#" */
export function formatMoves(sans: string[], first: 'w' | 'b'): string {
  let number = 1;
  let turn = first;
  return sans
    .map((san, i) => {
      const prefix = turn === 'w' ? `${number}. ` : i === 0 ? `${number}... ` : '';
      if (turn === 'b') number++;
      turn = turn === 'w' ? 'b' : 'w';
      return prefix + san;
    })
    .join(' ');
}

export function questionFromPuzzle(puzzle: Puzzle): WorksheetQuestion {
  const session = initCoachStyleSession(puzzle);
  const sans: string[] = [];
  let game: Chess | null = null;
  try {
    game = new Chess(session.playFen);
  } catch {
    /* cevap yazılamaz, konum yine eklenir */
  }
  for (const move of session.solutionMoves) {
    const san = game && expectedMoveSan(game.fen(), move);
    if (!game || !san) break;
    game.move(san);
    sans.push(san);
  }
  const turn = fenTurn(session.playFen);
  return newQuestion({ fen: session.playFen, answer: formatMoves(sans, turn), flipped: turn === 'b' });
}

/**
 * PGN (bir veya çok oyun) ya da satır satır FEN.
 * [FEN] başlıklı PGN → başlangıç konumu soru, hamleler cevap. Başlıksız oyun → son konum soru.
 */
export function parseQuestionsText(text: string): { questions: WorksheetQuestion[]; failed: number } {
  const questions: WorksheetQuestion[] = [];
  let failed = 0;
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!clean) return { questions, failed };

  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  if (parseBoard(lines[0]!)) {
    for (const line of lines) {
      const board = parseBoard(line);
      if (board) questions.push(newQuestion({ fen: buildFen(board, fenTurn(line), hasCastling(line)), flipped: fenTurn(line) === 'b' }));
      else failed++;
    }
    return { questions, failed };
  }

  // Yeni oyun: hamle bölümünden sonra gelen ilk başlık satırı
  const games: string[] = [];
  let current: string[] = [];
  let inMoves = false;
  for (const line of clean.split('\n')) {
    const isTag = /^\s*\[\w+\s+"/.test(line);
    if (isTag && inMoves) {
      games.push(current.join('\n'));
      current = [];
      inMoves = false;
    }
    if (!isTag && line.trim()) inMoves = true;
    current.push(line);
  }
  games.push(current.join('\n'));

  for (const pgn of games) {
    try {
      const game = new Chess();
      game.loadPgn(pgn);
      const headers = game.getHeaders();
      const moves = game.history({ verbose: true });
      const note = /^\?*$/.test(headers.Event ?? '') ? '' : String(headers.Event);
      if (headers.FEN) {
        const fen = moves[0]?.before ?? game.fen();
        questions.push(newQuestion({ fen, note, answer: formatMoves(moves.map((m) => m.san), fenTurn(fen)), flipped: fenTurn(fen) === 'b' }));
      } else if (moves.length > 0) {
        questions.push(newQuestion({ fen: game.fen(), note, flipped: game.turn() === 'b' }));
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
  }
  return { questions, failed };
}

/** Soru kütüphanesi: "KLASÖR / Alt bölüm" altında tek tek sorular */
export interface LibraryQuestion {
  id: string;
  clubId?: string;
  path: string;
  question: WorksheetQuestion;
  order: number;
}
/** Kullanıcının açtığı (henüz boş olabilen) alt bölüm */
export interface LibrarySection {
  id: string;
  clubId?: string;
  path: string;
}
export interface LibraryFolder {
  name: string;
  sections: { name: string; path: string }[];
}

const DEFAULT_SECTIONS = [
  'AÇILIŞ / Genel Açılışlar',
  'OYUNORTASI / Tek Hamlede Matlar',
  'OYUNORTASI / Çatal',
  'OYUNORTASI / Şiş',
  'OYUNORTASI / Açmaz',
  'OYUNSONU / Temel Oyunsonu',
];
export const FIRST_SECTION = DEFAULT_SECTIONS[1]!;
export const isDefaultSection = (path: string): boolean => DEFAULT_SECTIONS.includes(path);

export const libraryPath = (folder: string, section: string): string => `${folder} / ${section}`;
/** "/" klasör ayracıdır, ad içinde kullanılamaz. */
export const cleanName = (name: string): string => name.replace(/\//g, '-').replace(/\s+/g, ' ').trim();

export function buildLibraryTree(paths: string[]): LibraryFolder[] {
  const folders = new Map<string, LibraryFolder>();
  for (const path of new Set([...DEFAULT_SECTIONS, ...paths])) {
    const [folder, ...rest] = path.split(' / ');
    const name = rest.join(' / ');
    if (!folder || !name) continue;
    if (!folders.has(folder)) folders.set(folder, { name: folder, sections: [] });
    folders.get(folder)!.sections.push({ name, path });
  }
  return [...folders.values()];
}
