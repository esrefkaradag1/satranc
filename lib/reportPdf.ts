/**
 * Bağımlılıksız PDF üretici: A4 sayfalar canvas'a çizilir, JPEG olarak PDF'e gömülür.
 * Türkçe harfler tarayıcının yazı tipiyle çizildiği için ayrıca font gömmek gerekmez.
 */
export type ReportBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'stats'; items: { label: string; value: string }[] }
  | {
      type: 'table';
      head: string[];
      rows: string[][];
      /** Sütun genişlik oranları; verilmezse eşit */
      widths?: number[];
      /** Sağa yaslanacak sütun sıraları */
      right?: number[];
    };

export type ReportDoc = { title: string; subtitle?: string; blocks: ReportBlock[] };

const W = 1240;
const H = 1754;
const M = 90;
const FONT = 'Inter, "Segoe UI", Roboto, Arial, sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const rawWord of para.split(/\s+/)) {
      let word = rawWord;
      // Satıra sığmayan tek kelime (uzun bağlantı vb.) harf harf bölünür
      while (ctx.measureText(word).width > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n -= 1;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > width && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function renderPages(doc: ReportDoc): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  const font = (size: number, weight = 400) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const newPage = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('PDF oluşturulamadı');
    ctx = c;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    pages.push(canvas);
    y = M;
  };
  const room = (h: number) => {
    if (y + h <= H - M - 30) return false;
    newPage();
    return true;
  };
  const lines = (text: string, size: number, weight: number, color: string, gap = 1.45) => {
    font(size, weight);
    for (const line of wrap(ctx, text, W - 2 * M)) {
      room(size * gap);
      font(size, weight);
      ctx.fillStyle = color;
      ctx.fillText(line, M, y);
      y += size * gap;
    }
  };

  newPage();
  lines(doc.title, 42, 800, '#0f172a', 1.25);
  if (doc.subtitle) lines(doc.subtitle, 22, 400, '#475569');
  y += 14;
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(M, y, W - 2 * M, 4);
  y += 30;

  for (const block of doc.blocks) {
    if (block.type === 'heading') {
      room(130);
      y += 16;
      lines(block.text, 28, 700, '#1e1b4b');
      y += 6;
    } else if (block.type === 'text') {
      lines(block.text, 22, 400, '#1e293b', 1.5);
      y += 10;
    } else if (block.type === 'stats') {
      const perRow = 4;
      const gap = 16;
      const w = (W - 2 * M - gap * (perRow - 1)) / perRow;
      for (let i = 0; i < block.items.length; i += perRow) {
        room(116);
        block.items.slice(i, i + perRow).forEach((item, k) => {
          const x = M + k * (w + gap);
          ctx.fillStyle = '#eef2ff';
          ctx.fillRect(x, y, w, 100);
          let size = 32;
          font(size, 800);
          while (ctx.measureText(item.value).width > w - 32 && size > 16) { size -= 1; font(size, 800); }
          ctx.fillStyle = '#1e1b4b';
          ctx.fillText(item.value, x + 16, y + 16);
          font(18, 500);
          ctx.fillStyle = '#475569';
          ctx.fillText(wrap(ctx, item.label, w - 32)[0], x + 16, y + 64);
        });
        y += 116;
      }
      y += 6;
    } else {
      const ratios = block.widths ?? block.head.map(() => 1);
      const total = ratios.reduce((a, b) => a + b, 0);
      const widths = ratios.map((r) => (r / total) * (W - 2 * M));
      const size = 19;
      const row = (cells: string[], head: boolean, odd: boolean) => {
        font(size, head ? 700 : 400);
        const wrapped = cells.map((cell, i) => wrap(ctx, cell, widths[i] - 20));
        const h = Math.max(...wrapped.map((l) => l.length)) * size * 1.35 + 18;
        if (!head && room(h)) row(block.head, true, false);
        if (head || odd) {
          ctx.fillStyle = head ? '#312e81' : '#f1f5f9';
          ctx.fillRect(M, y, W - 2 * M, h);
        }
        font(size, head ? 700 : 400);
        ctx.fillStyle = head ? '#ffffff' : '#1e293b';
        let x = M;
        wrapped.forEach((cellLines, i) => {
          const right = block.right?.includes(i);
          ctx.textAlign = right ? 'right' : 'left';
          cellLines.forEach((line, k) => ctx.fillText(line, right ? x + widths[i] - 10 : x + 10, y + 10 + k * size * 1.35));
          x += widths[i];
        });
        ctx.textAlign = 'left';
        y += h;
      };
      room(110);
      row(block.head, true, false);
      block.rows.forEach((cells, i) => row(cells, false, i % 2 === 1));
      y += 16;
    }
  }

  pages.forEach((canvas, i) => {
    const c = canvas.getContext('2d')!;
    c.font = `400 17px ${FONT}`;
    c.fillStyle = '#64748b';
    c.textAlign = 'left';
    c.fillText(`Oluşturma: ${new Date().toLocaleDateString('tr-TR')}`, M, H - M + 10);
    c.textAlign = 'right';
    c.fillText(`${i + 1} / ${pages.length}`, W - M, H - M + 10);
  });
  return pages;
}

const canvasJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
      else reject(new Error('PDF oluşturulamadı'));
    }, 'image/jpeg', 0.85);
  });

export async function buildReportPdf(doc: ReportDoc): Promise<Blob> {
  const images = await Promise.all(renderPages(doc).map(canvasJpeg));
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const obj = (id: number, body: () => void) => {
    offsets[id] = size;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  push('%PDF-1.4\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  images.forEach((img, i) => {
    const id = 3 + i * 3;
    const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`));
    obj(id + 1, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`);
      push(img);
      push('\nendstream');
    });
    obj(id + 2, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const xref = size;
  const count = 3 + images.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id += 1) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('PDF okunamadı'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Excel'in Türkçe ayarla doğrudan açtığı CSV. Formül gibi başlayan metinler etkisizleştirilir. */
export function downloadCsv(head: string[], rows: string[][], name: string): void {
  const cell = (v: string) => `"${(/^[=+@\t\r]|^-(?![\d.,]+$)/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const text = [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
  downloadBlob(new Blob([`\ufeff${text}`], { type: 'text/csv;charset=utf-8' }), name);
}
