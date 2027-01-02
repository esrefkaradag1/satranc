import type { NavCategory } from '../constants';
import {
  NAV_CATEGORIES,
  COACH_NAV_CATEGORIES,
  CLUB_NAV_CATEGORIES,
  STUDENT_NAV_CATEGORIES,
} from '../constants';
import type { AppRole, RolePanel, AuthUser } from '../types';

export type PermissionDef = {
  key: string;
  label: string;
  category: string;
  panel: RolePanel;
};

/**
 * Kaydedilen izin listesine eklenen sürüm işareti. İşaretli rolün listesi olduğu gibi
 * uygulanır (kapatılan izin gerçekten kapalıdır). İşaretsiz eski kayıtlar, o dönemde
 * koşulsuz açık olan menülerle tamamlanır; böylece mevcut rollerin erişimi değişmez.
 */
export const ROLE_PERMISSIONS_VERSION_KEY = '__v2';

/** Yalnız site yöneticisinin ekranları: kulüp ve antrenör rolüne verilemez. */
const ADMIN_ONLY_KEYS = new Set(['corporate', 'main-site', 'security', 'roles', 'demo-applications']);

/** Kendi kutucuğu olmayan alt sayfalar: ana izinle birlikte açılır. */
const DERIVED_KEYS: Record<string, string[]> = {
  'student-list': ['students', 'student-detail'],
  'bulk-actions': ['student-detail'],
  attendance: ['qr-attendance'],
  // Ödev izni olan öğrenci/veli dosya ödevlerini de görür (personelde karşılığı yoktur).
  puzzles: ['file-homework'],
};

/** Öğrenci panelinde bilinçli olarak yer almayan (veliye özel) sayfalar. */
const STUDENT_EXCLUDED_KEYS = new Set(['payments', 'dues', 'private-lesson', 'notifications', 'file-homework']);

function fromNav(categories: NavCategory[], panel: RolePanel): PermissionDef[] {
  return categories.flatMap((cat) =>
    cat.items.flatMap((item) =>
      (item.subItems?.length ? item.subItems : [item]).map((i) => ({
        key: i.id,
        label: i.label,
        category: cat.title,
        panel,
      })),
    ),
  );
}

/** Veli paneli — öğrenci sekmelerinin alt kümesi */
export const PARENT_DEFAULT_PERMISSIONS = [
  'summary',
  'schedule',
  'messages',
  'notifications',
  'attendance',
  'private-lesson',
  'puzzles',
  'gallery',
  'leaderboard',
  'chessduello',
  'analyses',
  'ukd-hesapla',
  'profile',
  'payments',
];

const PARENT_LABELS: Record<string, string> = {
  attendance: 'Yoklama',
  puzzles: 'Antrenman',
  analyses: 'Performans Analizi (Lichess ve Chess.com dahil)',
  profile: 'Veli profili',
};

const STUDENT_DEFS = fromNav(STUDENT_NAV_CATEGORIES, 'student');

export const PERMISSION_CATALOG: PermissionDef[] = [
  ...fromNav(NAV_CATEGORIES, 'admin'),
  ...fromNav(COACH_NAV_CATEGORIES, 'coach'),
  ...fromNav(CLUB_NAV_CATEGORIES, 'club').filter((p) => p.key !== 'students'),
  ...STUDENT_DEFS.filter((p) => !STUDENT_EXCLUDED_KEYS.has(p.key)),
  ...PARENT_DEFAULT_PERMISSIONS.map((key) => {
    const def = STUDENT_DEFS.find((p) => p.key === key);
    return {
      key,
      label: PARENT_LABELS[key] ?? def?.label ?? key,
      category: def?.category ?? 'Veli',
      panel: 'parent' as RolePanel,
    };
  }),
];

/** Panelin açılış sayfası: kapatılamaz, yoksa kullanıcı boş ekranda kalır. */
export function homePermissionKey(panel: RolePanel): string {
  return panel === 'student' || panel === 'parent' ? 'summary' : 'dashboard';
}

export const SYSTEM_ROLE_SEEDS: Omit<AppRole, 'createdAt'>[] = [
  {
    id: 'role-admin',
    slug: 'admin',
    name: 'Yönetici',
    panel: 'admin',
    description: 'Tam yetkili yönetim paneli',
    color: '#8b5cf6',
    isSystem: true,
  },
  {
    id: 'role-coach',
    slug: 'coach',
    name: 'Antrenör',
    panel: 'coach',
    description: 'Eğitim ve öğrenci işleri',
    color: '#f59e0b',
    isSystem: true,
  },
  {
    id: 'role-club',
    slug: 'club',
    name: 'Kulüp',
    panel: 'club',
    description: 'Şube yönetimi',
    color: '#10b981',
    isSystem: true,
  },
  {
    id: 'role-student',
    slug: 'student',
    name: 'Öğrenci',
    panel: 'student',
    description: 'Öğrenci paneli erişimi',
    color: '#14b8a6',
    isSystem: true,
  },
  {
    id: 'role-parent',
    slug: 'parent',
    name: 'Veli',
    panel: 'parent',
    description: 'Veli paneli erişimi',
    color: '#6366f1',
    isSystem: true,
  },
];

export function permissionsForPanel(panel: RolePanel): PermissionDef[] {
  const seen = new Set<string>();
  return PERMISSION_CATALOG.filter((p) => {
    if (p.panel !== panel) return false;
    if (seen.has(p.key)) return false;
    seen.add(p.key);
    return true;
  });
}

/** Aynı izin anahtarı birden fazla panelde varsa ilk tanım (öncelik sırası) kullanılır */
function mergePermissionDefs(...lists: PermissionDef[][]): PermissionDef[] {
  const byKey = new Map<string, PermissionDef>();
  for (const p of lists.flat()) {
    if (!byKey.has(p.key)) byKey.set(p.key, p);
  }
  return [...byKey.values()];
}

/** Rol düzenleyicide gösterilecek izinler — yalnızca o panelde gerçekten uygulananlar */
export function permissionsForRoleEditor(panel: RolePanel): PermissionDef[] {
  if (panel !== 'coach' && panel !== 'club') return permissionsForPanel(panel);
  return mergePermissionDefs(
    permissionsForPanel('admin'),
    permissionsForPanel('coach'),
    panel === 'club' ? permissionsForPanel('club') : [],
  ).filter((p) => !ADMIN_ONLY_KEYS.has(p.key));
}

export function permissionKeysForRoleEditor(panel: RolePanel): string[] {
  return permissionsForRoleEditor(panel).map((p) => p.key);
}

/** Rol düzenlemede izinleri kategori bazında listeler */
export function groupedPermissionsForRoleEditor(panel: RolePanel): [string, PermissionDef[]][] {
  const byCat = new Map<string, PermissionDef[]>();
  for (const p of permissionsForRoleEditor(panel)) {
    const list = byCat.get(p.category) ?? [];
    list.push(p);
    byCat.set(p.category, list);
  }
  return [...byCat.entries()];
}

/** Panelde geçersiz anahtarları atar, açılış sayfasını ekler, katalog sırasına dizer. */
export function sanitizePermissionsForRole(panel: RolePanel, keys: string[]): string[] {
  const wanted = new Set([...keys, homePermissionKey(panel)]);
  return permissionKeysForRoleEditor(panel).filter((k) => wanted.has(k));
}

/** Veritabanındaki ham izin satırlarını rolün gerçekte uygulanan izin listesine çevirir. */
export function resolveStoredPermissions(
  role: Pick<AppRole, 'panel' | 'isSystem' | 'slug'>,
  stored: string[],
  systemPermissions: string[],
): string[] {
  if (stored.includes(ROLE_PERMISSIONS_VERSION_KEY)) return sanitizePermissionsForRole(role.panel, stored);
  if (stored.length === 0) return role.isSystem ? defaultPermissionsForRole(role.slug) : systemPermissions;

  const keys = new Set(stored);
  if (role.panel === 'coach' || role.panel === 'club') {
    keys.add('whatsapp').add('chessduello').add('ukd-hesapla').add('reports');
    if (keys.has('puzzles')) keys.add('worksheets');
    if (keys.has('students')) keys.add('student-list');
  }
  if (role.panel === 'student') keys.add('puzzle-practice').add('chessduello').add('ukd-hesapla');
  if (role.panel === 'parent') PARENT_DEFAULT_PERMISSIONS.forEach((k) => keys.add(k));
  return sanitizePermissionsForRole(role.panel, [...keys]);
}

export function permissionSetsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((k) => setB.has(k));
}

export function coachPermissionSummary(
  roleId: string | undefined,
  rolePermissionMap: Record<string, string[]>,
  appRoles: AppRole[],
): string {
  if (!roleId || roleId === 'role-coach') return 'Varsayılan yetkiler';
  const role = appRoles.find((r) => r.id === roleId);
  const count = rolePermissionMap[roleId]?.length ?? 0;
  if (role?.isSystem) return role.name;
  return role ? `${role.name} · ${count} izin` : `${count} özel izin`;
}

export function defaultPermissionsForRole(slug: string): string[] {
  switch (slug) {
    case 'coach':
      return permissionsForPanel('coach').map((p) => p.key);
    case 'admin':
    case 'club':
    case 'student':
    case 'parent':
      return permissionKeysForRoleEditor(slug);
    default:
      return [];
  }
}

export function buildDefaultRolePermissionMap(): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const role of SYSTEM_ROLE_SEEDS) {
    map[role.id] = defaultPermissionsForRole(role.slug);
  }
  return map;
}

export function filterNavByPermissions(categories: NavCategory[], allowed: Set<string>): NavCategory[] {
  return categories
    .map((cat) => ({
      ...cat,
      items: cat.items
        .map((item) => {
          if (item.subItems?.length) {
            const subItems = item.subItems.filter((s) => allowed.has(s.id));
            if (subItems.length === 0) return null;
            return { ...item, subItems };
          }
          return allowed.has(item.id) ? item : null;
        })
        .filter(Boolean) as NavCategory['items'],
    }))
    .filter((cat) => cat.items.length > 0);
}

/** Birden fazla panel menüsünü izinlere göre birleştirir (kulüp paneli için) */
export function mergeNavForPermissions(allowed: Set<string>, catalogs: NavCategory[][]): NavCategory[] {
  const merged: NavCategory[] = [];
  const seenItemIds = new Set<string>();

  for (const catalog of catalogs) {
    if (!catalog?.length) continue;
    const filtered = filterNavByPermissions(catalog, allowed);
    for (const cat of filtered) {
      let bucket = merged.find((m) => m.title === cat.title);
      if (!bucket) {
        bucket = { title: cat.title, icon: cat.icon, items: [] };
        merged.push(bucket);
      }
      for (const item of cat.items) {
        if (seenItemIds.has(item.id)) continue;
        seenItemIds.add(item.id);
        bucket.items.push(item);
      }
    }
  }

  const filtered = merged.filter((cat) => cat.items.length > 0);
  const studentIdx = filtered.findIndex((cat) => cat.title === 'Öğrenci İşleri');
  const educationIdx = filtered.findIndex((cat) => cat.title === 'Eğitim & İçerik');
  if (studentIdx >= 0 && educationIdx >= 0 && educationIdx !== studentIdx + 1) {
    const next = filtered.slice();
    const [education] = next.splice(educationIdx, 1);
    if (education) next.splice(studentIdx + 1, 0, education);
    return next;
  }
  return filtered;
}

export function clubNavForPermissions(allowed: Set<string>): NavCategory[] {
  const effective = new Set(allowed);
  // Kulüp "students" ile admin/antrenör "student-list" aynı menü — çift kayıt önlenir
  if (effective.has('student-list')) effective.delete('students');

  const coachesItem = CLUB_NAV_CATEGORIES.flatMap((c) => c.items).find((i) => i.id === 'coaches');
  const clubExtras: NavCategory[] =
    coachesItem && effective.has('coaches')
      ? [
          {
            title: 'Kulüp Yönetimi',
            icon: CLUB_NAV_CATEGORIES.find((c) => c.items.some((i) => i.id === 'coaches'))?.icon,
            items: [coachesItem],
          },
        ]
      : [];

  // Yönetim + antrenör menüsü öncelikli; kulübe özel antrenörler en sonda
  return mergeNavForPermissions(effective, [NAV_CATEGORIES, COACH_NAV_CATEGORIES, clubExtras]);
}

/** Antrenör paneli: yönetim menüsü + antrenör menüsü (izinlere göre) */
export function coachNavForPermissions(allowed: Set<string>): NavCategory[] {
  const effective = new Set(allowed);
  if (effective.has('student-list')) effective.delete('students');
  return mergeNavForPermissions(effective, [NAV_CATEGORIES, COACH_NAV_CATEGORIES]);
}

/** Antrenör panelinde sekme izni (alt sayfalar izin kümesine zaten eklenmiştir) */
export function isCoachPanelTabAllowed(allowed: Set<string>, tab: string): boolean {
  return allowed.has(tab);
}

/** Antrenör sidebar vurgusu */
export function coachSidebarTabFor(activeTab: string, allowed: Set<string>): string {
  if (activeTab === 'student-detail' || activeTab === 'student-add') {
    return allowed.has('student-list') ? 'student-list' : 'students';
  }
  return activeTab;
}

/** Kulüp panelinde öğrenci listesi sekmesi (admin listesi öncelikli) */
export function clubPreferredStudentListTab(allowed: Set<string>): string {
  return allowed.has('student-list') || !allowed.has('students') ? 'student-list' : 'students';
}

/** Kulüp panelinde sekme izni (alt sayfalar izin kümesine zaten eklenmiştir) */
export function isClubPanelTabAllowed(allowed: Set<string>, tab: string): boolean {
  return allowed.has(tab);
}

/** Sidebar vurgusu için üst menü kimliği */
export function clubSidebarTabFor(activeTab: string, allowed: Set<string>): string {
  if (activeTab === 'student-detail' || activeTab === 'student-add') {
    return allowed.has('student-list') ? 'student-list' : 'students';
  }
  return activeTab;
}

/**
 * Oturumun özel rolü. Antrenör/kulüp kaydı yüklüyse oradaki güncel rol geçerlidir;
 * oturumdaki kopya yalnızca kayıt henüz gelmemişken kullanılır (rol sonradan değişmiş olabilir).
 */
export function resolveCustomRoleIdForAuth(
  auth: AuthUser,
  ctx: { coaches: { id: string; branch?: string; roleId?: string }[]; clubs: { id: string; name?: string; roleId?: string }[] },
): string | undefined {
  if (auth.role === 'coach') {
    const coach = auth.coachId
      ? ctx.coaches.find((c) => c.id === auth.coachId)
      : ctx.coaches.find((c) => (c.branch || '').trim() === (auth.branch || '').trim());
    return coach ? coach.roleId : auth.roleId;
  }
  if (auth.role === 'club') {
    const club = auth.clubId
      ? ctx.clubs.find((c) => c.id === auth.clubId)
      : ctx.clubs.find((c) => (c.name || '').trim() === (auth.branch || '').trim());
    return club ? club.roleId : auth.roleId;
  }
  return undefined;
}

export function systemRoleIdForPanel(panel: RolePanel): string {
  return `role-${panel}`;
}

export function systemRoleIdForAuth(auth: AuthUser): string {
  return systemRoleIdForPanel(auth.role);
}

export function getPermissionsForAuth(
  auth: AuthUser | null,
  rolePermissionMap: Record<string, string[]>,
  customRoleId?: string,
): Set<string> {
  if (!auth) return new Set();
  // Yönetici hesabı tektir ve her zaman tam yetkilidir; aksi hâlde kendini kilitleyebilir.
  const keys =
    auth.role === 'admin'
      ? permissionKeysForRoleEditor('admin')
      : sanitizePermissionsForRole(
          auth.role,
          (customRoleId ? rolePermissionMap[customRoleId] : undefined) ??
            rolePermissionMap[systemRoleIdForAuth(auth)] ??
            defaultPermissionsForRole(auth.role),
        );
  return new Set(keys.flatMap((k) => [k, ...(DERIVED_KEYS[k] ?? [])]));
}

export function hasPermission(
  auth: AuthUser | null,
  rolePermissionMap: Record<string, string[]>,
  key: string,
  customRoleId?: string,
): boolean {
  if (!auth) return false;
  return auth.role === 'admin' || getPermissionsForAuth(auth, rolePermissionMap, customRoleId).has(key);
}
