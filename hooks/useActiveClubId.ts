import { useMemo } from 'react';
import { useApp } from '../AppContext';
import { resolveAuthClubId } from '../lib/supabaseClubContext';

/**
 * Ekranda çalışılan kulübün kimliği. Kulüp ve antrenör oturumunda kendi kulübü,
 * yöneticide seçili kulüp; bulunamazsa görünen öğrencilerin TEK ortak kulübü.
 * (Antrenör kaydında club_id boş olabildiği için yalnızca auth.clubId'ye bakmak yetmez.)
 */
export function useActiveClubId(): string | null {
  const { auth, coaches, clubs, branchOfficeRecords, adminViewClubId, scopedStudents } = useApp();
  return useMemo(() => {
    const own = resolveAuthClubId(auth, coaches, clubs, branchOfficeRecords);
    if (own) return own;
    if (auth?.role === 'admin' && adminViewClubId) return adminViewClubId;
    if (clubs.length === 1) return clubs[0]!.id;
    const ids = new Set(scopedStudents.map((s) => s.clubId?.trim()).filter(Boolean) as string[]);
    return ids.size === 1 ? [...ids][0]! : null;
  }, [auth, coaches, clubs, branchOfficeRecords, adminViewClubId, scopedStudents]);
}
