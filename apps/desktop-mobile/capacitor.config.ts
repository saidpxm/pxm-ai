import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ai.pxm.mobile",
  appName: "PXM AI",
  webDir: "dist",
  // The Android shell loads the bundled bundle from app-private assets.
  // No server.url is configured: the app never loads remote code.
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: "#09090b",
  },
  server: {
    androidScheme: "https",
    cleartext: false,
  },
};

export default config;
