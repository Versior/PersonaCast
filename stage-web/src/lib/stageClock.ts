import type { AudioChunk, AudioTimestamp, Viseme } from "@/types/contract";

export function stageNowMs(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

export class StageClock {
  private originMs = stageNowMs();
  private previousFrameMs = this.originMs;

  reset(originMs = stageNowMs()): void {
    this.originMs = originMs;
    this.previousFrameMs = originMs;
  }

  elapsedMs(nowMs = stageNowMs()): number {
    return nowMs - this.originMs;
  }

  elapsedSec(nowMs = stageNowMs()): number {
    return this.elapsedMs(nowMs) / 1000;
  }

  frameDeltaMs(nowMs = stageNowMs()): number {
    const deltaMs = Math.min(100, Math.max(0, nowMs - this.previousFrameMs));
    this.previousFrameMs = nowMs;
    return deltaMs;
  }
}

interface Utterance {
  id: string;
  durationMs: number;
  timestamps: AudioTimestamp[];
}

interface SpeechCue {
  startMs: number;
  endMs: number;
  offsetMs: number;
  utterance: Utterance;
  rms: number;
  viseme: Viseme;
}

export class SpeechTimeline {
  private cues: SpeechCue[] = [];
  private utterance: Utterance | null = null;
  private endMs = 0;

  append(chunk: AudioChunk, earliestMs: number, durationMs: number): SpeechCue {
    if (this.utterance?.id !== chunk.utterance_id) {
      this.utterance = { id: chunk.utterance_id, durationMs: 0, timestamps: [] };
    }
    const utterance = this.utterance;
    const startMs = Math.max(earliestMs, this.endMs);
    const endMs = startMs + durationMs;
    const cue: SpeechCue = {
      startMs,
      endMs,
      offsetMs: utterance.durationMs,
      utterance,
      rms: chunk.rms,
      viseme: chunk.viseme,
    };

    utterance.durationMs += durationMs;
    utterance.timestamps.push(...chunk.timestamps);
    this.endMs = endMs;
    this.cues.push(cue);
    if (chunk.is_final) this.utterance = null;
    return cue;
  }

  sample(nowMs: number) {
    const cues = this.pending(nowMs);
    const cue = cues[0];
    if (!cue || nowMs < cue.startMs) return null;

    // Chunk timestamps are relative to the utterance; network gaps are not speech time.
    const elapsedMs = cue.offsetMs + nowMs - cue.startMs;
    const timestamps = cue.utterance.timestamps;
    let expired = 0;
    while (expired < timestamps.length && timestamps[expired].end_ms <= elapsedMs) expired += 1;
    if (expired > 0) timestamps.splice(0, expired);
    const word = timestamps.find(({ start_ms, end_ms }) => start_ms <= elapsedMs && elapsedMs < end_ms);
    return { utterance_id: cue.utterance.id, elapsed_ms: elapsedMs, word: word?.word ?? null, rms: cue.rms, viseme: cue.viseme };
  }

  pending(nowMs: number): readonly SpeechCue[] {
    let expired = 0;
    while (expired < this.cues.length && this.cues[expired].endMs <= nowMs) expired += 1;
    if (expired > 0) this.cues.splice(0, expired);
    return this.cues;
  }

  clear(): void {
    this.cues = [];
    this.utterance = null;
    this.endMs = 0;
  }
}
