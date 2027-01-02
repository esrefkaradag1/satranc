import React, { Suspense, useEffect, useState } from 'react';
import {
  Lock,
  User,
  Shield,
  UserCircle,
  Loader2,
  ArrowRight,
  Trophy,
  GraduationCap,
} from 'lucide-react';
import type { MemberLoginResult } from '../types';
import { MIN_MEMBER_PASSWORD_LENGTH, memberPasswordProblem } from '../lib/memberPasswordRules.mjs';
import { useApp } from '../AppContext';
import { isServerMode } from '../apiConfig';
import { apiParentLogin } from '../services/backendApi';
import { useDashboard3DEnabled } from './dashboard/useDashboard3D';
import { SatrancEduLogo } from './brand/SatrancEduLogo';

const LoginScene3D = React.lazy(() => import('./login/LoginScene3D'));

type PublicTab = 'coach' | 'club' | 'parent' | 'student';
type Tab = PublicTab | 'admin';

const PUBLIC_TAB_CONFIG: { id: PublicTab; label: string; desc: string }[] = [
  { id: 'parent', label: 'Veli', desc: 'Öğrenci takibi ve iletişim' },
  { id: 'student', label: 'Öğrenci', desc: 'Ders, ödev ve bulmaca' },
  { id: 'coach', label: 'Antrenör', desc: 'Eğitim ve öğrenci işleri' },
  { id: 'club', label: 'Kulüp', desc: 'Şube ve personel yönetimi' },
];

const TAB_ICON: Record<PublicTab, React.ComponentType<{ className?: string }>> = {
  parent: User,
  student: GraduationCap,
  coach: UserCircle,
  club: Shield,
};

/** Her giriş türü için net, ayrı yönerge. */
const TAB_HELP: Partial<Record<PublicTab, { title: string; lines: string[] }>> = {
  parent: {
    title: 'Veli girişi',
    lines: ['Kullanıcı: öğrenci no veya veli telefonu', 'İlk giriş: telefonunuzun son 4 hanesini yazın, ardından kendi şifrenizi belirleyin'],
  },
  student: {
    title: 'Öğrenci girişi',
    lines: ['Kullanıcı: kullanıcı adı veya öğrenci no', 'Şifre: öğrenciye verilen kendi şifresi'],
  },
};

const ADMIN_TAB_META = { id: 'admin' as const, label: 'Yönetim', desc: 'Kurumsal yönetim paneli' };

const THEME: Record<
  Tab,
  {
    accent: string;
    glow: string;
    btn: string;
    btnHover: string;
    ring: string;
    tabActive: string;
    icon: string;
  }
> = {
  parent: {
    accent: '#6366f1',
    glow: 'rgba(99,102,241,0.35)',
    btn: 'bg-indigo-600',
    btnHover: 'hover:bg-indigo-500',
    ring: 'focus-within:ring-indigo-500/30 focus-within:border-indigo-400/60',
    tabActive: 'bg-indigo-600/90 text-white shadow-lg shadow-indigo-500/25',
    icon: 'text-indigo-400',
  },
  student: {
    accent: '#14b8a6',
    glow: 'rgba(20,184,166,0.35)',
    btn: 'bg-teal-600',
    btnHover: 'hover:bg-teal-500',
    ring: 'focus-within:ring-teal-500/30 focus-within:border-teal-400/60',
    tabActive: 'bg-teal-600/90 text-white shadow-lg shadow-teal-500/25',
    icon: 'text-teal-400',
  },
  admin: {
    accent: '#8b5cf6',
    glow: 'rgba(139,92,246,0.35)',
    btn: 'bg-violet-600',
    btnHover: 'hover:bg-violet-500',
    ring: 'focus-within:ring-violet-500/30 focus-within:border-violet-400/60',
    tabActive: 'bg-violet-600/90 text-white shadow-lg shadow-violet-500/25',
    icon: 'text-violet-400',
  },
  coach: {
    accent: '#f59e0b',
    glow: 'rgba(245,158,11,0.35)',
    btn: 'bg-amber-500',
    btnHover: 'hover:bg-amber-400',
    ring: 'focus-within:ring-amber-500/30 focus-within:border-amber-400/60',
    tabActive: 'bg-amber-500/90 text-white shadow-lg shadow-amber-500/25',
    icon: 'text-amber-400',
  },
  club: {
    accent: '#10b981',
    glow: 'rgba(16,185,129,0.35)',
    btn: 'bg-emerald-600',
    btnHover: 'hover:bg-emerald-500',
    ring: 'focus-within:ring-emerald-500/30 focus-within:border-emerald-400/60',
    tabActive: 'bg-emerald-600/90 text-white shadow-lg shadow-emerald-500/25',
    icon: 'text-emerald-400',
  },
};

const labelCls = 'block text-[10px] font-bold text-slate-400 uppercase tracking-[0.14em] mb-2';

type LoginProps = {
  /** `/yonetim` — yalnızca yönetim parolası girişi */
  adminOnly?: boolean;
  /** Public front’tan gelen sekme (`#/giris/veli` vb.) */
  initialTab?: PublicTab;
};

const Login = ({ adminOnly = false, initialTab }: LoginProps) => {
  const { loginAdmin, loginCoach, loginClub, loginParent, loginStudent, setAuthWithStudent, initialDataLoaded } = useApp();
  const webgl3d = useDashboard3DEnabled();

  const [tab, setTab] = useState<Tab>(adminOnly ? 'admin' : (initialTab ?? 'parent'));
  const theme = THEME[tab];

  useEffect(() => {
    if (adminOnly) {
      setTab('admin');
      return;
    }
    if (initialTab) setTab(initialTab);
  }, [adminOnly, initialTab]);

  const [adminPassword, setAdminPassword] = useState('');
  const [coachPassword, setCoachPassword] = useState('');
  const [coachIdentifier, setCoachIdentifier] = useState('');
  const [clubUsername, setClubUsername] = useState('');
  const [clubPassword, setClubPassword] = useState('');

  const [parentIdOrPhone, setParentIdOrPhone] = useState('');
  const [parentPin, setParentPin] = useState('');
  const [studentIdOrPhone, setStudentIdOrPhone] = useState('');
  const [studentPin, setStudentPin] = useState('');
  const [adminError, setAdminError] = useState('');
  const [coachError, setCoachError] = useState('');
  const [clubError, setClubError] = useState('');
  const [parentError, setParentError] = useState('');
  const [studentError, setStudentError] = useState('');
  const [parentLoading, setParentLoading] = useState(false);
  const [studentLoading, setStudentLoading] = useState(false);
  const [clubLoading, setClubLoading] = useState(false);
  const [setup, setSetup] = useState<{ role: 'parent' | 'student'; identifier: string; pin: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordAgain, setNewPasswordAgain] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);

  const clearErrors = () => {
    setSetup(null);
    setAdminError('');
    setCoachError('');
    setClubError('');
    setParentError('');
    setStudentError('');
  };

  const inputWrap = `flex rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-md overflow-hidden transition-all duration-300 focus-within:shadow-[0_0_20px_rgba(99,102,241,0.15)] ${theme.ring}`;
  const inputInner = 'flex-1 min-w-0 py-3 px-4 bg-transparent border-0 text-white placeholder:text-slate-500 outline-none text-sm font-medium';
  const iconSlot = 'flex items-center justify-center w-11 shrink-0 text-slate-400 border-r border-white/[0.08] bg-white/[0.02]';

  /** Sunucu hatası (deneme sınırı, yapılandırma eksik) açıklayıcı mesajla gösterilir. */
  const loginErrorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    try {
      if (await loginAdmin(adminPassword)) return;
      setAdminError('Yanlış parola. Lütfen tekrar deneyin.');
    } catch (err) {
      setAdminError(loginErrorText(err, 'Giriş yapılamadı.'));
    }
  };

  const handleCoachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCoachError('');
    try {
      if (await loginCoach(coachIdentifier, coachPassword)) return;
      setCoachError('E-posta/ad veya şifre hatalı.');
    } catch (err) {
      setCoachError(loginErrorText(err, 'Giriş yapılamadı.'));
    }
  };

  const handleClubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClubError('');
    if (!initialDataLoaded) {
      setClubError('Veriler yükleniyor, lütfen birkaç saniye bekleyin.');
      return;
    }
    setClubLoading(true);
    try {
      if (await loginClub(clubUsername, clubPassword)) return;
      setClubError('Kullanıcı adı veya parola hatalı.');
    } catch (err) {
      setClubError(loginErrorText(err, 'Giriş yapılamadı.'));
    } finally {
      setClubLoading(false);
    }
  };

  /** İlk giriş: bilgi doğru ama hesapta kişisel şifre yok → panel açılmadan önce şifre belirlenir. */
  const startPasswordSetup = (role: 'parent' | 'student', identifier: string, pin: string) => {
    setSetup({ role, identifier, pin });
    setNewPassword('');
    setNewPasswordAgain('');
    setSetupError('');
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setup) return;
    const problem = memberPasswordProblem(newPassword, [setup.identifier]);
    if (problem) {
      setSetupError(problem);
      return;
    }
    if (newPassword.trim() !== newPasswordAgain.trim()) {
      setSetupError('İki şifre aynı değil. Tekrar yazın.');
      return;
    }
    setSetupError('');
    setSetupLoading(true);
    try {
      const login = setup.role === 'parent' ? loginParent : loginStudent;
      const result = await login(setup.identifier, setup.pin, newPassword);
      if (result === true) return;
      setSetupError(result === 'inactive'
        ? 'Hesabınız pasiftir. Sisteme giriş yapamazsınız.'
        : 'Şifre kaydedilemedi. Geri dönüp tekrar giriş yapın.');
    } catch (err) {
      setSetupError(loginErrorText(err, 'Şifre kaydedilemedi.'));
    } finally {
      setSetupLoading(false);
    }
  };

  const handleParentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setParentError('');
    if (!initialDataLoaded) {
      setParentError('Veriler yükleniyor, lütfen birkaç saniye bekleyin.');
      return;
    }
    if (isServerMode()) {
      setParentLoading(true);
      try {
        const r = await apiParentLogin(parentIdOrPhone, parentPin);
        if (r && 'error' in r) {
          setParentError(r.error);
          setParentLoading(false);
          return;
        }
        if (r && 'studentId' in r) {
          setAuthWithStudent({ role: 'parent', studentId: r.studentId }, r.student);
          return;
        }
      } catch {
        /* ignore */
      }
      let local: MemberLoginResult;
      try {
        local = await loginParent(parentIdOrPhone, parentPin);
      } catch (err) {
        setParentError(loginErrorText(err, 'Giriş yapılamadı.'));
        setParentLoading(false);
        return;
      }
      if (local === true) return;
      if (local === 'set-password') {
        startPasswordSetup('parent', parentIdOrPhone, parentPin);
        setParentLoading(false);
        return;
      }
      if (local === 'inactive') {
        setParentError('Hesabınız pasiftir. Sisteme giriş yapamazsınız.');
        setParentLoading(false);
        return;
      }
      setParentLoading(false);
      setParentError('Giriş başarısız. Bilgilerinizi kontrol edip tekrar deneyin.');
      return;
    }
    setParentLoading(true);
    try {
      const local = await loginParent(parentIdOrPhone, parentPin);
      if (local === true) return;
      if (local === 'set-password') {
        startPasswordSetup('parent', parentIdOrPhone, parentPin);
        return;
      }
      if (local === 'inactive') {
        setParentError('Hesabınız pasiftir. Sisteme giriş yapamazsınız.');
        return;
      }
      setParentError('Öğrenci bulunamadı veya şifre hatalı. Şifrenizi unuttuysanız kulübünüzden sıfırlamasını isteyin.');
    } catch (err) {
      setParentError(loginErrorText(err, 'Giriş yapılamadı.'));
    } finally {
      setParentLoading(false);
    }
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentError('');
    if (!initialDataLoaded) {
      setStudentError('Veriler yükleniyor, lütfen birkaç saniye bekleyin.');
      return;
    }
    if (isServerMode()) {
      setStudentLoading(true);
      try {
        const r = await apiParentLogin(studentIdOrPhone, studentPin);
        if (r && 'error' in r) {
          setStudentError(r.error);
          setStudentLoading(false);
          return;
        }
        if (r && 'studentId' in r) {
          setAuthWithStudent({ role: 'student', studentId: r.studentId }, r.student);
          setStudentLoading(false);
          return;
        }
      } catch {
        /* ignore */
      }
      let local: MemberLoginResult;
      try {
        local = await loginStudent(studentIdOrPhone, studentPin);
      } catch (err) {
        setStudentError(loginErrorText(err, 'Giriş yapılamadı.'));
        setStudentLoading(false);
        return;
      }
      if (local === true) return;
      if (local === 'set-password') {
        startPasswordSetup('student', studentIdOrPhone, studentPin);
        setStudentLoading(false);
        return;
      }
      if (local === 'inactive') {
        setStudentError('Hesabınız pasiftir. Sisteme giriş yapamazsınız.');
        setStudentLoading(false);
        return;
      }
      setStudentLoading(false);
      setStudentError('Giriş başarısız.');
      return;
    }
    setStudentLoading(true);
    try {
      const local = await loginStudent(studentIdOrPhone, studentPin);
      if (local === true) return;
      if (local === 'set-password') {
        startPasswordSetup('student', studentIdOrPhone, studentPin);
        return;
      }
      if (local === 'inactive') {
        setStudentError('Hesabınız pasiftir. Sisteme giriş yapamazsınız.');
        return;
      }
      setStudentError('Öğrenci bulunamadı veya şifre/PIN hatalı.');
    } catch (err) {
      setStudentError(loginErrorText(err, 'Giriş yapılamadı.'));
    } finally {
      setStudentLoading(false);
    }
  };

  const activeTabMeta = adminOnly ? ADMIN_TAB_META : PUBLIC_TAB_CONFIG.find((t) => t.id === tab)!;

  const ErrorMsg = ({ msg }: { msg: string }) => (
    <p className="text-sm text-rose-400 font-medium flex items-center gap-2 px-1">
      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
      {msg}
    </p>
  );

  const SubmitBtn = ({
    loading,
    label,
  }: {
    loading?: boolean;
    label: string;
  }) => (
    <button
      type="submit"
      disabled={loading}
      className={`w-full py-3.5 rounded-xl ${theme.btn} ${theme.btnHover} text-white font-bold text-sm transition-all duration-300 flex items-center justify-center gap-2 shadow-lg disabled:opacity-70 hover:-translate-y-0.5 active:translate-y-0`}
      style={{ boxShadow: `0 12px 40px -8px ${theme.glow}` }}
    >
      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowRight className="w-5 h-5" />}
      {loading ? 'Giriş yapılıyor...' : label}
    </button>
  );

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#060912]">
      {/* 3D arka plan */}
      {webgl3d && (
        <Suspense fallback={null}>
          <LoginScene3D accent={theme.accent} className="fixed inset-0 z-0 w-full h-full" />
        </Suspense>
      )}

      {/* Gradient overlay */}
      <div
        className="fixed inset-0 z-[1] pointer-events-none"
        style={{
          background: webgl3d
            ? `radial-gradient(ellipse 90% 70% at 70% 50%, rgba(6,9,18,0.55) 0%, rgba(6,9,18,0.82) 45%, rgba(6,9,18,0.95) 100%),
               radial-gradient(ellipse 50% 60% at 20% 50%, ${theme.glow.replace('0.35', '0.12')} 0%, transparent 70%)`
            : `radial-gradient(ellipse 80% 60% at 50% 0%, ${theme.glow.replace('0.35', '0.2')} 0%, transparent 55%),
               linear-gradient(180deg, #0a0f1e 0%, #060912 100%)`,
        }}
        aria-hidden
      />

      <div className="relative z-10 min-h-screen grid lg:grid-cols-[1fr_520px] xl:grid-cols-[1fr_560px]">
        {/* Sol: marka paneli */}
        <aside className="hidden lg:flex flex-col justify-between p-10 xl:p-14 min-h-screen">
          <div>
            <div className="mb-8">
              <SatrancEduLogo variant="full" />
            </div>
            <h1 className="text-4xl xl:text-5xl font-black text-white leading-[1.1] tracking-tight max-w-md">
              Geleceğin
              <span className="block mt-1 bg-gradient-to-r from-indigo-300 via-violet-300 to-amber-300 bg-clip-text text-transparent">
                satranç şampiyonları
              </span>
              burada yetişiyor.
            </h1>
            <p className="text-slate-400 text-sm mt-5 max-w-sm leading-relaxed">
              Dersler, ödevler, turnuvalar ve performans takibi — tek platformda.
            </p>
          </div>

          <div className="space-y-3 max-w-sm">
            {[
              { icon: GraduationCap, text: 'Canlı ders ve müfredat takibi' },
              { icon: Trophy, text: 'Turnuva ve lider tablosu' },
              { icon: Shield, text: 'Güvenli çok rollü giriş sistemi' },
            ].map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-3 text-sm text-slate-400">
                <div className="w-8 h-8 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-slate-300" />
                </div>
                {text}
              </div>
            ))}
          </div>
        </aside>

        {/* Sağ: giriş kartı */}
        <main className="flex flex-col justify-center min-h-screen p-4 sm:p-8 lg:p-10 lg:border-l border-white/[0.06] bg-[#060912]/40 backdrop-blur-xl">
          <div className="w-full max-w-md mx-auto">
            {/* Mobil başlık */}
            <div className="lg:hidden text-center mb-8">
              <div className="inline-flex justify-center mb-4">
                <SatrancEduLogo variant="full" />
              </div>
              <h2 className="text-2xl font-black text-white">{adminOnly ? 'Yönetim Girişi' : 'Hoş Geldiniz'}</h2>
              <p className="text-slate-500 text-sm mt-1">{adminOnly ? activeTabMeta.desc : 'Hesabınıza giriş yapın'}</p>
            </div>

            <div className="hidden lg:block mb-8">
              <h2 className="text-2xl font-black text-white">{adminOnly ? 'Yönetim Girişi' : 'Giriş Yap'}</h2>
              <p className="text-slate-500 text-sm mt-1">{activeTabMeta.desc}</p>
            </div>

            {!adminOnly ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-6">
              {PUBLIC_TAB_CONFIG.map(({ id, label }) => {
                const Icon = TAB_ICON[id];
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTab(id);
                      clearErrors();
                    }}
                    aria-pressed={active}
                    className={`flex flex-col items-center justify-center gap-1.5 px-2 py-3 rounded-xl border text-xs font-bold transition-all duration-300 ${
                      active
                        ? `${THEME[id].tabActive} border-white/25 shadow-lg scale-[1.03]`
                        : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    {label}
                  </button>
                );
              })}
            </div>
            ) : null}

            {/* Form kartı */}
            <div
              className="rounded-2xl border border-white/[0.08] bg-white/[0.03] backdrop-blur-2xl overflow-hidden shadow-2xl transition-all duration-500"
              style={{ boxShadow: `0 24px 80px -20px ${theme.glow}, inset 0 1px 0 rgba(255,255,255,0.06)` }}
            >
              <div className="h-0.5 w-full transition-all duration-500" style={{ background: `linear-gradient(90deg, transparent, ${theme.accent}, transparent)` }} />
              {!adminOnly && !setup && TAB_HELP[tab as PublicTab] ? (
                <div className="mx-6 sm:mx-8 mt-6 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3">
                  <p className="text-sm font-black text-white">{TAB_HELP[tab as PublicTab]!.title}</p>
                  {TAB_HELP[tab as PublicTab]!.lines.map((l) => (
                    <p key={l} className="text-xs text-slate-300 mt-1 leading-snug">{l}</p>
                  ))}
                </div>
              ) : null}

              {setup && (
                <form onSubmit={handleSetupSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <h3 className="text-lg font-black text-white">Şifrenizi belirleyin</h3>
                    <p className="text-sm text-slate-300 mt-1 leading-snug">
                      Bu hesabın henüz kişisel şifresi yok. Belirledikten sonra yalnızca bu şifreyle girilir,
                      telefonun son 4 hanesi artık geçmez.
                    </p>
                  </div>
                  <input type="text" name="username" value={setup.identifier} readOnly autoComplete="username" className="hidden" />
                  <div>
                    <label htmlFor="yeni-sifre" className={labelCls}>Yeni şifre</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input id="yeni-sifre" type="password" autoFocus value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={`En az ${MIN_MEMBER_PASSWORD_LENGTH} karakter`} className={inputInner} autoComplete="new-password" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="yeni-sifre-tekrar" className={labelCls}>Yeni şifre (tekrar)</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input id="yeni-sifre-tekrar" type="password" value={newPasswordAgain} onChange={(e) => setNewPasswordAgain(e.target.value)} placeholder="Aynı şifreyi yazın" className={inputInner} autoComplete="new-password" />
                    </div>
                  </div>
                  {setupError && <ErrorMsg msg={setupError} />}
                  <SubmitBtn loading={setupLoading} label="Şifreyi kaydet ve gir" />
                  <button type="button" onClick={() => setSetup(null)} className="w-full text-sm font-bold text-slate-400 hover:text-white transition-colors">
                    Geri dön
                  </button>
                </form>
              )}

              {!setup && tab === 'parent' && (
                <form onSubmit={handleParentSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <label className={labelCls}>Öğrenci No veya Veli Telefonu</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><User className="w-4 h-4" /></div>
                      <input type="text" value={parentIdOrPhone} onChange={(e) => setParentIdOrPhone(e.target.value)} placeholder="Örn: 1 veya 5XX XXX XX XX" className={inputInner} autoComplete="username" />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Şifre</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input type="password" value={parentPin} onChange={(e) => setParentPin(e.target.value)} placeholder="••••" className={inputInner} autoComplete="current-password" />
                    </div>
                  </div>
                  {parentError && <ErrorMsg msg={parentError} />}
                  <SubmitBtn loading={parentLoading} label="Veli Girişi" />
                </form>
              )}

              {!setup && tab === 'student' && (
                <form onSubmit={handleStudentSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <label className={labelCls}>Kullanıcı adı veya öğrenci no</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><UserCircle className="w-4 h-4" /></div>
                      <input type="text" value={studentIdOrPhone} onChange={(e) => setStudentIdOrPhone(e.target.value)} placeholder="Giriş bilgisi" className={inputInner} autoComplete="username" />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Öğrenci şifresi</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input type="password" value={studentPin} onChange={(e) => setStudentPin(e.target.value)} placeholder="••••" className={inputInner} autoComplete="current-password" />
                    </div>
                  </div>
                  {studentError && <ErrorMsg msg={studentError} />}
                  <SubmitBtn loading={studentLoading} label="Öğrenci Girişi" />
                </form>
              )}

              {tab === 'coach' && (
                <form onSubmit={handleCoachSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <label className={labelCls}>E-posta, ad veya telefon</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><User className="w-4 h-4" /></div>
                      <input type="text" value={coachIdentifier} onChange={(e) => setCoachIdentifier(e.target.value)} placeholder="ornek@email.com" className={inputInner} autoComplete="username" />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Şifre</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input type="password" value={coachPassword} onChange={(e) => setCoachPassword(e.target.value)} placeholder="••••" className={inputInner} autoComplete="current-password" />
                    </div>
                  </div>
                  {coachError && <ErrorMsg msg={coachError} />}
                  <SubmitBtn label="Antrenör Girişi" />
                </form>
              )}

              {tab === 'club' && (
                <form onSubmit={handleClubSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <label className={labelCls}>Kullanıcı adı</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><User className="w-4 h-4" /></div>
                      <input
                        type="text"
                        value={clubUsername}
                        onChange={(e) => setClubUsername(e.target.value)}
                        placeholder="ornek-kulup"
                        className={inputInner}
                        autoComplete="username"
                      />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Parola</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input type="password" value={clubPassword} onChange={(e) => setClubPassword(e.target.value)} placeholder="••••" className={inputInner} autoComplete="current-password" />
                    </div>
                  </div>
                  {clubError && <ErrorMsg msg={clubError} />}
                  <SubmitBtn label="Kulüp Girişi" loading={clubLoading} />
                </form>
              )}

              {(adminOnly || tab === 'admin') && (
                <form onSubmit={handleAdminSubmit} className="p-6 sm:p-8 space-y-5">
                  <div>
                    <label className={labelCls}>Yönetim parolası</label>
                    <div className={inputWrap}>
                      <div className={iconSlot}><Lock className="w-4 h-4" /></div>
                      <input type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="••••" className={inputInner} autoComplete="current-password" />
                    </div>
                  </div>
                  {adminError && <ErrorMsg msg={adminError} />}
                  <SubmitBtn label="Yönetime Giriş" />
                </form>
              )}
            </div>

            {adminOnly ? (
              <p className="text-center text-slate-600 text-[11px] mt-6 leading-relaxed max-w-sm mx-auto">
                Veli veya öğrenci girişi için{' '}
                <a href="/" className="text-violet-400 hover:text-violet-300 font-semibold underline underline-offset-2">
                  ana giriş sayfasına
                </a>{' '}
                dönün.
              </p>
            ) : (
            <p className="text-center text-slate-600 text-[11px] mt-6 leading-relaxed max-w-sm mx-auto space-y-2">
              <span className="block">
                Veli ve öğrenci hesapları ayrıdır: doğru sekmeyi seçerek kendi bilgilerinizle giriş yapın.
              </span>
              <a
                href="#/"
                className="inline-flex text-amber-400/90 hover:text-amber-300 font-semibold underline underline-offset-2"
              >
                ← Ana sayfa (satrancedu.com)
              </a>
            </p>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default Login;
