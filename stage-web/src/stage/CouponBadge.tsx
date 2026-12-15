interface Props { text: string; visible: boolean; }

export function CouponBadge({ text, visible }: Props) {
  if (!text || !visible) return null;
  return <aside className="stage-coupon" aria-label="优惠券"><span>优惠券</span><strong>{text}</strong></aside>;
}
