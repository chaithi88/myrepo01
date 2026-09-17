'use client';

import type { OperatingMode } from '@/lib/types';

export function ModeBadge({ mode }: { mode: OperatingMode | null | undefined }) {
  if (!mode) {
    return (
      <span className="mode-badge standard" title="No active session mode yet">
        Mode unknown
      </span>
    );
  }
  const enhanced = mode === 'ENHANCED_SECURITY';
  return (
    <span
      className={`mode-badge ${enhanced ? 'enhanced' : 'standard'}`}
      role="status"
      aria-label={enhanced ? 'Enhanced Security Mode' : 'Standard Mode'}
    >
      <span aria-hidden="true">{enhanced ? '◆' : '●'}</span>
      {enhanced ? 'Enhanced Security Mode' : 'Standard Mode'}
    </span>
  );
}
