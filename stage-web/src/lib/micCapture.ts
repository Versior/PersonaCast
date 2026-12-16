import { encodePcm16LEBase64 } from "@/lib/base64";
import type { VoiceInputPcm } from "@/types/contract";

export const OUTPUT_SAMPLE_RATE = 16_000;
export const PCM_CHUNK_SAMPLES = 640;

export interface MicCaptureOptions {
  source: VoiceInputPcm["source"];
  deviceId?: string;
  send: (type: "voice_input_pcm", payload: VoiceInputPcm) => boolean;
  beforeStart?: () => Promise<void>;
  onLevel?: (level: number, peak: number) => void;
  onSendFailure?: () => void;
  onError?: (message: string) => void;
}

export interface MicCaptureSession {
  finish: () => void;
  close: () => void;
}

function audioErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export async function startMicCapture(
  options: MicCaptureOptions,
): Promise<MicCaptureSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("当前环境不能访问麦克风。");
  }

  const context = new AudioContext();
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let silentOutput: GainNode | null = null;
  let animationFrame = 0;
  let closed = false;
  let stopped = false;
  let outputChunk: Int16Array | null = null;
  let resampledSamples: number[] = [];
  let resampledOffset = 0;
  let outputOffset = 0;
  let sourcePosition = 0;
  let previousInput = new Float32Array(0);

  const close = () => {
    if (closed) return;
    closed = true;
    stopped = true;
    if (processor !== null) processor.onaudioprocess = null;
    if (animationFrame !== 0) cancelAnimationFrame(animationFrame);
    source?.disconnect();
    analyser?.disconnect();
    processor?.disconnect();
    silentOutput?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
    options.onLevel?.(0, 0);
    if (context.state !== "closed") {
      void context.close().catch(() => undefined);
    }
  };

  try {
    await context.resume();
    const requestedDeviceId = options.deviceId?.trim();
    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      ...(requestedDeviceId && requestedDeviceId !== "default"
        ? { deviceId: { ideal: requestedDeviceId } }
        : {}),
    };
    stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });

    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const waveform = new Float32Array(analyser.fftSize);
    let smoothedLevel = 0;
    let peakLevel = 0;
    const updateMeter = () => {
      if (closed || analyser === null) return;
      analyser.getFloatTimeDomainData(waveform);
      let squareSum = 0;
      for (const sample of waveform) squareSum += sample * sample;
      const rms = Math.sqrt(squareSum / waveform.length);
      smoothedLevel += (rms - smoothedLevel) * 0.22;
      const level = Math.min(1, smoothedLevel * 4);
      peakLevel = Math.max(level, peakLevel * 0.985);
      options.onLevel?.(level, peakLevel);
      animationFrame = requestAnimationFrame(updateMeter);
    };

    processor = context.createScriptProcessor(1024, 1, 1);
    silentOutput = context.createGain();
    silentOutput.gain.value = 0;

    outputChunk = new Int16Array(PCM_CHUNK_SAMPLES);

    const emit = (isSpeechEnd: boolean): boolean => {
      const chunk = outputChunk;
      if (chunk === null) return false;
      const accepted = options.send("voice_input_pcm", {
        pcm_b64: encodePcm16LEBase64(chunk),
        sample_rate: OUTPUT_SAMPLE_RATE,
        is_speech_end: isSpeechEnd,
        source: options.source,
      });
      outputOffset = 0;
      chunk.fill(0);
      if (!accepted) {
        stopped = true;
        close();
        options.onSendFailure?.();
      }
      return accepted;
    };

    const appendResampledAudio = (input: Float32Array) => {
      const combined = new Float32Array(previousInput.length + input.length);
      combined.set(previousInput);
      combined.set(input, previousInput.length);

      const sourceStep = context.sampleRate / OUTPUT_SAMPLE_RATE;
      while (sourcePosition + 1 < combined.length) {
        const lowerIndex = Math.floor(sourcePosition);
        const fraction = sourcePosition - lowerIndex;
        const lowerSample = combined[lowerIndex];
        const upperSample = combined[lowerIndex + 1];
        resampledSamples.push(
          lowerSample * (1 - fraction) + upperSample * fraction,
        );
        sourcePosition += sourceStep;
      }

      const consumedSamples = Math.floor(sourcePosition);
      previousInput = combined.slice(consumedSamples);
      sourcePosition -= consumedSamples;
    };

    const writeSample = (sample: number) => {
      if (outputChunk === null) return;
      outputChunk[outputOffset] = Math.round(
        Math.max(-1, Math.min(sample, 1)) * (sample < 0 ? 32768 : 32767),
      );
      outputOffset += 1;
    };

    const drainResampledAudio = (isSpeechEnd: boolean): boolean => {
      while (resampledOffset < resampledSamples.length) {
        writeSample(resampledSamples[resampledOffset]);
        resampledOffset += 1;
        if (outputOffset === PCM_CHUNK_SAMPLES && !emit(false)) return false;
      }
      resampledSamples.length = 0;
      resampledOffset = 0;

      if (!isSpeechEnd) return true;
      if (outputChunk !== null) outputChunk.fill(0, outputOffset);
      outputOffset = PCM_CHUNK_SAMPLES;
      return emit(true);
    };

    source.connect(processor);
    processor.connect(silentOutput);
    silentOutput.connect(context.destination);

    await options.beforeStart?.();
    if (closed) throw new Error("麦克风采集已停止。");
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (stopped) return;
      appendResampledAudio(event.inputBuffer.getChannelData(0));
      if (!drainResampledAudio(false)) return;
    };
    animationFrame = requestAnimationFrame(updateMeter);

    return {
      finish: () => {
        if (stopped || closed) return;
        drainResampledAudio(true);
        stopped = true;
      },
      close,
    };
  } catch (cause) {
    close();
    options.onError?.(audioErrorMessage(cause));
    throw cause;
  }
}
