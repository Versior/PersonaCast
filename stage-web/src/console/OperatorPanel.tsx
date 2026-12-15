import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { encodeBase64 } from '@/lib/base64';
import { EMOTIONS, MOTIONS, UIS } from '@/types/contract';
import type {
  Emotion,
  Motion,
  OperatorTakeover,
  OperatorTakeoverRequest,
  UI,
  VoiceInputPcm,
} from '@/types/contract';

interface OperatorPanelProps {
  takeover: OperatorTakeover;
  sessionActive: boolean;
  connected: boolean;
  send: (type: 'voice_input_pcm', payload: VoiceInputPcm) => boolean;
  onChanged: () => void;
}

const OUTPUT_SAMPLE_RATE = 16_000;
const PCM_CHUNK_SAMPLES = 640;

export function OperatorPanel({
  takeover,
  sessionActive,
  connected,
  send,
  onChanged,
}: OperatorPanelProps) {
  const [text, setText] = useState('');
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [motion, setMotion] = useState<Motion>('talk');
  const [ui, setUi] = useState<UI>('none');
  const [priority, setPriority] = useState<'P0' | 'P1'>('P0');
  const [mic, setMic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<{ close: () => void; finish: () => void } | null>(null);

  useEffect(() => () => recorder.current?.close(), []);

  useEffect(() => {
    // Keep the local recorder alive while the server snapshot catches up after
    // mic_start. Session or transport loss still tears it down immediately.
    if (!mic || (sessionActive && connected)) return;

    recorder.current?.close();
    recorder.current = null;
    setMic(false);

    if (sessionActive && !connected) {
      setError('连接已断开，本地麦克风已停止。');
      void api.operatorTakeover({ action: 'mic_stop' }).catch(() => {
        setError('连接已断开，本地麦克风已停止，服务端接管状态未能更新。');
      });
    }
  }, [connected, mic, sessionActive]);

  async function operate(request: OperatorTakeoverRequest) {
    await api.operatorTakeover(request);
    onChanged();
  }

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await run();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  function speak(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const speech = text.trim();
    if (!speech) return;

    void action(async () => {
      await operate({
        action: 'speak_text',
        text: speech,
        emotion,
        motion,
        ui,
        interrupt: priority === 'P0',
      });
      setText('');
    });
  }

  async function stopMic(next: 'mic_stop' | 'release') {
    recorder.current?.finish();
    recorder.current?.close();
    recorder.current = null;
    setMic(false);
    await operate({ action: next });
  }

  async function startMic() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不能访问麦克风。');
    }

    const context = new AudioContext();
    let stream: MediaStream | null = null;

    try {
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true },
        video: false,
      });

      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(1024, 1, 1);
      const silentOutput = context.createGain();
      silentOutput.gain.value = 0;

      const outputChunk = new Int16Array(PCM_CHUNK_SAMPLES);
      const resampledSamples: number[] = [];
      let outputOffset = 0;
      let sourcePosition = 0;
      let previousInput = new Float32Array(0);
      let stopped = false;

      const emit = (isSpeechEnd: boolean): boolean => {
        const bytes = new Uint8Array(PCM_CHUNK_SAMPLES * 2);
        const view = new DataView(bytes.buffer);
        for (let index = 0; index < PCM_CHUNK_SAMPLES; index += 1) {
          view.setInt16(index * 2, outputChunk[index], true);
        }

        const accepted = send('voice_input_pcm', {
          pcm_b64: encodeBase64(bytes),
          sample_rate: OUTPUT_SAMPLE_RATE,
          is_speech_end: isSpeechEnd,
          source: 'operator_mic',
        });
        outputOffset = 0;
        outputChunk.fill(0);
        return accepted;
      };

      const stopAfterSendFailure = () => {
        stopped = true;
        recorder.current?.close();
        recorder.current = null;
        setMic(false);
        setError('麦克风连接已中断，采集已停止。');
        void api.operatorTakeover({ action: 'mic_stop' }).catch((cause: unknown) => {
          setError(String(cause));
        });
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
          resampledSamples.push(lowerSample * (1 - fraction) + upperSample * fraction);
          sourcePosition += sourceStep;
        }

        const consumedSamples = Math.floor(sourcePosition);
        previousInput = combined.slice(consumedSamples);
        sourcePosition -= consumedSamples;
      };

      await operate({ action: 'mic_start', interrupt: priority === 'P0' });

      processor.onaudioprocess = (event) => {
        if (stopped) return;
        appendResampledAudio(event.inputBuffer.getChannelData(0));

        while (resampledSamples.length > 0) {
          const sample = resampledSamples.shift();
          if (sample === undefined) break;
          outputChunk[outputOffset] = Math.round(
            Math.max(-1, Math.min(sample, 1)) * (sample < 0 ? 32768 : 32767),
          );
          outputOffset += 1;

          if (outputOffset === PCM_CHUNK_SAMPLES && !emit(false)) {
            stopAfterSendFailure();
            return;
          }
        }
      };

      source.connect(processor);
      processor.connect(silentOutput);
      silentOutput.connect(context.destination);

      recorder.current = {
        finish: () => {
          if (stopped) return;
          for (const sample of resampledSamples) {
            if (outputOffset >= PCM_CHUNK_SAMPLES) break;
            outputChunk[outputOffset] = Math.round(
              Math.max(-1, Math.min(sample, 1)) * (sample < 0 ? 32768 : 32767),
            );
            outputOffset += 1;
          }
          outputChunk.fill(0, outputOffset);
          if (!emit(true)) setError('麦克风结束标记未能发送。');
          stopped = true;
        },
        close: () => {
          processor.onaudioprocess = null;
          source.disconnect();
          processor.disconnect();
          silentOutput.disconnect();
          stream?.getTracks().forEach((track) => track.stop());
          void context.close().catch((cause: unknown) => setError(String(cause)));
        },
      };
      setMic(true);
    } catch (cause) {
      stream?.getTracks().forEach((track) => track.stop());
      await context.close();
      throw cause;
    }
  }

  const takeoverLabel = takeover.action === 'mic'
    ? '麦克风接管'
    : takeover.action === 'speak_text'
      ? '人工播报中'
      : takeover.active
        ? 'AI 已暂停'
        : 'AI 主播';

  return (
    <section className="pc-panel">
      <div className="pc-heading">
        <h2>人工接管</h2>
        <span className={`pc-status ${takeover.active ? 'pc-status-live' : ''}`}>
          {takeoverLabel}
        </span>
      </div>
      <form onSubmit={speak} className="pc-form">
        <label>
          代说文本
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            maxLength={1000}
            required
            placeholder="输入主播要说的话"
          />
        </label>
        <div className="pc-fields">
          <label>
            优先级
            <select value={priority} onChange={(event) => setPriority(event.target.value as 'P0' | 'P1')}>
              <option value="P0">P0 · 立即打断</option>
              <option value="P1">P1 · 不主动打断</option>
            </select>
          </label>
          <label>
            情绪
            <select value={emotion} onChange={(event) => setEmotion(event.target.value as Emotion)}>
              {EMOTIONS.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>
            动作
            <select value={motion} onChange={(event) => setMotion(event.target.value as Motion)}>
              {MOTIONS.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>
            界面
            <select value={ui} onChange={(event) => setUi(event.target.value as UI)}>
              {UIS.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <div className="pc-actions">
          <button className="pc-primary" type="submit" disabled={busy || !sessionActive || takeover.action === 'mic'}>
            代说
          </button>
          {takeover.action === 'mic' || mic ? (
            <button type="button" disabled={busy} onClick={() => void action(() => stopMic('mic_stop'))}>
              停麦
            </button>
          ) : (
            <button type="button" disabled={busy || !sessionActive || !connected} onClick={() => void action(startMic)}>
              开麦
            </button>
          )}
          <button type="button" disabled={busy || !takeover.active} onClick={() => void action(() => stopMic('release'))}>
            释放接管
          </button>
          <button
            type="button"
            className="pc-danger"
            disabled={busy || !sessionActive}
            onClick={() => void action(async () => {
              await api.operatorInterrupt({ reason: 'operator_manual', play_filler: true });
              onChanged();
            })}
          >
            P0 立即打断
          </button>
        </div>
      </form>
      {error && <p className="pc-error" role="alert">{error}</p>}
    </section>
  );
}
