import { app } from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  type Dirent,
} from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as path from "node:path";

export const SIDECAR_HOST = "127.0.0.1";
export const SIDECAR_PORT = 8765;
export const SIDECAR_BASE_URL = `http://${SIDECAR_HOST}:${SIDECAR_PORT}`;
export const SIDECAR_HEALTH_URL = `${SIDECAR_BASE_URL}/api/health`;
export const OBS_BROWSER_SOURCE_URL = `${SIDECAR_BASE_URL}/stage?transparent=1`;

const HEALTH_POLL_INTERVAL_MS = 250;
const HEALTH_REQUEST_TIMEOUT_MS = 500;
const STARTUP_TIMEOUT_MS = 30_000;
const STOP_REQUEST_TIMEOUT_MS = 2_000;
const TERMINATE_GRACE_MS = 5_000;
const FORCED_TERMINATE_WAIT_MS = 1_000;
const LOG_MAX_BYTES = 10 * 1024 * 1024;
const LOG_MAX_BACKUPS = 3;
const LOG_PENDING_FLUSH_BYTES = 16 * 1024;
const MAX_HTTP_RESPONSE_BYTES = 1024 * 1024;
const LOOPBACK_NO_PROXY_ENTRIES = ["127.0.0.1", "localhost", "::1"] as const;

export type SidecarPhase =
  | "idle"
  | "preflight"
  | "starting"
  | "waiting"
  | "ready"
  | "stopping"
  | "stopped"
  | "error";

export interface SidecarStatus {
  phase: SidecarPhase;
  message: string;
  detail: string | null;
  base_url: string;
  port: number;
  app_version: string;
  data_dir: string;
  models_dir: string;
  log_dir: string;
  log_path: string;
  timestamp_ms: number;
}

export interface SidecarInfo {
  base_url: string;
  data_dir: string;
  models_dir: string;
  log_dir: string;
  version: string;
}

interface SidecarPaths {
  dataDir: string;
  modelsDir: string;
  logDir: string;
  logPath: string;
}

interface LaunchSpec {
  command: string;
  args: string[];
  cwd: string;
  dev: boolean;
}

interface HttpResponse {
  statusCode: number;
  body: string;
}

interface HealthSnapshot {
  status: "ok" | "degraded";
  version: string;
  contract_version: string;
}

export class PortConflictError extends Error {
  readonly port = SIDECAR_PORT;

  constructor(message: string) {
    super(message);
    this.name = "PortConflictError";
  }
}

export class SidecarStartupError extends Error {
  constructor(
    message: string,
    readonly log_path: string,
  ) {
    super(message);
    this.name = "SidecarStartupError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeLoopbackNoProxy(...values: Array<string | undefined>): string {
  const entries: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    for (const candidate of (value ?? "").split(",")) {
      const entry = candidate.trim();
      if (entry === "") {
        continue;
      }
      const normalized = entry.toLowerCase();
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      entries.push(entry);
    }
  }

  for (const entry of LOOPBACK_NO_PROXY_ENTRIES) {
    const normalized = entry.toLowerCase();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    entries.push(entry);
  }

  return entries.join(",");
}

function expandHome(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "~") {
    return app.getPath("home");
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(app.getPath("home"), trimmed.slice(2));
  }
  return trimmed;
}

function resolvePathOverride(value: string | undefined, fallback: string): string {
  if (!value || value.trim() === "") {
    return fallback;
  }
  return path.resolve(expandHome(value));
}

function resolvePaths(): SidecarPaths {
  const defaultDataDir = app.getPath("userData");
  const dataDir = resolvePathOverride(process.env.PERSONACAST_DATA_DIR, defaultDataDir);
  const defaultModelsDir = app.isPackaged
    ? path.join(dataDir, "models")
    : path.join(path.resolve(app.getAppPath(), ".."), "models");
  const modelsDir = resolvePathOverride(process.env.PERSONACAST_MODELS_DIR, defaultModelsDir);
  const logDir = resolvePathOverride(process.env.PERSONACAST_LOG_DIR, path.join(dataDir, "logs"));

  return {
    dataDir,
    modelsDir,
    logDir,
    logPath: path.join(logDir, "backend.log"),
  };
}

function ensureDirectory(directory: string, mode: number): void {
  mkdirSync(directory, { recursive: true, mode });
  if (process.platform !== "win32") {
    try {
      chmodSync(directory, mode);
    } catch (error) {
      process.stderr.write(
        `[PersonaCast] Unable to set directory permissions for ${directory}: ${errorMessage(error)}\n`,
      );
    }
  }
}

function copyMissingModelTemplates(modelsDir: string): void {
  const packagedModelsDir = path.join(process.resourcesPath, "models");
  if (!app.isPackaged || !existsSync(packagedModelsDir)) {
    return;
  }

  const copyTemplate = (sourcePath: string, relativePath: string): void => {
    const destinationPath = path.join(modelsDir, relativePath);
    if (existsSync(destinationPath)) {
      return;
    }
    ensureDirectory(path.dirname(destinationPath), 0o755);
    try {
      copyFileSync(sourcePath, destinationPath, fsConstants.COPYFILE_EXCL);
    } catch (error) {
      if (!existsSync(destinationPath)) {
        throw error;
      }
    }
  };

  const visit = (sourceDirectory: string, relativeDirectory: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(sourceDirectory, { withFileTypes: true });
    } catch (error) {
      process.stderr.write(
        `[PersonaCast] Unable to inspect packaged models: ${errorMessage(error)}\n`,
      );
      return;
    }

    for (const entry of entries) {
      const sourcePath = path.join(sourceDirectory, entry.name);
      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(sourcePath, relativePath);
      } else if (entry.isFile() && (entry.name === "README.md" || entry.name === "manifest.json")) {
        copyTemplate(sourcePath, relativePath);
      }
    }
  };

  visit(packagedModelsDir, "");
}

function maskSecretValue(value: string): string {
  const stripped = value.replace(/[;,}\]'"]+$/u, "");
  const suffix = stripped.length > 4 ? stripped.slice(-4) : "";
  return `****${suffix}`;
}

export function sanitizeLogText(input: string): string {
  let output = input.replace(
    /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/giu,
    (_match, scheme: string) => `${scheme} ****`,
  );

  output = output.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/gu, (token) => {
    const suffix = token.length > 4 ? token.slice(-4) : "";
    return `sk-****${suffix}`;
  });

  output = output.replace(
    /\b((?:x[_-]?api[_-]?key|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|authorization|token|password|passwd|secret|signature|sig|auth|key|set-cookie|cookie)\b\s*[:=]\s*)(["']?)([^"'\s,;}\]]+)/giu,
    (_match, prefix: string, quote: string, value: string) =>
      `${prefix}${quote}${maskSecretValue(value)}`,
  );

  output = output.replace(
    /\b((?:set-)?cookie)\b(\s*[:=]\s*).*$/gimu,
    (_match, name: string, separator: string) =>
      `${name}${separator}${maskSecretValue(_match.slice(name.length + separator.length))}`,
  );

  return output;
}

class RotatingFileLogger {
  private pendingStdout = "";
  private pendingStderr = "";
  private currentSize = 0;

  constructor(readonly logPath: string) {
    try {
      this.currentSize = statSync(logPath).size;
    } catch {
      this.currentSize = 0;
    }
  }

  append(stream: "stdout" | "stderr", chunk: Buffer): void {
    const existingPending = stream === "stdout" ? this.pendingStdout : this.pendingStderr;
    const combined = `${existingPending}${chunk.toString("utf8")}`;
    const lines = combined.split(/\r?\n/u);
    const pending = lines.pop() ?? "";
    if (stream === "stdout") {
      this.pendingStdout = pending;
    } else {
      this.pendingStderr = pending;
    }

    for (const line of lines) {
      this.writeLine(line);
    }

    if (Buffer.byteLength(pending, "utf8") >= LOG_PENDING_FLUSH_BYTES) {
      this.writeLine(pending);
      if (stream === "stdout") {
        this.pendingStdout = "";
      } else {
        this.pendingStderr = "";
      }
    }
  }

  writeLine(line: string): void {
    try {
      this.rotateIfNeeded(Buffer.byteLength(line, "utf8") + 1);
      const sanitized = sanitizeLogText(line);
      appendFileSync(this.logPath, `${sanitized}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
      this.currentSize += Buffer.byteLength(sanitized, "utf8") + 1;
    } catch (error) {
      process.stderr.write(`[PersonaCast] Sidecar log write failed: ${errorMessage(error)}\n`);
    }
  }

  flush(): void {
    if (this.pendingStdout.length > 0) {
      this.writeLine(this.pendingStdout);
      this.pendingStdout = "";
    }
    if (this.pendingStderr.length > 0) {
      this.writeLine(this.pendingStderr);
      this.pendingStderr = "";
    }
  }

  private rotateIfNeeded(incomingBytes: number): void {
    if (this.currentSize + incomingBytes <= LOG_MAX_BYTES) {
      return;
    }

    for (let index = LOG_MAX_BACKUPS; index >= 1; index -= 1) {
      const target = `${this.logPath}.${index}`;
      const source = index === 1 ? this.logPath : `${this.logPath}.${index - 1}`;
      if (existsSync(target)) {
        unlinkSync(target);
      }
      if (existsSync(source)) {
        renameSync(source, target);
      }
    }
    this.currentSize = 0;
  }
}

function splitCommandLine(commandLine: string): string[] {
  const tokens: string[] = [];
  let token = "";
  let quote: "'" | "\"" | null = null;

  for (let index = 0; index < commandLine.length; index += 1) {
    const character = commandLine[index] ?? "";

    if (character === "\\" && quote === "\"") {
      const next = commandLine[index + 1];
      if (next === "\"" || next === "\\") {
        token += next;
        index += 1;
        continue;
      }
    }

    if (quote) {
      if (character === quote) {
        quote = null;
      } else {
        token += character;
      }
      continue;
    }

    if (character === "'" || character === "\"") {
      quote = character;
      continue;
    }

    if (/\s/u.test(character)) {
      if (token.length > 0) {
        tokens.push(token);
        token = "";
      }
      continue;
    }

    token += character;
  }

  if (quote) {
    throw new SidecarStartupError(
      "PERSONACAST_BACKEND_CMD 中的引号未闭合。",
      path.join(resolvePaths().logDir, "backend.log"),
    );
  }
  if (token.length > 0) {
    tokens.push(token);
  }

  return tokens;
}

function requestLocalJson(
  requestPath: string,
  method: "GET" | "POST",
  body: string | null,
  timeoutMs: number,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const payload = body === null ? null : Buffer.from(body, "utf8");
    const request = http.request(
      {
        hostname: SIDECAR_HOST,
        port: SIDECAR_PORT,
        path: requestPath,
        method,
        agent: false,
        headers: {
          Accept: "application/json",
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": String(payload.byteLength),
              }
            : {}),
        },
      },
      (response) => {
        let received = 0;
        const chunks: Buffer[] = [];

        response.on("data", (chunk: Buffer) => {
          received += chunk.byteLength;
          if (received > MAX_HTTP_RESPONSE_BYTES) {
            request.destroy(new Error("Sidecar HTTP response exceeded the size limit."));
            return;
          }
          chunks.push(chunk);
        });

        response.on("end", () => {
          resolve({
            statusCode: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error("Sidecar HTTP request timed out."));
    });
    request.on("error", reject);
    request.end(payload ?? undefined);
  });
}

function parseHealthResponse(response: HttpResponse): HealthSnapshot | null {
  if (response.statusCode !== 200) {
    return null;
  }

  try {
    const envelope: unknown = JSON.parse(response.body);
    if (!isRecord(envelope) || envelope.ok !== true || !isRecord(envelope.data)) {
      return null;
    }

    const data = envelope.data;
    const status =
      data.status === "ok"
        ? "ok"
        : data.status === "degraded"
          ? "degraded"
          : null;
    if (
      status === null ||
      typeof data.version !== "string" ||
      typeof data.contract_version !== "string"
    ) {
      return null;
    }

    return {
      status,
      version: data.version,
      contract_version: data.contract_version,
    };
  } catch {
    return null;
  }
}

async function readHealth(): Promise<HealthSnapshot | null> {
  try {
    const response = await requestLocalJson(
      "/api/health",
      "GET",
      null,
      HEALTH_REQUEST_TIMEOUT_MS,
    );
    return parseHealthResponse(response);
  } catch {
    return null;
  }
}

function isPortListening(timeoutMs = 300): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({
      host: SIDECAR_HOST,
      port: SIDECAR_PORT,
    });
    let settled = false;

    const finish = (listening: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(listening);
    };

    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

function contractMajorVersion(version: string): string {
  return version.split(".", 1)[0] ?? "";
}

function childExitDescription(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal) {
    return `信号 ${signal}`;
  }
  return `退出码 ${code ?? "unknown"}`;
}

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (exited: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      child.removeListener("exit", onExit);
      resolve(exited);
    };
    const onExit = (): void => finish(true);
    timer = setTimeout(() => finish(false), timeoutMs);
    child.once("exit", onExit);
  });
}

export class SidecarManager {
  private readonly appVersion: string;
  private readonly paths: SidecarPaths;
  private readonly logger: RotatingFileLogger;
  private readonly statusListeners = new Set<(status: SidecarStatus) => void>();
  private operation: Promise<void> = Promise.resolve();
  private child: ChildProcess | null = null;
  private ownsProcess = false;
  private adoptedProcess = false;
  private stopping = false;
  private cancelStartup = false;
  private childExited = false;
  private lastStderr = "";
  private status: SidecarStatus;

  constructor(appVersion: string) {
    this.appVersion = appVersion;
    this.paths = resolvePaths();
    ensureDirectory(this.paths.dataDir, 0o700);
    ensureDirectory(this.paths.modelsDir, 0o755);
    copyMissingModelTemplates(this.paths.modelsDir);
    ensureDirectory(this.paths.logDir, 0o700);
    this.logger = new RotatingFileLogger(this.paths.logPath);
    this.status = this.createStatus("idle", "等待启动本地引擎", null);
  }

  getInfo(): SidecarInfo {
    return {
      base_url: SIDECAR_BASE_URL,
      data_dir: this.paths.dataDir,
      models_dir: this.paths.modelsDir,
      log_dir: this.paths.logDir,
      version: this.appVersion,
    };
  }

  getStatus(): SidecarStatus {
    return { ...this.status };
  }

  onStatus(listener: (status: SidecarStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  start(): Promise<void> {
    return this.enqueue(() => this.startInternal());
  }

  stop(): Promise<void> {
    this.cancelStartup = true;
    return this.enqueue(() => this.stopInternal());
  }

  restart(): Promise<void> {
    return this.enqueue(async () => {
      const wasAdopted = this.adoptedProcess;
      await this.stopInternal();
      if (wasAdopted) {
        const message =
          "当前 PersonaCast 引擎由其他进程托管，本实例无法直接重启。请关闭原有实例后重试。";
        this.publishStatus("error", "无法重启外部引擎", message);
        throw new SidecarStartupError(message, this.paths.logPath);
      }
      await this.startInternal();
    });
  }

  private enqueue(action: () => Promise<void>): Promise<void> {
    const next = this.operation.then(action, action);
    this.operation = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private createStatus(
    phase: SidecarPhase,
    message: string,
    detail: string | null,
  ): SidecarStatus {
    return {
      phase,
      message,
      detail,
      base_url: SIDECAR_BASE_URL,
      port: SIDECAR_PORT,
      app_version: this.appVersion,
      data_dir: this.paths.dataDir,
      models_dir: this.paths.modelsDir,
      log_dir: this.paths.logDir,
      log_path: this.paths.logPath,
      timestamp_ms: Date.now(),
    };
  }

  private publishStatus(phase: SidecarPhase, message: string, detail: string | null): void {
    this.status = this.createStatus(phase, message, detail);
    for (const listener of this.statusListeners) {
      try {
        listener(this.getStatus());
      } catch (error) {
        process.stderr.write(
          `[PersonaCast] Sidecar status listener failed: ${errorMessage(error)}\n`,
        );
      }
    }
  }

  private async startInternal(): Promise<void> {
    this.cancelStartup = false;
    this.stopping = false;
    if (
      this.status.phase === "ready" &&
      ((this.child && !this.childExited) || this.adoptedProcess)
    ) {
      return;
    }
    this.publishStatus("preflight", "正在检查本地端口", `端口 ${SIDECAR_PORT}`);

    const occupied = await isPortListening();
    if (occupied) {
      const health = await readHealth();
      if (
        health &&
        contractMajorVersion(health.contract_version) === "2" &&
        health.version === this.appVersion
      ) {
        this.adoptedProcess = true;
        this.ownsProcess = false;
        this.child = null;
        this.publishStatus(
          "ready",
          "检测到现有 PersonaCast 引擎",
          `已复用 ${SIDECAR_BASE_URL}`,
        );
        return;
      }

      let reason = `端口 ${SIDECAR_PORT} 已被占用，且无法识别为兼容的 PersonaCast 引擎。请关闭占用该端口的程序后重试。`;
      if (health) {
        reason = `端口 ${SIDECAR_PORT} 已被不兼容的 PersonaCast 实例占用（应用 ${health.version}，契约 ${health.contract_version}）。请关闭该实例后重试。`;
      }
      this.publishStatus("error", `端口 ${SIDECAR_PORT} 已被占用`, reason);
      throw new PortConflictError(reason);
    }

    this.publishStatus("starting", "正在启动本地引擎", "personacast-backend");
    let launch: LaunchSpec;
    try {
      launch = this.resolveLaunchSpec();
    } catch (error) {
      const startupError =
        error instanceof SidecarStartupError
          ? error
          : new SidecarStartupError(errorMessage(error), this.paths.logPath);
      this.publishStatus(
        "error",
        "无法定位本地引擎",
        `${startupError.message}\n日志：${this.paths.logPath}`,
      );
      throw startupError;
    }

    const args = [...launch.args, "--host", SIDECAR_HOST, "--port", String(SIDECAR_PORT)];
    const noProxy = mergeLoopbackNoProxy(process.env.NO_PROXY, process.env.no_proxy);
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      PERSONACAST_APP_VERSION: this.appVersion,
      PERSONACAST_DATA_DIR: this.paths.dataDir,
      PERSONACAST_MODELS_DIR: this.paths.modelsDir,
      PERSONACAST_LOG_DIR: this.paths.logDir,
      PERSONACAST_PARENT_PID: String(process.pid),
      PERSONACAST_HOST: SIDECAR_HOST,
      PERSONACAST_PORT: String(SIDECAR_PORT),
      PYTHONUNBUFFERED: "1",
      NO_PROXY: noProxy,
      no_proxy: noProxy,
    };

    if (launch.dev) {
      environment.PERSONACAST_DEV = "1";
    } else {
      delete environment.PERSONACAST_DEV;
    }

    this.logger.writeLine(
      `[sidecar] launching ${path.basename(launch.command)} in ${launch.dev ? "development" : "packaged"} mode`,
    );

    let child: ChildProcess;
    try {
      child = spawn(launch.command, args, {
        cwd: launch.cwd,
        env: environment,
        detached: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      const startupError = new SidecarStartupError(
        `本地引擎无法启动：${errorMessage(error)}`,
        this.paths.logPath,
      );
      this.publishStatus(
        "error",
        "本地引擎启动失败",
        `${startupError.message}\n日志：${this.paths.logPath}`,
      );
      throw startupError;
    }

    this.child = child;
    this.ownsProcess = true;
    this.adoptedProcess = false;
    this.childExited = false;
    this.lastStderr = "";

    child.stdout?.on("data", (chunk: Buffer) => {
      this.logger.append("stdout", chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      this.logger.append("stderr", chunk);
      this.lastStderr = sanitizeLogText(`${this.lastStderr}${chunk.toString("utf8")}`).slice(-4000);
    });

    const startupFailure = new Promise<never>((_resolve, reject) => {
      child.once("error", (error) => {
        reject(
          new SidecarStartupError(
            `本地引擎进程错误：${errorMessage(error)}`,
            this.paths.logPath,
          ),
        );
      });
      child.once("exit", (code, signal) => {
        this.childExited = true;
        this.logger.flush();
        const stderr = this.lastStderr.trim();
        reject(
          new SidecarStartupError(
            `本地引擎提前退出（${childExitDescription(code, signal)}）。${stderr ? `\n${stderr}` : ""}`,
            this.paths.logPath,
          ),
        );
      });
    });
    void startupFailure.catch(() => undefined);

    child.once("exit", (code, signal) => {
      this.childExited = true;
      this.logger.flush();
      if (this.child !== child) {
        return;
      }
      this.child = null;
      this.ownsProcess = false;
      if (!this.stopping && this.status.phase === "ready") {
        const stderr = this.lastStderr.trim();
        this.publishStatus(
          "error",
          "本地引擎意外退出",
          `${childExitDescription(code, signal)}${stderr ? `\n${stderr}` : ""}\n日志：${this.paths.logPath}`,
        );
      }
    });

    this.publishStatus("waiting", "等待后端完成初始化", `每 ${HEALTH_POLL_INTERVAL_MS}ms 检查健康状态`);

    try {
      await Promise.race([this.waitForHealth(child), startupFailure]);
      this.publishStatus("ready", "本地引擎已就绪", SIDECAR_BASE_URL);
      this.logger.writeLine("[sidecar] health check passed");
    } catch (error) {
      const startupError =
        error instanceof SidecarStartupError
          ? error
          : new SidecarStartupError(errorMessage(error), this.paths.logPath);
      this.stopping = true;
      await this.terminateOwnedChild(child, TERMINATE_GRACE_MS);
      this.stopping = false;
      this.ownsProcess = false;
      if (this.child === child) {
        this.child = null;
      }
      this.logger.writeLine(`[sidecar] startup failed: ${startupError.message}`);
      this.publishStatus(
        "error",
        "本地引擎启动失败",
        `${startupError.message}\n日志：${this.paths.logPath}`,
      );
      throw startupError;
    }
  }

  private resolveLaunchSpec(): LaunchSpec {
    const repositoryRoot = path.resolve(app.getAppPath(), "..");
    const executableName =
      process.platform === "win32" ? "personacast-backend.exe" : "personacast-backend";

    if (app.isPackaged) {
      const packagedExecutable = path.join(process.resourcesPath, "backend", executableName);
      if (!existsSync(packagedExecutable)) {
        throw new SidecarStartupError(
          `安装包缺少本地引擎：${packagedExecutable}`,
          this.paths.logPath,
        );
      }
      return {
        command: packagedExecutable,
        args: [],
        cwd: path.dirname(packagedExecutable),
        dev: false,
      };
    }

    if (process.env.PERSONACAST_DEV !== "1") {
      throw new SidecarStartupError(
        "开发态启动需要设置 PERSONACAST_DEV=1。打包态不会使用系统 Python。",
        this.paths.logPath,
      );
    }

    const configuredCommand = process.env.PERSONACAST_BACKEND_CMD?.trim();
    if (configuredCommand) {
      const tokens = splitCommandLine(configuredCommand);
      const [command, ...args] = tokens;
      if (!command) {
        throw new SidecarStartupError(
          "PERSONACAST_BACKEND_CMD 不能为空。",
          this.paths.logPath,
        );
      }
      return {
        command,
        args,
        cwd: repositoryRoot,
        dev: true,
      };
    }

    const localExecutable = path.join(
      repositoryRoot,
      "backend",
      "dist",
      "personacast-backend",
      executableName,
    );
    if (existsSync(localExecutable)) {
      return {
        command: localExecutable,
        args: [],
        cwd: path.dirname(localExecutable),
        dev: true,
      };
    }

    const pythonCommand =
      process.env.PERSONACAST_PYTHON?.trim() ||
      (process.platform === "win32" ? "python" : "python3");
    return {
      command: pythonCommand,
      args: ["-m", "backend.main"],
      cwd: repositoryRoot,
      dev: true,
    };
  }

  private async waitForHealth(child: ChildProcess): Promise<void> {
    const deadline = Date.now() + STARTUP_TIMEOUT_MS;
    let lastHealth: HealthSnapshot | null = null;

    while (Date.now() < deadline) {
      if (this.cancelStartup) {
        throw new SidecarStartupError("本地引擎启动已取消。", this.paths.logPath);
      }
      if (this.childExited || this.child !== child || child.exitCode !== null) {
        throw new SidecarStartupError("本地引擎在健康检查完成前退出。", this.paths.logPath);
      }

      lastHealth = await readHealth();
      if (
        lastHealth &&
        (lastHealth.status === "ok" || lastHealth.status === "degraded") &&
        lastHealth.version === this.appVersion &&
        contractMajorVersion(lastHealth.contract_version) === "2"
      ) {
        return;
      }

      const elapsedSeconds = Math.max(
        0,
        Math.floor((STARTUP_TIMEOUT_MS - Math.max(0, deadline - Date.now())) / 1000),
      );
      const detail = lastHealth
        ? `版本 ${lastHealth.version}，契约 ${lastHealth.contract_version}，已等待 ${elapsedSeconds}s`
        : `尚未收到有效健康响应，已等待 ${elapsedSeconds}s`;
      this.publishStatus("waiting", "等待后端完成初始化", detail);
      await delay(HEALTH_POLL_INTERVAL_MS);
    }

    const healthDetail = lastHealth
      ? `最近响应：应用 ${lastHealth.version}，契约 ${lastHealth.contract_version}。`
      : "健康端点始终不可达。";
    throw new SidecarStartupError(
      `本地引擎在 ${STARTUP_TIMEOUT_MS / 1000} 秒内未就绪。${healthDetail}`,
      this.paths.logPath,
    );
  }

  private async stopInternal(): Promise<void> {
    const child = this.child;
    const hadOwnedProcess = Boolean(child && this.ownsProcess);
    const hadAdoptedProcess = this.adoptedProcess;

    this.stopping = true;
    this.publishStatus("stopping", "正在关闭本地引擎", null);

    if (child || hadAdoptedProcess) {
      try {
        await requestLocalJson(
          "/api/session/stop",
          "POST",
          "{}",
          STOP_REQUEST_TIMEOUT_MS,
        );
      } catch {
        // Connection refusal is expected during shutdown or after a crash.
      }
    }

    if (child) {
      await this.terminateOwnedChild(child, TERMINATE_GRACE_MS);
    }

    this.logger.flush();
    if (this.child === child) {
      this.child = null;
    }
    this.ownsProcess = false;
    this.adoptedProcess = false;

    if (hadOwnedProcess) {
      const released = await this.waitForPortRelease(5_000);
      if (!released) {
        this.stopping = false;
        const detail = `端口 ${SIDECAR_PORT} 在关闭后仍被占用。\n日志：${this.paths.logPath}`;
        this.publishStatus("error", "本地引擎未能释放端口", detail);
        throw new SidecarStartupError(detail, this.paths.logPath);
      }
    }

    this.stopping = false;
    this.publishStatus(
      "stopped",
      hadAdoptedProcess ? "已停止现有引擎会话" : "本地引擎已关闭",
      null,
    );
  }

  private async terminateOwnedChild(child: ChildProcess, graceMs: number): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    if (!child.pid) {
      return;
    }

    try {
      child.kill("SIGTERM");
    } catch {
      // The process may have exited between the state check and the signal.
    }

    const exitedGracefully = await waitForChildExit(child, graceMs);
    if (exitedGracefully) {
      return;
    }

    if (process.platform === "win32" && child.pid) {
      await new Promise<void>((resolve) => {
        execFile(
          "taskkill",
          ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true },
          () => resolve(),
        );
      });
    } else {
      try {
        child.kill("SIGKILL");
      } catch {
        // Force-kill is best effort after the grace period.
      }
    }

    await waitForChildExit(child, FORCED_TERMINATE_WAIT_MS);
  }

  private async waitForPortRelease(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!(await isPortListening())) {
        return true;
      }
      await delay(200);
    }
    return !(await isPortListening());
  }
}
