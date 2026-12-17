import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  screen,
  session,
  shell,
  type WebContents,
} from "electron";
import * as path from "node:path";
import {
  installApplicationMenu,
  type ApplicationMenuActions,
} from "./menu";
import {
  SidecarManager,
  SIDECAR_BASE_URL,
  SIDECAR_PORT,
  OBS_BROWSER_SOURCE_URL,
  PortConflictError,
  type SidecarStatus,
} from "./sidecar";
import {
  ScreenCaptureManager,
  type ScreenCaptureStartConfig,
  type ScreenCaptureStatusEvent,
} from "./screen-capture";

const APP_ID = "ai.personacast.desktop";
const MAIN_BACKGROUND = "#0b0e14";
const LOCAL_ORIGIN = new URL(SIDECAR_BASE_URL).origin;
const ALLOWED_WEB_PERMISSIONS = new Set(["media", "display-capture", "clipboard-read"]);
const STAGE_WINDOW_TITLE = "PersonaCast 直播舞台";

type StageLayout = "landscape" | "portrait";

type StageWindowOptions = {
  layout?: StageLayout;
  aiBadge?: boolean;
};

type ParsedStageWindowOptions = Required<StageWindowOptions>;

let mainWindow: BrowserWindow | null = null;
let stageWindow: BrowserWindow | null = null;
let desktopPetWindow: BrowserWindow | null = null;
let sidecar: SidecarManager | null = null;
let screenCapture: ScreenCaptureManager | null = null;
let latestStatus: SidecarStatus | null = null;
let consoleLoaded = false;
let allowQuit = false;
let quitPromise: Promise<void> | null = null;
let portDialogOpen = false;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStageWindowOptions(value: unknown): ParsedStageWindowOptions {
  if (value === undefined || value === null) {
    return { layout: "landscape", aiBadge: true };
  }
  if (!isRecord(value)) {
    throw new Error("舞台窗口选项必须是对象。");
  }

  const layout = value.layout;
  if (layout !== undefined && layout !== "landscape" && layout !== "portrait") {
    throw new Error('舞台布局必须是 "landscape" 或 "portrait"。');
  }

  const aiBadge = value.aiBadge;
  if (aiBadge !== undefined && typeof aiBadge !== "boolean") {
    throw new Error("舞台 AI 角标选项必须是布尔值。");
  }

  return {
    layout: layout ?? "landscape",
    aiBadge: aiBadge ?? true,
  };
}

function parseHttpUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== "string" || rawUrl.length > 4096) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isLocalAppUrl(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    url.port === String(SIDECAR_PORT) &&
    url.origin === LOCAL_ORIGIN
  );
}

function isStagePreviewUrl(url: URL): boolean {
  return (
    isLocalAppUrl(url) &&
    (url.pathname === "/stage" || url.pathname === "/stage/")
  );
}

function isAllowedExternalUrl(url: URL): boolean {
  return url.protocol === "https:" || isStagePreviewUrl(url);
}

async function openExternalUrl(rawUrl: unknown): Promise<void> {
  if (typeof rawUrl !== "string") {
    throw new Error("openExternal 只接受字符串 URL。");
  }
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed || !isAllowedExternalUrl(parsed)) {
    throw new Error("出于安全限制，只允许打开 https:// 或本机 127.0.0.1:8765 舞台地址。");
  }
  await shell.openExternal(parsed.toString());
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function installWindowNavigationGuards(contents: WebContents): void {
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  contents.on("will-navigate", (event, navigationUrl) => {
    const parsed = parseHttpUrl(navigationUrl);
    if (parsed && isLocalAppUrl(parsed)) {
      return;
    }
    event.preventDefault();
    if (parsed && isAllowedExternalUrl(parsed)) {
      void openExternalUrl(parsed.toString()).catch(() => undefined);
    }
  });

  contents.on("will-redirect", (event, redirectUrl) => {
    const parsed = parseHttpUrl(redirectUrl);
    if (parsed && isLocalAppUrl(parsed)) {
      return;
    }
    event.preventDefault();
    if (parsed && isAllowedExternalUrl(parsed)) {
      void openExternalUrl(parsed.toString()).catch(() => undefined);
    }
  });

  contents.setWindowOpenHandler(({ url }) => {
    const parsed = parseHttpUrl(url);
    if (parsed && isAllowedExternalUrl(parsed)) {
      void openExternalUrl(parsed.toString()).catch(() => undefined);
    }
    return { action: "deny" };
  });
}

async function loadLoadingPage(): Promise<void> {
  const window = mainWindow;
  if (!window || window.isDestroyed()) {
    return;
  }
  consoleLoaded = false;
  await window.loadFile(path.join(__dirname, "..", "..", "renderer", "loading.html"));
  if (window.isDestroyed()) {
    return;
  }
  window.show();
  if (latestStatus && !window.webContents.isDestroyed()) {
    window.webContents.send("personacast:loadingStatus", latestStatus);
  }
}

async function createMainWindow(): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    backgroundColor: MAIN_BACKGROUND,
    title: "PersonaCast",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow = window;
  installWindowNavigationGuards(window.webContents);
  window.once("ready-to-show", () => {
    if (!window.isDestroyed()) {
      window.show();
    }
  });
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });
  window.webContents.on("did-finish-load", () => {
    if (latestStatus && !window.isDestroyed()) {
      window.webContents.send("personacast:loadingStatus", latestStatus);
    }
  });

  await window.loadFile(path.join(__dirname, "..", "..", "renderer", "loading.html"));
  if (!window.isDestroyed() && !window.isVisible()) {
    window.show();
  }
  return window;
}

async function ensureLoadingPageVisible(): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    await createMainWindow();
    return;
  }
  const currentUrl = mainWindow.webContents.getURL();
  if (currentUrl.startsWith("file:")) {
    return;
  }
  await loadLoadingPage();
}

async function navigateToConsole(): Promise<void> {
  const window = mainWindow;
  if (!window || window.isDestroyed()) {
    throw new Error("PersonaCast 主窗口不可用。");
  }
  try {
    await window.loadURL(`${SIDECAR_BASE_URL}/console`);
    consoleLoaded = true;
  } catch (error) {
    consoleLoaded = false;
    if (latestStatus) {
      latestStatus = {
        ...latestStatus,
        phase: "error",
        message: "控制台加载失败",
        detail: `${errorMessage(error)}\n日志：${latestStatus.log_path}`,
        timestamp_ms: Date.now(),
      };
      broadcastLoadingStatus(latestStatus);
    }
    await loadLoadingPage();
    throw error;
  }
}

function broadcastLoadingStatus(status: SidecarStatus): void {
  latestStatus = status;
  if ((status.phase === "error" || status.phase === "stopping") && screenCapture) {
    void screenCapture.stop().catch((error: unknown) => {
      process.stderr.write(
        `[PersonaCast] Screen capture stop after engine state change failed: ${errorMessage(error)}\n`,
      );
    });
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send("personacast:loadingStatus", status);

  if (status.phase === "error" && consoleLoaded) {
    void loadLoadingPage().catch((error: unknown) => {
      process.stderr.write(
        `[PersonaCast] Unable to return to loading page: ${errorMessage(error)}\n`,
      );
    });
  }
}

function requireSidecar(): SidecarManager {
  if (!sidecar) {
    throw new Error("PersonaCast 本地引擎管理器尚未初始化。");
  }
  return sidecar;
}

function requireScreenCapture(): ScreenCaptureManager {
  if (!screenCapture) {
    throw new Error("PersonaCast 屏幕采集管理器尚未初始化。");
  }
  return screenCapture;
}

async function openDirectory(directory: string): Promise<void> {
  const openError = await shell.openPath(directory);
  if (openError) {
    throw new Error(`无法打开目录：${openError}`);
  }
}

async function restartEngine(): Promise<void> {
  const manager = requireSidecar();
  try {
    await requireScreenCapture().stop();
    await manager.restart();
    await navigateToConsole();
  } catch (error) {
    await ensureLoadingPageVisible();
    throw error;
  }
}

async function openStageWindow(options: ParsedStageWindowOptions = {
  layout: "landscape",
  aiBadge: true,
}): Promise<void> {
  const manager = requireSidecar();
  if (manager.getStatus().phase !== "ready") {
    throw new Error("本地引擎尚未就绪，暂时无法打开舞台预览。");
  }

  const portrait = options.layout === "portrait";
  const aspectRatio = portrait ? 9 / 16 : 16 / 9;
  const widthUnit = portrait ? 9 : 16;
  const heightUnit = portrait ? 16 : 9;
  const targetUnits = portrait ? 50 : 80;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const workArea = display.workArea;
  const units = Math.max(
    2,
    Math.floor(
      Math.min(
        targetUnits,
        workArea.width / widthUnit,
        workArea.height / heightUnit,
      ) / 2,
    ) * 2,
  );
  const width = widthUnit * units;
  const height = heightUnit * units;
  const targetUrl = portrait
    ? `${SIDECAR_BASE_URL}/stage?layout=portrait&transparent=1&ai_badge=${options.aiBadge ? "1" : "0"}`
    : `${SIDECAR_BASE_URL}/stage?transparent=1&ai_badge=${options.aiBadge ? "1" : "0"}`;

  if (stageWindow && !stageWindow.isDestroyed()) {
    if (stageWindow.isMinimized()) {
      stageWindow.restore();
    }
    stageWindow.setAspectRatio(aspectRatio);
    stageWindow.setContentSize(width, height);
    stageWindow.setTitle(STAGE_WINDOW_TITLE);
    if (stageWindow.webContents.getURL() !== targetUrl) {
      await stageWindow.loadURL(targetUrl);
    }
    stageWindow.show();
    stageWindow.focus();
    return;
  }

  const window = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    center: true,
    backgroundColor: "#000000",
    title: STAGE_WINDOW_TITLE,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  window.setAspectRatio(aspectRatio);

  stageWindow = window;
  installWindowNavigationGuards(window.webContents);
  window.on("page-title-updated", (event) => {
    event.preventDefault();
  });
  window.once("ready-to-show", () => {
    if (!window.isDestroyed()) {
      window.show();
    }
  });
  window.on("closed", () => {
    if (stageWindow === window) {
      stageWindow = null;
    }
  });
  await window.loadURL(targetUrl);
  if (!window.isDestroyed() && !window.isVisible()) {
    window.show();
  }
}

async function openDesktopPetWindow(): Promise<void> {
  const manager = requireSidecar();
  if (manager.getStatus().phase !== "ready") {
    throw new Error("本地引擎尚未就绪，暂时无法打开透明桌面挂件舞台。");
  }

  if (desktopPetWindow && !desktopPetWindow.isDestroyed()) {
    if (desktopPetWindow.isMinimized()) {
      desktopPetWindow.restore();
    }
    desktopPetWindow.show();
    desktopPetWindow.focus();
    return;
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  const margin = 24;
  const width = Math.min(420, Math.max(1, workArea.width - margin * 2));
  const height = Math.min(640, Math.max(1, workArea.height - margin * 2));
  const x = Math.max(workArea.x + margin, workArea.x + workArea.width - width - margin);
  const y = Math.max(workArea.y + margin, workArea.y + workArea.height - height - margin);

  const window = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: true,
    show: false,
    backgroundColor: "#00000000",
    title: "PersonaCast Desktop Pet",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  desktopPetWindow = window;
  installWindowNavigationGuards(window.webContents);
  window.once("ready-to-show", () => {
    if (!window.isDestroyed()) {
      window.show();
    }
  });
  window.on("closed", () => {
    if (desktopPetWindow === window) {
      desktopPetWindow = null;
    }
  });
  await window.loadURL(`${SIDECAR_BASE_URL}/stage?transparent=1`);
  if (!window.isDestroyed() && !window.isVisible()) {
    window.show();
  }
}

function toggleStageAlwaysOnTop(): boolean {
  if (!stageWindow || stageWindow.isDestroyed()) {
    return false;
  }
  const next = !stageWindow.isAlwaysOnTop();
  stageWindow.setAlwaysOnTop(next);
  return next;
}

function installMenuItemActions(): ApplicationMenuActions {
  return {
    openStageWindow: () => openStageWindow(),
    openDesktopPetWindow,
    toggleStageAlwaysOnTop,
    copyObsUrl: async () => {
      clipboard.writeText(OBS_BROWSER_SOURCE_URL);
      return OBS_BROWSER_SOURCE_URL;
    },
    openModelsFolder: async () => openDirectory(requireSidecar().getInfo().models_dir),
    openLogsFolder: async () => openDirectory(requireSidecar().getInfo().log_dir),
    restartEngine,
    quit: () => app.quit(),
  };
}

function installIpcHandlers(): void {
  ipcMain.handle("personacast:getSidecarInfo", () => requireSidecar().getInfo());
  ipcMain.handle("personacast:openModelsFolder", async () => {
    await openDirectory(requireSidecar().getInfo().models_dir);
  });
  ipcMain.handle("personacast:openLogsFolder", async () => {
    await openDirectory(requireSidecar().getInfo().log_dir);
  });
  ipcMain.handle("personacast:openExternal", async (_event, url: unknown) => {
    await openExternalUrl(url);
  });
  ipcMain.handle("personacast:restartSidecar", async () => {
    await restartEngine();
  });
  ipcMain.handle("personacast:getScreenCaptureSources", async () =>
    requireScreenCapture().listSources(),
  );
  ipcMain.on("personacast:quit", () => {
    app.quit();
  });
  ipcMain.handle("personacast:getLoadingState", () => {
    return latestStatus ?? requireSidecar().getStatus();
  });
  ipcMain.handle("personacast:openStageWindow", async (_event, options: unknown) => {
    await openStageWindow(parseStageWindowOptions(options));
  });
  ipcMain.handle("personacast:openDesktopPetWindow", async () => {
    await openDesktopPetWindow();
  });
  ipcMain.handle("personacast:copyObsUrl", async () => {
    clipboard.writeText(OBS_BROWSER_SOURCE_URL);
    return OBS_BROWSER_SOURCE_URL;
  });
  ipcMain.handle("personacast:startScreenCapture", async (_event, value: unknown) => {
    if (!isRecord(value) || typeof value.source_id !== "string") {
      throw new Error("屏幕采集配置缺少 source_id。");
    }
    await requireScreenCapture().start(value as unknown as ScreenCaptureStartConfig);
  });
  ipcMain.handle("personacast:stopScreenCapture", async () => {
    await requireScreenCapture().stop();
  });
}

function installSessionPermissions(): void {
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const requestUrl = parseHttpUrl(webContents.getURL());
      const allowed =
        requestUrl !== null &&
        isLocalAppUrl(requestUrl) &&
        ALLOWED_WEB_PERMISSIONS.has(permission);
      callback(allowed);
    },
  );

  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin) => {
      const origin = parseHttpUrl(requestingOrigin);
      return (
        origin !== null &&
        isLocalAppUrl(origin) &&
        ALLOWED_WEB_PERMISSIONS.has(permission)
      );
    },
  );
}

function handleScreenCaptureStatus(event: ScreenCaptureStatusEvent): void {
  const line = `[PersonaCast] screen capture: ${event.message}\n`;
  if (event.level === "error") {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }
}

async function showPortConflictAndQuit(error: PortConflictError): Promise<void> {
  if (portDialogOpen) {
    return;
  }
  portDialogOpen = true;
  const manager = requireSidecar();
  const options = {
    type: "error" as const,
    title: "PersonaCast 无法启动",
    message: `端口 ${SIDECAR_PORT} 已被占用`,
    detail: `${error.message}\n\n日志：${manager.getInfo().log_dir}`,
    buttons: ["退出"],
    defaultId: 0,
    noLink: true,
  };

  if (mainWindow && !mainWindow.isDestroyed()) {
    await dialog.showMessageBox(mainWindow, options);
  } else {
    await dialog.showMessageBox(options);
  }
  app.quit();
}

async function startEngine(): Promise<void> {
  const manager = requireSidecar();
  try {
    await manager.start();
    await navigateToConsole();
  } catch (error) {
    if (error instanceof PortConflictError) {
      await showPortConflictAndQuit(error);
      return;
    }
    await ensureLoadingPageVisible();
  }
}

async function recreateMainWindow(): Promise<void> {
  if (allowQuit) {
    return;
  }
  await createMainWindow();
  if (latestStatus && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("personacast:loadingStatus", latestStatus);
  }
  if (sidecar?.getStatus().phase === "ready") {
    await navigateToConsole();
  }
}

async function bootstrap(): Promise<void> {
  await app.whenReady();
  app.setAppUserModelId(APP_ID);
  installSessionPermissions();

  sidecar = new SidecarManager(app.getVersion());
  screenCapture = new ScreenCaptureManager(handleScreenCaptureStatus);
  latestStatus = sidecar.getStatus();
  sidecar.onStatus(broadcastLoadingStatus);

  installIpcHandlers();
  installApplicationMenu(installMenuItemActions());
  await createMainWindow();
  void startEngine();
}

app.setName("PersonaCast");
app.commandLine.appendSwitch(
  "proxy-bypass-list",
  "127.0.0.1;localhost;::1;<local>",
);
app.setAppUserModelId(APP_ID);
if (!app.isPackaged && process.env.PERSONACAST_DEV === undefined) {
  process.env.PERSONACAST_DEV = "1";
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      focusMainWindow();
      return;
    }
    void recreateMainWindow().catch((error: unknown) => {
      dialog.showErrorBox("PersonaCast 无法恢复主窗口", errorMessage(error));
    });
  });

  app.on("activate", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      void recreateMainWindow().catch((error: unknown) => {
        dialog.showErrorBox("PersonaCast 无法创建主窗口", errorMessage(error));
      });
    } else {
      focusMainWindow();
    }
  });

  app.on("before-quit", (event) => {
    if (allowQuit) {
      return;
    }
    event.preventDefault();
    if (quitPromise) {
      return;
    }

    quitPromise = (async () => {
      const petWindow = desktopPetWindow;
      if (petWindow && !petWindow.isDestroyed()) {
        petWindow.close();
      }
      try {
        await screenCapture?.stop();
      } catch (error) {
        process.stderr.write(
          `[PersonaCast] Screen capture shutdown failed: ${errorMessage(error)}\n`,
        );
      }
      try {
        await sidecar?.stop();
      } catch (error) {
        process.stderr.write(
          `[PersonaCast] Sidecar shutdown failed: ${errorMessage(error)}\n`,
        );
      } finally {
        allowQuit = true;
        app.quit();
      }
    })();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  void bootstrap().catch((error: unknown) => {
    dialog.showErrorBox("PersonaCast 启动失败", errorMessage(error));
    app.quit();
  });
}
