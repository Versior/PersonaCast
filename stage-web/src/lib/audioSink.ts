export type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export function normalizeSinkId(deviceId?: string | null): string {
  const normalized = deviceId?.trim() ?? "";
  return normalized === "default" ? "" : normalized;
}

export async function applyAudioContextSink(
  context: AudioContext,
  deviceId?: string | null,
): Promise<string | null> {
  const target = normalizeSinkId(deviceId);
  const sinkContext = context as SinkCapableAudioContext;

  if (typeof sinkContext.setSinkId !== "function") {
    return target === ""
      ? null
      : "当前浏览器不支持独立音频输出路由（setSinkId），已自动使用系统默认输出。";
  }

  try {
    await sinkContext.setSinkId(target);
    return null;
  } catch {
    if (target !== "") {
      await sinkContext.setSinkId("").catch(() => undefined);
      return "无法切换到所选音频输出设备（可能已断开或无权限），已回退到系统默认输出。";
    }
    return "无法切换到系统默认音频输出设备（可能设备已不可用或无权限）。";
  }
}
