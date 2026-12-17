import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import { api, mediaUrl } from '@/lib/api';
import type { Product } from '@/types/contract';

interface ProductPanelProps {
  products: Product[];
  activeProductId: string | null;
  onChanged: () => void;
}

export function ProductPanel({ products, activeProductId, onChanged }: ProductPanelProps) {
  const [selected, setSelected] = useState<Product | null>(products[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (selected?.id && !products.some((product) => product.id === selected.id)) {
      setSelected(products[0] ?? null);
    }
  }, [products, selected]);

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
      setSelected(result.product);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function newProduct() {
    setSelected({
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
              className={`pc-product-row ${selected?.id === product.id ? 'is-selected' : ''}`}
              aria-current={activeProductId === product.id ? 'true' : undefined}
              key={product.id}
              onClick={() => setSelected(product)}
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
            <div className="pc-fields">
              <label className="pc-wide">商品名<input name="name" required maxLength={120} defaultValue={selected.name} /></label>
              <div className="pc-fields-4">
                <label>售价 (¥)<input name="price" type="number" min={0} step={0.01} required defaultValue={selected.price} /></label>
                <label>划线价 (¥)<input name="original_price" type="number" min={0} step={0.01} required defaultValue={selected.original_price} /></label>
                <label>库存（留空不限）<input name="stock" type="number" min={0} step={1} defaultValue={selected.stock ?? ''} /></label>
                <label>槽位<input name="slot_index" type="number" min={0} max={99} required defaultValue={selected.slot_index} /></label>
              </div>
              <label>优惠券文案<input name="coupon_text" maxLength={64} defaultValue={selected.coupon_text} /></label>
              <div className="pc-product-image-field">
                <label htmlFor="product-image-url">商品图 URL</label>
                <div className="pc-product-image-control">
                  <input
                    id="product-image-url"
                    name="image_url"
                    required
                    maxLength={1000}
                    defaultValue={selected.image_url}
                  />
                  <label className="pc-upload" aria-busy={busy}>
                    上传商品图
                    <input type="file" accept="image/*" disabled={busy} onChange={uploadImage} />
                  </label>
                </div>
              </div>
              <label className="pc-wide">卖点（每行一条）<textarea name="selling_points" rows={4} maxLength={960} defaultValue={selected.selling_points.join('\n')} /></label>
              <div className="pc-product-video-grid">
                <div className="pc-product-video-field">
                  <label htmlFor="product-showcase-video">展示商品视频（拿起/特写演示）</label>
                  <div className="pc-product-video-control">
                    <input
                      id="product-showcase-video"
                      name="showcase_video_url"
                      maxLength={1000}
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
            <div className="pc-form-footer">
              <label className="pc-check"><input name="is_active" type="checkbox" defaultChecked={selected.is_active} />参与本轮带货</label>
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
    </section>
  );
}
