import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import { api, mediaUrl } from '@/lib/api';
import { KNOWLEDGE_CATEGORIES } from '@/types/contract';
import type {
  KnowledgeCategory,
  KnowledgeCreateRequest,
  KnowledgeEntry,
  KnowledgeUpdateRequest,
  Product,
} from '@/types/contract';

interface ProductPanelProps {
  products: Product[];
  activeProductId: string | null;
  onChanged: () => void;
}

const KNOWLEDGE_CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  product: '商品卖点',
  shipping: '发货物流',
  aftersale: '售后保障',
  promo: '活动优惠',
  general: '通用问答',
};

function emptyKnowledgeEntry(): KnowledgeEntry {
  return {
    id: '',
    title: '',
    category: 'general',
    keywords: [],
    content: '',
    enabled: true,
    created_at_ms: 0,
    updated_at_ms: 0,
  };
}

function parseKeywords(value: string): string[] {
  return [...new Set(value.split(/[,，\n]/).map((keyword) => keyword.trim()).filter(Boolean))];
}

export function ProductPanel({ products, activeProductId, onChanged }: ProductPanelProps) {
  const [activeTab, setActiveTab] = useState<'products' | 'knowledge'>('products');
  const [selectedId, setSelectedId] = useState<string | null>(products[0]?.id ?? null);
  const [selectedOverride, setSelectedOverride] = useState<Product | null>(null);
  const selected = selectedOverride ?? products.find((product) => product.id === selectedId) ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [knowledgeEntries, setKnowledgeEntries] = useState<KnowledgeEntry[]>([]);
  const [knowledgeDraft, setKnowledgeDraft] = useState<KnowledgeEntry>(emptyKnowledgeEntry);
  const [knowledgeLoaded, setKnowledgeLoaded] = useState(false);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeBusy, setKnowledgeBusy] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState('');
  const [knowledgeFeedback, setKnowledgeFeedback] = useState('');

  useEffect(() => {
    if (selectedId === '') return;
    if (selectedId && products.some((product) => product.id === selectedId)) {
      if (selectedOverride?.id === selectedId) setSelectedOverride(null);
      return;
    }
    if (selectedOverride?.id === selectedId) return;
    setSelectedId(products[0]?.id ?? null);
  }, [products, selectedId, selectedOverride]);

  useEffect(() => {
    if (activeTab !== 'knowledge' || knowledgeLoaded) return;
    let active = true;
    setKnowledgeLoading(true);
    setKnowledgeError('');
    void api.listKnowledge().then(({ entries }) => {
      if (!active) return;
      setKnowledgeEntries(entries);
      setKnowledgeLoaded(true);
      setKnowledgeDraft((current) => {
        const selectedEntry = entries.find((entry) => entry.id === current.id) ?? entries[0];
        return selectedEntry ? { ...selectedEntry, keywords: [...selectedEntry.keywords] } : emptyKnowledgeEntry();
      });
    }).catch((cause: unknown) => {
      if (active) setKnowledgeError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => {
      if (active) setKnowledgeLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeTab, knowledgeLoaded]);

  async function remove(product: Product) {
    if (!window.confirm(`删除「${product.name}」？`)) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteProduct(product.id);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function seedProducts() {
    setBusy(true);
    setError('');
    try {
      await api.seedTemplates('ecommerce');
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function seedKnowledge() {
    setKnowledgeBusy(true);
    setKnowledgeError('');
    setKnowledgeFeedback('');
    try {
      const result = await api.seedKnowledge();
      setKnowledgeEntries(result.entries);
      setKnowledgeDraft(result.entries[0] ? { ...result.entries[0], keywords: [...result.entries[0].keywords] } : emptyKnowledgeEntry());
      setKnowledgeFeedback(`已导入 ${result.added} 条通用 FAQ。`);
    } catch (cause) {
      setKnowledgeError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setKnowledgeBusy(false);
    }
  }

  function newKnowledge() {
    setKnowledgeDraft(emptyKnowledgeEntry());
    setKnowledgeError('');
    setKnowledgeFeedback('');
  }

  async function saveKnowledge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = knowledgeDraft.title.trim();
    const content = knowledgeDraft.content.trim();
    if (!title || !content) {
      setKnowledgeError('请填写标题和权威回复内容。');
      return;
    }
    const fields = {
      title,
      category: knowledgeDraft.category,
      keywords: parseKeywords(knowledgeDraft.keywords.join(',')),
      content,
      enabled: knowledgeDraft.enabled,
    };
    setKnowledgeBusy(true);
    setKnowledgeError('');
    setKnowledgeFeedback('');
    try {
      const result = knowledgeDraft.id
        ? await api.updateKnowledge(knowledgeDraft.id, fields satisfies KnowledgeUpdateRequest)
        : await api.createKnowledge(fields satisfies KnowledgeCreateRequest);
      setKnowledgeEntries((current) => {
        const exists = current.some((entry) => entry.id === result.entry.id);
        return exists
          ? current.map((entry) => entry.id === result.entry.id ? result.entry : entry)
          : [result.entry, ...current];
      });
      setKnowledgeDraft({ ...result.entry, keywords: [...result.entry.keywords] });
      setKnowledgeFeedback('词条已保存。');
    } catch (cause) {
      setKnowledgeError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function deleteKnowledge() {
    if (!knowledgeDraft.id || !window.confirm(`删除「${knowledgeDraft.title}」？`)) return;
    setKnowledgeBusy(true);
    setKnowledgeError('');
    setKnowledgeFeedback('');
    try {
      await api.deleteKnowledge(knowledgeDraft.id);
      const remaining = knowledgeEntries.filter((entry) => entry.id !== knowledgeDraft.id);
      setKnowledgeEntries(remaining);
      setKnowledgeDraft(remaining[0] ? { ...remaining[0], keywords: [...remaining[0].keywords] } : emptyKnowledgeEntry());
      setKnowledgeFeedback('词条已删除。');
    } catch (cause) {
      setKnowledgeError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const current = selected;
    const stockValue = values.get('stock');
    const body = {
      name: String(values.get('name') ?? ''),
      price: Number(values.get('price')),
      original_price: Number(values.get('original_price')),
      stock: stockValue === null || stockValue === '' ? null : Number(stockValue),
      coupon_text: String(values.get('coupon_text') ?? ''),
      selling_points: String(values.get('selling_points') ?? '').split('\n').map((value) => value.trim()).filter(Boolean),
      image_url: String(values.get('image_url') ?? ''),
      showcase_video_url: String(values.get('showcase_video_url') ?? '').trim(),
      usage_video_url: String(values.get('usage_video_url') ?? '').trim(),
      is_active: values.has('is_active'),
      slot_index: Number(values.get('slot_index')),
    };
    setBusy(true);
    setError('');
    try {
      const result = current?.id
        ? await api.updateProduct(current.id, body)
        : await api.createProduct(body);
      setSelectedId(result.product.id);
      setSelectedOverride(result.product);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function newProduct() {
    setSelectedId('');
    setSelectedOverride({
      id: '',
      name: '',
      price: 0,
      stock: null,
      original_price: 0,
      coupon_text: '',
      selling_points: [],
      image_url: '',
      showcase_video_url: '',
      usage_video_url: '',
      is_active: true,
      slot_index: products.length,
    });
  }

  function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    const form = event.currentTarget.form;
    const imageField = form?.elements.namedItem('image_url');
    if (!file || !(imageField instanceof HTMLInputElement)) return;

    setBusy(true);
    setError('');
    void api.uploadAsset({ file, category: 'product_image' })
      .then((asset) => { imageField.value = asset.url; })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  }

  function uploadVideo(
    event: ChangeEvent<HTMLInputElement>,
    fieldName: 'showcase_video_url' | 'usage_video_url',
  ) {
    const file = event.currentTarget.files?.[0];
    const form = event.currentTarget.form;
    const videoField = form?.elements.namedItem(fieldName);
    event.currentTarget.value = '';
    if (!file || !(videoField instanceof HTMLInputElement)) return;

    setBusy(true);
    setError('');
    void api.uploadAsset({ file, category: 'real_video' })
      .then((asset) => { videoField.value = asset.url; })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  }

  async function previewVideo(
    event: MouseEvent<HTMLButtonElement>,
    category: 'showcase' | 'usage',
  ) {
    const form = event.currentTarget.form;
    const fieldName = category === 'showcase' ? 'showcase_video_url' : 'usage_video_url';
    const videoField = form?.elements.namedItem(fieldName);
    const nameField = form?.elements.namedItem('name');
    if (!(videoField instanceof HTMLInputElement) || !videoField.value.trim()) {
      setError('请先填写或上传演示视频 URL。');
      return;
    }
    const name = nameField instanceof HTMLInputElement ? nameField.value.trim() : '';
    setBusy(true);
    setError('');
    try {
      await api.previewStageClip({
        video_url: videoField.value.trim(),
        title: `${category === 'showcase' ? '展示商品' : '实测使用'} · ${name}`.slice(0, 80),
        category,
        loop: true,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pc-panel">
      <div className="pc-subtabs" role="tablist" aria-label="商品与知识库">
        <button type="button" role="tab" aria-selected={activeTab === 'products'} className={`pc-subtab${activeTab === 'products' ? ' is-active' : ''}`} onClick={() => setActiveTab('products')}>商品货盘</button>
        <button type="button" role="tab" aria-selected={activeTab === 'knowledge'} className={`pc-subtab${activeTab === 'knowledge' ? ' is-active' : ''}`} onClick={() => setActiveTab('knowledge')}>直播间知识库（FAQ · 防 AI 编造）</button>
      </div>
      {activeTab === 'products' && <>
        <div className="pc-heading">
          <h2>商品</h2>
          <div className="pc-actions">
            <button type="button" aria-busy={busy} disabled={busy} onClick={() => void seedProducts()}>{busy ? '处理中…' : '导入示例商品'}</button>
            <button type="button" disabled={busy} onClick={newProduct}>新建商品</button>
          </div>
        </div>
        <div className="pc-product-layout">
        <div className="pc-list">
          {products.length === 0 && <p className="pc-muted">还没有商品。</p>}
          {products.map((product) => (
            <button
              type="button"
              className={`pc-product-row ${selectedId === product.id ? 'is-selected' : ''}`}
              aria-current={activeProductId === product.id ? 'true' : undefined}
              disabled={busy}
              key={product.id}
              onClick={() => { setSelectedId(product.id); setSelectedOverride(null); }}
            >
              {product.image_url ? <img src={mediaUrl(product.image_url)} alt="" /> : <span className="pc-image-placeholder">—</span>}
              <span>
                <strong>{product.name}</strong>
                <small>¥{product.price.toFixed(2)} · 槽位 {product.slot_index}</small>
              </span>
              <em>{activeProductId === product.id ? '当前讲解' : product.is_active ? '参与讲解' : '已停用'}</em>
            </button>
          ))}
        </div>
        {selected && (
          <form key={selected.id || 'new-product'} className="pc-form pc-editor" onSubmit={(event) => void save(event)}>
            <h3>{selected.id ? '编辑商品' : '新商品'}</h3>
            <div className="pc-product-section pc-product-section--identity">
              <div className="pc-panel-section-heading"><h4>商品资料</h4></div>
              <div className="pc-fields">
                <label className="pc-wide">商品名<input name="name" required maxLength={120} disabled={busy} defaultValue={selected.name} /></label>
              </div>
            </div>
            <div className="pc-product-section">
              <div className="pc-panel-section-heading"><h4>价格库存</h4></div>
              <div className="pc-fields-4">
                <label>售价 (¥)<input name="price" type="number" min={0} step={0.01} required disabled={busy} defaultValue={selected.price} /></label>
                <label>划线价 (¥)<input name="original_price" type="number" min={0} step={0.01} required disabled={busy} defaultValue={selected.original_price} /></label>
                <label>库存（留空不限）<input name="stock" type="number" min={0} step={1} disabled={busy} defaultValue={selected.stock ?? ''} /></label>
                <label>槽位<input name="slot_index" type="number" min={0} max={99} required disabled={busy} defaultValue={selected.slot_index} /></label>
              </div>
            </div>
            <div className="pc-product-section">
              <div className="pc-panel-section-heading"><h4>优惠与卖点</h4></div>
              <div className="pc-fields">
                <label>优惠券文案<input name="coupon_text" maxLength={64} disabled={busy} defaultValue={selected.coupon_text} /></label>
                <label className="pc-wide">卖点（每行一条）<textarea name="selling_points" rows={4} maxLength={960} disabled={busy} defaultValue={selected.selling_points.join('\n')} /></label>
              </div>
            </div>
            <div className="pc-product-section">
              <div className="pc-panel-section-heading"><h4>素材</h4></div>
              <div className="pc-fields">
                <div className="pc-product-image-field">
                  <label htmlFor="product-image-url">商品图 URL</label>
                  <div className="pc-product-image-control">
                    <input
                      id="product-image-url"
                      name="image_url"
                      required
                      maxLength={1000}
                      disabled={busy}
                      defaultValue={selected.image_url}
                    />
                    <label className="pc-upload" aria-busy={busy}>
                      上传商品图
                      <input type="file" accept="image/*" disabled={busy} onChange={uploadImage} />
                    </label>
                  </div>
                </div>
                <div className="pc-product-video-grid">
                  <div className="pc-product-video-field">
                    <label htmlFor="product-showcase-video">展示商品视频（拿起/特写演示）</label>
                    <div className="pc-product-video-control">
                      <input
                        id="product-showcase-video"
                        name="showcase_video_url"
                        maxLength={1000}
                        disabled={busy}
                        defaultValue={selected.showcase_video_url ?? ''}
                      />
                      <label className="pc-upload" aria-busy={busy}>
                        上传
                        <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={busy} onChange={(event) => uploadVideo(event, 'showcase_video_url')} />
                      </label>
                      <button className="pc-compact" type="button" aria-busy={busy} disabled={busy} onClick={(event) => void previewVideo(event, 'showcase')}>试播</button>
                    </div>
                  </div>
                  <div className="pc-product-video-field">
                    <label htmlFor="product-usage-video">使用商品视频（佩戴/实测演示）</label>
                    <div className="pc-product-video-control">
                      <input
                        id="product-usage-video"
                        name="usage_video_url"
                        maxLength={1000}
                        disabled={busy}
                        defaultValue={selected.usage_video_url ?? ''}
                      />
                      <label className="pc-upload" aria-busy={busy}>
                        上传
                        <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={busy} onChange={(event) => uploadVideo(event, 'usage_video_url')} />
                      </label>
                      <button className="pc-compact" type="button" aria-busy={busy} disabled={busy} onClick={(event) => void previewVideo(event, 'usage')}>试播</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="pc-form-footer">
              <label className="pc-check"><input name="is_active" type="checkbox" disabled={busy} defaultChecked={selected.is_active} />参与本轮带货</label>
              <div className="pc-form-footer-actions">
                {selected.id && (
                  <button
                    className="pc-danger"
                    type="button"
                    aria-busy={busy}
                    disabled={busy}
                    onClick={() => void remove(selected)}
                  >
                    删除
                  </button>
                )}
                <button className="pc-primary" type="submit" aria-busy={busy} disabled={busy}>
                  {busy ? '保存中…' : '保存商品'}
                </button>
              </div>
            </div>
          </form>
        )}
        </div>
        {error && <p className="pc-error" role="alert">{error}</p>}
      </>}
      {activeTab === 'knowledge' && <section className="pc-knowledge-workbench" aria-label="直播间知识库">
        <div className="pc-heading">
          <div><h2>直播间知识库</h2><p className="pc-muted">AI 回答商品、物流和售后问题时，只能引用这些权威内容。</p></div>
          <div className="pc-actions">
            <button type="button" aria-busy={knowledgeBusy} disabled={knowledgeBusy || knowledgeLoading} onClick={() => void seedKnowledge()}>{knowledgeBusy ? '导入中…' : '导入通用电商 FAQ'}</button>
            <button type="button" disabled={knowledgeBusy || knowledgeLoading} onClick={newKnowledge}>新建词条</button>
          </div>
        </div>
        <div className="pc-knowledge-layout">
          <div className="pc-knowledge-list">
            {knowledgeLoading && <p className="pc-muted">正在读取知识库…</p>}
            {!knowledgeLoading && knowledgeEntries.length === 0 && <p className="pc-muted">还没有知识库词条。</p>}
            {knowledgeEntries.map((entry) => <button type="button" key={entry.id} disabled={knowledgeBusy || knowledgeLoading} className={`pc-knowledge-row${knowledgeDraft.id === entry.id ? ' is-selected' : ''}`} onClick={() => setKnowledgeDraft({ ...entry, keywords: [...entry.keywords] })}>
              <span className="pc-knowledge-row__top"><strong>{entry.title}</strong><span className="pc-knowledge-category">{KNOWLEDGE_CATEGORY_LABELS[entry.category]}</span></span>
              <span className="pc-knowledge-row__bottom"><span>{entry.keywords.slice(0, 3).join(' · ') || '未设置关键词'}</span><em className={entry.enabled ? 'is-enabled' : ''}>{entry.enabled ? '已启用' : '已停用'}</em></span>
            </button>)}
          </div>
          <form className="pc-form pc-editor pc-knowledge-editor" onSubmit={(event) => void saveKnowledge(event)}>
            <h3>{knowledgeDraft.id ? '编辑词条' : '新建词条'}</h3>
            <div className="pc-fields">
              <label className="pc-wide">标题<input required maxLength={80} disabled={knowledgeBusy || knowledgeLoading} value={knowledgeDraft.title} onChange={(event) => setKnowledgeDraft((current) => ({ ...current, title: event.target.value }))} /></label>
              <label>分类<select disabled={knowledgeBusy || knowledgeLoading} value={knowledgeDraft.category} onChange={(event) => setKnowledgeDraft((current) => ({ ...current, category: event.target.value as KnowledgeCategory }))}>{KNOWLEDGE_CATEGORIES.map((category) => <option key={category} value={category}>{KNOWLEDGE_CATEGORY_LABELS[category]}</option>)}</select></label>
              <label>触发关键词（逗号分隔）<input disabled={knowledgeBusy || knowledgeLoading} value={knowledgeDraft.keywords.join(', ')} onChange={(event) => setKnowledgeDraft((current) => ({ ...current, keywords: parseKeywords(event.target.value) }))} placeholder="价格, 发货, 退换" /></label>
              <label className="pc-wide">权威回复内容（AI 回答时严格以此为准）<textarea required rows={8} maxLength={1500} disabled={knowledgeBusy || knowledgeLoading} value={knowledgeDraft.content} onChange={(event) => setKnowledgeDraft((current) => ({ ...current, content: event.target.value }))} /></label>
            </div>
            <div className="pc-form-footer">
              <label className="pc-check"><input type="checkbox" disabled={knowledgeBusy || knowledgeLoading} checked={knowledgeDraft.enabled} onChange={(event) => setKnowledgeDraft((current) => ({ ...current, enabled: event.target.checked }))} />启用</label>
              <div className="pc-form-footer-actions">
                {knowledgeDraft.id && <button className="pc-danger" type="button" aria-busy={knowledgeBusy} disabled={knowledgeBusy || knowledgeLoading} onClick={() => void deleteKnowledge()}>删除</button>}
                <button className="pc-primary" type="submit" aria-busy={knowledgeBusy} disabled={knowledgeBusy || knowledgeLoading}>{knowledgeBusy ? '保存中…' : '保存词条'}</button>
              </div>
            </div>
          </form>
        </div>
        {knowledgeError && <p className="pc-error" role="alert">{knowledgeError}</p>}
        {knowledgeFeedback && <p className="pc-good" role="status">{knowledgeFeedback}</p>}
      </section>}
    </section>
  );
}
