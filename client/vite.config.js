import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Jitsi runs on a separate origin. The dev server (5173) must send the same
// Permissions-Policy as the production Express server, otherwise the browser
// will not allow camera/mic/display-capture in the cross-origin iframe.
const JITSI_ORIGINS = ['"https://meet.ffmuc.net"', '"https://meet.jit.si"'].join(" ");
const PERMISSIONS_POLICY = [
  `camera=(self ${JITSI_ORIGINS})`,
  `microphone=(self ${JITSI_ORIGINS})`,
  `display-capture=(self ${JITSI_ORIGINS})`,
  `fullscreen=(self ${JITSI_ORIGINS})`,
].join(", ");

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    headers: { "Permissions-Policy": PERMISSIONS_POLICY },
    proxy: {
      "/api": "http://localhost:5000",
    },
  },
});
