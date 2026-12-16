import { useCallback, useEffect, useRef, useState } from "react";
import { mediaUrl } from "@/lib/api";
import { applyAudioContextSink, normalizeSinkId } from "@/lib/audioSink";
import { decodePcm16LEBase64 } from "@/lib/base64";
import {
  applyViseme,
  createVisemeWeights,
  decayVisemes,
  visemeFromRms,
  type VisemeWeights,
} from "@/lib/viseme";
import { SpeechTimeline, stageNowMs } from "@/lib/stageClock";
import type { AudioChunk, Viseme } from "@/types/contract";

interface VisualCue {
  startAt: number;
  endAt: number;
  rms: number;
  viseme: Viseme;
  visemes: VisemeWeights;
}

export interface AudioVisualSample {
  rms: number;
  viseme: Viseme;
  visemes: VisemeWeights;
  speaking: boolean;
  utterance_id: string | null;
  word: string | null;
  elapsed_ms: number;
}

export interface AudioQueueController {
  enqueueAudioChunk(chunk: AudioChunk): void;
  clearAudioQueue(): void;
  setBgm(
    url: string,
    duckingDb?: number,
    volumeDb?: number,
  ): Promise<void>;
  resumeAudio(): Promise<void>;
  setSinkId(deviceId: string): Promise<void>;
  sample(now: number): AudioVisualSample;
  context_state: AudioContextState | "uninitialized";
  sink_error: string | null;
}

export interface UseAudioQueueOptions {
  muted?: boolean;
  sinkId?: string;
  gainDb?: number;
}

const SILENT_VISEMES = createVisemeWeights();
const SILENT_SAMPLE: AudioVisualSample = {
  rms: 0,
  viseme: "sil",
  visemes: SILENT_VISEMES,
  speaking: false,
  utterance_id: null,
  word: null,
  elapsed_ms: 0,
};

function stopSource(source: AudioBufferSourceNode): void {
  source.onended = null;
  if (source.context.state !== "closed") {
    try {
      source.stop();
    } catch {
      // The source may have ended between the state check and stop().
    }
  }
  source.disconnect();
}

function decibelsToGain(decibels: number): number {
  return 10 ** (decibels / 20);
}

const targetMasterGain = (isMuted: boolean, db: number) =>
  isMuted ? 0 : decibelsToGain(db);

function speakingAt(cues: VisualCue[], timeSeconds: number): boolean {
  return cues.some(
    (cue) => timeSeconds >= cue.startAt && timeSeconds < cue.endAt,
  );
}

export function useAudioQueue(
  { muted = false, sinkId = "", gainDb = 0 }: UseAudioQueueOptions = {},
): AudioQueueController {
  const contextRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const bgmGainRef = useRef<GainNode | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bgmUrlRef = useRef("");
  const bgmLoadRef = useRef(0);
  const bgmDuckingDbRef = useRef(-12);
  const bgmVolumeDbRef = useRef(-12);
  const mutedRef = useRef(muted);
  const sinkIdRef = useRef(sinkId);
  const gainDbRef = useRef(gainDb);
  const sinkRequestRef = useRef(0);
  const sourcesRef = useRef(new Set<AudioBufferSourceNode>());
  const cuesRef = useRef<VisualCue[]>([]);
  const timelineRef = useRef(new SpeechTimeline());
  const analyserRef = useRef<AnalyserNode | null>(null);
  const meterBufferRef = useRef(new Float32Array(0));
  const visualRef = useRef({ rms: 0, visemes: createVisemeWeights() });
  const nextStartRef = useRef(0);
  const [contextState, setContextState] = useState<
    AudioContextState | "uninitialized"
  >("uninitialized");
  const [sinkError, setSinkError] = useState<string | null>(null);

  const applySink = useCallback(
    async (context: AudioContext, deviceId: string): Promise<void> => {
      let requestId = sinkRequestRef.current + 1;
      sinkRequestRef.current = requestId;
      let targetDeviceId = deviceId;

      while (contextRef.current === context && context.state !== "closed") {
        const warning = await applyAudioContextSink(context, targetDeviceId);
        if (sinkRequestRef.current === requestId) {
          setSinkError(warning);
          return;
        }
        requestId = sinkRequestRef.current;
        targetDeviceId = sinkIdRef.current;
      }
    },
    [],
  );

  const setSinkId = useCallback(
    async (deviceId: string): Promise<void> => {
      sinkIdRef.current = deviceId;
      const context = contextRef.current;
      if (context === null || context.state === "closed") {
        sinkRequestRef.current += 1;
        if (normalizeSinkId(deviceId) === "") setSinkError(null);
        return;
      }
      await applySink(context, deviceId);
    },
    [applySink],
  );

  const getContext = useCallback((): AudioContext => {
    const existing = contextRef.current;
    if (existing !== null && existing.state !== "closed") {
      return existing;
    }

    const context = new AudioContext({ sampleRate: 24000 });
    const masterGain = context.createGain();
    const bgmGain = context.createGain();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.35;
    const meterBuffer = new Float32Array(analyser.fftSize);
    masterGain.gain.value = targetMasterGain(mutedRef.current, gainDbRef.current);
    bgmGain.gain.value = 0;
    bgmGain.connect(masterGain);
    analyser.connect(masterGain);
    masterGain.connect(context.destination);

    context.onstatechange = () => {
      setContextState(context.state);
    };
    contextRef.current = context;
    masterGainRef.current = masterGain;
    bgmGainRef.current = bgmGain;
    analyserRef.current = analyser;
    meterBufferRef.current = meterBuffer;
    setContextState(context.state);
    void applySink(context, sinkIdRef.current);
    return context;
  }, [applySink]);

  const clearAudioQueue = useCallback(() => {
    for (const source of sourcesRef.current) {
      stopSource(source);
    }

    sourcesRef.current.clear();
    cuesRef.current = [];
    timelineRef.current.clear();
    visualRef.current = { rms: 0, visemes: createVisemeWeights() };
    nextStartRef.current = contextRef.current?.currentTime ?? 0;

    const context = contextRef.current;
    const bgmGain = bgmGainRef.current;
    if (context !== null && bgmGain !== null) {
      const now = context.currentTime;
      bgmGain.gain.cancelScheduledValues(now);
      bgmGain.gain.setTargetAtTime(
        decibelsToGain(bgmVolumeDbRef.current),
        now,
        0.05,
      );
    }
  }, []);

  const enqueueAudioChunk = useCallback(
    (chunk: AudioChunk) => {
      const context = getContext();
      const pcm = decodePcm16LEBase64(chunk.pcm_b64);
      const samples = Float32Array.from(pcm, (sample) => sample / 0x8000);
      const durationSeconds = samples.length / chunk.sample_rate;
      const audioStartAt = Math.max(
        context.currentTime + 0.02,
        nextStartRef.current,
      );
      const audioEndAt = audioStartAt + durationSeconds;

      if (samples.length > 0) {
        const audioBuffer = context.createBuffer(
          chunk.channels,
          samples.length,
          chunk.sample_rate,
        );
        audioBuffer.copyToChannel(samples, 0);

        const source = context.createBufferSource();
        source.buffer = audioBuffer;
        const masterGain = masterGainRef.current;
        if (masterGain === null) {
          throw new Error("音频输出节点尚未初始化");
        }
        source.connect(analyserRef.current ?? masterGain);
        nextStartRef.current = audioEndAt;
        sourcesRef.current.add(source);
        source.onended = () => {
          sourcesRef.current.delete(source);
          source.disconnect();
        };
        source.start(audioStartAt);

        const bgmGain = bgmGainRef.current;
        if (bgmGain !== null && bgmSourceRef.current !== null) {
          const baseGain = decibelsToGain(bgmVolumeDbRef.current);
          const duckedGain = decibelsToGain(
            bgmVolumeDbRef.current + bgmDuckingDbRef.current,
          );
          bgmGain.gain.setTargetAtTime(duckedGain, audioStartAt, 0.03);
          bgmGain.gain.setTargetAtTime(baseGain, audioEndAt, 0.08);
        }
      }

      const intensity = Math.max(chunk.rms, 0.2);
      const visualStartAt =
        stageNowMs() / 1000 +
        Math.max(0, audioStartAt - context.currentTime);
      const visualEndAt = visualStartAt + durationSeconds;
      cuesRef.current = cuesRef.current
        .filter((cue) => cue.endAt >= stageNowMs() / 1000 - 0.25)
        .concat({
          startAt: visualStartAt,
          endAt: visualEndAt,
          rms: chunk.rms,
          viseme: chunk.viseme,
          visemes: applyViseme(
            createVisemeWeights(),
            chunk.viseme,
            intensity,
          ),
        });
      timelineRef.current.append(chunk, visualStartAt * 1000, durationSeconds * 1000);
    },
    [getContext],
  );

  const setBgm = useCallback(
    async (
      url: string,
      duckingDb = -12,
      volumeDb = -12,
    ): Promise<void> => {
      bgmDuckingDbRef.current = duckingDb;
      bgmVolumeDbRef.current = volumeDb;

      const baseGain = decibelsToGain(volumeDb);
      if (url === "") {
        bgmLoadRef.current += 1;
        bgmUrlRef.current = "";
        const previous = bgmSourceRef.current;
        bgmSourceRef.current = null;
        if (previous !== null) {
          stopSource(previous);
        }
        const context = contextRef.current;
        const bgmGain = bgmGainRef.current;
        if (context === null || bgmGain === null) return;
        bgmGain.gain.cancelScheduledValues(context.currentTime);
        bgmGain.gain.setValueAtTime(0, context.currentTime);
        return;
      }

      const context = getContext();
      const bgmGain = bgmGainRef.current;
      if (bgmGain === null) {
        throw new Error("BGM 输出节点尚未初始化");
      }

      if (url === bgmUrlRef.current && bgmSourceRef.current !== null) {
        const speaking = speakingAt(cuesRef.current, stageNowMs() / 1000);
        bgmGain.gain.cancelScheduledValues(context.currentTime);
        bgmGain.gain.setTargetAtTime(
          speaking
            ? decibelsToGain(volumeDb + duckingDb)
            : baseGain,
          context.currentTime,
          0.05,
        );
        return;
      }

      const loadId = bgmLoadRef.current + 1;
      bgmLoadRef.current = loadId;
      const response = await fetch(mediaUrl(url));
      if (!response.ok) {
        throw new Error(`BGM 加载失败，HTTP ${response.status}`);
      }

      const encoded = await response.arrayBuffer();
      const decoded = await context.decodeAudioData(encoded.slice(0));
      if (loadId !== bgmLoadRef.current) {
        return;
      }

      const previous = bgmSourceRef.current;
      if (previous !== null) {
        stopSource(previous);
      }

      const source = context.createBufferSource();
      source.buffer = decoded;
      source.loop = true;
      source.connect(bgmGain);
      bgmUrlRef.current = url;
      bgmSourceRef.current = source;
      const speaking = speakingAt(cuesRef.current, stageNowMs() / 1000);
      bgmGain.gain.cancelScheduledValues(context.currentTime);
      bgmGain.gain.setValueAtTime(
        speaking ? decibelsToGain(volumeDb + duckingDb) : baseGain,
        context.currentTime,
      );
      source.start();
      source.onended = () => {
        if (bgmSourceRef.current === source) {
          bgmSourceRef.current = null;
          bgmUrlRef.current = "";
        }
        source.disconnect();
      };
    },
    [getContext],
  );

  const resumeAudio = useCallback(async (): Promise<void> => {
    const context = getContext();
    if (context.state === "suspended") {
      await context.resume();
    }
    setContextState(context.state);
  }, [getContext]);

  const sample = useCallback((now: number): AudioVisualSample => {
    if (contextRef.current === null) {
      return SILENT_SAMPLE;
    }

    const timeSeconds = now / 1000;
    const cue = cuesRef.current.find(({ startAt, endAt }) => timeSeconds >= startAt && timeSeconds < endAt);
    const timeline = timelineRef.current.sample(now);
    const analyser = analyserRef.current;
    const meterBuffer = meterBufferRef.current;
    if (analyser && contextRef.current.state === "running") {
      analyser.getFloatTimeDomainData(meterBuffer);
    }
    let squareSum = 0;
    if (analyser && contextRef.current.state === "running") {
      for (const value of meterBuffer) squareSum += value * value;
    }
    const measuredRms = analyser && contextRef.current.state === "running"
      ? Math.sqrt(squareSum / meterBuffer.length)
      : 0;
    const rms = Math.max(measuredRms, cue?.rms ?? 0);
    const viseme = timeline?.viseme ?? visemeFromRms(rms);
    const current = visualRef.current;
    const visemes = timeline
      ? applyViseme(current.visemes, viseme, Math.max(timeline.rms, rms), 0.4)
      : rms > 0.02
        ? applyViseme(current.visemes, viseme, rms, 0.25)
        : decayVisemes(current.visemes, 0.7);
    visualRef.current = { rms, visemes };

    return {
      rms,
      viseme: rms > 0.02 ? viseme : "sil",
      visemes,
      speaking: timeline !== null || rms > 0.02,
      utterance_id: timeline?.utterance_id ?? null,
      word: timeline?.word ?? null,
      elapsed_ms: timeline?.elapsed_ms ?? 0,
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    gainDbRef.current = gainDb;
    const context = contextRef.current;
    const masterGain = masterGainRef.current;
    if (context !== null && masterGain !== null) {
      masterGain.gain.setTargetAtTime(
        targetMasterGain(muted, gainDb),
        context.currentTime,
        0.015,
      );
    }
  }, [gainDb, muted]);

  useEffect(() => {
    void setSinkId(sinkId);
  }, [setSinkId, sinkId]);

  useEffect(() => {
    return () => {
      for (const source of sourcesRef.current) {
        stopSource(source);
      }
      sourcesRef.current.clear();
      cuesRef.current = [];

      const bgmSource = bgmSourceRef.current;
      bgmSourceRef.current = null;
      bgmUrlRef.current = "";
      if (bgmSource !== null) {
        stopSource(bgmSource);
      }

      const context = contextRef.current;
      contextRef.current = null;
      if (context !== null && context.state !== "closed") {
        context.onstatechange = null;
        void context.close();
      }
      masterGainRef.current?.disconnect();
      bgmGainRef.current?.disconnect();
      masterGainRef.current = null;
      bgmGainRef.current = null;
    };
  }, []);

  return {
    enqueueAudioChunk,
    clearAudioQueue,
    setBgm,
    resumeAudio,
    setSinkId,
    sample,
    context_state: contextState,
    sink_error: sinkError,
  };
}
