import { useId, type ReactNode } from 'react';

export interface HeaderAnimationSlotProps {
  /**
   * Optional external media URL (GIF, WebP, SVG, APNG, MP4, WebM) to swap in
   * easily whenever a custom animation file is attached.
   */
  mediaSrc?: string;
  mediaType?: 'image' | 'video';
  alt?: string;
  className?: string;
  /** Optional custom React animation node override */
  customNode?: ReactNode;
}

/**
 * Solid, high-contrast circular FeJEx brand emblem with continuous clockwise-rotating
 * segmented/dashed outer rings (deep blue / royal blue / cyan) and crisp upright "FeJEx"
 * wordmark centered inside — identical vivid brand identity on both light and dark surfaces.
 */
export function HeaderAnimationSlot({
  mediaSrc,
  mediaType = 'image',
  alt = 'Emblema animado FeJEx Lex Scan',
  className = 'h-[clamp(2.5rem,3.4vw,3.125rem)] w-[clamp(2.5rem,3.4vw,3.125rem)]',
  customNode,
}: HeaderAnimationSlotProps) {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `fejex-core-bg-${uid}`;
  const outerGradId = `fejex-outer-arc-${uid}`;
  const cyanGradId = `fejex-cyan-arc-${uid}`;

  if (customNode) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
      >
        {customNode}
      </span>
    );
  }

  if (mediaSrc) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-blue-500/35 bg-[#071530] shadow-xs ${className}`}
      >
        {mediaType === 'video' ? (
          <video
            src={mediaSrc}
            autoPlay
            loop
            muted
            playsInline
            aria-label={alt}
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            src={mediaSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain"
          />
        )}
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={alt}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full shadow-sm ring-1 ring-blue-600/30 dark:ring-cyan-400/35 ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className="h-full w-full overflow-visible"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Solid deep-navy to royal-blue emblem disc — high contrast on both white and dark headers */}
          <radialGradient id={bgGradId} cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#163A7A" />
            <stop offset="55%" stopColor="#0B2252" />
            <stop offset="100%" stopColor="#06122E" />
          </radialGradient>
          <linearGradient id={outerGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
          <linearGradient id={cyanGradId} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="55%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>

        {/* Solid crisp circular emblem foundation */}
        <circle cx="32" cy="32" r="30.5" fill={`url(#${bgGradId})`} />

        {/* Subtle static inner rim for geometric definition */}
        <circle
          cx="32"
          cy="32"
          r="21.5"
          stroke="#1D4ED8"
          strokeOpacity="0.45"
          strokeWidth="0.9"
        />

        {/* Outer segmented & dashed orbital ring rotating smoothly clockwise */}
        <g className="lex-logo-ring-cw">
          <circle
            cx="32"
            cy="32"
            r="28.2"
            stroke={`url(#${outerGradId})`}
            strokeWidth="2.3"
            strokeDasharray="14 6 6 5 18 6"
            strokeLinecap="round"
          />
          {/* Accent bright cyan leading arc */}
          <path
            d="M32 3.8 A28.2 28.2 0 0 1 56.4 17.9"
            stroke="#38BDF8"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Opposite royal-blue segment */}
          <path
            d="M32 60.2 A28.2 28.2 0 0 1 8.4 47.4"
            stroke="#60A5FA"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        {/* Inner dashed ring also rotating smoothly clockwise at slower angular speed */}
        <g className="lex-logo-ring-cw-slow">
          <circle
            cx="32"
            cy="32"
            r="24.4"
            stroke={`url(#${cyanGradId})`}
            strokeWidth="1.5"
            strokeDasharray="4 4.5 9 4.5"
            strokeLinecap="round"
            strokeOpacity="0.9"
          />
        </g>

        {/* Stationary, razor-sharp upright "FeJEx" center wordmark (never rotates) */}
        <text
          x="32"
          y="35.6"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
          fontSize="12.2"
          fontWeight="700"
          letterSpacing="-0.3"
        >
          FeJEx
        </text>
        {/* Subtle cyan underline accent below FeJEx inside the core */}
        <line
          x1="21.5"
          y1="39.5"
          x2="42.5"
          y2="39.5"
          stroke="#38BDF8"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
