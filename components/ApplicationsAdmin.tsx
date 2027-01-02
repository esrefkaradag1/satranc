import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, XCircle, Clock, Users, Search, Eye, Trash2, Share2, Copy, MessageCircle,
  FileText, PenLine, X, UserPlus, Loader2, Filter, Link2, QrCode, Send,
} from 'lucide-react';
import { isValidWhatsAppPhone } from '../lib/whatsappUtils';
import { sendWhatsAppMessage } from '../services/whatsappClient';
import { useApp } from '../AppContext';
import type { ApplicationStatus, StudentApplication } from '../lib/applicationTypes';
import { KVKK_TEXT } from '../lib/applicationTypes';
import {
  deleteApplicationAsync,
  getApplicationFormUrl,
  loadApplicationByIdAsync,
  loadApplicationsListAsync,
  saveApplicationAsync,
  updateApplicationStatusAsync,
} from '../services/applicationStorage';
import { syncStudentRatingsFromExternal } from '../services/studentRatingsSync';
import { photoUrlFromApplication } from '../lib/studentPhotoUpload';
import { ResponsiveTable } from './ui/ResponsiveTable';
import { filterApplicationsByClub, getClubApplicationSlug } from '../lib/applicationClub';
import ApplicationApproveModal, { type ApplicationApproveFormData } from './ApplicationApproveModal';

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  pending: 'Beklemede',
  signed: 'İmzalandı',
  approved: 'Onaylandı',
  rejected: 'Reddedildi',
};

const STATUS_CLS: Record<ApplicationStatus, string> = {
  pending: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  signed: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
  approved: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  rejected: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

type ApplicationsAdminProps = {
  /** Kulüp panelinde yalnızca bu kulübün başvuruları */
  clubId?: string;
  clubName?: string;
  clubSlug?: string;
};

const ApplicationsAdmin: React.FC<ApplicationsAdminProps> = ({ clubId, clubName, clubSlug }) => {
  const { addStudent, updateStudent, students, scopedStudents, clubs, showToast, confirmDialog } = useApp();
  const [list, setList] = useState<StudentApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | 'all'>('all');
  const [detail, setDetail] = useState<StudentApplication | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTab, setShareTab] = useState<'link' | 'whatsapp' | 'qr'>('whatsapp');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [whatsappPhoneError, setWhatsappPhoneError] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [approvedCredentials, setApprovedCredentials] = useState<{
    name: string;
    applicationNo: string;
    username: string;
    password: string;
  } | null>(null);
  const [credsCopied, setCredsCopied] = useState(false);
  const [approveTarget, setApproveTarget] = useState<StudentApplication | null>(null);

  const resolvedClubSlug = useMemo(() => {
    if (clubSlug?.trim()) return clubSlug.trim().toLowerCase();
    if (clubId) {
      const club = clubs.find((c) => c.id === clubId);
      if (club) return getClubApplicationSlug(club);
    }
    return undefined;
  }, [clubSlug, clubId, clubs]);

  const formUrl = getApplicationFormUrl(resolvedClubSlug);
  const studentPool = clubId ? scopedStudents : students;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await loadApplicationsListAsync({ clubId: clubId ?? undefined });
      const scoped =
        clubId && clubName ? filterApplicationsByClub(data, clubId, clubName) : data;
      setList(scoped);
    } finally {
      setLoading(false);
    }
  }, [clubId, clubName]);

  const openDetail = useCallback(async (app: StudentApplication) => {
    setDetail(app);
    setDetailLoading(true);
    try {
      const full = await loadApplicationByIdAsync(app.id);
      if (full) setDetail(full);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const ensureFullApplication = useCallback(async (app: StudentApplication) => {
    if (app.photoDataUrl !== '__HAS_PHOTO__' && app.signatureDataUrl !== '__HAS_SIGNATURE__') {
      return app;
    }
    return (await loadApplicationByIdAsync(app.id)) ?? app;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!detail && !shareOpen && !approveTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (approveTarget) setApproveTarget(null);
        else if (detail) setDetail(null);
        else if (shareOpen) setShareOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, shareOpen, approveTarget]);

  const stats = useMemo(() => ({
    total: list.length,
    pending: list.filter((a) => a.status === 'pending').length,
    approved: list.filter((a) => a.status === 'approved').length,
    rejected: list.filter((a) => a.status === 'rejected').length,
  }), [list]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.applicationNo.toLowerCase().includes(q) ||
        a.tcNo.includes(q) ||
        a.branchOffice.toLowerCase().includes(q)
      );
    });
  }, [list, search, statusFilter]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(formUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  const openShareModal = () => {
    setShareTab('whatsapp');
    setWhatsappPhone('');
    setWhatsappPhoneError('');
    setCopied(false);
    setShareOpen(true);
  };

  const applicationShareMessage = `Merhaba,\n\nSpor okulumuza başvuru formunu aşağıdaki linkten doldurabilirsiniz:\n${formUrl}\n\nTeşekkürler.`;

  const handleWhatsAppSend = () => {
    const trimmed = whatsappPhone.trim();
    if (!isValidWhatsAppPhone(trimmed)) {
      setWhatsappPhoneError('Geçerli bir numara girin (ör. 05551234567).');
      return;
    }
    setWhatsappPhoneError('');
    void (async () => {
      const r = await sendWhatsAppMessage({
        phone: trimmed,
        message: applicationShareMessage,
        // Otomatik gönderim kapalıysa mesaj hazır hâlde WhatsApp'ta açılır
        openManualFallback: true,
      });
      if (r.ok && r.mode === 'api') {
        showToast('Başvuru linki WhatsApp ile gönderildi.', 'success');
        setShareOpen(false);
      } else if (r.ok) {
        showToast('WhatsApp açıldı; hazır mesajı oradan gönderin.', 'info');
        setShareOpen(false);
      } else {
        showToast(r.error || 'Gönderilemedi. WhatsApp Yönetimi → API Key, reg_id ve otomatik gönderim.', 'error');
      }
    })();
  };

  const handleStatus = async (id: string, status: ApplicationStatus) => {
    setActionId(id);
    try {
      const updated = await updateApplicationStatusAsync(id, status);
      if (updated) setList((prev) => prev.map((a) => (a.id === id ? updated : a)));
      if (detail?.id === id) setDetail(updated);
    } finally {
      setActionId(null);
    }
  };

  const handleApproveToStudent = async (app: StudentApplication, form: ApplicationApproveFormData) => {
    if (app.status === 'approved') return;
    const fullApp = await ensureFullApplication(app);
    const dup = studentPool.some((s) => (s.tcNo ?? '') === fullApp.tcNo);
    if (dup) {
      showToast('Bu TC Kimlik No ile kayıtlı öğrenci zaten var.', 'warning');
      return;
    }
    setActionId(fullApp.id);
    try {
      const parentPhone = fullApp.phones[0] || fullApp.fatherPhone || fullApp.motherPhone || '';
      const phoneDigits = parentPhone.replace(/\D/g, '');
      const fatherDigits = fullApp.fatherPhone?.replace(/\D/g, '') || '';
      const motherDigits = fullApp.motherPhone?.replace(/\D/g, '') || '';
      const parentName =
        phoneDigits && phoneDigits === motherDigits
          ? fullApp.motherName || fullApp.fatherName || fullApp.signatureName || 'Veli'
          : phoneDigits && phoneDigits === fatherDigits
            ? fullApp.fatherName || fullApp.motherName || fullApp.signatureName || 'Veli'
            : fullApp.fatherName || fullApp.motherName || fullApp.signatureName || 'Veli';
      const photoUrl = await photoUrlFromApplication(fullApp.photoDataUrl, fullApp.id);
      const newStudent = await addStudent({
        name: fullApp.name,
        level: 'Başlangıç',
        elo: 0,
        ukd: 0,
        lastAttendance: new Date().toISOString().slice(0, 10),
        paymentStatus: form.registrationType === 'monthly' && form.isScholarshipStudent ? 'Paid' : 'Unpaid',
        group: form.group,
        parentName,
        parentPhone: phoneDigits,
        birthDate: fullApp.birthDate,
        registrationDate: new Date().toISOString().slice(0, 10),
        tcNo: fullApp.tcNo,
        lichessUsername: fullApp.lichessUsername || undefined,
        chessComUsername: fullApp.chessComUsername || undefined,
        school: fullApp.school || undefined,
        teacher: fullApp.teacher || undefined,
        notes: fullApp.notes || undefined,
        healthInfo: fullApp.healthInfo || undefined,
        branch: form.branch,
        branchOffice: form.branchOffice,
        registrationType: form.registrationType,
        monthlyFee: form.registrationType === 'monthly' ? form.monthlyFee : undefined,
        paymentReminderDay: form.registrationType === 'monthly' ? form.paymentReminderDay : undefined,
        latePaymentReminderDay: form.registrationType === 'monthly' ? form.latePaymentReminderDay : undefined,
        isScholarshipStudent: form.registrationType === 'monthly' ? (form.isScholarshipStudent || undefined) : undefined,
        hasSiblingDiscount: form.registrationType === 'monthly' ? (form.hasSiblingDiscount || undefined) : undefined,
        siblingDiscountType: form.registrationType === 'monthly' ? form.siblingDiscountType : undefined,
        siblingDiscountPercent: form.registrationType === 'monthly' ? form.siblingDiscountPercent : undefined,
        siblingDiscountAmount: form.registrationType === 'monthly' ? form.siblingDiscountAmount : undefined,
        fatherName: fullApp.fatherName || undefined,
        fatherPhone: fullApp.fatherPhone?.replace(/\D/g, '') || undefined,
        fatherJob: fullApp.fatherJob || undefined,
        motherName: fullApp.motherName || undefined,
        motherPhone: fullApp.motherPhone?.replace(/\D/g, '') || undefined,
        motherJob: fullApp.motherJob || undefined,
        address: fullApp.address || undefined,
        contactNumbers: fullApp.phones.length ? fullApp.phones.map((p) => p.replace(/\D/g, '')).filter(Boolean) : undefined,
        photoUrl,
        status: 'active',
        trainingGroupId: form.registrationType === 'monthly' ? form.trainingGroupId : undefined,
        coachId: form.coachId,
        lessonSchedule: form.registrationType === 'monthly' ? form.lessonSchedule : undefined,
      });
      try {
        const sync = await syncStudentRatingsFromExternal(newStudent);
        if (Object.keys(sync.patch).length > 0) {
          await updateStudent(newStudent.id, sync.patch);
        }
      } catch {
        /* UKD/FIDE arka planda çekilemedi */
      }
      await saveApplicationAsync({
        ...fullApp,
        studentId: newStudent.id,
        status: 'approved',
        updatedAt: new Date().toISOString(),
      });
      setList((prev) =>
        prev.map((a) =>
          a.id === fullApp.id ? { ...a, studentId: newStudent.id, status: 'approved' as const } : a
        )
      );
      if (detail?.id === fullApp.id) {
        setDetail({ ...fullApp, studentId: newStudent.id, status: 'approved' });
      }
      if (newStudent.username && newStudent.password) {
        setApprovedCredentials({
          name: newStudent.name,
          applicationNo: fullApp.applicationNo,
          username: newStudent.username,
          password: newStudent.password,
        });
      }
      setApproveTarget(null);
    } catch (err) {
      console.error('[Applications] approve failed:', err);
      showToast('Öğrenci kaydı sırasında hata oluştu. Listede görünüyorsa Supabase şemasını güncelleyin (supabase_tables.sql).', 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Başvuruyu sil',
      message: 'Bu başvuruyu silmek istediğinize emin misiniz?',
      confirmLabel: 'Sil',
      variant: 'danger',
    });
    if (!ok) return;
    await deleteApplicationAsync(id);
    setList((prev) => prev.filter((a) => a.id !== id));
    if (detail?.id === id) setDetail(null);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Başvurular</h1>
          <p className="text-sm text-slate-400 mt-1">
            {clubName ? `${clubName} — online başvuru formları` : 'Online başvuru formlarını yönetin'}
          </p>
        </div>
        <button
          type="button"
          onClick={openShareModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-lg"
        >
          <Share2 className="w-4 h-4" /> Başvuru Formu Gönder
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Toplam', value: stats.total, icon: Users, cls: 'text-indigo-400' },
          { label: 'Beklemede', value: stats.pending, icon: Clock, cls: 'text-amber-400' },
          { label: 'Onaylı', value: stats.approved, icon: CheckCircle2, cls: 'text-emerald-400' },
          { label: 'Red', value: stats.rejected, icon: XCircle, cls: 'text-rose-400' },
        ].map(({ label, value, icon: Icon, cls }) => (
          <div key={label} className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold text-slate-500 uppercase">{label}</p>
              <Icon className={`w-4 h-4 ${cls}`} />
            </div>
            <p className="text-2xl font-black text-white mt-1">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ad, başvuru no, TC veya şube ara..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700/60 text-sm text-white placeholder:text-slate-500 outline-none focus:border-indigo-500/50"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ApplicationStatus | 'all')}
            className="px-4 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700/60 text-sm text-white outline-none"
          >
            <option value="all">Tüm durumlar</option>
            <option value="pending">Beklemede</option>
            <option value="approved">Onaylandı</option>
            <option value="rejected">Reddedildi</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-700/50 overflow-hidden bg-slate-800/30">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-slate-400 gap-2">
            <Loader2 className="w-5 h-5 animate-spin" /> Yükleniyor...
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-center py-16 text-slate-500 text-sm">Başvuru bulunamadı.</p>
        ) : (
          <ResponsiveTable minWidth={600}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700/50 text-left text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-4 py-3">No</th>
                  <th className="px-4 py-3">Öğrenci</th>
                  <th className="px-4 py-3 hidden md:table-cell">Şube</th>
                  <th className="px-4 py-3 hidden lg:table-cell">Tarih</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3 text-right rt-col-actions">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((app) => (
                  <tr key={app.id} className="border-b border-slate-700/30 hover:bg-slate-800/50">
                    <td data-label="No" className="px-4 py-3 font-mono text-xs text-indigo-400">{app.applicationNo}</td>
                    <td data-label="Öğrenci" className="px-4 py-3">
                      <p className="font-bold text-white">{app.name}</p>
                      <p className="text-xs text-slate-500">{app.tcNo}</p>
                    </td>
                    <td data-label="Şube" className="px-4 py-3 max-md:!flex hidden md:table-cell text-slate-400">{app.branchOffice}</td>
                    <td data-label="Tarih" className="px-4 py-3 max-md:!flex hidden lg:table-cell text-slate-500 text-xs">
                      {new Date(app.createdAt).toLocaleDateString('tr-TR')}
                    </td>
                    <td data-label="Durum" className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_CLS[app.status]}`}>
                        {STATUS_LABEL[app.status]}
                      </span>
                    </td>
                    <td data-label="İşlem" className="px-4 py-3 rt-col-actions">
                      <div className="rt-actions-row">
                        <button type="button" onClick={() => void openDetail(app)} className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white" title="Detay">
                          <Eye className="w-4 h-4" />
                        </button>
                        {app.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={actionId === app.id}
                              onClick={() => setApproveTarget(app)}
                              className="p-2 rounded-lg hover:bg-emerald-500/20 text-emerald-400"
                              title="Onayla ve öğrenci ekle"
                            >
                              {actionId === app.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                            </button>
                            <button type="button" onClick={() => handleStatus(app.id, 'rejected')} className="p-2 rounded-lg hover:bg-rose-500/20 text-rose-400" title="Reddet">
                              <XCircle className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button type="button" onClick={() => handleDelete(app.id)} className="p-2 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400" title="Sil">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      {detail ? (
        <div className="modal-overlay z-50" onClick={() => setDetail(null)}>
          <div className="modal-panel max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#1e293b] border border-slate-600 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 flex items-center justify-between px-5 py-4 border-b border-slate-700 bg-[#1e293b] z-10">
              <div>
                <h2 className="text-lg font-black text-white">{detail.name}</h2>
                <p className="text-xs text-indigo-400 font-mono">{detail.applicationNo}</p>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="p-2 rounded-lg hover:bg-slate-700 text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <div className="modal-scroll-body p-5 space-y-5 text-sm">
              {detailLoading ? (
                <div className="flex items-center justify-center py-8 text-slate-400 gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" /> Detay yükleniyor...
                </div>
              ) : null}
              <div className="flex flex-wrap gap-4">
                {detail.photoDataUrl && detail.photoDataUrl !== '__HAS_PHOTO__' ? (
                  <img src={detail.photoDataUrl} alt="" className="w-24 h-24 rounded-xl object-cover border border-slate-600" />
                ) : null}
                <div className="grid grid-cols-2 gap-x-6 gap-y-2 flex-1 min-w-[200px]">
                  <p><span className="text-slate-500">TC:</span> <span className="text-white">{detail.tcNo}</span></p>
                  <p><span className="text-slate-500">Doğum:</span> <span className="text-white">{detail.birthDate}</span></p>
                  <p><span className="text-slate-500">Şube:</span> <span className="text-white">{detail.branchOffice}</span></p>
                  <p><span className="text-slate-500">Grup:</span> <span className="text-white">{detail.group || '—'}</span></p>
                  <p><span className="text-slate-500">Okul:</span> <span className="text-white">{detail.school || '—'}</span></p>
                  <p><span className="text-slate-500">IP:</span> <span className="text-white font-mono text-xs">{detail.clientIp || '—'}</span></p>
                </div>
              </div>
              {detail.healthInfo ? (
                <div><p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Sağlık</p><p className="text-slate-300">{detail.healthInfo}</p></div>
              ) : null}
              <div className="grid sm:grid-cols-2 gap-4">
                <div><p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Baba</p><p className="text-white">{detail.fatherName || '—'}</p><p className="text-slate-400 text-xs">{detail.fatherPhone}</p></div>
                <div><p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Anne</p><p className="text-white">{detail.motherName || '—'}</p><p className="text-slate-400 text-xs">{detail.motherPhone}</p></div>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1"><FileText className="w-3 h-3" /> KVKK</p>
                <p className="text-xs text-slate-400 whitespace-pre-wrap max-h-32 overflow-y-auto border border-slate-700 rounded-lg p-3">{KVKK_TEXT}</p>
                <p className="text-xs text-emerald-400 mt-1">Onay: {new Date(detail.kvkkAcceptedAt).toLocaleString('tr-TR')}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase mb-2 flex items-center gap-1"><PenLine className="w-3 h-3" /> İmza — {detail.signatureName}</p>
                {detail.signatureDataUrl && detail.signatureDataUrl !== '__HAS_SIGNATURE__' ? (
                  <img src={detail.signatureDataUrl} alt="İmza" className="max-h-32 rounded-lg border border-slate-600 bg-white p-2" />
                ) : (
                  <p className="text-slate-500">İmza yok</p>
                )}
                <p className="text-xs text-slate-500 mt-1">{new Date(detail.signedAt).toLocaleString('tr-TR')}</p>
              </div>
              {detail.status === 'pending' ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    disabled={actionId === detail.id}
                    onClick={() => {
                      setDetail(null);
                      setApproveTarget(detail);
                    }}
                    className="flex-1 min-w-[140px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                  >
                    <UserPlus className="w-4 h-4" /> Onayla ve öğrenci ekle
                  </button>
                  <button type="button" onClick={() => handleStatus(detail.id, 'rejected')} className="px-4 py-2.5 rounded-xl border border-rose-500/50 text-rose-400 font-bold text-sm">
                    Reddet
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {shareOpen ? (
        <div className="modal-overlay z-50" onClick={() => setShareOpen(false)}>
          <div className="modal-panel max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#1e293b] border border-slate-600/80 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/80 bg-slate-800/50">
              <h3 className="text-base font-black text-white">Başvuru Formu Paylaş</h3>
              <button type="button" onClick={() => setShareOpen(false)} className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex border-b border-slate-700/80">
              {([
                { id: 'link' as const, label: 'Link Kopyala', icon: Link2 },
                { id: 'whatsapp' as const, label: 'WhatsApp', icon: MessageCircle },
                { id: 'qr' as const, label: 'QR Code', icon: QrCode },
              ]).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setShareTab(id)}
                  className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-1.5 px-2 py-3.5 text-xs sm:text-sm font-bold transition-colors ${
                    shareTab === id
                      ? 'text-indigo-400 border-b-2 border-indigo-500 bg-indigo-500/10'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800/50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-center leading-tight">{label}</span>
                </button>
              ))}
            </div>

            <div className="p-6 min-h-[180px]">
              {shareTab === 'link' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-400">Form linkini kopyalayıp paylaşın.</p>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={formUrl}
                      className="flex-1 px-4 py-2.5 rounded-xl border border-slate-600 bg-slate-900/80 text-slate-200 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={copyLink}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold inline-flex items-center gap-2 shrink-0"
                    >
                      <Copy className="w-4 h-4" />
                      {copied ? 'Kopyalandı' : 'Kopyala'}
                    </button>
                  </div>
                </div>
              )}

              {shareTab === 'whatsapp' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-400">
                    Numarayı yazın; WhatsApp açılır ve başvuru linki hazır mesaj olarak gelir.
                  </p>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wide">
                      Telefon Numarası <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="tel"
                      value={whatsappPhone}
                      onChange={(e) => {
                        setWhatsappPhone(e.target.value);
                        if (whatsappPhoneError) setWhatsappPhoneError('');
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && handleWhatsAppSend()}
                      placeholder="05551234567"
                      className={`w-full px-4 py-3 rounded-xl border bg-slate-900/80 text-white text-sm outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500/50 ${
                        whatsappPhoneError ? 'border-rose-500/60' : 'border-slate-600'
                      }`}
                      inputMode="tel"
                      autoFocus
                    />
                    {whatsappPhoneError ? (
                      <p className="text-xs text-rose-400 font-medium">{whatsappPhoneError}</p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Başvuru formu bu numaraya WhatsApp üzerinden iletilecektir.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleWhatsAppSend}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg"
                  >
                    <Send className="w-4 h-4" /> WhatsApp ile Gönder
                  </button>
                </div>
              )}

              {shareTab === 'qr' && (
                <div className="flex flex-col items-center gap-4">
                  <p className="text-sm text-slate-400 text-center">QR kodu okutarak forma gidilir.</p>
                  <div className="p-4 bg-white rounded-xl">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(formUrl)}`}
                      alt="Başvuru formu QR kodu"
                      width={200}
                      height={200}
                      className="block"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono break-all text-center max-w-full px-2">{formUrl}</p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-700/80 bg-slate-800/30">
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-600 text-slate-300 text-sm font-bold hover:bg-slate-700/50"
              >
                <X className="w-4 h-4" /> İptal
              </button>
              {shareTab === 'link' && (
                <button
                  type="button"
                  onClick={() => { copyLink(); setShareOpen(false); }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold"
                >
                  <Copy className="w-4 h-4" /> Kopyala
                </button>
              )}
              {shareTab === 'qr' && (
                <a
                  href={formUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold"
                >
                  Formu Aç
                </a>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ApplicationApproveModal
        app={approveTarget}
        clubName={clubName}
        lockBranchOffice={!!clubName?.trim()}
        loading={!!approveTarget && actionId === approveTarget.id}
        onClose={() => {
          if (actionId) return;
          setApproveTarget(null);
        }}
        onConfirm={async (form) => {
          if (!approveTarget) return;
          await handleApproveToStudent(approveTarget, form);
        }}
      />

      {approvedCredentials ? (
        <div className="modal-overlay z-[60]" onClick={() => setApprovedCredentials(null)}>
          <div className="modal-panel max-w-md rounded-t-2xl sm:rounded-2xl bg-[#1e293b] border border-emerald-500/30 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/80 bg-emerald-500/10">
              <div>
                <h3 className="text-base font-black text-white">Öğrenci Kaydı Oluşturuldu</h3>
                <p className="text-xs text-slate-400 mt-0.5">{approvedCredentials.name} · {approvedCredentials.applicationNo}</p>
              </div>
              <button type="button" onClick={() => setApprovedCredentials(null)} className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-300">
                Başvuru onaylandı. Aşağıdaki giriş bilgilerini öğrenci/veli ile paylaşın.
              </p>
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase font-bold">Kullanıcı adı</span>
                    <p className="font-mono text-white mt-0.5">{approvedCredentials.username}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase font-bold">Şifre</span>
                    <p className="font-mono text-white mt-0.5">{approvedCredentials.password}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const text = `Kullanıcı adı: ${approvedCredentials.username}\nŞifre: ${approvedCredentials.password}`;
                    void navigator.clipboard?.writeText(text).then(() => {
                      setCredsCopied(true);
                      setTimeout(() => setCredsCopied(false), 2000);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {credsCopied ? 'Kopyalandı' : 'Giriş bilgilerini kopyala'}
                </button>
                <p className="text-[10px] text-slate-500">Şifre yalnızca bu ekranda gösterilir; kapatmadan önce kaydedin.</p>
              </div>
              <button
                type="button"
                onClick={() => setApprovedCredentials(null)}
                className="w-full py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm font-bold"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ApplicationsAdmin;
