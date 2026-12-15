import type { SubtitleDelta } from '@/types/contract';

interface Props { subtitle: SubtitleDelta | null; }

export function SubtitleOverlay({ subtitle }: Props) {
  if (!subtitle?.full_text) return null;
  return (
    <div className={`stage-subtitle stage-subtitle--${subtitle.speaker}`} aria-live="polite" aria-atomic="true">
      <span>{subtitle.full_text}</span>
    </div>
  );
}
