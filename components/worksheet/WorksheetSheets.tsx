import React from 'react';
import { defaultPieces } from 'react-chessboard';
import { QRCodeSVG } from 'qrcode.react';
import { safeHttpUrl } from '../../lib/homeworkFiles';
import { LAYOUTS, PAPERS, fenTurn, parseBoard, type Worksheet, type WorksheetQuestion } from '../../lib/worksheet';

const LIGHT = '#f0d9b5';
const DARK = '#b58863';

/** Baskıda net kalması için tamamen SVG tahta. */
export const DiagramBoard: React.FC<{ fen: string; flipped?: boolean }> = React.memo(({ fen, flipped = false }) => {
  const board = parseBoard(fen) ?? {};
  const files = flipped ? 'hgfedcba' : 'abcdefgh';
  const ranks = flipped ? '12345678' : '87654321';
  return (
    <svg viewBox="-5 -0.5 86 86" width="100%" height="100%" role="img" aria-label="Satranç konumu">
      {[...ranks].map((rank, y) => [...files].map((file, x) => {
        const piece = board[`${file}${rank}`];
        return (
          <g key={file + rank}>
            <rect
              x={x * 10} y={y * 10} width={10} height={10}
              fill={('abcdefgh'.indexOf(file) + Number(rank)) % 2 === 0 ? LIGHT : DARK}
            />
            {piece ? (
              <svg x={x * 10} y={y * 10} width={10} height={10}>
                {defaultPieces[`${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toUpperCase()}`]?.()}
              </svg>
            ) : null}
          </g>
        );
      }))}
      <rect x={0} y={0} width={80} height={80} fill="none" stroke="#1e293b" strokeWidth={0.5} />
      <g fontSize={3.2} fontWeight={700} fill="#334155" textAnchor="middle" fontFamily="Arial, sans-serif">
        {[...ranks].map((rank, y) => <text key={rank} x={-2.4} y={y * 10 + 6.2}>{rank}</text>)}
        {[...files].map((file, x) => <text key={file} x={x * 10 + 5} y={84}>{file}</text>)}
      </g>
    </svg>
  );
});

const Sheet: React.FC<{ sheet: Worksheet; footer: string; heading: string; answerKey?: boolean; children: React.ReactNode }> = ({ sheet, footer, heading, answerKey, children }) => {
  const paper = PAPERS[sheet.paper];
  const small = sheet.paper === 'a5';
  const qrUrl = qrLink(sheet);
  return (
    <section
      className="worksheet-sheet"
      style={{
        width: `${paper.width}mm`, height: `${paper.height}mm`, padding: `${paper.margin}mm`, boxSizing: 'border-box',
        background: '#fff', color: '#0f172a', display: 'flex', flexDirection: 'column', overflow: 'hidden',
        fontFamily: 'Arial, Helvetica, sans-serif',
      }}
    >
      <header style={{ height: '10mm', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4mm', borderBottom: '0.5mm solid #0f172a', flexShrink: 0 }}>
        <strong style={{ fontSize: small ? '3.6mm' : '5mm', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{heading}</strong>
        {answerKey ? null : (
          <span style={{ fontSize: small ? '2.4mm' : '3.1mm', whiteSpace: 'nowrap', flexShrink: 0 }}>
            Ad Soyad: {'_'.repeat(small ? 16 : 24)}&nbsp;&nbsp;Tarih: ___/___/20___
          </span>
        )}
      </header>
      <div style={{ flex: 1, minHeight: 0, padding: '3mm 0' }}>{children}</div>
      <footer style={{ height: `${footerHeight(sheet)}mm`, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexShrink: 0, fontSize: '2.6mm', color: '#475569' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '2.5mm' }}>
          {qrUrl ? (
            <>
              <QRCodeSVG value={qrUrl} level="M" marginSize={1} style={{ width: '18mm', height: '18mm' }} title="Video bağlantısı" />
              <span>{sheet.qrLabel.trim() ? <strong style={{ display: 'block', color: '#0f172a' }}>{sheet.qrLabel.trim()}</strong> : null}Kodu telefonla okutun</span>
            </>
          ) : null}
        </span>
        <span>{footer}</span>
      </footer>
    </section>
  );
};

const qrLink = (sheet: Worksheet) => (sheet.qrOn ? safeHttpUrl(sheet.qrUrl) : null);
const footerHeight = (sheet: Worksheet) => (qrLink(sheet) ? 19 : 4);

/** Kağıdın tüm sayfaları. Düğmeler yalnızca ekrandaki önizlemede (controls) bulunur. */
export const WorksheetSheets: React.FC<{
  sheet: Worksheet;
  controls?: {
    actions: (question: WorksheetQuestion, index: number) => React.ReactNode;
    onTurn: (question: WorksheetQuestion) => void;
    onOpen: (question: WorksheetQuestion) => void;
  };
}> = ({ sheet, controls }) => {
  const { cols, rows } = LAYOUTS[sheet.layout];
  const paper = PAPERS[sheet.paper];
  const perPage = cols * rows;
  const gap = 3;
  const cardW = (paper.width - 2 * paper.margin - gap * (cols - 1)) / cols;
  const cardH = (paper.height - 2 * paper.margin - 10 - 6 - footerHeight(sheet) - gap * (rows - 1)) / rows;
  const boardSize = Math.min(cardW - 3, cardH - 13.5);
  const text = Math.min(3, cardW / 20);

  const pages: WorksheetQuestion[][] = [];
  for (let i = 0; i < Math.max(1, sheet.questions.length); i += perPage) pages.push(sheet.questions.slice(i, i + perPage));

  const answerPages: number[][] = [];
  if (sheet.answers === 'page') {
    const size = sheet.paper === 'a5' ? 20 : 30;
    for (let i = 0; i < sheet.questions.length; i += size) answerPages.push(sheet.questions.slice(i, i + size).map((_, k) => i + k));
  }
  const total = pages.length + answerPages.length;
  const title = sheet.title.trim() || 'Çalışma Kağıdı';

  return (
    <>
      {pages.map((questions, page) => (
        <Sheet key={page} sheet={sheet} heading={title} footer={`Sayfa ${page + 1} / ${total}`}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cardW}mm)`, gridAutoRows: `${cardH}mm`, gap: `${gap}mm` }}>
            {questions.map((q, i) => {
              const index = page * perPage + i;
              const white = fenTurn(q.fen) === 'w';
              const badge = (
                <>
                  <span style={{ width: '2mm', height: '2mm', borderRadius: '50%', border: '0.3mm solid #0f172a', background: white ? '#fff' : '#0f172a', flexShrink: 0 }} />
                  {cols > 2 ? '' : 'Hamle: '}{white ? 'Beyaz' : 'Siyah'}
                </>
              );
              const badgeStyle: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '0.8mm', whiteSpace: 'nowrap', fontWeight: 700, fontSize: '0.85em', border: '0.2mm solid #cbd5e1', borderRadius: '3mm', padding: '0.3mm 1.4mm', color: '#0f172a', background: '#f8fafc' };
              return (
                <div key={q.id} className="group" style={{ position: 'relative', border: '0.25mm solid #cbd5e1', borderRadius: '1.5mm', padding: '1mm 1.5mm', display: 'flex', flexDirection: 'column', alignItems: 'center', overflow: 'hidden', fontSize: `${text}mm`, boxSizing: 'border-box' }}>
                  <div style={{ width: '100%', height: '4.5mm', display: 'flex', alignItems: 'center', gap: '1.5mm', flexShrink: 0 }}>
                    <strong style={{ whiteSpace: 'nowrap' }}>Soru {index + 1}</strong>
                    {controls
                      ? <button type="button" title="Hamle sırasını değiştir" style={badgeStyle} onClick={() => controls.onTurn(q)}>{badge}</button>
                      : <span style={badgeStyle}>{badge}</span>}
                    {controls?.actions(q, index)}
                  </div>
                  <div style={{ width: `${boardSize}mm`, height: `${boardSize}mm`, flexShrink: 0 }}>
                    {controls ? (
                      <button type="button" title="Büyütüp oynamak için tıklayın" aria-label={`Soru ${index + 1} tahtasını büyüt`} onClick={() => controls.onOpen(q)} style={{ display: 'block', width: '100%', height: '100%', cursor: 'zoom-in' }}>
                        <DiagramBoard fen={q.fen} flipped={q.flipped} />
                      </button>
                    ) : <DiagramBoard fen={q.fen} flipped={q.flipped} />}
                  </div>
                  {sheet.answers === 'inline' && q.answer ? (
                    <div style={{ width: '100%', height: '5mm', marginTop: 'auto', marginBottom: '0.6mm', flexShrink: 0, boxSizing: 'border-box', padding: '0 1.4mm', lineHeight: '4.5mm', border: '0.25mm solid #a7f3d0', borderRadius: '1mm', background: '#ecfdf5', color: '#065f46', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Cevap: {q.answer}
                    </div>
                  ) : (
                    <div style={{ width: '100%', height: '6mm', marginTop: 'auto', display: 'flex', alignItems: 'flex-end', gap: '1.2mm', flexShrink: 0, paddingBottom: '0.8mm', boxSizing: 'border-box' }}>
                      <strong>Hamle:</strong>
                      {q.note ? <em style={{ color: '#475569', maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.note}</em> : null}
                      <span style={{ flex: 1, minWidth: 0, borderBottom: '0.25mm solid #475569' }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Sheet>
      ))}
      {answerPages.map((indexes, page) => (
        <Sheet key={`cevap-${page}`} answerKey sheet={sheet} heading={`${title} · Cevap anahtarı`} footer={`Sayfa ${pages.length + page + 1} / ${total}`}>
          <div style={{ columnCount: 2, columnGap: '8mm', fontSize: sheet.paper === 'a5' ? '3mm' : '3.8mm', lineHeight: 1.35 }}>
            {indexes.map((i) => (
              <p key={i} style={{ margin: '0 0 2mm', breakInside: 'avoid', maxHeight: '4.05em', overflow: 'hidden' }}>
                <strong>Soru {i + 1}:</strong> {sheet.questions[i]!.answer || '—'}
              </p>
            ))}
          </div>
        </Sheet>
      ))}
    </>
  );
};
