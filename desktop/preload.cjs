const { contextBridge } = require("electron");

// Minimal, read-only bridge. The React app uses it to detect that it is running
// inside the desktop shell and to show the academy-server connection screen.
contextBridge.exposeInMainWorld("qlmsDesktop", {
  isDesktop: true,
  platform: process.platform,
  versions: {
    app: process.env.npm_package_version || "1.0.0",
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
});
