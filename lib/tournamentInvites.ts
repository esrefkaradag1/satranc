import type { Student, Tournament } from '../types';
import { normalizeClubKey } from './clubScope';
import { dispatchNotification } from '../services/notificationDispatch';

/** Öğrenci bu turnuvayı görüp kendi isteğiyle katılabilir mi? */
export function isTournamentOpenToStudent(
  t: Tournament,
  student: Pick<Student, 'clubId' | 'branchOffice' | 'group'>,
  clubName?: string,
): boolean {
  if (t.isGlobal) return !!student.clubId && (t.participatingClubIds ?? []).includes(student.clubId);
  if (t.branch) {
    const key = normalizeClubKey(t.branch);
    const own = [student.branchOffice, clubName].filter(Boolean).map((n) => normalizeClubKey(n));
    if (!own.includes(key)) return false;
  }
  return !t.invitedGroups?.length || (!!student.group && t.invitedGroups.includes(student.group));
}

const SENT_KEY = 'satrancedu_tournament_invites_sent';

function alreadySent(key: string): boolean {
  try {
    const list = JSON.parse(localStorage.getItem(SENT_KEY) || '[]') as string[];
    if (list.includes(key)) return true;
    localStorage.setItem(SENT_KEY, JSON.stringify([...list, key].slice(-200)));
  } catch { /* depolama kapalıysa tekrar korumasız devam */ }
  return false;
}

/**
 * Davetli öğrenci ve velilere bildirim (kanal: WhatsApp Yönetimi → Bildirim Kanalları).
 * Kulüp katılımı geri çekip yeniden açarsa ikinci kez gönderilmez.
 */
export async function notifyTournamentInvite(
  t: Pick<Tournament, 'name' | 'startAt'>,
  students: Student[],
  dedupeKey: string,
): Promise<number> {
  const targets = students.filter((s) => s.status !== 'inactive');
  if (targets.length === 0 || alreadySent(dedupeKey)) return 0;
  const dateLabel = new Date(t.startAt).toLocaleString('tr-TR', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  });
  let sent = 0;
  for (let i = 0; i < targets.length; i += 5) {
    const results = await Promise.allSettled(
      targets.slice(i, i + 5).map((student) => dispatchNotification('tournament_invite', { student, lessonName: t.name, dateLabel })),
    );
    sent += results.filter((x) => x.status === 'fulfilled' && (x.value.panel || x.value.whatsapp > 0)).length;
  }
  return sent;
}

/**
 * Öğrencileri ELO'ya göre yılan sırasıyla (1-2-3, 3-2-1…) takımlara dağıtır;
 * takımların toplam gücü ve kişi sayısı birbirine yakın olur.
 */
export function balancedTeams(students: Student[], teamCount: number): string[][] {
  const n = Math.max(2, Math.floor(teamCount));
  const teams: string[][] = Array.from({ length: n }, () => []);
  [...students]
    .sort((a, b) => (b.elo || 0) - (a.elo || 0) || a.name.localeCompare(b.name, 'tr'))
    .forEach((s, i) => {
      const round = Math.floor(i / n);
      const pos = i % n;
      teams[round % 2 === 0 ? pos : n - 1 - pos].push(s.id);
    });
  return teams;
}
