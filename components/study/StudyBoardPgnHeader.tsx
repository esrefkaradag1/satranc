import React from 'react';
import type { StudyBoardPgnDisplay } from '../../lib/studyPgnTags';
import type { BoardOrientation } from '../chess/ChessBoardFrame';

type Props = {
  display: StudyBoardPgnDisplay;
  boardOrientation?: BoardOrientation;
  /** player-top/bottom = tahta kenarındaki renk etiketi */
  variant: 'player-top' | 'player-bottom';
  className?: string;
};

function playerForEdge(
  display: StudyBoardPgnDisplay,
  orientation: BoardOrientation,
  edge: 'top' | 'bottom',
): { title: string | null; name: string | null } {
  const whiteSide = { title: display.whiteTitle, name: display.white };
  const blackSide = { title: display.blackTitle, name: display.black };
  /** Beyaz perspektif: üst = siyah, alt = beyaz. Siyah perspektif: tersi. */
  const topPlayer = orientation === 'white' ? blackSide : whiteSide;
  const bottomPlayer = orientation === 'white' ? whiteSide : blackSide;
  return edge === 'top' ? topPlayer : bottomPlayer;
}

function PlayerLabel({
  title,
  name,
  white,
}: {
  title: string | null;
  name: string | null;
  white: boolean;
}) {
  if (!title && !name) return null;
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span
        className={`w-2.5 h-2.5 rounded-full shrink-0 border ${white ? 'bg-white border-white' : 'bg-slate-950 border-slate-400'}`}
        role="img"
        aria-label={white ? 'Beyaz' : 'Siyah'}
      />
      {title ? (
        <span className="text-amber-300 font-bold shrink-0">{title}</span>
      ) : null}
      {name ? (
        <span className="text-slate-100 font-semibold truncate min-w-0">{name}</span>
      ) : null}
    </div>
  );
}

export const StudyBoardPgnHeader: React.FC<Props> = ({
  display,
  boardOrientation = 'white',
  variant,
  className = '',
}) => {
  const edge = variant === 'player-top' ? 'top' : 'bottom';
  const player = playerForEdge(display, boardOrientation, edge);
  if (!player.title && !player.name) return null;

  return (
    <div className={`flex items-center min-w-0 px-1 py-1.5 text-[13px] leading-tight ${className}`}>
      <PlayerLabel title={player.title} name={player.name} white={(edge === 'top') === (boardOrientation === 'black')} />
    </div>
  );
};
