import type { ReactNode } from 'react';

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
 * Modular top-bar animation component integrated cleanly alongside the Lex Scan wordmark.
 * Renders a refined optical-scan vector emblem by default and supports drop-in replacement
 * via `mediaSrc` (image/GIF/video) or `customNode` without altering header layout.
 */
export function HeaderAnimationSlot({
  mediaSrc,
  mediaType = 'image',
  alt = 'Animação Lex Scan',
  className = 'h-8 w-8',
  customNode,
}: HeaderAnimationSlotProps) {
  if (customNode) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${className}`}
      >
        {customNode}
      </span>
    );
  }

  if (mediaSrc) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B1120] ${className}`}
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
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800/90 dark:bg-[#0B1120] ${className}`}
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        className="h-7 w-7"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Outer slow-orbiting precision reticle ring */}
        <g className="animate-silver-ring-cw origin-center">
          <circle
            cx="18"
            cy="18"
            r="14.2"
            className="stroke-slate-300 dark:stroke-slate-700"
            strokeWidth="1.1"
            strokeDasharray="6 4"
          />
          <path
            d="M18 3.8 A14.2 14.2 0 0 1 30.2 10.8"
            className="stroke-sky-600 dark:stroke-sky-400"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>

        {/* Inner counter-rotating subtle technical arc */}
        <g className="animate-silver-ring-ccw origin-center">
          <circle
            cx="18"
            cy="18"
            r="10.2"
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="0.9"
            strokeDasharray="3 5"
          />
        </g>

        {/* Stylized document frame at center */}
        <rect
          x="12.5"
          y="11"
          width="11"
          height="14"
          rx="1.8"
          className="fill-white stroke-slate-400 dark:fill-slate-900 dark:stroke-slate-500"
          strokeWidth="1.15"
        />
        <line
          x1="15"
          y1="15"
          x2="21"
          y2="15"
          className="stroke-slate-400 dark:stroke-slate-500"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <line
          x1="15"
          y1="18.2"
          x2="20"
          y2="18.2"
          className="stroke-slate-300 dark:stroke-slate-600"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <line
          x1="15"
          y1="21.4"
          x2="18.8"
          y2="21.4"
          className="stroke-slate-300 dark:stroke-slate-600"
          strokeWidth="1.1"
          strokeLinecap="round"
        />

        {/* Optical scanning beam sweeping vertically across document */}
        <g className="animate-lex-scan-sweep">
          <line
            x1="10.5"
            y1="18"
            x2="25.5"
            y2="18"
            className="stroke-sky-600 dark:stroke-sky-400"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </span>
  );
}
