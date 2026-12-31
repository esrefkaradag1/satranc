/**
 * chess-results.com turnuvasından sporcu listesi ve sporcu kartı (turlar, rakip puanı, sonuç).
 * Herkese açık sayfalar okunur; istemciden yalnızca turnuva ve sporcu numarası alınır, adres burada kurulur.
 */
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
/** Uç nokta herkese açık: chess-results'a dakikada en fazla bu kadar istek gider (önbellek hariç). */
const UPSTREAM_PER_MINUTE = 60;

const cache = new Map();
let windowStart = 0;
let windowCount = 0;

const ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", frac12: '½',
  uuml: 'ü', Uuml: 'Ü', ouml: 'ö', Ouml: 'Ö', ccedil: 'ç', Ccedil: 'Ç',
  acirc: 'â', Acirc: 'Â', icirc: 'î', Icirc: 'Î', ucirc: 'û', Ucirc: 'Û', auml: 'ä', Auml: 'Ä', eacute: 'é', szlig: 'ß',
};

function text(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9]+);/gi, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sayfadaki CRs1/CRs2 tabloları → hücre metinleri. Sonuç hücresindeki iç tablo düz metne indirgenir. */
function readTables(html) {
  const flat = html.replace(/<table>((?:(?!<\/?table)[\s\S])*)<\/table>/gi, (_, inner) => text(inner));
  return [...flat.matchAll(/<table[^>]*class="?CRs[12]"?[^>]*>([\s\S]*?)<\/table>/gi)].map(([, body]) =>
    body.split(/<tr\b[^>]*>/i).slice(1).map((row) =>
      [...row.matchAll(/<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map((c) => text(c[2]))));
}

const toRating = (value) => {
  const n = parseInt(String(value ?? '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) && n > 0 && n < 4000 ? n : 0;
};
const titleOf = (html) => text(/<h2>([\s\S]*?)<\/h2>/i.exec(html)?.[1] ?? '');

export function parsePlayerList(html) {
  for (const table of readTables(html)) {
    const head = table.findIndex((row) => row.includes('İsim') && row.includes('No.') && row.some((c) => /^Rtg/.test(c)));
    if (head < 0) continue;
    const columns = table[head];
    const no = columns.indexOf('No.');
    const name = columns.indexOf('İsim');
    const club = columns.indexOf('Kulüp/Şehir');
    const ratings = columns.flatMap((c, i) => (/^Rtg/.test(c) ? [i] : []));
    return table.slice(head + 1)
      .filter((row) => /^\d+$/.test(row[no] ?? '') && row[name])
      .map((row) => ({
        no: Number(row[no]),
        name: row[name],
        rating: ratings.map((i) => toRating(row[i])).find((r) => r > 0) ?? 0,
        ...(club >= 0 && row[club] ? { club: row[club] } : {}),
      }));
  }
  return [];
}

/** 1 / 0 / 0.5; oynanmadan biten tur (hükmen, bay) veya henüz sonuçlanmamış tur → null */
function toScore(raw) {
  const value = raw.replace(/\s/g, '').replace(',', '.');
  if (value === '1' || value === '0') return Number(value);
  return value === '½' || value === '0.5' || value === '1/2' ? 0.5 : null;
}

export function parsePlayerCard(html) {
  let rounds = null;
  const info = {};
  for (const table of readTables(html)) {
    const head = table.findIndex((row) => row.includes('Tur') && row.includes('Sonuç') && row.includes('İsim'));
    if (head < 0) {
      for (const row of table) if (row.length >= 2) info[row[0]] ??= row[1];
      continue;
    }
    if (rounds) continue;
    const columns = table[head];
    const at = (row, name) => row[columns.indexOf(name)] ?? '';
    const rating = columns.findIndex((c) => /^Rtg/.test(c));
    rounds = table.slice(head + 1)
      .filter((row) => /^\d/.test(at(row, 'Tur')))
      .map((row) => {
        // Rakip numarası yoksa sporcu o turu atlamıştır (bay)
        const paired = Number(at(row, 'Bşl.No.')) > 0;
        return {
          round: at(row, 'Tur'),
          opponent: paired ? at(row, 'İsim') : '',
          rating: toRating(row[rating]),
          score: paired ? toScore(at(row, 'Sonuç')) : null,
          raw: at(row, 'Sonuç'),
        };
      });
  }
  if (!rounds) return null;
  return {
    name: info['İsim'] ?? '',
    national: toRating(info['Ulusal rating']),
    international: toRating(info['Uluslararasi Rating'] ?? info['Uluslararası Rating']),
    rating: toRating(info.Rating),
    rounds,
  };
}

async function fetchPage(tnr, query) {
  const key = `${tnr}?${query}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.html;
  if (Date.now() - windowStart > 60_000) {
    windowStart = Date.now();
    windowCount = 0;
  }
  if (++windowCount > UPSTREAM_PER_MINUTE) return null;
  const res = await fetch(`https://chess-results.com/tnr${tnr}.aspx?lan=8&turdet=YES&${query}`, {
    headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; RatingCalculator/1.0)' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), html });
  return html;
}

const fail = (status, error) => ({ status, body: { error } });

/** GET /api/chess-results?tnr=1552789[&snr=2] */
export async function chessResultsHandler(tnrRaw, snrRaw) {
  const tnr = String(tnrRaw ?? '').trim();
  const snr = String(snrRaw ?? '').trim();
  if (!/^\d{1,9}$/.test(tnr) || !/^\d{0,5}$/.test(snr)) return fail(400, 'Geçersiz turnuva numarası.');
  try {
    const html = await fetchPage(tnr, snr ? `art=9&snr=${snr}` : 'art=0');
    if (html === null) return fail(429, 'Şu anda çok fazla istek var. Bir dakika sonra yeniden deneyin.');
    const tournament = titleOf(html);
    if (snr) {
      const player = parsePlayerCard(html);
      return player ? { status: 200, body: { tournament, player } } : fail(404, 'Bu sporcunun tur bilgileri henüz yayınlanmamış.');
    }
    const players = parsePlayerList(html);
    return players.length > 0
      ? { status: 200, body: { tournament, players } }
      : fail(404, 'Bu bağlantıda bireysel sporcu listesi bulunamadı. Takım turnuvalarında turları elle girebilirsiniz.');
  } catch (e) {
    console.error('[chess-results]', e?.message ?? e);
    return fail(502, 'chess-results.com şu anda yanıt vermiyor. Biraz sonra yeniden deneyin.');
  }
}
