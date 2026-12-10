import { useState } from 'react';
import { FEJEX_BRAND_NAME, FEJEX_LOGO_URL } from '../types/normative';

interface FejexLogoProps {
  className?: string;
}

export function FejexLogo({ className = 'h-8 w-12' }: FejexLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-label={FEJEX_BRAND_NAME}
        className={`inline-flex items-center justify-center rounded-md bg-slate-950 px-2 font-display text-xs font-bold tracking-tight text-slate-100 border border-slate-300 dark:border-slate-700/80 shrink-0 ${className}`}
      >
        FeJEx
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden rounded-md bg-black border border-slate-300 dark:border-slate-800/90 shrink-0 ${className}`}
    >
      <img
        src={FEJEX_LOGO_URL}
        alt={`Logo ${FEJEX_BRAND_NAME}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain p-0.5"
      />
    </span>
  );
}
