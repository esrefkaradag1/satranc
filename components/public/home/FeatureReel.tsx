import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, FileText, Hand, Mic, Play, Video, X } from 'lucide-react';
import { Chessboard } from 'react-chessboard';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { FENS, LESSON_END, MISTAKE_PLY, PUZZLE_PLY } from './storyGame';

/* Sağdaki ekranlar: panelin gerçek işleri, kurgu adlarla. */

const Board: React.FC<{ ply: number; id: string; print?: boolean }> = ({ ply, id, print }) => (
  <Chessboard
    options={{
      id,
      position: FENS[ply],
      allowDragging: false,
      showNotation: false,
      animationDurationInMs: 0,
      lightSquareStyle: { backgroundColor: print ? '#fff' : '#ebe3cd' },
      darkSquareStyle: { backgroundColor: print ? '#c4cdc6' : '#1d6b4d' },
    }}
  />
);

const Lesson = () => (
  <div className="fr-lesson">
    <div className="fr-board"><Board ply={LESSON_END} id="fr-ders" /></div>
    <ul>
      {['Selin Hoca', 'Deniz', 'Ada', 'Kerem'].map((n, i) => (
        <li key={n} className={i === 2 ? 'is-hand' : ''}>
          <b>{n[0]}</b>
          <span>{n}</span>
          {i === 2 ? <Hand aria-hidden /> : i === 0 ? <Video aria-hidden /> : <Mic aria-hidden />}
        </li>
      ))}
    </ul>
    <p className="fr-foot"><strong>Ada el kaldırdı</strong><em>Hamle izni ver</em></p>
  </div>
);

const Homework = () => (
  <>
    <header><strong>Çatal ve açmaz</strong><span>Cumaya kadar</span></header>
    <div className="fr-cells">
      {Array.from({ length: 15 }, (_, i) => (
        <i key={i} className={i > 12 ? '' : i === 4 || i === 9 ? 'is-no' : 'is-yes'}>
          {i > 12 ? i + 1 : i === 4 || i === 9 ? <X aria-hidden /> : <Check aria-hidden />}
        </i>
      ))}
    </div>
    <p className="fr-big">11<small>/15 doğru</small></p>
    <ul className="fr-files">
      <li><FileText aria-hidden />catal-sorulari.pdf</li>
      <li><Play aria-hidden />ders-tekrari.mp4</li>
    </ul>
  </>
);

const Sheet = () => (
  <div className="fr-sheet">
    <header><strong>Haftalık çalışma</strong><span>Ad: ....................</span></header>
    <div>
      {[PUZZLE_PLY, MISTAKE_PLY, LESSON_END, 24].map((p, i) => (
        <figure key={p}>
          <div><Board ply={p} id={`fr-kagit-${i}`} print /></div>
          <figcaption>{i + 1}. {p % 2 ? 'Siyah' : 'Beyaz'} oynar</figcaption>
        </figure>
      ))}
    </div>
  </div>
);

const Cup = () => (
  <>
    <header><strong>Kış Kupası</strong><span>5. tur, İsviçre</span></header>
    <ol className="fr-table">
      {[['Ada Yalın', '4,5'], ['Kerem Uz', '4'], ['Deniz Aral', '3,5'], ['Mira Soylu', '3'], ['Efe Tan', '2,5']].map(([n, p], i) => (
        <li key={n}><b>{i + 1}</b><span>{n}</span><strong>{p}</strong></li>
      ))}
    </ol>
  </>
);

const Games = () => (
  <>
    <header><strong>Deniz, bu hafta</strong><span>32 maç</span></header>
    <ul className="fr-bars">
      {[['Lichess', 9, 2, 5], ['Chess.com', 6, 1, 3], ['ChessDuello', 4, 0, 2]].map(([n, w, d, l]) => (
        <li key={n}>
          <strong>{n}</strong>
          <span><i style={{ flexGrow: Number(w) }}>{w}</i>{d ? <i style={{ flexGrow: Number(d) }}>{d}</i> : null}<i style={{ flexGrow: Number(l) }}>{l}</i></span>
        </li>
      ))}
    </ul>
    <p className="fr-key"><span>Kazandı</span><span>Berabere</span><span>Kaybetti</span></p>
  </>
);

const Roll = () => (
  <>
    <header><strong>Salı grubu</strong><span>18.00</span></header>
    <ul className="fr-roll">
      {[['Ada Yalın', 'Geldi'], ['Deniz Aral', 'Geldi'], ['Efe Tan', 'Gelmedi'], ['Kerem Uz', 'Geldi'], ['Mira Soylu', 'İzinli']].map(([n, s]) => (
        <li key={n}><span>{n}</span><em data-s={s}>{s}</em></li>
      ))}
    </ul>
  </>
);

const Dues = () => (
  <>
    <header><strong>Aidat takvimi</strong><span>Mira Soylu</span></header>
    <ol className="fr-months">
      {['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'].map((m, i) => (
        <li key={m} className={i < 8 ? 'is-paid' : i === 8 ? 'is-due' : ''}>
          <span>{m}</span>{i < 8 ? <Check aria-hidden /> : i === 8 ? <small>Bekliyor</small> : null}
        </li>
      ))}
    </ol>
  </>
);

const Chat = () => (
  <>
    <header><strong>SatrancEdu</strong><span>WhatsApp</span></header>
    <div className="fr-chat">
      <p>Ada bugünkü derse katıldı.<small>18.04</small></p>
      <p>Yeni ödev: Çatal ve açmaz, 15 soru. Son gün cuma.<small>19.10</small></p>
      <p>Kış Kupası cumartesi 11.00’de başlıyor.<small>20.02</small></p>
    </div>
  </>
);

const Form = () => (
  <>
    <header><strong>Kayıt başvurusu</strong><span>Yeni</span></header>
    <dl className="fr-form">
      <div><dt>Öğrenci</dt><dd>Mira Soylu</dd></div>
      <div><dt>Veli</dt><dd>Elif Soylu</dd></div>
      <div><dt>Grup</dt><dd>Başlangıç, hafta sonu</dd></div>
    </dl>
    <p className="fr-ok"><Check aria-hidden />Veli onayı dijital olarak alındı</p>
  </>
);

const Rights = () => (
  <>
    <header><strong>Selin Hoca</strong><span>Antrenör</span></header>
    <ul className="fr-rights">
      {[['Canlı ders', 1], ['Yoklama', 1], ['Ödevler', 1], ['Kasa', 0], ['Raporlar', 1]].map(([n, on]) => (
        <li key={n}><span>{n}</span><i className={on ? 'is-on' : ''} /></li>
      ))}
    </ul>
  </>
);

type Feature = { name: string; text: string; view: React.FC };
const GROUPS: { title: string; items: Feature[] }[] = [
  {
    title: 'Eğitim',
    items: [
      { name: 'Canlı ders', text: 'Görüntülü sınıf, ortak tahta ve öğrenciye hamle izni.', view: Lesson },
      { name: 'Ödev', text: 'PDF ve video ekleyin, bulmacaların sonucu kendiliğinden gelsin.', view: Homework },
      { name: 'Çalışma kağıdı', text: 'Diyagramlı soru kağıdı, cevap anahtarı ve QR kod.', view: Sheet },
      { name: 'Turnuva', text: 'Arena ve İsviçre sistemi, canlı sıralama.', view: Cup },
      { name: 'Oyun takibi', text: 'Lichess, Chess.com ve ChessDuello sonuçları tek listede.', view: Games },
    ],
  },
  {
    title: 'Yönetim',
    items: [
      { name: 'Yoklama', text: 'Grup ya da ders bazlı, veliye anında bilgi.', view: Roll },
      { name: 'Aidat', text: 'Ödeme, paket ve özel ders takibi; kasa aynı yerde.', view: Dues },
      { name: 'WhatsApp', text: 'Hazır şablonlar ve otomatik bildirim.', view: Chat },
      { name: 'Başvuru', text: 'Online form ve dijital veli onayı.', view: Form },
      { name: 'Yetkiler', text: 'Her hesap yalnızca kendisine açılan menüyü görür.', view: Rights },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.items);

const Card: React.FC<{ view: React.FC }> = ({ view: View }) => (
  <div className="fr-card" aria-hidden><View /></div>
);

/** Özellikler: geniş ekranda adlar akar, yandaki ekran eşlik eder; dar ekranda her ad kendi ekranıyla gelir. */
export const FeatureReel: React.FC<{ onAll: () => void }> = ({ onAll }) => {
  const wide = useMediaQuery('(min-width: 960px) and (min-height: 560px)');
  const [active, setActive] = useState(0);
  const rows = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    if (!wide) return;
    const pick = () => {
      const mid = window.innerHeight / 2;
      const gap = (el: HTMLLIElement | null) => {
        const r = el?.getBoundingClientRect();
        return r ? Math.abs(r.top + r.height / 2 - mid) : Infinity;
      };
      const gaps = rows.current.map(gap);
      setActive(gaps.indexOf(Math.min(...gaps)));
    };
    pick();
    window.addEventListener('scroll', pick, { passive: true });
    window.addEventListener('resize', pick);
    return () => {
      window.removeEventListener('scroll', pick);
      window.removeEventListener('resize', pick);
    };
  }, [wide]);

  let n = -1;
  return (
    <section className={`fr ${wide ? 'is-wide' : ''}`}>
      <div className="ms-container">
        <div className="fr-head">
          <h2>Dersten kasaya, akademinin bütün taşları.</h2>
          <button type="button" onClick={onAll} className="ms-text-link">
            Tüm özellikleri gör <ArrowRight className="w-4 h-4" aria-hidden />
          </button>
        </div>
        <div className="fr-body">
          <div className="fr-list">
            {GROUPS.map((g) => (
              <div key={g.title}>
                <h3>{g.title}</h3>
                <ul>
                  {g.items.map((f) => {
                    const i = ++n;
                    return (
                      <li key={f.name} ref={(el) => { rows.current[i] = el; }} className={`fr-row ${i === active ? 'is-active' : ''}`}>
                        <h4>{f.name}</h4>
                        <p>{f.text}</p>
                        {wide ? null : <div className="fr-stage"><Card view={f.view} /></div>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          {wide ? (
            <div className="fr-side">
              <div className="fr-stage"><Card key={active} view={ALL[active].view} /></div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
};
