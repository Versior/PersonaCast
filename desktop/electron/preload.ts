import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
  ScreenCaptureSource,
  ScreenCaptureStartConfig,
} from "./screen-capture";
import type { SidecarInfo, SidecarStatus } from "./sidecar";

export type StageLayout = "landscape" | "portrait";

export type StageWindowOptions = {
  layout?: StageLayout;
  aiBadge?: boolean;
};

export interface PersonaCastBridge {
  getSidecarInfo(): Promise<SidecarInfo>;
  openModelsFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  openExternal(url: string): Promise<void>;
  restartSidecar(): Promise<void>;
  getScreenCaptureSources(): Promise<ScreenCaptureSource[]>;
  quit(): void;
  getLoadingState(): Promise<SidecarStatus>;
  onLoadingStatus(listener: (status: SidecarStatus) => void): () => void;
  openStageWindow(options?: StageWindowOptions): Promise<void>;
  openDesktopPetWindow(): Promise<void>;
  copyObsUrl(): Promise<string>;
  startScreenCapture(config: ScreenCaptureStartConfig): Promise<void>;
  stopScreenCapture(): Promise<void>;
}

const bridge: PersonaCastBridge = {
  getSidecarInfo: async () =>
    (await ipcRenderer.invoke("personacast:getSidecarInfo")) as SidecarInfo,
  openModelsFolder: async () => {
    await ipcRenderer.invoke("personacast:openModelsFolder");
  },
  openLogsFolder: async () => {
    await ipcRenderer.invoke("personacast:openLogsFolder");
  },
  openExternal: async (url: string) => {
    await ipcRenderer.invoke("personacast:openExternal", url);
  },
  restartSidecar: async () => {
    await ipcRenderer.invoke("personacast:restartSidecar");
  },
  getScreenCaptureSources: async () =>
    (await ipcRenderer.invoke(
      "personacast:getScreenCaptureSources",
    )) as ScreenCaptureSource[],
  quit: () => {
    ipcRenderer.send("personacast:quit");
  },
  getLoadingState: async () =>
    (await ipcRenderer.invoke("personacast:getLoadingState")) as SidecarStatus,
  onLoadingStatus: (listener: (status: SidecarStatus) => void) => {
    const handler = (_event: IpcRendererEvent, status: SidecarStatus): void => {
      listener(status);
    };
    ipcRenderer.on("personacast:loadingStatus", handler);
    return () => {
      ipcRenderer.removeListener("personacast:loadingStatus", handler);
    };
  },
  openStageWindow: async (options?: StageWindowOptions) => {
    await ipcRenderer.invoke("personacast:openStageWindow", options);
  },
  openDesktopPetWindow: async () => {
    await ipcRenderer.invoke("personacast:openDesktopPetWindow");
  },
  copyObsUrl: async () =>
    (await ipcRenderer.invoke("personacast:copyObsUrl")) as string,
  startScreenCapture: async (config: ScreenCaptureStartConfig) => {
    await ipcRenderer.invoke("personacast:startScreenCapture", config);
  },
  stopScreenCapture: async () => {
    await ipcRenderer.invoke("personacast:stopScreenCapture");
  },
};

contextBridge.exposeInMainWorld("personacast", bridge);

declare global {
  interface Window {
    personacast: PersonaCastBridge;
  }
}
