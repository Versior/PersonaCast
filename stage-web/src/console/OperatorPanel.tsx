import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { startMicCapture, type MicCaptureSession } from '@/lib/micCapture';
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

interface QuickPhrase {
  id: string;
  label: string;
  text: string;
  emotion: Emotion;
  motion: Motion;
  ui?: UI;
  custom?: boolean;
}

const QUICK_PHRASES = [
  { id: 'welcome-new-fans', label: '欢迎新粉', text: '欢迎刚进来的新朋友，来啦就先坐一会儿，一起看看今天的内容。', emotion: 'happy', motion: 'wave' },
  { id: 'product-link', label: '321上链接', text: '大家准备好了吗？三、二、一，上链接！有需要的朋友可以点开看看详情。', emotion: 'excited', motion: 'point_card', ui: 'highlight_price' },
  { id: 'thank-gift', label: '感谢打赏', text: '谢谢这位朋友的支持和打赏，心意我收到啦，真的非常感谢。', emotion: 'happy', motion: 'nod' },
  { id: 'follow-reminder', label: '提醒点关注', text: '如果觉得今天的分享有帮助，记得点一下关注，下次开播就不容易错过啦。', emotion: 'happy', motion: 'talk' },
  { id: 'read-danmaku', label: '稍等看弹幕', text: '稍等我看一下弹幕，刚才的问题我记下了，马上就来回答。', emotion: 'thinking', motion: 'listen' },
  { id: 'stream-ending', label: '下播预告', text: '今天的直播快要结束啦，感谢大家陪伴，我们下次开播再见。', emotion: 'happy', motion: 'wave' },
] satisfies readonly QuickPhrase[];
const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: '自然',
  happy: '开心',
  excited: '兴奋',
  surprised: '惊讶',
  sad: '难过',
  angry: '生气',
  thinking: '思考',
  whisper: '耳语',
};
const MOTION_LABELS: Record<Motion, string> = {
  idle: '待机',
  talk: '说话',
  wave: '挥手',
  point_card: '指商品卡',
  nod: '点头',
  cheer: '欢呼',
  shocked: '震惊',
  listen: '倾听',
};
const CUSTOM_PHRASES_KEY = 'personacast.' + 'quick_phrases.v1';

function isQuickPhrase(value: unknown): value is QuickPhrase {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const phrase = value as Record<string, unknown>;
  return typeof phrase.id === 'string' && phrase.id.length <= 100
    && typeof phrase.label === 'string' && phrase.label.trim().length > 0 && phrase.label.length <= 40
    && typeof phrase.text === 'string' && phrase.text.trim().length > 0 && phrase.text.length <= 200
    && typeof phrase.emotion === 'string' && EMOTIONS.includes(phrase.emotion as Emotion)
    && typeof phrase.motion === 'string' && MOTIONS.includes(phrase.motion as Motion)
    && (phrase.ui === undefined || (typeof phrase.ui === 'string' && UIS.includes(phrase.ui as UI)))
    && phrase.custom === true;
}

function readCustomPhrases(): QuickPhrase[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CUSTOM_PHRASES_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isQuickPhrase).slice(0, 30);
  } catch {
    return [];
  }
}

function normalizeBannedWords(value: string): string[] {
  const seen = new Set<string>();
  return value.split(/[,，\n]/).reduce<string[]>((words, rawWord) => {
    const word = rawWord.trim().normalize('NFKC');
    const key = word.toLocaleLowerCase();
    if (word && !seen.has(key)) {
      seen.add(key);
      words.push(word);
    }
    return words;
  }, []);
}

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
  const [meterLevel, setMeterLevel] = useState(0);
  const [meterPeak, setMeterPeak] = useState(0);
  const [customPhrases, setCustomPhrases] = useState<QuickPhrase[]>(readCustomPhrases);
  const [newPhraseLabel, setNewPhraseLabel] = useState('');
  const [newPhraseText, setNewPhraseText] = useState('');
  const [newPhraseEmotion, setNewPhraseEmotion] = useState<Emotion>('neutral');
  const [newPhraseMotion, setNewPhraseMotion] = useState<Motion>('talk');
  const [selectedPhraseIds, setSelectedPhraseIds] = useState<string[]>([
    'welcome-new-fans',
    'follow-reminder',
    'read-danmaku',
  ]);
  const [intervalSec, setIntervalSec] = useState(45);
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [randomRotation, setRandomRotation] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [bannedWordsText, setBannedWordsText] = useState('');
  const [bannedBusy, setBannedBusy] = useState(false);
  const [bannedError, setBannedError] = useState('');
  const [bannedFeedback, setBannedFeedback] = useState('');
  const recorder = useRef<MicCaptureSession | null>(null);
  const micStopInProgress = useRef(false);
  const countdownRef = useRef(0);
  const rotationIndexRef = useRef(0);
  const lastPhraseIdRef = useRef<string | null>(null);
  const autoRequestInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const allPhrases: QuickPhrase[] = [...QUICK_PHRASES, ...customPhrases];
  const selectedPhrases = allPhrases.filter((phrase) => selectedPhraseIds.includes(phrase.id));
  const autoBroadcastRef = useRef({
    enabled: autoEnabled,
    sessionActive,
    mic,
    takeoverIsMic: takeover.action === 'mic',
    intervalSec,
    selectedPhrases,
    randomRotation,
  });
  autoBroadcastRef.current = {
    enabled: autoEnabled,
    sessionActive,
    mic,
    takeoverIsMic: takeover.action === 'mic',
    intervalSec,
    selectedPhrases,
    randomRotation,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recorder.current?.close();
    };
  }, []);

  useEffect(() => {
    const validIds = new Set([...QUICK_PHRASES, ...customPhrases].map((phrase) => phrase.id));
    setSelectedPhraseIds((current) => current.filter((id) => validIds.has(id)));
  }, [customPhrases]);

  useEffect(() => {
    let active = true;
    void api.getConfig().then(({ config }) => {
      if (active) setBannedWordsText(config.custom_banned_words.join(', '));
    }).catch((cause: unknown) => {
      if (active) setBannedError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!autoEnabled) return;
    const canRun = (state: typeof autoBroadcastRef.current) => state.sessionActive
      && !state.mic
      && !state.takeoverIsMic
      && state.selectedPhrases.length > 0;
    if (!canRun(autoBroadcastRef.current)) {
      setAutoEnabled(false);
      setCountdown(null);
      return;
    }

    countdownRef.current = intervalSec;
    setCountdown(intervalSec);
    const timer = window.setInterval(() => {
      const state = autoBroadcastRef.current;
      if (!state.enabled || !canRun(state)) {
        setAutoEnabled(false);
        setCountdown(null);
        return;
      }

      countdownRef.current -= 1;
      if (countdownRef.current > 0) {
        setCountdown(countdownRef.current);
        return;
      }

      countdownRef.current = state.intervalSec;
      setCountdown(state.intervalSec);
      if (autoRequestInFlightRef.current) return;

      const phraseIndex = rotationIndexRef.current % state.selectedPhrases.length;
      const rotationCandidates = state.randomRotation && state.selectedPhrases.length > 1
        ? state.selectedPhrases.filter((phrase) => phrase.id !== lastPhraseIdRef.current)
        : state.selectedPhrases;
      const phrase = state.randomRotation && state.selectedPhrases.length > 1
        ? rotationCandidates[Math.floor(Math.random() * rotationCandidates.length)]
        : state.selectedPhrases[phraseIndex];
      if (!phrase) return;
      lastPhraseIdRef.current = phrase.id;
      rotationIndexRef.current += 1;
      autoRequestInFlightRef.current = true;
      setError('');
      void api.operatorTakeover({
        action: 'speak_text',
        text: phrase.text,
        emotion: phrase.emotion,
        motion: phrase.motion,
        ui: phrase.ui ?? 'none',
        interrupt: false,
      }).then(() => onChangedRef.current()).catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause));
      }).finally(() => {
        autoRequestInFlightRef.current = false;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [autoEnabled, intervalSec, mic, randomRotation, selectedPhrases.length, sessionActive, takeover.action]);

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

  const action = useCallback(async (run: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await run();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, []);

  const interrupt = useCallback(async () => {
    await api.operatorInterrupt({ reason: 'operator_manual', play_filler: true });
    onChanged();
  }, [onChanged]);

  function speakPhrase(phrase: QuickPhrase) {
    if (!sessionActive || busy || takeover.action === 'mic') return;
    void action(async () => {
      await operate({
        action: 'speak_text',
        text: phrase.text,
        emotion: phrase.emotion,
        motion: phrase.motion,
        ui: phrase.ui ?? 'none',
        interrupt: priority === 'P0',
      });
    });
  }

  function addCustomPhrase() {
    const label = newPhraseLabel.trim();
    const phraseText = newPhraseText.trim();
    if (!label || label.length > 40 || !phraseText || phraseText.length > 200 || customPhrases.length >= 30) return;
    const phrase: QuickPhrase = {
      id: crypto.randomUUID(),
      label,
      text: phraseText,
      emotion: newPhraseEmotion,
      motion: newPhraseMotion,
      custom: true,
    };
    const next = [...customPhrases, phrase];
    try {
      localStorage.setItem(CUSTOM_PHRASES_KEY, JSON.stringify(next));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setCustomPhrases(next);
    setNewPhraseLabel('');
    setNewPhraseText('');
  }

  function removeCustomPhrase(index: number) {
    const next = customPhrases.filter((_, phraseIndex) => phraseIndex !== index);
    try {
      localStorage.setItem(CUSTOM_PHRASES_KEY, JSON.stringify(next));
      setCustomPhrases(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function saveBannedWords() {
    const words = normalizeBannedWords(bannedWordsText);
    setBannedBusy(true);
    setBannedError('');
    setBannedFeedback('');
    try {
      const { config } = await api.updateConfig({ custom_banned_words: words });
      setBannedWordsText(config.custom_banned_words.join(', '));
      setBannedFeedback('行业违禁词已保存。');
      onChanged();
    } catch (cause) {
      setBannedError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBannedBusy(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.key.toLowerCase() !== 'x') return;
      if (!sessionActive || busy || event.repeat) return;
      event.preventDefault();
      void action(interrupt);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [action, busy, interrupt, sessionActive]);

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
    const session = recorder.current;
    micStopInProgress.current = true;
    try {
      session?.finish();
      session?.close();
      recorder.current = null;
      setMic(false);
      await operate({ action: next });
    } finally {
      micStopInProgress.current = false;
    }
  }

  async function startMic() {
    const deviceId = await api
      .getConfig()
      .then(({ config }) => config.audio.input_device)
      .catch(() => undefined);
    const session = await startMicCapture({
      deviceId,
      source: 'operator_mic',
      send,
      beforeStart: () => operate({ action: 'mic_start', interrupt: priority === 'P0' }),
      onLevel: (level, peak) => {
        if (!mountedRef.current) return;
        setMeterLevel(level);
        setMeterPeak(peak);
      },
      onSendFailure: () => {
        recorder.current = null;
        if (mountedRef.current) {
          setMic(false);
          setError('麦克风连接已中断，采集已停止。');
        }
        if (micStopInProgress.current) return;
        void api.operatorTakeover({ action: 'mic_stop' }).then(() => {
          if (mountedRef.current) onChangedRef.current();
        }).catch((cause: unknown) => {
          if (mountedRef.current) setError(cause instanceof Error ? cause.message : String(cause));
        });
      },
      onError: (message) => {
        if (mountedRef.current) setError(message);
      },
    });
    recorder.current = session;
    setMic(true);
  }

  const takeoverLabel = takeover.action === 'mic'
    ? '麦克风接管'
    : takeover.action === 'speak_text'
      ? '人工播报中'
      : takeover.active
        ? 'AI 已暂停'
        : 'AI 主播';
  const meterStatus = !mic ? '待机' : meterLevel >= 0.08 ? '正在说话' : '安静';

  return (
    <section className="pc-panel pc-operator-panel" aria-labelledby="pc-operator-title">
      <header className="pc-heading pc-operator-heading">
        <div><h2 id="pc-operator-title">人工接管</h2><p className="pc-muted">管理人工播报、暖场轮播、麦克风和直播安全规则。</p></div>
        <span className={`pc-status ${takeover.active ? 'pc-status-live' : ''}`}>
          {takeoverLabel}
        </span>
      </header>
      {!sessionActive && <p className="pc-session-hint" role="status">当前尚未开播，点击右上角「开始直播」后即可启用快捷话术、定时暖场、代说与麦克风接管。</p>}
      <form onSubmit={speak} className="pc-form pc-operator-form">
        <section className="pc-operator-section pc-operator-speech" aria-labelledby="pc-operator-speech-title">
          <div className="pc-operator-section-heading"><h3 id="pc-operator-speech-title">人工播报</h3><span className="pc-muted">P0 立即打断 · P1 不主动打断</span></div>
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
                {EMOTIONS.map((item) => <option key={item} value={item}>{EMOTION_LABELS[item]}</option>)}
              </select>
            </label>
            <label>
              动作
              <select value={motion} onChange={(event) => setMotion(event.target.value as Motion)}>
                {MOTIONS.map((item) => <option key={item} value={item}>{MOTION_LABELS[item]}</option>)}
              </select>
            </label>
            <label>
              界面
              <select value={ui} onChange={(event) => setUi(event.target.value as UI)}>
                {UIS.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          <div className="pc-form-footer pc-form-footer--end">
            <button className="pc-primary" type="submit" aria-busy={busy} title={!sessionActive ? '请先点击右上角「开始直播」' : undefined} disabled={busy || !sessionActive || takeover.action === 'mic'}>代说</button>
          </div>
        </section>
        <section className="pc-operator-section pc-operator-warmup" aria-labelledby="pc-operator-warmup-title">
          <div className="pc-operator-section-heading"><h3 id="pc-operator-warmup-title">快捷话术与暖场</h3><span className="pc-muted">手动触发或按间隔自动轮播</span></div>
          <div className="pc-quick-phrases" aria-label="快捷话术">
            <div className="pc-phrase-list">
              {QUICK_PHRASES.map((phrase) => <button
                  type="button"
                  key={phrase.id}
                  aria-busy={busy}
                  title={!sessionActive ? '请先点击右上角「开始直播」' : undefined}
                  disabled={busy || !sessionActive || takeover.action === 'mic'}
                  onClick={() => speakPhrase(phrase)}
                  >{phrase.label}</button>)}
              {customPhrases.map((phrase, index) => <div className="pc-custom-phrase" key={phrase.id}>
                  <button type="button" aria-busy={busy} title={!sessionActive ? '请先点击右上角「开始直播」' : undefined} disabled={busy || !sessionActive || takeover.action === 'mic'} onClick={() => speakPhrase(phrase)}>{phrase.label}</button>
                  <button type="button" aria-label={`删除快捷话术：${phrase.label}`} disabled={busy} onClick={() => removeCustomPhrase(index)}>删除</button>
                </div>)}
            </div>
            <div className="pc-custom-phrase-form">
              <label>话术名称<input value={newPhraseLabel} onChange={(event) => setNewPhraseLabel(event.target.value)} maxLength={40} /></label>
              <label>播报内容<input value={newPhraseText} onChange={(event) => setNewPhraseText(event.target.value)} maxLength={200} /></label>
              <label>情绪<select value={newPhraseEmotion} onChange={(event) => setNewPhraseEmotion(event.target.value as Emotion)}>
                  {EMOTIONS.map((item) => <option key={item} value={item}>{EMOTION_LABELS[item]}</option>)}
                </select></label>
              <label>动作<select value={newPhraseMotion} onChange={(event) => setNewPhraseMotion(event.target.value as Motion)}>
                  {MOTIONS.map((item) => <option key={item} value={item}>{MOTION_LABELS[item]}</option>)}
                </select></label>
              <button type="button" title={!newPhraseLabel.trim() || !newPhraseText.trim() ? '请填写按钮标签与话术内容' : customPhrases.length >= 30 ? '最多可保存 30 条自定义快捷话术' : undefined} disabled={busy || !newPhraseLabel.trim() || !newPhraseText.trim() || customPhrases.length >= 30} onClick={addCustomPhrase}>添加</button>
            </div>
          </div>
          <section className="pc-auto-broadcast" aria-label="定时暖场自动轮播">
            <div className="pc-heading">
              <h3>定时暖场自动轮播</h3>
              {autoEnabled && countdown !== null && selectedPhrases.length > 0 && <span className="pc-countdown-badge">距下次播报 {countdown}s · {randomRotation ? '随机防复读' : `下一条：${selectedPhrases[rotationIndexRef.current % selectedPhrases.length]?.label}`}</span>}
            </div>
            <div className="pc-auto-phrase-grid">
              {allPhrases.map((phrase) => <label key={phrase.id}>
                  <input type="checkbox" checked={selectedPhraseIds.includes(phrase.id)} onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedPhraseIds((current) => checked ? [...current, phrase.id] : current.filter((id) => id !== phrase.id));
                      }} />
                  <span>{phrase.label}</span>
                </label>)}
            </div>
            <div className="pc-auto-controls">
              <label>播报间隔
                <select value={intervalSec} onChange={(event) => setIntervalSec(Number(event.target.value))}>
                  {[15, 30, 45, 60, 120, 180, 300].map((seconds) => <option key={seconds} value={seconds}>{seconds} 秒</option>)}
                </select>
              </label>
              <label className="pc-check"><input type="checkbox" checked={randomRotation} onChange={(event) => setRandomRotation(event.target.checked)} />随机防复读</label>
              <button type="button" className={autoEnabled ? 'pc-danger' : 'pc-primary'} title={!sessionActive ? '请先点击右上角「开始直播」' : undefined} disabled={!autoEnabled && (!sessionActive || mic || takeover.action === 'mic' || selectedPhrases.length === 0)} onClick={() => { setCountdown(null); setAutoEnabled((enabled) => !enabled); }}>
                {autoEnabled ? '停止暖场' : '开启定时暖场'}
              </button>
            </div>
          </section>
        </section>
        <section className="pc-operator-section pc-operator-mic" aria-labelledby="pc-operator-mic-title">
          <div className="pc-operator-section-heading"><h3 id="pc-operator-mic-title">麦克风接管</h3><span className="pc-muted">接管后由运营实时说话，释放后恢复 AI 自主播报。</span></div>
          <div className={`pc-vu-meter ${mic ? 'is-active' : ''}`} role="meter" aria-label={`麦克风输入电平：${meterStatus}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(meterLevel * 100)}>
            <span>麦克风电平 · <b role="status" aria-live="polite">{meterStatus}</b></span>
            <div><i style={{ width: `${meterLevel * 100}%` }} /><em style={{ left: `${meterPeak * 100}%` }} /></div>
          </div>
          <div className="pc-form-footer pc-form-footer--end">
            <div className="pc-form-footer-actions">
              {takeover.action === 'mic' || mic ? (
                <button type="button" aria-busy={busy} disabled={busy} onClick={() => void action(() => stopMic('mic_stop'))}>
                  停麦
                </button>
              ) : (
                <button type="button" aria-busy={busy} title={!sessionActive ? '请先点击右上角「开始直播」' : !connected ? '本地服务连接后可接管麦克风' : undefined} disabled={busy || !sessionActive || !connected} onClick={() => void action(startMic)}>
                  开麦
                </button>
              )}
              <button type="button" aria-busy={busy} title={!sessionActive ? '请先点击右上角「开始直播」' : '结束人工接管，恢复 AI 自主播报'} disabled={busy || !takeover.active} onClick={() => void action(() => stopMic('release'))}>
                释放接管
              </button>
            </div>
          </div>
        </section>
      </form>
      {error && <p className="pc-error" role="alert">{error}</p>}
      <section className="pc-operator-section pc-operator-safety pc-banned-card" aria-labelledby="pc-operator-safety-title">
        <div className="pc-operator-section-heading"><div><h3 id="pc-operator-safety-title">安全设置</h3><p className="pc-muted">自定义行业违禁词会在直播中实时拦截。</p></div></div>
        <span className="pc-operator-banned-label">自定义行业违禁词（逗号、中文逗号或换行分隔）</span>
        <textarea rows={3} disabled={bannedBusy} value={bannedWordsText} onChange={(event) => setBannedWordsText(event.target.value)} placeholder="第一, 最强, 根治, 加微信" />
        <div className="pc-banned-footer">
          {bannedError && <p className="pc-error" role="alert">{bannedError}</p>}
          {bannedFeedback && <p className="pc-good" role="status">{bannedFeedback}</p>}
          <button type="button" className="pc-primary" aria-busy={bannedBusy} disabled={bannedBusy} onClick={() => void saveBannedWords()}>{bannedBusy ? '保存中…' : '保存违禁词'}</button>
        </div>
        <button
          type="button"
          className="pc-danger"
          aria-busy={busy}
          title={!sessionActive ? '请先点击右上角「开始直播」' : undefined}
          disabled={busy || !sessionActive}
          onClick={() => void action(interrupt)}
        >
          P0 立即打断 <kbd>⌘/Ctrl + Shift + X</kbd>
        </button>
      </section>
      <section className="pc-operator-section pc-shortcut-strip" aria-label="快捷键速查">
        <div className="pc-operator-section-heading"><h3>快捷键</h3></div>
        <span><kbd>⌘/Ctrl+Shift+X</kbd> 全局急停</span>
        <span><kbd>⌘/Ctrl+Shift+P</kbd> 1080p 舞台</span>
        <span><kbd>⌘/Ctrl+Shift+T</kbd> 透明桌面挂件</span>
        <span><kbd>⌘/Ctrl+Shift+A</kbd> 舞台置顶</span>
        <span><kbd>⌘/Ctrl+Shift+U</kbd> 复制 OBS 地址</span>
      </section>
    </section>
  );
}
