import { app, dialog, Menu, type MenuItemConstructorOptions } from "electron";

export interface ApplicationMenuActions {
  openStageWindow(): Promise<void>;
  openDesktopPetWindow(): Promise<void>;
  toggleStageAlwaysOnTop(): boolean;
  copyObsUrl(): Promise<string>;
  openModelsFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  restartEngine(): Promise<void>;
  quit(): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function runMenuAction(action: () => Promise<unknown>): void {
  void action().catch((error: unknown) => {
    dialog.showErrorBox("PersonaCast 操作失败", errorMessage(error));
  });
}

export function installApplicationMenu(actions: ApplicationMenuActions): void {
  const template: MenuItemConstructorOptions[] = [];

  if (process.platform === "darwin") {
    template.push({
      label: app.name,
      submenu: [
        { role: "about", label: "关于 PersonaCast" },
        { type: "separator" },
        { role: "services", label: "服务" },
        { type: "separator" },
        { role: "hide", label: "隐藏 PersonaCast" },
        { role: "hideOthers", label: "隐藏其他应用" },
        { role: "unhide", label: "显示全部" },
        { type: "separator" },
        { label: "退出 PersonaCast", accelerator: "Command+Q", click: actions.quit },
      ],
    });
  }

  template.push({
    label: "文件",
    submenu: [
      {
        label: "打开 1080p 舞台预览",
        accelerator: "CmdOrCtrl+Shift+P",
        click: () => runMenuAction(actions.openStageWindow),
      },
      {
        label: "打开透明桌面挂件舞台",
        accelerator: "CmdOrCtrl+Shift+T",
        click: () => runMenuAction(actions.openDesktopPetWindow),
      },
      {
        label: "切换舞台预览置顶",
        accelerator: "CmdOrCtrl+Shift+A",
        click: () => {
          actions.toggleStageAlwaysOnTop();
        },
      },
      {
        label: "复制 OBS 浏览器源地址",
        accelerator: "CmdOrCtrl+Shift+U",
        click: () => runMenuAction(actions.copyObsUrl),
      },
      { type: "separator" },
      {
        label: "打开模型目录",
        click: () => runMenuAction(actions.openModelsFolder),
      },
      {
        label: "打开日志目录",
        click: () => runMenuAction(actions.openLogsFolder),
      },
      ...(process.platform === "darwin"
        ? []
        : ([
            { type: "separator" },
            { label: "退出 PersonaCast", accelerator: "Alt+F4", click: actions.quit },
          ] satisfies MenuItemConstructorOptions[])),
    ],
  });

  template.push({
    label: "引擎",
    submenu: [
      {
        label: "重启本地引擎",
        click: () => runMenuAction(actions.restartEngine),
      },
    ],
  });

  template.push({
    label: "编辑",
    submenu: [
      { role: "undo", label: "撤销" },
      { role: "redo", label: "重做" },
      { type: "separator" },
      { role: "cut", label: "剪切" },
      { role: "copy", label: "复制" },
      { role: "paste", label: "粘贴" },
      { role: "selectAll", label: "全选" },
    ],
  });

  template.push({
    label: "视图",
    submenu: [
      { role: "reload", label: "重新加载" },
      { role: "forceReload", label: "强制重新加载" },
      { role: "toggleDevTools", label: "开发者工具" },
      { type: "separator" },
      { role: "resetZoom", label: "实际大小" },
      { role: "zoomIn", label: "放大" },
      { role: "zoomOut", label: "缩小" },
      { type: "separator" },
      { role: "togglefullscreen", label: "切换全屏" },
    ],
  });

  template.push({
    label: "窗口",
    submenu: [
      { role: "minimize", label: "最小化" },
      { role: "zoom", label: "缩放" },
      ...(process.platform === "darwin"
        ? ([
            { type: "separator" },
            { role: "front", label: "前置全部窗口" },
          ] satisfies MenuItemConstructorOptions[])
        : []),
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
