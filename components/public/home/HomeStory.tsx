import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { ArrowDown, Check, Lightbulb, RotateCcw } from 'lucide-react';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { publicLoginHref } from '../../../lib/panelRouting';
import { RoleTabs, ROLES } from './HomeSections';
import {
  BRANCHES,
  FENS,
  LESSON_END,
  MATE_PLY,
  MISTAKE_PLY,
  LESSON_ARCS,
  PLIES,
  PUZZLE_PLY,
  REPLY_COUNT,
  trSan,
  type Arc,
  type StoryPiece,
} from './storyGame';

const HomeScene = React.lazy(() => import('./HomeScene'));

const CHAPTERS = ['Açılış', 'Canlı ders', 'Analiz', 'Fotoğraftan tahta', 'Siz oynayın', 'Paneller'];
const SCREENS = ROLES.map((r) => r.image);

function canRun3D(): boolean {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** WebGL açılamazsa ya da çalışırken düşerse sayfa düz tahtalı hâline döner. */
class SceneBoundary extends React.Component<{ onFail: () => void; children: React.ReactNode }> {
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.props.children;
  }
}

function plyFor(f: number): number {
  if (f < 1.3) return Math.round(LESSON_END * Math.min(1, Math.max(0, (f - 0.8) / 0.17)));
  if (f < 2.77) return LESSON_END + Math.round((MISTAKE_PLY - LESSON_END) * Math.min(1, Math.max(0, (f - 1.32) / 0.34)));
  return PUZZLE_PLY;
}

/* ── "Siz oynayın" bölümü ───────────────────────────────── */
type Puzzle = {
  ply: number;
  trial: StoryPiece[] | null;
  selected: Square | null;
  busy: boolean;
  message: string;
  tone: 'idle' | 'good' | 'bad';
};
const PUZZLE_START: Puzzle = {
  ply: PUZZLE_PLY,
  trial: null,
  selected: null,
  busy: false,
  message: 'Beyaz oynar. Taşa dokunup gideceği kareyi seçin ya da aşağıdaki hamlelerden birini deneyin.',
  tone: 'idle',
};
const SOLUTION: Record<number, string> = { [PUZZLE_PLY]: 'Qb8+', [PUZZLE_PLY + 2]: 'Rd8#' };
const CHOICES: Record<number, string[]> = {
  [PUZZLE_PLY]: ['Qxe6+', 'Qb7', 'Qb8+'],
  [PUZZLE_PLY + 2]: ['Bd8', 'Rd8#', 'Kb1'],
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function engineComment(fen: string): Promise<string> {
  try {
    const engine = await import('../../../services/stockfishService');
    if (await engine.initStockfish()) {
      const score = await engine.getEvalFromStockfish(fen, 700);
      if (score >= 90) return 'Stockfish: bu da mata gidiyor ama daha uzun yoldan. En kısası iki hamle.';
      const text = `${score >= 0 ? '+' : '−'}${Math.abs(score).toFixed(1).replace('.', ',')}`;
      return score > 0.5
        ? `Stockfish: ${text}. Üstünlük sürüyor ama mat kaçtı.`
        : `Stockfish: ${text}. Kazanan konum elden gitti.`;
    }
  } catch {
    /* motor yüklenemedi: aşağıdaki genel yanıt */
  }
  return 'Bu hamle matı getirmiyor.';
}

function usePuzzle() {
  const [state, setState] = useState(PUZZLE_START);
  const run = useRef(0);
  useEffect(() => () => void (run.current += 1), []);

  const play = useCallback(
    async (from: Square, to: Square) => {
      if (state.busy || state.ply >= MATE_PLY) return;
      const game = new Chess(FENS[state.ply]);
      let move;
      try {
        move = game.move({ from, to, promotion: 'q' });
      } catch {
        return;
      }
      const id = ++run.current;
      const alive = () => run.current === id;
      if (move.san === SOLUTION[state.ply]) {
        if (state.ply === PUZZLE_PLY) {
          setState((s) => ({ ...s, ply: s.ply + 1, selected: null, busy: true, tone: 'good', message: 'Vezir fedası! Siyah almak zorunda.' }));
          await wait(1100);
          if (alive()) setState((s) => ({ ...s, ply: s.ply + 1, busy: false, message: 'At veziri aldı, d hattı açıldı. Matı yapın.' }));
        } else {
          setState((s) => ({
            ...s,
            ply: MATE_PLY,
            selected: null,
            tone: 'good',
            message: 'Şah mat! Paul Morphy bu finali 1858’de Paris Operası’nda oynadı.',
          }));
        }
        return;
      }
      const trial = PLIES[state.ply]
        .filter((p) => p.square !== to)
        .map((p) => (p.square === from ? { ...p, square: to } : p));
      setState((s) => ({ ...s, trial, selected: null, busy: true, tone: 'bad', message: `${trSan(move.san)} oynadınız. Stockfish hesaplıyor…` }));
      const [comment] = await Promise.all([engineComment(game.fen()), wait(1200)]);
      if (!alive()) return;
      setState((s) => ({ ...s, message: comment }));
      await wait(1600);
      if (alive()) setState((s) => ({ ...s, trial: null, busy: false }));
    },
    [state.busy, state.ply],
  );

  const legal = useMemo(() => new Chess(FENS[Math.min(state.ply, MATE_PLY)]), [state.ply]);
  const targets = useMemo(
    () => (state.selected ? legal.moves({ square: state.selected, verbose: true }).map((m) => m.to) : []),
    [legal, state.selected],
  );
  const onSquare = (sq: Square) => {
    if (state.busy || state.ply >= MATE_PLY) return;
    if (state.selected && targets.includes(sq)) return void play(state.selected, sq);
    setState((s) => ({ ...s, selected: legal.get(sq)?.color === 'w' && sq !== s.selected ? sq : null }));
  };
  const playSan = (san: string) => {
    const m = legal.moves({ verbose: true }).find((x) => x.san === san);
    if (m) void play(m.from, m.to);
  };
  const reset = () => {
    run.current += 1;
    setState(PUZZLE_START);
  };
  const hint = () =>
    setState((s) => ({
      ...s,
      tone: 'idle',
      message: s.ply === PUZZLE_PLY ? 'En değerli taşınızı vermekten çekinmeyin: siyah atı d7’den uzaklaştırın.' : 'Kaleniz açık d hattında bekliyor.',
    }));
  return { state, targets, onSquare, playSan, reset, hint, solved: state.ply >= MATE_PLY };
}

/* ── Düz tahta (fotoğraf görseli ve 3D olmayan görünüm) ──── */
const FlatBoard: React.FC<{ fen: string; id: string; print?: boolean }> = ({ fen, id, print }) => (
  <Chessboard
    options={{
      id,
      position: fen,
      allowDragging: false,
      showNotation: !!print,
      animationDurationInMs: print ? 0 : 250,
      lightSquareStyle: { backgroundColor: print ? '#fff' : '#e6dcc0' },
      darkSquareStyle: { backgroundColor: print ? '#c9c9c9' : '#1d6b4d' },
    }}
  />
);

type Props = {
  title: string;
  subtitle: string;
  onDemo: () => void;
};

const HomeStory: React.FC<Props> = ({ title, subtitle, onDemo }) => {
  const [can3D, setCan3D] = useState(canRun3D);
  // Yan tutulan telefonda sahne ile metin sığmaz; genişlik sınırı, klavye açılınca geçişi önler.
  const shortScreen = useMediaQuery('(min-width: 560px) and (max-height: 520px)');
  const is3D = can3D && !shortScreen;
  const [ready, setReady] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [ply, setPly] = useState(0);
  const [showMistake, setShowMistake] = useState(false);
  const [role, setRole] = useState(0);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const puzzle = usePuzzle();

  useEffect(() => {
    if (!is3D) return;
    const onScroll = () => {
      const el = root.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      const f = span > 0 ? (Math.min(1, Math.max(0, -r.top / span)) * (CHAPTERS.length - 1)) : 0;
      progress.current = f;
      setChapter(Math.round(f));
      setPly(plyFor(f));
      setShowMistake(f > 1.7 && f < 2.44);
      setVisible(r.bottom > 0 && r.top < window.innerHeight);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [is3D]);

  const goTo = (i: number) => {
    const el = root.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((el.offsetHeight - window.innerHeight) * i) / (CHAPTERS.length - 1), behavior: 'smooth' });
  };

  const inPuzzle = chapter >= 4;
  const canPlay = chapter === 4;
  const pieces = inPuzzle ? puzzle.state.trial ?? PLIES[puzzle.state.ply] : PLIES[ply];
  const arcs: Arc[] = chapter === 1 && ply === LESSON_END ? LESSON_ARCS : [];
  const onReady = useCallback(() => setReady(true), []);

  const panels: React.ReactNode[] = [
    <>
      <h1>{title}</h1>
      <p className="hx-lead">{subtitle}</p>
      <div className="hx-actions">
        <button type="button" onClick={onDemo} className="ms-btn ms-btn-primary ms-btn-lg">
          Demo talep et
        </button>
        <a href={publicLoginHref()} className="ms-btn ms-btn-ghost ms-btn-lg">
          Panele giriş
        </a>
      </div>
      {is3D ? (
        <button type="button" className="hx-scroll" onClick={() => goTo(1)}>
          <ArrowDown className="w-4 h-4" aria-hidden /> Kaydırın, taşlar yerini alsın
        </button>
      ) : null}
    </>,
    <>
      <h2>Ders, aynı tahtanın başında geçer.</h2>
      <p className="hx-lead">
        Antrenör canlı dersi açar, öğrenci görüntülü katılır. Tahtadaki her hamleyi ve çizilen her oku sınıfın tamamı aynı anda görür.
      </p>
      <ul className="hx-list">
        <li>Görüntü, ses ve sınıf sohbeti</li>
        <li>El kaldırma ve öğrenciye hamle izni</li>
        <li>Hamle hamle ilerleyen çalışma bölümleri</li>
      </ul>
    </>,
    <>
      <h2>Yapay zekâ hatayı bulur, raporunu yazar.</h2>
      <p className="hx-lead">
        Bu konumda siyahın {BRANCHES.length} hamlesi, beyazın {REPLY_COUNT.toLocaleString('tr-TR')} yanıtı var. Stockfish dalları tartar, hatayı işaretler; yapay zekâ ödev
        sonuçlarından öğrencinin güçlü ve zayıf yanlarını antrenöre raporlar.
      </p>
      <div className="hx-eval">
        <div className="hx-eval-head">
          <strong>9…b5</strong>
          <span className="hx-badge">Hata</span>
        </div>
        <div className="hx-eval-bar" role="img" aria-label="Değerlendirme beyaz lehine 1,83’ten 3,13’e çıktı">
          <i style={{ width: showMistake || !is3D ? '81%' : '69%' }} />
        </div>
        <p>
          Beyazın üstünlüğü <b>+1,83</b>’ten <b>+3,13</b>’e çıktı. Daha iyisi <b>9…Şd8</b> idi; şimdi beyaz <b>10.Axb5</b> ile saldırıyı açıyor.
        </p>
      </div>
    </>,
    <>
      <h2>Diyagramın fotoğrafını çekin, tahta kurulsun.</h2>
      <p className="hx-lead">
        Yapay zekâ kitaptaki konumu okur ve oynanabilir bulmacaya çevirir. Ödev olarak gönderin ya da çalışma kağıdı olarak yazdırın.
      </p>
      <figure className="hx-photo">
        <FlatBoard fen={FENS[PUZZLE_PLY]} id="hx-photo" print />
        <figcaption>Diyagram 16. Beyaz oynar.</figcaption>
      </figure>
    </>,
    <>
      <h2>Sıra sizde: iki hamlede mat.</h2>
      <p className={`hx-says is-${puzzle.state.tone}`} role="status">
        {!is3D && puzzle.state === PUZZLE_START ? 'Beyaz oynar. Aşağıdaki hamlelerden birini deneyin.' : puzzle.state.message}
      </p>
      {puzzle.solved ? (
        <div className="hx-actions">
          <button type="button" onClick={onDemo} className="ms-btn ms-btn-primary ms-btn-lg">
            Demo talep et
          </button>
          <button type="button" onClick={puzzle.reset} className="ms-btn ms-btn-ghost ms-btn-lg">
            <RotateCcw className="w-4 h-4" aria-hidden /> Yeniden oyna
          </button>
        </div>
      ) : (
        <div className="hx-moves">
          {(CHOICES[puzzle.state.ply] ?? CHOICES[PUZZLE_PLY]).map((san) => (
            <button key={san} type="button" disabled={puzzle.state.busy} onClick={() => puzzle.playSan(san)}>
              {trSan(san)}
            </button>
          ))}
          <button type="button" className="is-hint" disabled={puzzle.state.busy} onClick={puzzle.hint}>
            <Lightbulb className="w-4 h-4" aria-hidden /> İpucu
          </button>
        </div>
      )}
      <p className="hx-small">Öğrenciler bulmacaları kendi seviyelerinde böyle çözer; sonuçları antrenör kendi panelinden izler.</p>
    </>,
    <>
      <h2>Herkes aynı tahtaya bağlı.</h2>
      <p className="hx-lead">Beş panel, tek sistem. Antrenörün girdiği bilgi öğrencinin, velinin ve kulübün ekranına kendiliğinden ulaşır.</p>
      <RoleTabs index={role} onIndex={setRole} />
      <div className="hx-role" role="tabpanel" id="rol-panel" aria-labelledby={`rol-${ROLES[role].id}`}>
        <h3>{ROLES[role].title}</h3>
        <p>{ROLES[role].body}</p>
      </div>
    </>,
  ];

  if (!is3D) {
    const fens = [FENS[0], FENS[LESSON_END], FENS[MISTAKE_PLY], FENS[PUZZLE_PLY], FENS[puzzle.state.ply]];
    return (
      <section className="hx-flat">
        {panels.map((panel, i) => (
          <div key={CHAPTERS[i]} className="ms-container hx-flat-row">
            <div className="hx-panel">{panel}</div>
            {i === 5 ? (
              <div className="hs-shot">
                <img src={ROLES[role].image} alt={ROLES[role].alt} width={1360} height={850} loading="lazy" />
              </div>
            ) : fens[i] ? (
              <div className="hx-flat-board" aria-hidden>
                <FlatBoard fen={fens[i]} id={`hx-flat-${i}`} />
              </div>
            ) : null}
          </div>
        ))}
      </section>
    );
  }

  return (
    <section ref={root} className="hx-story" style={{ height: `${100 + (CHAPTERS.length - 1) * 120}svh` }}>
      <div className="hx-stage">
        <div className={`hx-canvas ${ready ? 'is-ready' : ''}`} aria-hidden>
          <SceneBoundary onFail={() => setCan3D(false)}>
            <Suspense fallback={null}>
              <HomeScene
                progress={progress}
                chapter={chapter}
                pieces={pieces}
                arcs={arcs}
                danger={showMistake ? ['b5'] : []}
                selected={canPlay ? puzzle.state.selected : null}
                targets={canPlay ? puzzle.targets : []}
                onSquare={canPlay && !puzzle.solved ? puzzle.onSquare : undefined}
                screens={SCREENS}
                activeScreen={role}
                onScreen={setRole}
                active={visible}
                onReady={onReady}
              />
            </Suspense>
          </SceneBoundary>
        </div>
        <div className="ms-container hx-panels">
          {panels.map((panel, i) => (
            <div key={CHAPTERS[i]} className={`hx-panel ${chapter === i ? 'is-active' : ''}`} inert={chapter !== i}>
              {panel}
            </div>
          ))}
        </div>
        <nav className="ms-container hx-rail" aria-label="Sayfanın bölümleri">
          {CHAPTERS.map((c, i) => (
            <button key={c} type="button" onClick={() => goTo(i)} aria-current={chapter === i ? 'step' : undefined}>
              <span className="hx-rail-dot">{i < chapter ? <Check className="w-3 h-3" aria-hidden /> : null}</span>
              <span className="hx-rail-label">{c}</span>
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
};

export default HomeStory;
