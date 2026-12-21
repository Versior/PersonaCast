import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { EMOTIONS, MOTIONS, UIS } from '@/types/contract';
import type { Beat, Chapter, Emotion, Motion, Story, StoryInput, StoryState, UI, VoteConfig } from '@/types/contract';

interface StoryPanelProps {
  stories: Story[];
  activeVote: StoryState | null;
  onChanged: () => void;
}

function shortId(prefix: 'ch' | 'beat' | 'opt'): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
}

const blankVote = (): VoteConfig => ({ enabled: false, timer_sec: 15, prompt: '', options: [] });
const blankChapter = (index: number): Chapter => ({
  chapter_id: shortId('ch'), title: `第${index + 1}章`, script: '', beats: [], bgm_url: '', bgm_ducking_db: -12, vote: blankVote(),
});
const blankBeat = (): Beat => ({ beat_id: shortId('beat'), text: '', emotion: 'neutral', motion: 'talk', ui: 'none', pause_ms: 0 });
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
const UI_LABELS: Record<UI, string> = {
  none: '无',
  highlight_price: '高亮价格',
  show_coupon: '显示优惠券',
  flash_alert: '闪烁提醒',
  vote_start: '开始投票',
  vote_end: '结束投票',
};

export function StoryPanel({ stories, activeVote, onChanged }: StoryPanelProps) {
  const [story, setStory] = useState<Story | null>(stories[0] ?? null);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const boundedChapterIndex = Math.min(chapterIndex, Math.max(0, (story?.chapters.length ?? 0) - 1));
  const chapter = story?.chapters[boundedChapterIndex];

  useEffect(() => {
    setStory((current) => current ?? stories[0] ?? null);
  }, [stories]);

  useEffect(() => {
    const lastChapterIndex = Math.max(0, (story?.chapters.length ?? 0) - 1);
    setChapterIndex((current) => Math.min(current, lastChapterIndex));
  }, [story?.id, story?.chapters.length]);

  function updateChapter(patch: Partial<Chapter>) {
    if (!story || busy) return;
    setStory({ ...story, chapters: story.chapters.map((item, index) => index === boundedChapterIndex ? { ...item, ...patch } : item) });
  }

  function updateBeat(beatIndex: number, patch: Partial<Beat>) {
    if (!chapter || busy) return;
    updateChapter({ beats: chapter.beats.map((beat, index) => index === beatIndex ? { ...beat, ...patch } : beat) });
  }

  function updateVote(patch: Partial<VoteConfig>) {
    if (chapter && !busy) updateChapter({ vote: { ...chapter.vote, ...patch } });
  }

  function newStory() {
    if (busy) return;
    const firstChapter = blankChapter(0);
    setStory({ id: '', title: '未命名故事', synopsis: '', is_active: false, entry_chapter_id: firstChapter.chapter_id, chapters: [firstChapter], created_at_ms: 0, updated_at_ms: 0 });
    setChapterIndex(0);
  }

  async function save() {
    if (!story || busy) return;
    setBusy(true); setError('');
    try {
      const request: StoryInput = {
        title: story.title,
        synopsis: story.synopsis,
        is_active: story.is_active,
        entry_chapter_id: story.entry_chapter_id,
        chapters: story.chapters,
      };
      const result = story.id
        ? await api.updateStory(story.id, request)
        : await api.createStory(request);
      setStory(result.story);
      onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  async function seedStory() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.seedTemplates('story');
      const seededStory = result.stories.find((item) => item.title === '午夜信号站') ?? result.stories[0] ?? null;
      setStory(seededStory);
      setChapterIndex(0);
      onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (busy || !story?.id || !window.confirm(`删除「${story.title}」？`)) return;
    setBusy(true); setError('');
    try { await api.deleteStory(story.id); setStory(stories.find((item) => item.id !== story.id) ?? null); setChapterIndex(0); onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  async function cast(optionId: string) {
    if (busy) return;
    try { await api.voteStory({ option_id: optionId, source: 'console' }); onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  return (
    <section className="pc-panel">
      <div className="pc-heading">
        <h2>故事</h2>
        <div className="pc-actions">
          <button type="button" aria-busy={busy} disabled={busy} onClick={() => void seedStory()}>
            {busy ? '处理中…' : '导入互动剧本《午夜信号站》'}
          </button>
          <button type="button" disabled={busy} onClick={newStory}>新建故事</button>
          {story?.id && (
            <button type="button" aria-busy={busy} disabled={busy} onClick={() => void remove()}>
              {busy ? '处理中…' : '删除故事'}
            </button>
          )}
        </div>
      </div>
      <div className="pc-story-layout">
        <div className="pc-list">
          {stories.map((item) => (
            <button
              type="button"
              className={`pc-product-row ${item.id === story?.id ? 'is-selected' : ''}`}
              key={item.id}
              disabled={busy}
              onClick={() => { if (!busy) { setStory(item); setChapterIndex(0); } }}
            >
              <span>
                <strong>{item.title}</strong>
                <small>{item.chapters.length} 章 · {item.is_active ? '活动' : '草稿'}</small>
              </span>
            </button>
          ))}
          {stories.length === 0 && <p className="pc-muted">还没有故事。</p>}
        </div>
        {story && chapter && (
          <div className="pc-editor pc-story-editor">
            <section className="pc-story-section">
              <div className="pc-panel-section-heading"><h3>基本信息</h3></div>
              <div className="pc-fields">
                <label className="pc-wide">
                  故事标题
                  <input
                    value={story.title}
                    maxLength={120}
                    disabled={busy}
                    onChange={(event) => setStory({ ...story, title: event.target.value })}
                  />
                </label>
                <label className="pc-wide">
                  简介
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={story.synopsis}
                    disabled={busy}
                    onChange={(event) => setStory({ ...story, synopsis: event.target.value })}
                  />
                </label>
                <div className="pc-story-meta-row">
                  <label>
                    入口章节
                    <select
                      value={story.entry_chapter_id}
                      disabled={busy}
                      onChange={(event) => setStory({ ...story, entry_chapter_id: event.target.value })}
                    >
                      {story.chapters.map((item, index) => (
                        <option key={item.chapter_id} value={item.chapter_id}>
                          {index + 1}. {item.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pc-check">
                    <input
                      type="checkbox"
                      checked={story.is_active}
                      disabled={busy}
                      onChange={(event) => setStory({ ...story, is_active: event.target.checked })}
                    />
                    设为活动故事
                  </label>
                </div>
              </div>
            </section>
            <section className="pc-story-section pc-story-chapters-section">
              <div className="pc-panel-section-heading"><h3>章节</h3></div>
              <div className="pc-chapter-tabs">
                {story.chapters.map((item, index) => (
                  <button
                    type="button"
                    className={index === boundedChapterIndex ? 'is-selected' : ''}
                    key={item.chapter_id}
                    disabled={busy}
                    onClick={() => setChapterIndex(index)}
                  >
                    第 {index + 1} 章
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy || story.chapters.length >= 50}
                  onClick={() => {
                    const next = blankChapter(story.chapters.length);
                    setStory({ ...story, chapters: [...story.chapters, next] });
                    setChapterIndex(story.chapters.length);
                  }}
                >
                  + 新增章节
                </button>
                {story.chapters.length > 1 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const chapters = story.chapters
                        .filter((_, index) => index !== boundedChapterIndex)
                        .map((item) => ({
                          ...item,
                          vote: {
                            ...item.vote,
                            options: item.vote.options.map((option) => option.next_chapter_id === chapter.chapter_id
                              ? { ...option, next_chapter_id: '' }
                              : option),
                          },
                        }));
                      setStory({
                        ...story,
                        chapters,
                        entry_chapter_id: story.entry_chapter_id === chapter.chapter_id
                          ? chapters[0].chapter_id
                          : story.entry_chapter_id,
                      });
                      setChapterIndex(Math.max(0, boundedChapterIndex - 1));
                    }}
                  >
                    移除当前章
                  </button>
                )}
              </div>
              <div className="pc-fields">
                <label className="pc-wide">
                  章节标题
                  <input
                    value={chapter.title}
                    maxLength={120}
                    disabled={busy}
                    onChange={(event) => updateChapter({ title: event.target.value })}
                  />
                </label>
                <label className="pc-wide">
                  旁白（没有节拍时播放）
                  <textarea
                    rows={4}
                    maxLength={20000}
                    value={chapter.script}
                    disabled={busy}
                    onChange={(event) => updateChapter({ script: event.target.value })}
                  />
                </label>
              </div>
              <div className="pc-bgm-row">
                <label>
                  背景音乐 URL
                  <input value={chapter.bgm_url} disabled={busy} onChange={(event) => updateChapter({ bgm_url: event.target.value })} />
                </label>
                <label className="pc-upload" aria-busy={busy}>
                  上传背景音乐
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,.aac,.ogg"
                    disabled={busy}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (!file) return;
                      const chapterId = chapter.chapter_id;
                      setBusy(true);
                      setError('');
                      void api.uploadAsset({ file, category: 'bgm' })
                        .then((asset) => setStory((current) => current && ({
                          ...current,
                          chapters: current.chapters.map((item) => item.chapter_id === chapterId
                            ? { ...item, bgm_url: asset.url }
                            : item),
                        })))
                        .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
                        .finally(() => setBusy(false));
                    }}
                  />
                </label>
                <label>
                  BGM 闪避 (dB)
                  <input
                    type="number"
                    min={-40}
                    max={0}
                    value={chapter.bgm_ducking_db}
                    disabled={busy}
                    onChange={(event) => updateChapter({ bgm_ducking_db: Number(event.target.value) })}
                  />
                </label>
              </div>
            </section>
            <section className="pc-story-section pc-story-beats-section">
              <div className="pc-panel-section-heading"><h3>节拍配置</h3></div>
              <div className="pc-beats">
                <div className="pc-heading">
                  <h3>节拍</h3>
                  <button
                    type="button"
                    disabled={busy || chapter.beats.length >= 200}
                    onClick={() => updateChapter({ beats: [...chapter.beats, blankBeat()] })}
                  >
                    添加节拍
                  </button>
                </div>
                {chapter.beats.map((beat, index) => (
                  <div className="pc-editor pc-beat" key={beat.beat_id}>
                    <div className="pc-beat-heading">
                      <strong>节拍 #{index + 1}</strong>
                      <button
                        className="pc-compact"
                        type="button"
                        disabled={busy}
                        onClick={() => updateChapter({
                          beats: chapter.beats.filter((_, beatIndex) => beatIndex !== index),
                        })}
                      >
                        移除
                      </button>
                    </div>
                    <label className="pc-wide">
                      台词内容
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={beat.text}
                        disabled={busy}
                        onChange={(event) => updateBeat(index, { text: event.target.value })}
                      />
                    </label>
                    <div className="pc-fields-4">
                      <label>
                        情绪
                        <select value={beat.emotion} disabled={busy} onChange={(event) => updateBeat(index, { emotion: event.target.value as Emotion })}>
                          {EMOTIONS.map((value) => (
                            <option key={value} value={value}>{EMOTION_LABELS[value]}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        动作
                        <select value={beat.motion} disabled={busy} onChange={(event) => updateBeat(index, { motion: event.target.value as Motion })}>
                          {MOTIONS.map((value) => (
                            <option key={value} value={value}>{MOTION_LABELS[value]}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        界面指令
                        <select value={beat.ui} disabled={busy} onChange={(event) => updateBeat(index, { ui: event.target.value as UI })}>
                          {UIS.map((ui) => (
                            <option key={ui} value={ui}>{UI_LABELS[ui]}</option>
                          ))}
                        </select>
                        <small className="pc-muted">投票由章节投票配置处理。</small>
                      </label>
                      <label>
                        停顿 (ms)
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={beat.pause_ms}
                          disabled={busy}
                          onChange={(event) => updateBeat(index, { pause_ms: Number(event.target.value) })}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </section>
            <section className="pc-story-section pc-story-vote-section">
              <div className="pc-panel-section-heading"><h3>投票配置</h3></div>
              <fieldset className="pc-vote-fieldset" disabled={busy}>
                <legend>章节投票</legend>
                <label className="pc-check">
                  <input
                    type="checkbox"
                    checked={chapter.vote.enabled}
                    onChange={(event) => {
                      const options = event.target.checked && chapter.vote.options.length < 2
                        ? [
                          { option_id: shortId('opt'), label: '选项一', next_chapter_id: '' },
                          { option_id: shortId('opt'), label: '选项二', next_chapter_id: '' },
                        ]
                        : event.target.checked ? chapter.vote.options : [];
                      updateVote({ enabled: event.target.checked, options });
                    }}
                  />
                  章节结束后开启投票
                </label>
                {chapter.vote.enabled && (
                  <>
                    <div className="pc-vote-fields">
                      <label>
                        投票问题
                        <input
                          maxLength={200}
                          value={chapter.vote.prompt}
                          onChange={(event) => updateVote({ prompt: event.target.value })}
                        />
                      </label>
                      <label>
                        时长（秒）
                        <input
                          type="number"
                          min={5}
                          max={120}
                          value={chapter.vote.timer_sec}
                          onChange={(event) => updateVote({ timer_sec: Number(event.target.value) })}
                        />
                      </label>
                    </div>
                    <div className="pc-vote-options-heading">
                      <strong>投票选项</strong>
                      <button
                        type="button"
                        disabled={chapter.vote.options.length >= 4}
                        onClick={() => updateVote({
                          options: [...chapter.vote.options, {
                            option_id: shortId('opt'),
                            label: '新选项',
                            next_chapter_id: '',
                          }],
                        })}
                      >
                        添加选项
                      </button>
                    </div>
                    <div className="pc-list pc-vote-options">
                      {chapter.vote.options.map((option, index) => (
                        <div className="pc-branch" key={option.option_id}>
                          <label>
                            选项文字
                            <input
                              maxLength={40}
                              value={option.label}
                              onChange={(event) => updateVote({
                                options: chapter.vote.options.map((item, itemIndex) => itemIndex === index
                                  ? { ...item, label: event.target.value }
                                  : item),
                              })}
                            />
                          </label>
                          <label>
                            胜出后章节
                            <select
                              value={option.next_chapter_id}
                              onChange={(event) => updateVote({
                                options: chapter.vote.options.map((item, itemIndex) => itemIndex === index
                                  ? { ...item, next_chapter_id: event.target.value }
                                  : item),
                              })}
                            >
                              <option value="">结束故事</option>
                              {story.chapters
                                .filter((item) => item.chapter_id !== chapter.chapter_id)
                                .map((item) => (
                                  <option key={item.chapter_id} value={item.chapter_id}>{item.title}</option>
                                ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            disabled={chapter.vote.options.length <= 2}
                            onClick={() => updateVote({
                              options: chapter.vote.options.filter((_, itemIndex) => itemIndex !== index),
                            })}
                          >
                            移除
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </fieldset>
              {activeVote?.voting_active && activeVote.story_id === story.id && activeVote.chapter_id === chapter.chapter_id && (
                <div className="pc-vote">
                  <strong>当前投票 · {activeVote.remaining_sec}s</strong>
                  {activeVote.options.map((option) => (
                    <button type="button" key={option.id} disabled={busy} onClick={() => void cast(option.id)}>
                      {option.label} <span>{option.votes}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
            <div className="pc-form-footer pc-form-footer--end">
              <div className="pc-form-footer-actions">
                <button type="button" className="pc-primary" aria-busy={busy} disabled={busy} onClick={() => void save()}>
                  {busy ? '保存中…' : '保存故事'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {error && <p className="pc-error" role="alert">{error}</p>}
    </section>
  );
}
