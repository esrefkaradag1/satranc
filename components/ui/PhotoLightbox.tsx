import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/** Küçük fotoğrafı tıklanınca tam ekranda büyütür (Esc veya dışına tıklayınca kapanır). */
export const PhotoLightbox: React.FC<{
  src?: string | null;
  alt: string;
  className?: string;
  children: React.ReactNode;
}> = ({ src, alt, className, children }) => {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!src) return <div className={className}>{children}</div>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${className ?? ''} cursor-zoom-in`} aria-label={`${alt} fotoğrafını büyüt`}>
        {children}
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={alt} onClick={() => setOpen(false)} className="fixed inset-0 z-[200] bg-black/85 flex flex-col items-center justify-center gap-4 p-4">
          <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} className="max-w-full max-h-[80vh] rounded-2xl object-contain" />
          <p className="text-sm font-semibold text-white">{alt}</p>
          <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>,
        document.body,
      )}
    </>
  );
};
