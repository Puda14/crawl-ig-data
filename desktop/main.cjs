const { app, BrowserWindow, dialog, shell, utilityProcess } = require("electron");
const path = require("node:path");

const port = "31674";
const origin = `http://127.0.0.1:${port}`;
const instagram = "https://www.instagram.com";
let mainWindow;
let server;
let quitting = false;

function startServer() {
  const resources = process.resourcesPath;
  const directory = path.join(resources, "server");
  server = utilityProcess.fork(path.join(directory, "server.js"), [], {
    cwd: directory,
    serviceName: "ReelBeacon local server",
    stdio: "pipe",
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: port,
      REELBEACON_PROFILE: path.join(app.getPath("userData"), "instagram-session"),
      REELBEACON_BROWSER: path.join(resources, "browser", "chrome.exe"),
    },
  });

  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("Máy chủ cục bộ khởi động quá lâu.")), 30_000);
    const log = (chunk) => {
      output = (output + chunk.toString()).slice(-4000);
      if (output.includes("Ready in")) {
        clearTimeout(timer);
        resolve();
      }
    };
    server.stdout.on("data", log);
    server.stderr.on("data", log);
    server.once("exit", (code) => {
      clearTimeout(timer);
      if (quitting) return;
      const error = output.includes("EADDRINUSE")
        ? `Cổng ${port} đang được sử dụng. Hãy đóng chương trình đang dùng cổng này rồi mở lại ReelBeacon.`
        : `Máy chủ cục bộ đã dừng (mã ${code}).`;
      if (mainWindow) fail(error);
      else reject(new Error(error));
    });
  });
}

function fail(message) {
  dialog.showErrorBox("ReelBeacon", message);
  app.quit();
}

function navigationOrigin(rawUrl) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

function openInstagram(url) {
  if (navigationOrigin(url) === instagram) void shell.openExternal(url).catch(() => {});
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-navigate", (event, url) => {
      if (navigationOrigin(url) === origin) return;
      event.preventDefault();
      openInstagram(url);
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (navigationOrigin(url) === origin) {
        return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
      }
      openInstagram(url);
      return { action: "deny" };
    });
  });

  app.whenReady().then(async () => {
    await startServer();
    mainWindow = new BrowserWindow({
      title: "ReelBeacon",
      width: 1380,
      height: 940,
      minWidth: 700,
      minHeight: 520,
      autoHideMenuBar: true,
      icon: path.join(process.resourcesPath, "reelbeacon.png"),
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    mainWindow.once("ready-to-show", () => mainWindow?.show());
    mainWindow.on("closed", () => { mainWindow = undefined; });
    await mainWindow.loadURL(origin);
  }).catch((error) => fail(error.message));

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
    server?.kill();
  });
}
