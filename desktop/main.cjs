const { app, BrowserWindow, protocol, session, shell, desktopCapturer, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
};

// The React bundle is loaded from a privileged app:// origin instead of
// file://, so browser features (camera, microphone, storage, fetch) behave like
// a normal secure website while the executable stays self-contained.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const DIST = app.isPackaged
  ? path.join(process.resourcesPath, "client")
  : path.join(__dirname, "..", "client", "dist");

app.setAppUserModelId("com.quranacademy.lms");

let mainWindow = null;

function sendFile(filePath, status = 200) {
  const body = fs.readFileSync(filePath);
  return new Response(body, {
    status,
    headers: {
      "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-cache",
    },
  });
}

function registerProtocol() {
  protocol.handle("app", (request) => {
    try {
      const url = new URL(request.url);
      let pathname = decodeURIComponent(url.pathname || "/");
      if (pathname === "/" || pathname === "") pathname = "/index.html";

      const resolved = path.normalize(path.join(DIST, pathname));
      if (!resolved.startsWith(DIST)) return new Response("Not found", { status: 404 });

      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return sendFile(resolved);

      // Single-page app: unknown paths fall back to index.html.
      const index = path.join(DIST, "index.html");
      if (fs.existsSync(index)) return sendFile(index);
      return new Response("Application files were not found. Reinstall the app.", { status: 500 });
    } catch (error) {
      return new Response(`Failed to load the application: ${error.message}`, { status: 500 });
    }
  });
}

function installPermissions() {
  const allowed = new Set([
    "media",
    "mediaKeySystem",
    "display-capture",
    "notifications",
    "fullscreen",
    "clipboard-read",
    "clipboard-sanitized-write",
    "background-sync",
    "pointerLock",
  ]);

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

  // getDisplayMedia() in Electron requires the app to provide the source.
  // The recorder is only started by an explicit button, and the whole screen is
  // the most useful capture for a class recording.
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } })
        .then((sources) => {
          const screen = sources.find((s) => /screen|entire|display/i.test(s.name)) || sources[0];
          if (!screen) return callback({});
          try {
            callback({ video: screen, audio: "loopback" });
          } catch {
            callback({ video: screen });
          }
        })
        .catch(() => callback({}));
    },
    { useSystemPicker: true }
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: "#f4f1e8",
    title: "Quran Academy",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.loadURL("app://local/index.html");

  // Build/QA helper: capture the first screen and exit. If QLMS_TEST_SERVER is
  // set, point this profile at that academy server first (used for smoke tests).
  if (process.env.QLMS_SCREENSHOT || process.env.QLMS_TEST_SERVER) {
    let seeded = false;
    mainWindow.webContents.on("did-finish-load", async () => {
      if (process.env.QLMS_TEST_SERVER && !seeded) {
        seeded = true;
        const base = JSON.stringify(process.env.QLMS_TEST_SERVER);
        await mainWindow.webContents.executeJavaScript(
          `localStorage.setItem("qlms_server_url", ${base}); location.reload();`
        );
        return;
      }
      if (!process.env.QLMS_SCREENSHOT) return;
      setTimeout(async () => {
        try {
          const image = await mainWindow.webContents.capturePage();
          fs.writeFileSync(process.env.QLMS_SCREENSHOT, image.toPNG());
          console.log("screenshot saved to", process.env.QLMS_SCREENSHOT);
          const shown = await mainWindow.webContents.executeJavaScript("document.body.innerText.slice(0, 500)");
          console.log("--- visible text ---\n" + shown);
        } catch (error) {
          console.error("screenshot failed", error);
        } finally {
          app.quit();
        }
      }, 3000);
    });
  }

  // Keep the app on its local origin; open real websites in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("app://")) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [{ role: "quit" }],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "togglefullscreen" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
        ],
      },
    ])
  );
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.whenReady().then(async () => {
  registerProtocol();
  installPermissions();
  buildMenu();
  createWindow();

  try {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.checkForUpdates().catch(() => {});
  } catch {
    // Updates are optional and not configured for a manually distributed build.
  }
});
