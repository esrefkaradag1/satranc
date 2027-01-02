import React from 'react';

/** Yorumun hangi hamleye ait olduğunu gösterir: renk taşı + "12. Af3" / "12... Ac6" */
export const CommentMoveTag: React.FC<{ white: boolean; moveNumber: number; san?: React.ReactNode }> = ({ white, moveNumber, san }) => (
  <span className="not-italic font-bold text-slate-100 mr-1.5 whitespace-nowrap">
    <span
      className={`inline-block w-2.5 h-2.5 rounded-full mr-1 align-baseline border ${white ? 'bg-white border-white' : 'bg-slate-950 border-slate-400'}`}
      role="img"
      aria-label={white ? 'Beyazın hamlesi' : 'Siyahın hamlesi'}
      title={white ? 'Beyazın hamlesi' : 'Siyahın hamlesi'}
    />
    {moveNumber}{white ? '.' : '...'}{san ? <> {san}</> : null}
  </span>
);
