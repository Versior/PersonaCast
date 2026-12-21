import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { api } from '@/lib/api';
import { TALENT_CATEGORIES } from '@/types/contract';
import type { TalentCategory, TalentClip, TalentCreateRequest } from '@/types/contract';

const CATEGORY_LABELS: Record<TalentCategory, string> = {
  dance: '热舞才艺',
  showcase: '商品展示',
  usage: '商品使用',
  gesture: '互动手势',
  idle: '待机循环',
  talk: '口播动作',
};

type TalentDraft = Required<TalentCreateRequest>;

function emptyTalent(): TalentDraft {
  return {
    name: '',
    category: 'dance',
    video_url: '',
    bgm_url: '',
    trigger_keywords: [],
    duration_sec: null,
    trigger_on_gift: false,
    min_gift_value: 0,
    enabled: true,
    livetalking_audiotype: null,
  };
}

function talentRequest(talent: TalentClip): TalentDraft {
  return {
    name: talent.name,
    category: talent.category,
    video_url: talent.video_url,
    bgm_url: talent.bgm_url,
    trigger_keywords: [...talent.trigger_keywords],
    duration_sec: talent.duration_sec,
    trigger_on_gift: talent.trigger_on_gift,
    min_gift_value: talent.min_gift_value,
    enabled: talent.enabled,
    livetalking_audiotype: talent.livetalking_audiotype ?? null,
  };
}

function triggerSummary(talent: TalentClip): string {
  const triggers = [
    talent.trigger_on_gift ? '礼物触发' : '',
    talent.trigger_keywords.length > 0 ? `关键词 ${talent.trigger_keywords.length} 个` : '',
  ].filter(Boolean);
  return triggers.join(' · ') || '手动演播';
}

export function TalentPanel() {
  const [talents, setTalents] = useState<TalentClip[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TalentDraft>(emptyTalent);
  const [keywordsText, setKeywordsText] = useState('');
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    void api.listTalents()
      .then(({ talents: loadedTalents }) => {
        if (!active) return;
        setTalents(loadedTalents);
        if (loadedTalents[0]) {
          setSelectedId(loadedTalents[0].id);
          setDraft(talentRequest(loadedTalents[0]));
          setKeywordsText(loadedTalents[0].trigger_keywords.join(', '));
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (active) setInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedTalent = selectedId
    ? talents.find((talent) => talent.id === selectedId) ?? null
    : null;
  const isEditing = selectedId !== null && selectedId !== '';
  const formLocked = busy || initialLoading;

  function selectTalent(talent: TalentClip) {
    if (formLocked) return;
    setSelectedId(talent.id);
    setDraft(talentRequest(talent));
    setKeywordsText(talent.trigger_keywords.join(', '));
    setError('');
    setFeedback('');
  }

  function newTalent() {
    if (formLocked) return;
    setSelectedId('');
    setDraft(emptyTalent());
    setKeywordsText('');
    setError('');
    setFeedback('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formLocked) return;
    const audiotype = draft.livetalking_audiotype;
    if (audiotype !== null && (!Number.isInteger(audiotype) || audiotype < 0 || audiotype > 99)) {
      setError('LiveTalking 动作编号须为 0–99 的整数，留空则不指定动作。');
      return;
    }
    const request: TalentCreateRequest = {
      ...draft,
      name: draft.name.trim(),
      video_url: draft.video_url.trim(),
      bgm_url: draft.bgm_url.trim(),
      trigger_keywords: keywordsText.split(/[,，]/).map((keyword) => keyword.trim()).filter(Boolean),
      livetalking_audiotype: audiotype,
    };
    if (!request.name) {
      setError('请填写才艺名称。');
      return;
    }
    if (!request.video_url && audiotype === null) {
      setError('本地视频地址与 LiveTalking 动作编号至少填写一项');
      return;
    }

    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const result = isEditing && selectedId
        ? await api.updateTalent(selectedId, request)
        : await api.createTalent(request);
      setTalents((current) => {
        const exists = current.some((talent) => talent.id === result.talent.id);
        return exists
          ? current.map((talent) => talent.id === result.talent.id ? result.talent : talent)
          : [...current, result.talent];
      });
      setSelectedId(result.talent.id);
      setDraft(talentRequest(result.talent));
      setKeywordsText(result.talent.trigger_keywords.join(', '));
      setFeedback('才艺已保存。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (formLocked || !selectedTalent || !window.confirm(`删除「${selectedTalent.name}」？`)) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await api.deleteTalent(selectedTalent.id);
      const remaining = talents.filter((talent) => talent.id !== selectedTalent.id);
      setTalents(remaining);
      if (remaining[0]) {
        setSelectedId(remaining[0].id);
        setDraft(talentRequest(remaining[0]));
        setKeywordsText(remaining[0].trigger_keywords.join(', '));
      } else {
        setSelectedId('');
        setDraft(emptyTalent());
        setKeywordsText('');
      }
      setFeedback('才艺已删除。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function perform(talent: TalentClip) {
    if (formLocked) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await api.performTalent(talent.id);
      setFeedback(`已开始演播「${talent.name}」。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function previewDraft() {
    if (formLocked) return;
    if (!draft.video_url.trim()) {
      setError('请先填写或上传真人动作视频。');
      return;
    }
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await api.previewStageClip({
        video_url: draft.video_url.trim(),
        bgm_url: draft.bgm_url.trim(),
        title: draft.name.trim() || '才艺预演',
        category: draft.category,
        loop: draft.category === 'idle' || draft.category === 'talk',
        duration_sec: draft.duration_sec,
      });
      setFeedback(`已在舞台试播「${draft.name.trim() || '才艺预演'}」。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stopStageClip() {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await api.stopStageClip();
      setFeedback('已停止当前舞台演播。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function uploadAsset(
    event: ChangeEvent<HTMLInputElement>,
    field: 'video_url' | 'bgm_url',
    category: 'real_video' | 'bgm',
  ) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || formLocked) return;

    setBusy(true);
    setError('');
    void api.uploadAsset({ file, category })
      .then(({ url }) => setDraft((current) => ({ ...current, [field]: url })))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  }

  function updateCategory(value: string) {
    if (formLocked) return;
    const category = TALENT_CATEGORIES.find((candidate) => candidate === value);
    if (category) setDraft((current) => ({ ...current, category }));
  }

  return (
    <section className="pc-panel">
      <div className="pc-heading">
        <h2>才艺与真人实演库</h2>
        <div className="pc-actions">
          <button type="button" disabled={formLocked} onClick={newTalent}>新建才艺动作</button>
          <button className="pc-danger" type="button" aria-busy={busy} disabled={busy} onClick={() => void stopStageClip()}>
            停止当前舞台演播
          </button>
        </div>
      </div>
      <details className="pc-advanced-drawer pc-talent-tip">
        <summary>如何 1 分钟做出「林知夏」真人跳舞 / 展示商品视频？</summary>
        <div className="pc-advanced-content">
          <p>用手机录一段约 10 秒的动作，或在可灵、即梦、Wan2.2 用图片一键生成视频。优先使用透明背景或深色影棚背景，再把 `.mp4` / `.webm` 上传到这里。</p>
        </div>
      </details>

      <div className="pc-talent-layout">
        <aside className="pc-list pc-talent-list" aria-label="已保存的才艺动作">
          <h3 className="pc-talent-list-heading">手动演播</h3>
          {talents.map((talent) => (
            <article className={`pc-talent-row${talent.id === selectedId ? ' is-selected' : ''}`} key={talent.id}>
              <button className="pc-talent-select" type="button" aria-current={talent.id === selectedId ? 'true' : undefined} disabled={formLocked} onClick={() => selectTalent(talent)}>
                <strong>{talent.name}</strong>
                <span className="pc-talent-category">{CATEGORY_LABELS[talent.category]}</span>
                {talent.livetalking_audiotype !== null && talent.livetalking_audiotype !== undefined && (
                  <span className="pc-talent-gpu-badge">GPU #{talent.livetalking_audiotype}</span>
                )}
                <small>{triggerSummary(talent)}</small>
              </button>
              <button className="pc-compact pc-talent-perform" type="button" aria-busy={busy} disabled={formLocked} onClick={() => void perform(talent)}>
                演播
              </button>
            </article>
          ))}
          {initialLoading
            ? <p className="pc-muted" role="status">正在读取才艺动作…</p>
            : talents.length === 0 && <p className="pc-muted">还没有才艺动作。</p>}
        </aside>

        <form className="pc-form pc-editor pc-talent-editor" onSubmit={(event) => void save(event)}>
          <div className="pc-talent-section">
            <div className="pc-panel-section-heading">
              <h3>{isEditing ? '编辑才艺动作' : '新建才艺动作'}</h3>
              <span>基本信息</span>
            </div>
            <div className="pc-fields pc-talent-fields">
              <label>
                名称
                <input value={draft.name} maxLength={80} required disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} />
              </label>
              <label>
                分类
                <select value={draft.category} disabled={formLocked} onChange={(event) => updateCategory(event.target.value)}>
                  {TALENT_CATEGORIES.map((category) => <option key={category} value={category}>{CATEGORY_LABELS[category]}</option>)}
                </select>
              </label>
            </div>
          </div>
          <div className="pc-talent-section">
            <div className="pc-panel-section-heading"><h4>媒体与 GPU 来源</h4></div>
            <div className="pc-fields pc-talent-fields">
              <div className="pc-talent-media-field pc-wide">
                <label htmlFor="talent-video-url">本地动作视频 URL（.mp4/.webm/.mov，纯 GPU 动作可留空）</label>
                <div className="pc-talent-media-control">
                  <input id="talent-video-url" value={draft.video_url} maxLength={1000} placeholder="纯 LiveTalking GPU 动作可留空" disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, video_url: event.target.value }))} />
                  <label className="pc-upload" aria-busy={busy}>
                    上传视频
                    <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={formLocked} onChange={(event) => uploadAsset(event, 'video_url', 'real_video')} />
                  </label>
                </div>
              </div>
              <label>
                LiveTalking 动作编号（可选，0–99）
                <input type="number" min={0} max={99} step={1} value={draft.livetalking_audiotype ?? ''} placeholder="如填 4 对应全身跳舞；填写后本地视频可留空" disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, livetalking_audiotype: event.target.value === '' ? null : Number(event.target.value) }))} />
              </label>
              <label>
                播放时长上限（秒，留空按视频长度）
                <input type="number" min={1} max={180} step={1} value={draft.duration_sec ?? ''} disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, duration_sec: event.target.value === '' ? null : Number(event.target.value) }))} />
              </label>
            </div>
          </div>
          <div className="pc-talent-section">
            <div className="pc-panel-section-heading"><h4>BGM</h4></div>
            <div className="pc-fields pc-talent-fields">
              <div className="pc-talent-media-field pc-wide">
                <label htmlFor="talent-bgm-url">配套舞曲 / BGM URL（可选）</label>
                <div className="pc-talent-media-control">
                  <input id="talent-bgm-url" value={draft.bgm_url} maxLength={1000} disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, bgm_url: event.target.value }))} />
                  <label className="pc-upload" aria-busy={busy}>
                    上传舞曲
                    <input type="file" accept="audio/*" disabled={formLocked} onChange={(event) => uploadAsset(event, 'bgm_url', 'bgm')} />
                  </label>
                </div>
              </div>
            </div>
          </div>
          <div className="pc-talent-section">
            <div className="pc-panel-section-heading"><h4>触发配置</h4></div>
            <div className="pc-fields pc-talent-fields">
              <label>
                弹幕触发关键词（逗号分隔，如：跳舞,跳个舞,比心）
                <input value={keywordsText} maxLength={500} disabled={formLocked} onChange={(event) => setKeywordsText(event.target.value)} />
              </label>
              <div className="pc-talent-trigger-row pc-wide">
                <label className="pc-check"><input type="checkbox" checked={draft.trigger_on_gift} disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, trigger_on_gift: event.target.checked }))} />收到礼物自动触发</label>
                <label>最低礼物金额门槛（0 为任意礼物）<input type="number" min={0} step={0.01} value={draft.min_gift_value} disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, min_gift_value: Number(event.target.value) }))} /></label>
                <label className="pc-check"><input type="checkbox" checked={draft.enabled} disabled={formLocked} onChange={(event) => setDraft((current) => ({ ...current, enabled: event.target.checked }))} />启用此才艺</label>
              </div>
            </div>
          </div>
          <div className="pc-talent-section pc-talent-preview-section">
            <div className="pc-panel-section-heading"><h4>手动演播与预览</h4></div>
            <button className="pc-compact" type="button" aria-busy={busy} disabled={formLocked || !draft.video_url.trim()} onClick={() => void previewDraft()}>
              立即在舞台试播
            </button>
          </div>
          <div className="pc-form-footer">
            <div className="pc-form-footer-actions">
              {isEditing && <button className="pc-danger" type="button" aria-busy={busy} disabled={formLocked} onClick={() => void remove()}>删除</button>}
            </div>
            <button className="pc-primary" type="submit" aria-busy={busy} disabled={formLocked}>
              {busy ? '处理中…' : '保存才艺'}
            </button>
          </div>
        </form>
      </div>
      {feedback && <p className="pc-good pc-talent-feedback" role="status">{feedback}</p>}
      {error && <p className="pc-error" role="alert">{error}</p>}
    </section>
  );
}
