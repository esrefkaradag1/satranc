import { hasPersonalPassword, isPhoneLast4 } from './memberPasswordRules.mjs';

export function allStudentPhones(student) {
  return [
    student.parentPhone,
    student.fatherPhone,
    student.motherPhone,
    ...(student.contactNumbers ?? []),
  ].filter(Boolean);
}

function getDisplayStudentNoFromList(student, allStudents) {
  if (student.studentNo != null && student.studentNo > 0) return student.studentNo;
  const sorted = [...allStudents].sort(
    (a, b) =>
      (a.registrationDate || '').localeCompare(b.registrationDate || '') ||
      (a.name || '').localeCompare(b.name || '') ||
      String(a.id).localeCompare(String(b.id)),
  );
  const idx = sorted.findIndex((s) => s.id === student.id);
  return idx >= 0 ? idx + 1 : 0;
}

export function dbRowToStudent(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    if (k === 'group_name') {
      out.group = v;
      continue;
    }
    if (k === 'lichess_access_token') continue;
    const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    out[camel] = v;
  }
  if (!('group' in out)) out.group = out.groupId ?? '';
  return out;
}

export function findStudentForLogin(students, phoneOrStudentId) {
  const trimmed = String(phoneOrStudentId).trim();
  const trimmedLower = trimmed.toLowerCase();
  const trimmedDigits = trimmed.replace(/\D/g, '');

  return students.find((s) => {
    if (s.id === trimmed) return true;
    const num = parseInt(trimmed, 10);
    if (!Number.isNaN(num) && getDisplayStudentNoFromList(s, students) === num) return true;
    if (s.username && String(s.username).toLowerCase() === trimmedLower) return true;
    if (trimmedDigits.length < 7) return false;
    return allStudentPhones(s).some((tel) => {
      const digits = String(tel).replace(/\D/g, '');
      return digits.length >= 7 && (digits.endsWith(trimmedDigits) || trimmedDigits.endsWith(digits.slice(-10)));
    });
  });
}

/** Role göre kayıtlı şifre: veli → veli şifresi (parent_pin), öğrenci → öğrenci şifresi. */
export function memberSecret(role, student) {
  return String((role === 'parent' ? student.parentPin : student.password) ?? '').trim();
}

/**
 * Öğrenci/veli giriş doğrulaması:
 *  'ok'           — kişisel şifre doğru
 *  'set-password' — hesapta kişisel şifre yok, ilk giriş bilgisi doğru: önce şifre belirlenmeli
 *  null           — hatalı
 * Kişisel şifre varsa yalnızca o geçerlidir; telefonun son 4 hanesi kabul edilmez.
 */
export function checkMemberLogin(role, student, pin) {
  const entered = String(pin ?? '').trim();
  if (!entered) return null;
  const phones = allStudentPhones(student);
  const stored = memberSecret(role, student);
  if (hasPersonalPassword(stored, phones)) return entered === stored ? 'ok' : null;
  return isPhoneLast4(entered, phones) ? 'set-password' : null;
}

export function studentForClientResponse(student) {
  const {
    password: _p,
    parentPin: _pin,
    lichessAccessToken: _tok,
    ...rest
  } = student;
  return rest;
}

function supabaseConfig(env) {
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const key = (
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SERVICE_KEY ||
    ''
  ).trim();
  if (!url || !key) return null;
  return { url, key };
}

export async function getSupabase(env) {
  const cfg = supabaseConfig(env);
  if (!cfg) return null;
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false } });
}
