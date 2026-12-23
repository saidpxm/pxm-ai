// Re-applies Android hardening after `cap sync`, which regenerates
// res/xml/config.xml with a permissive Cordova access rule.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const xmlDir = resolve(root, "android/app/src/main/res/xml");
const configPath = resolve(xmlDir, "config.xml");
const filePaths = resolve(xmlDir, "file_paths.xml");

const restrictedConfig = `<?xml version='1.0' encoding='utf-8'?>
<widget version="1.0.0" xmlns="http://www.w3.org/ns/widgets" xmlns:cdv="http://cordova.apache.org/ns/1.0">
  <!-- No remote origin is permitted to load content into the WebView. -->
  <access origin="https://localhost" />
</widget>
`;

writeFileSync(configPath, restrictedConfig, "utf8");
if (existsSync(filePaths)) rmSync(filePaths);

const manifest = readFileSync(resolve(root, "android/app/src/main/AndroidManifest.xml"), "utf8");
const required = [
  'android:allowBackup="false"',
  'android:usesCleartextTraffic="false"',
  'android:networkSecurityConfig="@xml/network_security_config"',
  'android:fullBackupContent="false"',
];
const missing = required.filter((needle) => !manifest.includes(needle));
if (missing.length > 0) {
  console.error(`Android manifest hardening missing: ${missing.join(", ")}`);
  process.exit(1);
}
const fileProvider = /<provider|FileProvider"|android:name="androidx\.core\.content\.FileProvider"/.test(manifest);
if (fileProvider) {
  console.error("Android manifest must not declare a FileProvider.");
  process.exit(1);
}

// llama-cpp-capacitor's prebuilt arm64 library links against the shared C++
// runtime. Without it, Capacitor loads the plugin at startup and the app
// crashes in LlamaCpp's static initializer before any UI can render.
const jniLibDir = resolve(root, "android/app/src/main/jniLibs/arm64-v8a");
for (const library of ["libc++_shared.so"]) {
  if (!existsSync(resolve(jniLibDir, library))) {
    console.error(`Android native runtime is missing jniLibs/arm64-v8a/${library}.`);
    process.exit(1);
  }
}

console.log("Android hardening verified: config.xml restricted, no FileProvider, manifest flags and native runtime present.");
