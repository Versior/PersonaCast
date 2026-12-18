from __future__ import annotations

import unicodedata
from collections.abc import Mapping, Sequence
from typing import Any


_PROMPT_HEADER = "【直播间权威知识库 · 回答时务必严格以此为准，不得编造】"


SEED_KNOWLEDGE_ENTRIES: tuple[dict[str, Any], ...] = (
    {
        "title": "发货与物流",
        "category": "shipping",
        "keywords": ["发货", "物流", "快递", "几天到", "订单状态"],
        "content": (
            "商品页面显示有现货时，通常会在付款后 48 小时内安排发出，预售、定制或活动高峰商品"
            "以商品页标注的发货时间为准。发出后可在订单详情查看承运快递和物流轨迹，运输时效会"
            "受收货地区、天气及快递网络影响。若超过页面承诺时间仍未更新物流，或地址需要修改，"
            "请先联系平台订单客服核实；包裹发出后通常无法直接改址。主播无法查看个人订单状态，"
            "也不会承诺具体送达日期。"
        ),
    },
    {
        "title": "7天无理由与售后保障",
        "category": "aftersale",
        "keywords": ["七天无理由", "7天无理由", "退货", "换货", "售后", "保修"],
        "content": (
            "符合平台规则且不属于法律规定的例外商品，可在签收次日起 7 天内申请无理由退货。申请前"
            "请保留商品、配件、包装及赠品，并以订单页面展示的售后条件和期限为准。质量问题、漏发或"
            "运输破损请通过订单售后入口提交照片或视频，客服会按平台流程协助处理。不同商品的质保"
            "范围和期限可能不同，具体以商品详情页、保修卡及店铺售后政策为准。退款进度以平台订单"
            "状态为准，主播不代替客服承诺审核结果或到账时间。"
        ),
    },
    {
        "title": "尺码与材质说明",
        "category": "product",
        "keywords": ["尺码", "尺寸", "材质", "面料", "重量", "怎么选"],
        "content": (
            "尺码、尺寸、材质成分和重量请优先核对商品详情页的规格表与实物标注。衣物类商品建议先"
            "测量常穿衣物或自身对应部位，再对照页面尺码表选择；不同版型和测量方法可能产生合理误差。"
            "电子产品、配件及家居用品的尺寸通常按页面标注的长宽高或型号区分。直播间未展示或详情页"
            "未明确的信息，主播会说明暂时无法确认，不会根据外观推测材质、尺寸或适配范围。下单前仍"
            "有疑问时，可把商品型号和需求发给店铺客服确认。"
        ),
    },
    {
        "title": "直播间限时福利与优惠",
        "category": "promo",
        "keywords": ["优惠", "优惠券", "限时福利", "活动价", "到手价", "怎么领券"],
        "content": (
            "直播间展示的优惠券、满减和限时活动以商品卡及结算页面实际可领取、可叠加的规则为准。"
            "领取后请在下单结算时确认优惠已生效，部分券可能有使用门槛、适用商品、名额或有效期限制。"
            "活动价格和库存会随平台活动及商品页面变化，主播只介绍当前页面已展示的信息，不承诺活动"
            "结束后仍保持相同价格，也不承诺未展示的额外赠品或返现。如页面价格与直播口播不一致，请"
            "以提交订单前的结算金额和平台规则为准。"
        ),
    },
)


def _normalized_text(value: str) -> str:
    return unicodedata.normalize("NFKC", value).casefold()


def _is_cjk(character: str) -> bool:
    name = unicodedata.name(character, "")
    return name.startswith(("CJK UNIFIED IDEOGRAPH", "CJK COMPATIBILITY IDEOGRAPH"))


def _knowledge_tokens(value: str, *, include_single_cjk: bool = False) -> set[str]:
    tokens: set[str] = set()
    cjk_run: list[str] = []
    alphanumeric_run: list[str] = []

    def add_cjk_run() -> None:
        if not cjk_run:
            return
        if len(cjk_run) == 1 or include_single_cjk:
            tokens.update(cjk_run)
        tokens.update(
            cjk_run[index] + cjk_run[index + 1]
            for index in range(len(cjk_run) - 1)
        )
        cjk_run.clear()

    def add_alphanumeric_run() -> None:
        if alphanumeric_run:
            tokens.add("".join(alphanumeric_run))
            alphanumeric_run.clear()

    for character in _normalized_text(value):
        if _is_cjk(character):
            add_alphanumeric_run()
            cjk_run.append(character)
        elif character.isalnum():
            add_cjk_run()
            alphanumeric_run.append(character)
        else:
            add_cjk_run()
            add_alphanumeric_run()
    add_cjk_run()
    add_alphanumeric_run()
    return tokens


def retrieve_knowledge(
    entries: Sequence[Mapping[str, Any]],
    query: str,
    *,
    limit: int = 3,
) -> list[dict[str, Any]]:
    normalized_query = _normalized_text(query).strip()
    if not normalized_query or limit <= 0:
        return []

    query_tokens = _knowledge_tokens(query)
    ranked: list[tuple[float, int, int, dict[str, Any]]] = []
    for order, entry in enumerate(entries):
        if not entry.get("enabled", True):
            continue

        title = str(entry.get("title") or "")
        content = str(entry.get("content") or "")
        normalized_title = _normalized_text(title)
        score = 0.0

        keywords = entry.get("keywords", [])
        if isinstance(keywords, Sequence) and not isinstance(keywords, (str, bytes)):
            for keyword in keywords:
                if not isinstance(keyword, str):
                    continue
                normalized_keyword = _normalized_text(keyword).strip()
                if normalized_keyword and (
                    normalized_keyword in normalized_query
                    or normalized_query in normalized_keyword
                ):
                    score += 5.0

        if normalized_title and (
            normalized_query in normalized_title
            or normalized_title in normalized_query
        ):
            score += 3.0

        if query_tokens:
            entry_tokens = _knowledge_tokens(
                f"{title} {content}",
                include_single_cjk=True,
            )
            score += 3.0 * len(query_tokens & entry_tokens) / len(query_tokens)

        if score <= 0:
            continue
        updated_at_ms = entry.get("updated_at_ms", 0)
        updated_order = (
            updated_at_ms
            if isinstance(updated_at_ms, int) and not isinstance(updated_at_ms, bool)
            else 0
        )
        ranked.append((score, updated_order, order, dict(entry)))

    ranked.sort(key=lambda item: (-item[0], -item[1], item[2]))
    return [entry for _, _, _, entry in ranked[:limit]]


def format_knowledge_prompt(entries: Sequence[Mapping[str, Any]]) -> str:
    if not entries:
        return ""

    sections = [_PROMPT_HEADER]
    for index, entry in enumerate(entries, start=1):
        title = str(entry.get("title") or "").strip()
        category = str(entry.get("category") or "general").strip()
        content = str(entry.get("content") or "").strip()
        keywords = entry.get("keywords", [])
        keyword_text = ""
        if isinstance(keywords, Sequence) and not isinstance(
            keywords,
            (str, bytes),
        ):
            keyword_text = "、".join(
                keyword.strip()
                for keyword in keywords
                if isinstance(keyword, str) and keyword.strip()
            )
        lines = [f"{index}. {title}", f"分类：{category}"]
        if keyword_text:
            lines.append(f"关键词：{keyword_text}")
        lines.append(f"内容：{content}")
        sections.append("\n".join(lines))
    return "\n\n".join(sections)
