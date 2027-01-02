import React, { useEffect, useMemo, useState } from 'react';
import {
  Shield,
  Plus,
  Trash2,
  Save,
  Check,
  Lock,
  Users,
  Copy,
  Search,
  ChevronRight,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import type { AppRole, RolePanel } from '../../types';
import {
  groupedPermissionsForRoleEditor,
  homePermissionKey,
  permissionKeysForRoleEditor,
  permissionSetsEqual,
  sanitizePermissionsForRole,
} from '../../lib/rolePermissions';

const PANEL_LABELS: Record<RolePanel, string> = {
  admin: 'Yönetim Paneli',
  coach: 'Antrenör Paneli',
  club: 'Kulüp Paneli',
  student: 'Öğrenci Paneli',
  parent: 'Veli Paneli',
};

const PANEL_COLORS: Record<RolePanel, string> = {
  admin: '#8b5cf6',
  coach: '#f59e0b',
  club: '#10b981',
  student: '#14b8a6',
  parent: '#6366f1',
};

/** Kişiye/kulübe atanabilen roller yalnızca bu panellerde vardır; diğerleri tek sistem rolünü kullanır. */
const ASSIGNABLE_PANELS: RolePanel[] = ['coach', 'club'];
const isAssignable = (panel: RolePanel): panel is 'coach' | 'club' => ASSIGNABLE_PANELS.includes(panel);

const RoleManagement: React.FC = () => {
  const {
    appRoles,
    rolePermissionMap,
    createAppRole,
    updateAppRole,
    deleteAppRole,
    setRolePermissions,
    assignAppRole,
    coaches,
    clubs,
    showToast,
    confirmDialog,
  } = useApp();

  const [selectedId, setSelectedId] = useState<string>('role-coach');
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPanel, setNewPanel] = useState<RolePanel>('coach');
  const [newDesc, setNewDesc] = useState('');

  const selected = useMemo(() => appRoles.find((r) => r.id === selectedId), [appRoles, selectedId]);

  const savedPerms = useMemo(
    () => (selected ? sanitizePermissionsForRole(selected.panel, rolePermissionMap[selected.id] ?? []) : []),
    [selected?.id, selected?.panel, rolePermissionMap],
  );

  useEffect(() => setDraftPerms(savedPerms), [savedPerms]);
  useEffect(() => {
    setDraftName(selected?.name ?? '');
    setDraftDesc(selected?.description ?? '');
  }, [selected?.id, selected?.name, selected?.description]);

  const infoDirty =
    !!selected &&
    !selected.isSystem &&
    (draftName.trim() !== selected.name || draftDesc.trim() !== (selected.description ?? ''));
  const permsDirty = !!selected && !permissionSetsEqual(draftPerms, savedPerms);
  const dirty = infoDirty || permsDirty;

  /** Rolü kullanan antrenör/kulüpler. Sistem rolünde: özel rolü olmayan herkes. */
  const assignees = useMemo(() => {
    const byRole = new Map<string, { id: string; name: string; note?: string }[]>();
    const known = new Set(appRoles.map((r) => r.id));
    const add = (fallback: string, roleId: string | undefined, row: { id: string; name: string; note?: string }) => {
      const key = roleId && known.has(roleId) ? roleId : fallback;
      byRole.set(key, [...(byRole.get(key) ?? []), row]);
    };
    coaches.forEach((c) => add('role-coach', c.roleId, { id: c.id, name: c.name, note: c.branch }));
    clubs.forEach((c) => add('role-club', c.roleId, { id: c.id, name: c.name }));
    return byRole;
  }, [appRoles, coaches, clubs]);

  const editorPanel = selected?.panel ?? 'admin';
  const homeKey = homePermissionKey(editorPanel);
  const isAdminRole = editorPanel === 'admin';
  const selectedAssignees = selected ? assignees.get(selected.id) ?? [] : [];
  const candidates =
    selected && isAssignable(selected.panel)
      ? (selected.panel === 'coach' ? coaches : clubs).filter((x) => !selectedAssignees.some((s) => s.id === x.id))
      : [];
  const editorPermKeys = useMemo(() => permissionKeysForRoleEditor(editorPanel), [editorPanel]);

  const filteredRoles = useMemo(() => {
    const lower = (v: string) => v.toLocaleLowerCase('tr-TR');
    const q = lower(search.trim());
    if (!q) return appRoles;
    return appRoles.filter((r) => lower(`${r.name} ${r.slug} ${PANEL_LABELS[r.panel]}`).includes(q));
  }, [appRoles, search]);

  const groupedPerms = useMemo(() => groupedPermissionsForRoleEditor(editorPanel), [editorPanel]);

  const togglePerm = (key: string) => {
    if (key === homeKey || isAdminRole) return;
    setDraftPerms((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const selectAll = () => setDraftPerms(editorPermKeys);
  const clearAll = () => setDraftPerms([homeKey]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  /** Kaydedilmemiş değişiklik varsa onay ister. */
  const confirmLeave = async () =>
    !dirty ||
    confirmDialog({
      title: 'Kaydedilmemiş değişiklik',
      message: `"${selected?.name}" rolündeki değişiklikler kaydedilmedi. Vazgeçip devam edilsin mi?`,
      confirmLabel: 'Kaydetmeden devam et',
      variant: 'danger',
    });

  const selectRole = async (id: string) => {
    if (id !== selectedId && (await confirmLeave())) setSelectedId(id);
  };

  const handleSave = () =>
    run(async () => {
      if (!selected || isAdminRole) return;
      const name = draftName.trim();
      if (!name) {
        showToast('Rol adı gerekli', 'warning');
        return;
      }
      if (infoDirty && !(await updateAppRole(selected.id, { name, description: draftDesc.trim() || undefined }))) return;
      const perms = sanitizePermissionsForRole(selected.panel, draftPerms);
      if (!(await setRolePermissions(selected.id, perms))) return;
      setDraftPerms(perms);
      setSaved(true);
      showToast(`"${name}" rolü kaydedildi.`, 'success');
      setTimeout(() => setSaved(false), 2000);
    });

  const handleCreate = () =>
    run(async () => {
      const name = newName.trim();
      if (!name) {
        showToast('Rol adı gerekli', 'warning');
        return;
      }
      // Panelin sistem rolündeki güncel izinlerle başlar.
      const role = await createAppRole(
        { name, panel: newPanel, description: newDesc.trim() || undefined, color: PANEL_COLORS[newPanel], isSystem: false },
        rolePermissionMap[`role-${newPanel}`],
      );
      if (!role) return;
      setSelectedId(role.id);
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      showToast(`"${name}" rolü oluşturuldu. İzinleri düzenleyip kullanıcı atayabilirsiniz.`, 'success');
    });

  const handleCopy = () =>
    run(async () => {
      if (!selected) return;
      const copy = await createAppRole(
        {
          name: `${selected.name} (Kopya)`,
          panel: selected.panel,
          description: selected.description,
          color: selected.color,
          isSystem: false,
        },
        sanitizePermissionsForRole(selected.panel, draftPerms),
      );
      if (!copy) return;
      setSelectedId(copy.id);
      showToast('Rol kopyalandı', 'success');
    });

  const handleDelete = async (role: AppRole) => {
    const count = assignees.get(role.id)?.length ?? 0;
    const ok = await confirmDialog({
      title: 'Rolü sil',
      message:
        `"${role.name}" rolünü silmek istiyor musunuz?` +
        (count ? ` Bu rolü kullanan ${count} kayıt varsayılan role dönecek.` : ''),
      confirmLabel: 'Sil',
      variant: 'danger',
    });
    if (!ok) return;
    await run(async () => {
      if (!(await deleteAppRole(role.id))) return;
      setSelectedId(`role-${role.panel}`);
      showToast('Rol silindi', 'info');
    });
  };

  const handleAssign = (id: string, roleId: string | undefined) =>
    run(async () => {
      if (!selected || !isAssignable(selected.panel)) return;
      if (await assignAppRole(selected.panel, id, roleId)) showToast('Rol ataması kaydedildi', 'success');
    });

  return (
    <div className="space-y-5 animate-in fade-in duration-300 max-w-6xl mx-auto w-full pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2">
            <Shield className="w-7 h-7 text-violet-400" />
            Rol Yönetimi
          </h2>
            <p className="text-slate-400 text-sm mt-1 max-w-xl">
              Her rolün hangi menüleri göreceğini belirleyin, antrenör ve kulüplere özel rol atayın. Kapatılan menü hem listeden kalkar hem de adresinden açılamaz.
            </p>
        </div>
        <button
          type="button"
          onClick={async () => { if (await confirmLeave()) { setDraftPerms(savedPerms); setShowCreate(true); } }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-sm shadow-lg shadow-violet-500/20"
        >
          <Plus className="w-4 h-4" />
          Yeni Rol
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Sol: rol listesi */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rol ara..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900/60 border border-white/[0.08] text-sm text-white placeholder:text-slate-600 outline-none focus:border-violet-500/40"
            />
          </div>

          <div className="rounded-2xl border border-white/[0.06] bg-slate-900/40 overflow-hidden divide-y divide-white/[0.04] max-h-[520px] overflow-y-auto">
            {filteredRoles.map((role) => {
              const active = role.id === selectedId;
              const permCount = role.panel === 'admin' ? 'tüm izinler' : `${(rolePermissionMap[role.id] ?? []).length} izin`;
              const userCount = assignees.get(role.id)?.length ?? 0;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => void selectRole(role.id)}
                  className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${
                    active ? 'bg-violet-500/10' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-white/[0.08]"
                    style={{ background: `${role.color ?? PANEL_COLORS[role.panel]}22` }}
                  >
                    {role.isSystem ? (
                      <Lock className="w-4 h-4" style={{ color: role.color ?? PANEL_COLORS[role.panel] }} />
                    ) : (
                      <Users className="w-4 h-4" style={{ color: role.color ?? PANEL_COLORS[role.panel] }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate">{role.name}</p>
                    <p className="text-[10px] text-slate-500 font-medium">{PANEL_LABELS[role.panel]} · {permCount}{isAssignable(role.panel) ? ` · ${userCount ? `${userCount} kullanıcı` : 'kullanan yok'}` : ''}</p>
                  </div>
                  <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-violet-400' : 'text-slate-600'}`} />
                </button>
              );
            })}
          </div>
        </aside>

        {/* Sağ: izin matrisi */}
        <div className="lg:col-span-8 space-y-4">
          {selected ? (
            <>
              <div className="rounded-2xl border border-white/[0.06] bg-slate-900/40 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-black text-white">{selected.name}</h3>
                      {selected.isSystem && (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 border border-white/[0.06]">
                          Sistem
                        </span>
                      )}
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border border-white/[0.06]"
                        style={{ color: selected.color ?? PANEL_COLORS[selected.panel] }}
                      >
                        {PANEL_LABELS[selected.panel]}
                      </span>
                    </div>
                    {selected.description && (
                      <p className="text-sm text-slate-400 mt-1">{selected.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {isAssignable(selected.panel) && (
                      <button
                        type="button"
                        onClick={handleCopy}
                        disabled={busy}
                        className="p-2 rounded-lg border border-white/[0.08] text-slate-400 hover:text-white hover:bg-white/[0.04]"
                        title="Kopyala"
                        aria-label="Rolü kopyala"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    )}
                    {!selected.isSystem && (
                      <button
                        type="button"
                        onClick={() => handleDelete(selected)}
                        className="p-2 rounded-lg border border-rose-500/20 text-rose-400 hover:bg-rose-500/10"
                        title="Sil"
                        aria-label="Rolü sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {!selected.isSystem && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-4 border-t border-white/[0.05]">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Rol adı</label>
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        aria-label="Rol adı"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Açıklama</label>
                      <input
                        type="text"
                        value={draftDesc}
                        onChange={(e) => setDraftDesc(e.target.value)}
                        aria-label="Açıklama"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40"
                      />
                    </div>
                  </div>
                )}
              </div>

              {isAssignable(selected.panel) && (
                <section className="rounded-2xl border border-white/[0.06] bg-slate-900/40 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white">
                        Bu rolü kullanan {selected.panel === 'coach' ? 'antrenörler' : 'kulüpler'} ({selectedAssignees.length})
                      </h4>
                      {selected.isSystem && (
                        <p className="text-xs text-slate-500 mt-0.5">Özel rol atanmamış herkes bu rolü kullanır.</p>
                      )}
                    </div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-400 w-full sm:w-auto">
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <select
                        value=""
                        disabled={busy || candidates.length === 0}
                        onChange={(e) => e.target.value && void handleAssign(e.target.value, selected.isSystem ? undefined : selected.id)}
                        aria-label="Bu role kullanıcı ata"
                        className="min-w-0 flex-1 sm:w-56 px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40 disabled:opacity-50"
                      >
                        <option value="">{selected.panel === 'coach' ? 'Antrenör ata…' : 'Kulüp ata…'}</option>
                        {candidates.map((c) => (
                          <option key={c.id} value={c.id} className="bg-slate-900">
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {selectedAssignees.length === 0 ? (
                    <p className="text-xs text-slate-500">Henüz kimseye atanmadı.</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {selectedAssignees.map((a) => (
                        <li
                          key={a.id}
                          className="inline-flex items-center gap-2 max-w-full pl-3 pr-2 py-1.5 rounded-lg bg-slate-950/50 border border-white/[0.08] text-xs text-slate-200"
                        >
                          <span className="truncate">
                            {a.name}
                            {a.note ? <span className="text-slate-500"> · {a.note}</span> : null}
                          </span>
                          {!selected.isSystem && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleAssign(a.id, undefined)}
                              className="p-1 rounded text-slate-500 hover:text-rose-400"
                              title="Rolden çıkar (varsayılana döner)"
                              aria-label={`${a.name} rolden çıkar`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    {draftPerms.length} / {editorPermKeys.length} izin seçili
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {isAdminRole
                      ? 'Yönetici hesabı her zaman tam yetkilidir; kendini kilitlememesi için izinleri kapatılamaz.'
                      : isAssignable(editorPanel)
                        ? 'Kurumsal Yapı, Ana Site, Kullanıcı & Güvenlik, Rol Yönetimi ve Demo Başvuruları yalnız yöneticiye aittir.'
                        : 'Bu izinler tüm ' + (editorPanel === 'parent' ? 'velilere' : 'öğrencilere') + ' uygulanır.'}
                  </p>
                </div>
                <div className={isAdminRole ? 'hidden' : 'flex gap-2'}>
                  <button type="button" onClick={selectAll} className="text-xs font-bold text-violet-400 hover:text-violet-300 px-2 py-1">
                    Tümünü seç
                  </button>
                  <button type="button" onClick={clearAll} className="text-xs font-bold text-slate-500 hover:text-slate-300 px-2 py-1">
                    Temizle
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {groupedPerms.map(([category, perms]) => (
                  <section key={category} className="rounded-2xl border border-white/[0.06] bg-slate-900/30 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-white/[0.04] bg-white/[0.02]">
                      <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">{category}</h4>
                    </div>
                    <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {perms.map((p) => {
                        const checked = isAdminRole || draftPerms.includes(p.key);
                        const locked = isAdminRole || p.key === homeKey;
                        return (
                          <label
                            key={`${p.panel}-${p.key}-${p.category}`}
                            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-all ${locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'} ${
                              checked
                                ? 'border-violet-500/40 bg-violet-500/10'
                                : 'border-white/[0.05] bg-slate-950/30 hover:border-white/[0.10]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked}
                              onChange={() => togglePerm(p.key)}
                              className="rounded border-slate-600 text-violet-500 focus:ring-violet-500/30"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-sm text-slate-200 font-medium">{p.label}</span>
                              {locked && !isAdminRole && <span className="ml-2 text-[10px] text-slate-500">her zaman açık</span>}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>

              <div className={isAdminRole ? 'hidden' : 'sticky bottom-4 flex items-center justify-end gap-3'}>
                {dirty && (
                  <span className="text-xs font-bold text-amber-300 bg-slate-950/90 border border-amber-500/30 rounded-lg px-3 py-2">
                    Kaydedilmemiş değişiklik var
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={busy}
                  className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-lg ${
                    saved
                      ? 'bg-emerald-600 text-white'
                      : 'bg-violet-600 hover:bg-violet-500 text-white shadow-violet-500/20'
                  }`}
                >
                  {saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                  {busy ? 'Kaydediliyor…' : saved ? 'Kaydedildi' : 'Kaydet'}
                </button>
              </div>
            </>
          ) : (
            <div className="rounded-2xl border border-white/[0.06] bg-slate-900/40 p-12 text-center text-slate-500">
              Sol listeden bir rol seçin
            </div>
          )}
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-slate-900 p-6 shadow-2xl">
            <h3 className="text-lg font-black text-white mb-4">Yeni Rol Oluştur</h3>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Rol adı *</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Örn: Asistan Antrenör"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Panel türü *</label>
                <select
                  value={newPanel}
                  onChange={(e) => setNewPanel(e.target.value as RolePanel)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40"
                >
                  {ASSIGNABLE_PANELS.map((p) => (
                    <option key={p} value={p} className="bg-slate-900">
                      {PANEL_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Açıklama</label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950/50 border border-slate-700/50 text-sm text-white outline-none focus:border-violet-500/40"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-400 hover:text-white"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={handleCreate}
                disabled={busy}
                className="px-4 py-2 rounded-xl text-sm font-bold bg-violet-600 hover:bg-violet-500 text-white"
              >
                Oluştur
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoleManagement;
