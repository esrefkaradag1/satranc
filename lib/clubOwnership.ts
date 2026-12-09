/**
 * Çalışma / bulmaca gibi içeriklerde kulüp sahipliği.
 * - sessionClubId yok (yönetici, öğrenci/veli, kulübü olmayan antrenör): hepsi görünür.
 * - ownerClubId undefined: veritabanında club_id sütunu henüz yok → filtre uygulanmaz (geriye uyum).
 * - Aksi halde yalnızca kendi kulübünün içeriği görünür ('' = yönetici/ortak içerik kulüplere görünmez).
 */
export function visibleForClubScope(ownerClubId: string | undefined, sessionClubId: string | undefined): boolean {
  if (!sessionClubId) return true;
  if (ownerClubId === undefined) return true;
  return ownerClubId === sessionClubId;
}
