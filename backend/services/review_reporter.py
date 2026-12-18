from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timezone
from typing import Any


def build_next_actions(
    *,
    handoff_count: int,
    compliance_hits: int,
    local_rule_hits: int,
    total_danmaku: int,
    alert_count: int,
) -> list[str]:
    actions: list[str] = []
    if handoff_count > 0:
        actions.append("将频繁未答问题整理为知识库 FAQ（知识库）或快捷规则（零成本规则）。")
    if compliance_hits > 0:
        actions.append("复核违禁词，并收紧系统提示词与合规边界。")
    if local_rule_hits == 0 and total_danmaku > 5:
        actions.append("为常见物流、价格和售后问题添加零成本快捷规则。")
    if alert_count > 0:
        actions.append("开播前检查告警时间线，排查上游延迟、连接中断或额度触发原因。")
    if not actions:
        actions.append("本场运行平稳，继续保持当前直播配置与运营节奏。")
    return actions


def render_review_markdown(report: Mapping[str, Any]) -> str:
    def format_timestamp(value: int) -> str:
        return datetime.fromtimestamp(value / 1000, tz=timezone.utc).strftime(
            "%Y-%m-%d %H:%M:%S UTC"
        )

    lines = [
        "# PersonaCast 直播场次复盘报告",
        "",
        f"- 报告 ID：{report['id']}",
        f"- 会话 ID：{report.get('session_id') or '无'}",
        f"- 模式：{report['mode']}",
        f"- 开始时间：{format_timestamp(report['started_at_ms'])}",
        f"- 结束时间：{format_timestamp(report['ended_at_ms'])}",
        f"- 持续时间：{report['duration_sec']} 秒",
        "",
        "## 运行指标",
        "",
        "| 指标 | 数值 |",
        "| --- | ---: |",
        f"| 弹幕数 | {report['total_danmaku']} |",
        f"| 进场人数 | {report['total_joins']} |",
        f"| 欢迎数 | {report['welcomed_count']} |",
        f"| 零成本规则命中 | {report['local_rule_hits']} |",
        f"| AI 回复数 | {report['ai_reply_count']} |",
        f"| 人工接管数 | {report['handoff_count']} |",
        f"| 合规命中数 | {report['compliance_hits']} |",
        f"| 告警数 | {len(report.get('alerts_summary', []))} |",
        "",
        "## 商品概览",
        "",
    ]
    products = report.get("top_products", [])
    lines.extend(f"- {name}" for name in products)
    if not products:
        lines.append("- 无商品记录")

    lines.extend(("", "## 告警日志", ""))
    alerts = report.get("alerts_summary", [])
    for alert in alerts:
        lines.append(
            f"- [{alert['level']}] {format_timestamp(alert['ts_ms'])} · "
            f"{alert['source']}：{alert['message']}"
        )
    if not alerts:
        lines.append("- 本场无告警")

    lines.extend(("", "## 下一场迭代清单", ""))
    lines.extend(f"- {action}" for action in report.get("next_actions", []))
    return "\n".join(lines) + "\n"
