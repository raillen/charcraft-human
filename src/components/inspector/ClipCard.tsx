import React, { memo, useEffect, useState } from 'react';
import {
  THUMB_GRID,
  THUMB_HEAD_INDEX,
  THUMB_NECK_INDEX,
  THUMB_SEGMENTS,
  thumbJoint,
  type ClipThumbnail,
} from '../../engine/animation/cinevva/thumbnails';

interface StickFigureProps {
  frame: readonly number[];
  active: boolean;
}

const SIDE_COLORS = {
  near: ['#334155', '#0f766e', '#b45309'],
  far: ['#94a3b8', '#5eada3', '#d6a46a'],
} as const;

/** One frame of a baked thumbnail as an SVG stick figure (far limbs drawn first and lighter). */
const StickFigure: React.FC<StickFigureProps> = ({ frame, active }) => {
  const segments = THUMB_SEGMENTS.map(([a, b, side]) => {
    const pa = thumbJoint(frame, a);
    const pb = thumbJoint(frame, b);
    return { pa, pb, side, depth: (pa[2] + pb[2]) / 2 };
  }).sort((x, y) => x.depth - y.depth);
  const head = thumbJoint(frame, THUMB_HEAD_INDEX);
  const neck = thumbJoint(frame, THUMB_NECK_INDEX);
  // Head circle sits past the head joint along the neck direction.
  const dx = head[0] - neck[0];
  const dy = head[1] - neck[1];
  const len = Math.hypot(dx, dy) || 1;
  const r = 5.2;
  const hx = head[0] + (dx / len) * r * 0.9;
  const hy = head[1] + (dy / len) * r * 0.9;
  return (
    <svg viewBox={`0 0 ${THUMB_GRID} ${THUMB_GRID}`} className="w-full h-full" aria-hidden="true">
      <line x1="6" y1="92.5" x2="94" y2="92.5" stroke={active ? '#0f6858' : '#cbd5e1'} strokeWidth="1" strokeDasharray="2 2" />
      {segments.map(({ pa, pb, side, depth }, i) => (
        <line
          key={i}
          x1={pa[0]}
          y1={pa[1]}
          x2={pb[0]}
          y2={pb[1]}
          stroke={depth > THUMB_GRID / 2 || side === 0 ? SIDE_COLORS.near[side] : SIDE_COLORS.far[side]}
          strokeWidth={side === 0 ? 4 : 3.2}
          strokeLinecap="round"
        />
      ))}
      <circle cx={hx} cy={hy} r={r} fill={active ? '#ccfbf1' : '#f8fafc'} stroke="#334155" strokeWidth="2.4" />
    </svg>
  );
};

interface ClipCardProps {
  label: string;
  meta: string;
  thumbnail: ClipThumbnail | undefined;
  /** Shown instead of the stick figure when there is no baked thumbnail. */
  placeholder?: string;
  selected: boolean;
  onSelect: () => void;
}

/** Library card: still thumbnail, plays its baked frames while hovered. */
export const ClipCard: React.FC<ClipCardProps> = memo(({ label, meta, thumbnail, placeholder, selected, onSelect }) => {
  const [hover, setHover] = useState(false);
  const [frameIndex, setFrameIndex] = useState(0);
  const frames = thumbnail?.frames ?? [];
  const animated = frames.length > 1;

  useEffect(() => {
    if (!hover || !animated) {
      setFrameIndex(0);
      return;
    }
    const id = window.setInterval(() => setFrameIndex((i) => (i + 1) % frames.length), 160);
    return () => window.clearInterval(id);
  }, [hover, animated, frames.length]);

  const frame = frames[Math.min(frameIndex, frames.length - 1)];
  return (
    <button
      type="button"
      onClick={onSelect}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      aria-pressed={selected}
      title={label}
      className={`group flex flex-col rounded-lg border overflow-hidden text-left transition-colors ${
        selected
          ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/60 ring-1 ring-[#0f6858]/40'
          : 'border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:border-[#0f6858]/60'
      }`}
    >
      <div className="aspect-square w-full bg-slate-50 dark:bg-white/5">
        {frame ? (
          <StickFigure frame={frame} active={selected} />
        ) : (
          <div className="w-full h-full grid place-items-center text-[9px] text-slate-400">{placeholder ?? '…'}</div>
        )}
      </div>
      <div className="px-1.5 py-1 min-w-0">
        <p
          className={`truncate text-[10px] leading-tight ${
            selected ? 'font-semibold text-[#0f6858] dark:text-teal-300' : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          {label}
        </p>
        <p className="font-mono-num text-[9px] text-slate-400">{meta}</p>
      </div>
    </button>
  );
});
ClipCard.displayName = 'ClipCard';
