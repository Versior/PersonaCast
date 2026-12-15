import type { HighlightPriceUIData, Product } from '@/types/contract';
import { mediaUrl } from '@/lib/api';

interface Props { product: Product | null; visible: boolean; highlight?: HighlightPriceUIData | null; }

export function ProductCard({ product, visible, highlight }: Props) {
  if ((!product && !highlight) || !visible) return null;
  const price = highlight?.price ?? product?.price;
  const originalPrice = highlight?.original_price ?? product?.original_price;
  const couponText = highlight?.coupon_text ?? product?.coupon_text;
  const name = product?.name;
  return (
    <aside className="stage-product" aria-label={name ? `商品 ${name}` : '商品价格'}>
      {product?.image_url && <img src={mediaUrl(product.image_url)} alt="" />}
      <div className="stage-product__copy">
        {name && <h2>{name}</h2>}
        <div className="stage-product__price">
          <strong>¥{price?.toFixed(2)}</strong>
          {originalPrice !== undefined && price !== undefined && originalPrice > price && <del>¥{originalPrice.toFixed(2)}</del>}
        </div>
        {product && product.selling_points.length > 0 && <p>{product.selling_points.slice(0, 2).join(' · ')}</p>}
        {couponText && <p>{couponText}</p>}
      </div>
      {product && <span className="stage-product__slot">#{product.slot_index + 1}</span>}
    </aside>
  );
}
