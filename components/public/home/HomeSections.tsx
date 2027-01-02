import React, { useRef } from 'react';

type Role = { id: string; label: string; title: string; body: string; image: string; alt: string };

/** Görseller örnek (kurgu) verilerle alınmış gerçek panel ekranlarıdır. */
export const ROLES: Role[] = [
  {
    id: 'antrenor',
    label: 'Antrenör',
    title: 'Dersi hazırlar, verir, ölçer.',
    body: 'Soru kütüphanesinden çalışma kağıdı çıkarır, canlı dersi açar, ödev gönderir ve kimin nerede takıldığını görür.',
    image: '/site/panel-antrenor.webp',
    alt: 'Antrenör panelinde diyagramlı çalışma kağıdı ekranı',
  },
  {
    id: 'ogrenci',
    label: 'Öğrenci',
    title: 'Evde de tahtanın başında kalır.',
    body: 'Derse katılır, seviyesine uygun bulmaca çözer, turnuvada oynar ve lider tablosunda yerini izler.',
    image: '/site/panel-ogrenci.webp',
    alt: 'Öğrenci panelinin özet ekranı',
  },
  {
    id: 'veli',
    label: 'Veli',
    title: 'Sormadan bilir.',
    body: 'Yoklama, ödev, gelişim ve aidat bilgisi tek ekrandadır. Önemli olanlar bildirim olarak gelir.',
    image: '/site/panel-veli.webp',
    alt: 'Veli panelinde yoklama geçmişi ekranı',
  },
  {
    id: 'kulup',
    label: 'Kulüp',
    title: 'Şubenin tamamını görür.',
    body: 'Öğrenci, antrenör, turnuva ve kasa durumunu izler; antrenörlerinin hangi menüyü göreceğine karar verir.',
    image: '/site/panel-kulup.webp',
    alt: 'Kulüp panelinin ana ekranı',
  },
  {
    id: 'yonetici',
    label: 'Yönetici',
    title: 'Kuralları koyar.',
    body: 'Kulüpleri açar, rolleri ve izinleri belirler. Her hesap yalnızca kendisine açılan ekranları görür.',
    image: '/site/panel-yonetici.webp',
    alt: 'Yönetici panelinde rol ve izin ekranı',
  },
];

/** Panel seçici: 3D sahnede ekranları, düz görünümde görseli değiştirir. */
export const RoleTabs: React.FC<{ index: number; onIndex: (i: number) => void }> = ({ index, onIndex }) => {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + ROLES.length) % ROLES.length;
    onIndex(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="hs-tabs" role="tablist" aria-label="Paneller" onKeyDown={onKeyDown}>
      {ROLES.map((r, i) => (
        <button
          key={r.id}
          ref={(el) => {
            tabs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={`rol-${r.id}`}
          aria-selected={i === index}
          aria-controls="rol-panel"
          tabIndex={i === index ? 0 : -1}
          onClick={() => onIndex(i)}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
};
