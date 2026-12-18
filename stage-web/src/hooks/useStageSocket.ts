import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ClientMessage,
  ClientMessageType,
  ClientPayloads,
  RendererCapabilities,
  ServerPayloads,
  ServerMessage,
  ServerMessageType,
  SocketRole,
  StateSnapshot,
} from "@/types/contract";

const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 5000] as const;
const PING_INTERVAL_MS = 15000;
const HEARTBEAT_TIMEOUT_MS = 35000;

const SERVER_MESSAGE_TYPES = new Set<ServerMessageType>([
  "state_snapshot",
  "ctrl_event",
  "subtitle_delta",
  "audio_chunk",
  "interrupt",
  "danmaku_event",
  "product_update",
  "story_vote_update",
  "hardware_telemetry",
  "stage_clip",
  "real_frame",
  "pong",
]);

export type StageSocketStatus = "connecting" | "open" | "closed";

export interface UseStageSocketOptions {
  role: SocketRole;
  transparent?: boolean;
  enabled?: boolean;
  ws?: string;
  onMessage?: (message: ServerMessage) => void;
}

export interface StageSocketController {
  status: StageSocketStatus;
  latency_ms: number | null;
  last_snapshot: StateSnapshot | null;
  last_error: string | null;
  on<TType extends ServerMessageType>(
    type: TType,
    listener: (payload: ServerPayloads[TType], message: Extract<ServerMessage, { type: TType }>) => void,
  ): () => void;
  send<TType extends ClientMessageType>(
    type: TType,
    payload: ClientPayloads[TType],
  ): boolean;
  reconnect(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseServerMessage(raw: string): ServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.type !== "string" ||
    !SERVER_MESSAGE_TYPES.has(parsed.type as ServerMessageType) ||
    typeof parsed.ts !== "number" ||
    !isRecord(parsed.payload)
  ) {
    return null;
  }

  return parsed as unknown as ServerMessage;
}

function explicitSocketUrl(role: SocketRole, override: string): string {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  let url: URL;

  try {
    url = new URL(override, window.location.origin);
  } catch {
    return `${scheme}://${window.location.host}/ws/stage?role=${encodeURIComponent(role)}`;
  }

  if (url.protocol === "http:" || url.protocol === "https:") {
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  }

  url.searchParams.set("role", role);
  return url.toString();
}

function socketUrl(role: SocketRole, override?: string): string {
  const queryOverride =
    override ?? new URLSearchParams(window.location.search).get("ws") ?? "";
  if (queryOverride !== "") {
    return explicitSocketUrl(role, queryOverride);
  }

  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${window.location.host}/ws/stage?role=${encodeURIComponent(role)}`;
}

function rendererCapabilities(): RendererCapabilities {
  const canvas = document.createElement("canvas");
  return {
    webgl2: canvas.getContext("webgl2") !== null,
    audio_context: typeof AudioContext !== "undefined",
  };
}

export function useStageSocket({
  role,
  transparent = false,
  enabled = true,
  ws,
  onMessage,
}: UseStageSocketOptions): StageSocketController {
  const socketRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef(new Map<ServerMessageType, Set<(message: ServerMessage) => void>>());
  const onMessageRef = useRef(onMessage);
  const [status, setStatus] = useState<StageSocketStatus>("closed");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastSnapshot, setLastSnapshot] = useState<StateSnapshot | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [reconnectToken, setReconnectToken] = useState(0);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!enabled) {
      setStatus("closed");
      return;
    }

    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let socket: WebSocket | null = null;
    let lastActivityAt = Date.now();

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const handleMessage = (event: MessageEvent<unknown>) => {
      lastActivityAt = Date.now();
      if (typeof event.data !== "string") {
        return;
      }

      const message = parseServerMessage(event.data);
      if (message === null) {
        return;
      }

      if (message.type === "state_snapshot") {
        setLastSnapshot(message.payload);
      } else if (message.type === "pong") {
        setLatencyMs(Math.max(0, Date.now() - message.payload.client_ts));
      }

      onMessageRef.current?.(message);
      listenersRef.current.get(message.type)?.forEach((listener) => listener(message));
    };

    const connect = () => {
      if (disposed) {
        return;
      }

      setStatus("connecting");
      setLastError(null);
      socket = new WebSocket(socketUrl(role, ws));
      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket?.close(1000, "component_unmounted");
          return;
        }

        reconnectAttempt = 0;
        lastActivityAt = Date.now();
        setStatus("open");
        const ts = Date.now();
        const ready: ClientMessage = {
          type: "client_ready",
          ts,
          payload: {
            role,
            transparent,
            renderer_capabilities: rendererCapabilities(),
          },
        };
        socket?.send(JSON.stringify(ready));

        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
        }
        pingTimer = window.setInterval(() => {
          if (socket?.readyState !== WebSocket.OPEN) {
            return;
          }
          if (Date.now() - lastActivityAt > HEARTBEAT_TIMEOUT_MS) {
            if (!disposed) {
              setLastError("WebSocket 心跳超时，正在重新连接。");
            }
            socket.close(4000, "heartbeat_timeout");
            return;
          }
          const pingTs = Date.now();
          const ping: ClientMessage = {
            type: "ping",
            ts: pingTs,
            payload: {
              client_ts: pingTs,
            },
          };
          socket.send(JSON.stringify(ping));
        }, PING_INTERVAL_MS);
      };

      socket.onmessage = handleMessage;

      socket.onerror = () => {
        if (!disposed) {
          setLastError("WebSocket 连接发生错误");
        }
      };

      socket.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (disposed) {
          return;
        }

        setStatus("closed");
        const delay =
          RECONNECT_DELAYS_MS[
            Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)
          ];
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    setLastSnapshot(null);
    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (socket !== null && socket.readyState < WebSocket.CLOSING) {
        socket.close(1000, "component_unmounted");
      }
      socketRef.current = null;
    };
  }, [enabled, reconnectToken, role, transparent, ws]);

  const send = useCallback(
    <TType extends ClientMessageType>(
      type: TType,
      payload: ClientPayloads[TType],
    ): boolean => {
      const socket = socketRef.current;
      if (socket === null || socket.readyState !== WebSocket.OPEN) {
        return false;
      }

      const message = {
        type,
        ts: Date.now(),
        payload,
      } as ClientMessage;
      socket.send(JSON.stringify(message));
      return true;
    },
    [],
  );

  const reconnect = useCallback(() => {
    setReconnectToken((value) => value + 1);
  }, []);

  const on = useCallback(
    <TType extends ServerMessageType>(
      type: TType,
      listener: (
        payload: ServerPayloads[TType],
        message: Extract<ServerMessage, { type: TType }>,
      ) => void,
    ): (() => void) => {
      const wrapped = (message: ServerMessage) => {
        if (message.type === type) {
          listener(
            message.payload as ServerPayloads[TType],
            message as Extract<ServerMessage, { type: TType }>,
          );
        }
      };
      const listeners =
        listenersRef.current.get(type) ?? new Set<(message: ServerMessage) => void>();
      listeners.add(wrapped);
      listenersRef.current.set(type, listeners);
      return () => listeners.delete(wrapped);
    },
    [],
  );

  return {
    status,
    latency_ms: latencyMs,
    last_snapshot: lastSnapshot,
    last_error: lastError,
    on,
    send,
    reconnect,
  };
}
