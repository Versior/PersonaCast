import { desktopCapturer, type NativeImage } from "electron";
import WebSocket from "ws";
import { SIDECAR_HOST, SIDECAR_PORT } from "./sidecar";

const CAPTURE_WEBSOCKET_URL = `ws://${SIDECAR_HOST}:${SIDECAR_PORT}/ws/stage?role=console`;
const LIST_THUMBNAIL_WIDTH = 320;
const LIST_THUMBNAIL_HEIGHT = 180;
const DEFAULT_CAPTURE_WIDTH = 640;
const DEFAULT_CAPTURE_HEIGHT = 360;
const DEFAULT_CAPTURE_FPS = 1;
const DEFAULT_JPEG_QUALITY = 82;
const MAX_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_SOCKET_BUFFER_BYTES = 4 * 1024 * 1024;
const PING_INTERVAL_MS = 15_000;
const RECONNECT_BACKOFF_MS = [500, 1_000, 2_000, 4_000, 5_000];

export type ScreenCaptureSourceType = "screen" | "window";

export interface ScreenCaptureSource {
  id: string;
  name: string;
  type: ScreenCaptureSourceType;
  thumbnail_data_url: string;
}

export interface ScreenCaptureStartConfig {
  source_id: string;
  width?: number;
  height?: number;
  fps?: number;
  jpeg_quality?: number;
}

export interface ScreenCaptureStatusEvent {
  level: "info" | "error";
  message: string;
}

interface NormalizedCaptureConfig {
  sourceId: string;
  sourceType: ScreenCaptureSourceType;
  width: number;
  height: number;
  fps: number;
  jpegQuality: number;
}

interface ScreenFramePayload {
  mime: "image/jpeg";
  frame_b64: string;
  width: number;
  height: number;
  diff_score: number;
  captured_at_ms: number;
}

interface EncodedFrame {
  buffer: Buffer;
  base64: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeEvenDimension(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value / 2) * 2;
  return clamp(rounded, 2, maximum);
}

function normalizeFps(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_CAPTURE_FPS;
  }
  return clamp(value, 0.1, 5);
}

function normalizeJpegQuality(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_JPEG_QUALITY;
  }
  return Math.round(clamp(value, 20, 95));
}

function sourceTypeFromId(id: string): ScreenCaptureSourceType {
  return id.startsWith("screen:") ? "screen" : "window";
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export class ScreenCaptureManager {
  private readonly onStatus: (event: ScreenCaptureStatusEvent) => void;
  private active = false;
  private config: NormalizedCaptureConfig | null = null;
  private socket: WebSocket | null = null;
  private frameTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private previousBitmap: Buffer | null = null;
  private stopping = false;

  constructor(onStatus: (event: ScreenCaptureStatusEvent) => void = () => undefined) {
    this.onStatus = onStatus;
  }

  async listSources(): Promise<ScreenCaptureSource[]> {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: {
        width: LIST_THUMBNAIL_WIDTH,
        height: LIST_THUMBNAIL_HEIGHT,
      },
      fetchWindowIcons: false,
    });

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      type: sourceTypeFromId(source.id),
      thumbnail_data_url: source.thumbnail.isEmpty() ? "" : source.thumbnail.toDataURL(),
    }));
  }

  async start(config: ScreenCaptureStartConfig): Promise<void> {
    await this.stop();

    const sourceId = typeof config.source_id === "string" ? config.source_id.trim() : "";
    if (sourceId.length === 0 || sourceId.length > 512) {
      throw new Error("source_id 必须是 1 到 512 字符的屏幕源标识。");
    }

    const availableSources = await this.listSources();
    const selectedSource = availableSources.find((source) => source.id === sourceId);
    if (!selectedSource) {
      throw new Error("所选屏幕或窗口已不可用，请刷新来源后重试。");
    }

    this.config = {
      sourceId,
      sourceType: selectedSource.type,
      width: normalizeEvenDimension(config.width, DEFAULT_CAPTURE_WIDTH, 1920),
      height: normalizeEvenDimension(config.height, DEFAULT_CAPTURE_HEIGHT, 1080),
      fps: normalizeFps(config.fps),
      jpegQuality: normalizeJpegQuality(config.jpeg_quality),
    };
    this.active = true;
    this.stopping = false;
    this.previousBitmap = null;
    this.reconnectAttempt = 0;

    try {
      await this.connectSocket();
      await this.sendClientReady();
      await this.captureAndSendFrame();
    } catch (error) {
      this.active = false;
      await this.stop();
      throw new Error(`屏幕采集启动失败：${errorMessage(error)}`);
    }

    const intervalMs = Math.max(200, Math.round(1000 / this.config.fps));
    this.onStatus({
      level: "info",
      message: `屏幕采集已启动：${this.config.width}×${this.config.height}，${this.config.fps}fps`,
    });
    this.scheduleNextFrame(intervalMs);
  }

  async stop(): Promise<void> {
    const wasActive = this.active;
    this.active = false;
    this.stopping = true;

    if (this.frameTimer) {
      clearTimeout(this.frameTimer);
      this.frameTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const socket = this.socket;
    this.socket = null;
    if (socket) {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        try {
          socket.close(1000, "capture_stopped");
        } catch {
          socket.terminate();
        }
        await wait(150);
        if ((socket.readyState as number) !== WebSocket.CLOSED) {
          socket.terminate();
        }
      }
    }

    this.config = null;
    this.previousBitmap = null;
    this.reconnectAttempt = 0;
    this.stopping = false;
    if (wasActive) {
      this.onStatus({ level: "info", message: "屏幕采集已停止" });
    }
  }

  private async connectSocket(): Promise<void> {
    const socket = new WebSocket(CAPTURE_WEBSOCKET_URL, {
      perMessageDeflate: false,
      handshakeTimeout: 5_000,
    });
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let opened = false;
      let settled = false;

      const settleRejected = (error: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(error);
      };

      socket.once("open", () => {
        if (settled) {
          return;
        }
        opened = true;
        settled = true;
        this.socket = socket;
        this.startPingTimer();
        resolve();
      });

      socket.on("error", (error) => {
        if (!opened) {
          settleRejected(new Error(`无法连接屏幕采集通道：${errorMessage(error)}`));
          return;
        }
        this.onStatus({
          level: "error",
          message: `屏幕采集通道错误：${errorMessage(error)}`,
        });
      });

      socket.on("unexpected-response", (_request, response) => {
        response.resume();
        settleRejected(new Error(`屏幕采集通道握手失败：HTTP ${response.statusCode}`));
        socket.terminate();
      });

      socket.on("close", (code, reasonBuffer) => {
        if (this.socket === socket) {
          this.socket = null;
        }
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!opened) {
          settleRejected(new Error(`屏幕采集通道在连接完成前关闭（${code}）。`));
        }
        if (this.active && !this.stopping) {
          const reason = reasonBuffer.toString("utf8");
          this.onStatus({
            level: "error",
            message: `屏幕采集通道已断开${reason ? `：${reason}` : ""}，正在重连。`,
          });
          this.scheduleReconnect();
        }
      });
    });
  }

  private async sendClientReady(): Promise<void> {
    const timestamp = Date.now();
    await this.sendJson({
      type: "client_ready",
      ts: timestamp,
      payload: {
        role: "console",
        transparent: false,
        renderer_capabilities: {
          webgl2: false,
          audio_context: false,
        },
      },
    });
  }

  private startPingTimer(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
    }
    this.pingTimer = setInterval(() => {
      const timestamp = Date.now();
      void this.sendJson({
        type: "ping",
        ts: timestamp,
        payload: {
          client_ts: timestamp,
        },
      }).catch((error: unknown) => {
        this.onStatus({
          level: "error",
          message: `屏幕采集心跳发送失败：${errorMessage(error)}`,
        });
      });
    }, PING_INTERVAL_MS);
  }

  private scheduleNextFrame(delayMs: number): void {
    if (!this.active || !this.config) {
      return;
    }
    if (this.frameTimer) {
      clearTimeout(this.frameTimer);
    }
    this.frameTimer = setTimeout(() => {
      void this.captureTick();
    }, delayMs);
  }

  private async captureTick(): Promise<void> {
    if (!this.active || !this.config) {
      return;
    }

    try {
      if (
        !this.socket ||
        this.socket.readyState !== WebSocket.OPEN
      ) {
        this.scheduleReconnect();
        return;
      }
      await this.captureAndSendFrame();
    } catch (error) {
      this.onStatus({
        level: "error",
        message: `屏幕帧采集失败：${errorMessage(error)}`,
      });
    }

    if (this.active && this.config) {
      const intervalMs = Math.max(200, Math.round(1000 / this.config.fps));
      this.scheduleNextFrame(intervalMs);
    }
  }

  private async captureAndSendFrame(): Promise<void> {
    const config = this.config;
    if (!config) {
      throw new Error("屏幕采集配置尚未初始化。");
    }

    const sources = await desktopCapturer.getSources({
      types: [config.sourceType],
      thumbnailSize: {
        width: config.width,
        height: config.height,
      },
      fetchWindowIcons: false,
    });
    const source = sources.find((candidate) => candidate.id === config.sourceId);
    if (!source) {
      throw new Error("所选屏幕或窗口已关闭，请重新选择来源。");
    }
    if (source.thumbnail.isEmpty()) {
      throw new Error("系统未返回屏幕画面，请检查屏幕录制权限。");
    }

    let image = source.thumbnail;
    const currentSize = image.getSize();
    if (currentSize.width !== config.width || currentSize.height !== config.height) {
      image = image.resize({
        width: config.width,
        height: config.height,
        quality: "best",
      });
    }

    const bitmap = image.toBitmap();
    const actualSize = image.getSize();
    const diffScore = this.computeDiffScore(bitmap);
    this.previousBitmap = bitmap;
    const capturedAt = Date.now();
    const encoded = this.encodeJpeg(image, config.jpegQuality);
    const frame: ScreenFramePayload = {
      mime: "image/jpeg",
      frame_b64: encoded.base64,
      width: actualSize.width,
      height: actualSize.height,
      diff_score: Math.min(1, Math.max(0, Number(diffScore.toFixed(4)))),
      captured_at_ms: capturedAt,
    };

    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error("屏幕采集通道未连接。");
    }
    if (this.socket.bufferedAmount > MAX_SOCKET_BUFFER_BYTES) {
      return;
    }

    await this.sendJson({
      type: "screen_frame",
      ts: capturedAt,
      payload: frame,
    });
  }

  private computeDiffScore(bitmap: Buffer): number {
    if (!this.previousBitmap || this.previousBitmap.length !== bitmap.length) {
      return 1;
    }

    const pixelCount = Math.floor(bitmap.length / 4);
    if (pixelCount === 0) {
      return 0;
    }

    let changedPixels = 0;
    for (let offset = 0; offset < pixelCount * 4; offset += 4) {
      const blueDelta = Math.abs(bitmap[offset] - this.previousBitmap[offset]);
      const greenDelta = Math.abs(bitmap[offset + 1] - this.previousBitmap[offset + 1]);
      const redDelta = Math.abs(bitmap[offset + 2] - this.previousBitmap[offset + 2]);
      const alphaDelta = Math.abs(bitmap[offset + 3] - this.previousBitmap[offset + 3]);
      if (blueDelta > 10 || greenDelta > 10 || redDelta > 10 || alphaDelta > 10) {
        changedPixels += 1;
      }
    }

    return Math.min(1, changedPixels / pixelCount);
  }

  private encodeJpeg(
    image: NativeImage,
    initialQuality: number,
  ): EncodedFrame {
    const qualitySteps = Array.from(
      new Set([initialQuality, Math.min(initialQuality, 70), 50, 35]),
    );

    for (const quality of qualitySteps) {
      const buffer = image.toJPEG(quality);
      if (buffer.length === 0 || buffer.length > MAX_FRAME_BYTES) {
        continue;
      }
      const base64 = buffer.toString("base64");
      if (Buffer.byteLength(base64, "utf8") <= MAX_FRAME_BYTES) {
        return { buffer, base64 };
      }
    }

    throw new Error("编码后的屏幕帧超过 2MB 上限，请降低采集分辨率。");
  }

  private async sendJson(message: object): Promise<void> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error("屏幕采集 WebSocket 尚未连接。");
    }

    await new Promise<void>((resolve, reject) => {
      socket.send(JSON.stringify(message), (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }

  private scheduleReconnect(): void {
    if (!this.active || this.stopping || this.reconnectTimer) {
      return;
    }
    if (this.frameTimer) {
      clearTimeout(this.frameTimer);
      this.frameTimer = null;
    }

    const delayMs =
      RECONNECT_BACKOFF_MS[Math.min(this.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)] ??
      RECONNECT_BACKOFF_MS[RECONNECT_BACKOFF_MS.length - 1] ??
      5_000;
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnectSocket();
    }, delayMs);
  }

  private async reconnectSocket(): Promise<void> {
    if (!this.active || this.stopping) {
      return;
    }

    try {
      await this.connectSocket();
      await this.sendClientReady();
      this.reconnectAttempt = 0;
      this.onStatus({ level: "info", message: "屏幕采集通道已恢复。" });
      this.scheduleNextFrame(0);
    } catch (error) {
      this.onStatus({
        level: "error",
        message: `屏幕采集通道重连失败：${errorMessage(error)}`,
      });
      this.scheduleReconnect();
    }
  }
}
