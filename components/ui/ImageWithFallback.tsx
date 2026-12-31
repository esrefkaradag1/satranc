import React, { useEffect, useState } from 'react';

/** Görsel yüklenemezse (silinmiş dosya vb.) kırık simge yerine yedek içeriği gösterir. */
export function ImageWithFallback({ src, fallback, ...rest }: React.ImgHTMLAttributes<HTMLImageElement> & { fallback: React.ReactNode }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (!src || broken) return <>{fallback}</>;
  return <img {...rest} src={src} onError={() => setBroken(true)} />;
}
