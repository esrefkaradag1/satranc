/**
 * Veli/öğrenci şifre kuralları — sunucu (giriş, mobil) ve tarayıcı (giriş ekranı, veli paneli) ortak.
 *
 * Telefonun son 4 hanesi kalıcı şifre DEĞİLDİR: numarayı bilen herkes girebilirdi. Yalnızca şifresi
 * hiç belirlenmemiş hesapta ilk girişi başlatır; panel ancak yeni şifre belirlenince açılır.
 */
export const MIN_MEMBER_PASSWORD_LENGTH = 6;

/** @param {unknown} v */
function digitsOf(v) {
  return String(v ?? '').replace(/\D/g, '');
}

/**
 * @param {unknown} secret
 * @param {Array<string|undefined|null>} phones
 */
export function isPhoneLast4(secret, phones) {
  const digits = digitsOf(secret);
  if (digits.length < 4) return false;
  return phones.some((tel) => {
    const d = digitsOf(tel);
    return d.length >= 4 && d.slice(-4) === digits.slice(-4);
  });
}

/** Kayıtlı şifre kişisel mi? Boşsa ya da yalnızca telefonun son 4 hanesiyse hayır.
 * @param {unknown} stored
 * @param {Array<string|undefined|null>} phones
 */
export function hasPersonalPassword(stored, phones) {
  const s = String(stored ?? '').trim();
  if (!s) return false;
  return !(/^\d{4}$/.test(s) && isPhoneLast4(s, phones));
}

/** Yeni şifre uygun değilse Türkçe açıklama, uygunsa null.
 * @param {unknown} password
 * @param {Array<string|undefined|null>} phones
 * @returns {string | null}
 */
export function memberPasswordProblem(password, phones = []) {
  const p = String(password ?? '').trim();
  if (p.length < MIN_MEMBER_PASSWORD_LENGTH) return `Şifre en az ${MIN_MEMBER_PASSWORD_LENGTH} karakter olmalı.`;
  if (p.length > 64) return 'Şifre en fazla 64 karakter olabilir.';
  if (/^(.)\1+$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p)) {
    return 'Bu şifre çok kolay tahmin edilir. Farklı bir şifre seçin.';
  }
  if (/^\+?[\d\s()-]+$/.test(p)) {
    const d = digitsOf(p);
    if (phones.some((tel) => { const t = digitsOf(tel); return t.length >= 7 && (t.includes(d) || d.includes(t.slice(-10))); })) {
      return 'Telefon numaranızı şifre olarak kullanamazsınız.';
    }
  }
  return null;
}
