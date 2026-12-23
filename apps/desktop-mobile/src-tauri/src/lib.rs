//! PXM AI 1.0 — desktop shell.
//!
//! The webview is a pure renderer. Every privileged action goes through an
//! explicit command below with server-side validation:
//!   * release manifest fetch from a fixed allow-listed HTTPS host,
//!   * streaming model download to app-private storage with SHA-256 + size
//!     verification and delete-on-mismatch,
//!   * on-device inference through Ollama or a bundled llama.cpp server,
//!   * model status, verification and deletion.
//!
//! No filesystem, shell or arbitrary HTTP plugin is exposed to the webview.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

use futures_util::StreamExt;
use reqwest::{
    header,
    redirect::Policy,
    Client, Url,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    fs as tokio_fs,
    io::AsyncWriteExt,
    sync::{Mutex as AsyncMutex, MutexGuard},
};

const MODEL_ID: &str = "saidpxm/pxm-1.0";
const MODEL_FILE: &str = "PXM-1.0.Q4_K_M.gguf";
const MODEL_SOURCE_PREFIXES: &[&str] = &[
    "https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:",
    "https://huggingface.co/saidpxm/pxm-1.0/resolve/",
];
const DEFAULT_RELEASES_BASE_URL: &str = "https://github.com/saidpxm/pxm-ai/releases/latest/download";
const RELEASE_MANIFEST_FILE: &str = "release-manifest.json";

const MAX_MODEL_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES: usize = 256 * 1024;
const MAX_SPAWN_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const MAX_PROMPT_CHARS: usize = 4000;
const MAX_SYSTEM_PROMPT_CHARS: usize = 4000;
const MAX_MESSAGES: usize = 20;
const MIN_TOKENS: u32 = 16;
const MAX_TOKENS: u32 = 1024;
const MAX_OUTPUT_CHARS: usize = 64_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const PROGRESS_EVENT: &str = "model://progress";

const OLLAMA_TAGS_URL: &str = "http://127.0.0.1:11434/api/tags";
const OLLAMA_CHAT_URL: &str = "http://127.0.0.1:11434/api/chat";

/// HTTPS origins allowed to serve release metadata, model weights and their
/// redirects. Mirrors ALLOWED_DOWNLOAD_ORIGINS in @pxm/model-meta.
const ALLOWED_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "registry.ollama.ai",
    "huggingface.co",
    "cdn-lfs.huggingface.co",
    "cdn-lfs-us-1.hf.co",
    "cas-bridge.xethub.hf.co",
];

struct RunningSidecar {
    child: Child,
    port: u16,
}

pub struct AppState {
    /// Serialises download/delete so a half-written file can never be loaded.
    download_lock: AsyncMutex<()>,
    /// Single bundled llama.cpp server process, started on demand.
    sidecar: AsyncMutex<Option<RunningSidecar>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            download_lock: AsyncMutex::new(()),
            sidecar: AsyncMutex::new(None),
        }
    }
}

// ---------------------------------------------------------------------------
// Wire types (camelCase to match the TypeScript runtime contract)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    phase: &'static str,
    received_bytes: u64,
    total_bytes: u64,
    percent: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeStatus {
    platform: &'static str,
    platform_label: &'static str,
    managed_by_native: bool,
    model_present: bool,
    model_size_bytes: Option<u64>,
    model_path: Option<String>,
    inference_engine: &'static str,
    inference_label: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadResult {
    sha256: String,
    size_bytes: u64,
    file_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct VerifyResult {
    status: &'static str,
    expected: Option<String>,
    actual: Option<String>,
    size_bytes: Option<u64>,
    message: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeleteResult {
    deleted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadResult {
    engine: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatResult {
    content: String,
    runtime: &'static str,
}

#[derive(Debug, Deserialize)]
struct ChatMessage {
    role: String,
    content: String,
}

// ---------------------------------------------------------------------------
// Small validation helpers
// ---------------------------------------------------------------------------

fn host_allowed(host: Option<&str>, allowlist: &[&str]) -> bool {
    host.map(|value| allowlist.iter().any(|allowed| allowed.eq_ignore_ascii_case(value)))
        .unwrap_or(false)
}

fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn validate_source_url(raw: &str, allowlist: &[&str], prefixes: Option<&[&str]>) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "DOWNLOAD_FAILED: invalid URL".to_string())?;
    if url.scheme() != "https" {
        return Err("DOWNLOAD_FAILED: HTTPS is required".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("DOWNLOAD_FAILED: credentials are not allowed".to_string());
    }
    if url.port().is_some_and(|port| port != 443) {
        return Err("DOWNLOAD_FAILED: non-default ports are not allowed".to_string());
    }
    if !host_allowed(url.host_str(), allowlist) {
        return Err("DOWNLOAD_FAILED: host is not allowed".to_string());
    }
    if let Some(prefixes) = prefixes {
        if !prefixes.iter().any(|prefix| raw.starts_with(prefix)) {
            return Err("DOWNLOAD_FAILED: source is not the official repository".to_string());
        }
    }
    Ok(url)
}

/// Builds an HTTPS-only client whose redirects may only touch allow-listed hosts.
fn build_client(total_timeout: Option<Duration>) -> Result<Client, String> {
    let policy = Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            return attempt.error("too many redirects");
        }
        let url = attempt.url();
        let https = url.scheme() == "https";
        let default_port = url.port().map_or(true, |port| port == 443);
        if https && default_port && host_allowed(url.host_str(), ALLOWED_HOSTS) {
            attempt.follow()
        } else {
            attempt.error("redirect blocked")
        }
    });

    let mut builder = Client::builder()
        .redirect(policy)
        .connect_timeout(Duration::from_secs(15))
        .user_agent("PXM-AI/1.0 (+https://github.com/saidpxm/pxm-ai)")
        .https_only(true);
    if let Some(timeout) = total_timeout {
        builder = builder.timeout(timeout);
    } else {
        builder = builder.read_timeout(Duration::from_secs(60));
    }
    builder
        .build()
        .map_err(|_| "DOWNLOAD_FAILED: could not create HTTP client".to_string())
}

async fn read_limited_text(response: reqwest::Response, max_bytes: usize) -> Result<String, String> {
    let mut collected: Vec<u8> = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "REQUEST_FAILED: stream interrupted".to_string())?;
        if collected.len().saturating_add(chunk.len()) > max_bytes {
            return Err("REQUEST_FAILED: response too large".to_string());
        }
        collected.extend_from_slice(&chunk);
    }
    String::from_utf8(collected).map_err(|_| "REQUEST_FAILED: invalid encoding".to_string())
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

// ---------------------------------------------------------------------------
// Storage paths
// ---------------------------------------------------------------------------

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "DOWNLOAD_FAILED: app data directory unavailable".to_string())?
        .join("models");
    fs::create_dir_all(&dir).map_err(|_| "DOWNLOAD_FAILED: storage directory unavailable".to_string())?;
    Ok(dir)
}

fn model_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(models_dir(app)?.join(MODEL_FILE))
}

fn temp_model_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(models_dir(app)?.join(format!("{MODEL_FILE}.part")))
}

fn digest_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(models_dir(app)?.join(format!("{MODEL_FILE}.sha256")))
}

async fn write_expected_digest(app: &AppHandle, sha256: &str) -> Result<(), String> {
    if !is_sha256_hex(sha256) {
        return Err("MODEL_LOAD_FAILED: invalid verified checksum".to_string());
    }
    let path = digest_path(app)?;
    let temp = models_dir(app)?.join(format!("{MODEL_FILE}.sha256.tmp"));
    tokio_fs::write(&temp, format!("{sha256}\n"))
        .await
        .map_err(|_| "MODEL_LOAD_FAILED: verified checksum could not be written".to_string())?;
    if tokio_fs::rename(&temp, &path).await.is_err() {
        let _ = tokio_fs::remove_file(&temp).await;
        return Err("MODEL_LOAD_FAILED: verified checksum could not be stored".to_string());
    }
    Ok(())
}

async fn read_expected_digest(app: &AppHandle) -> Result<Option<String>, String> {
    let path = digest_path(app)?;
    match tokio_fs::read_to_string(&path).await {
        Ok(contents) => {
            let digest = contents.trim();
            if is_sha256_hex(digest) {
                Ok(Some(digest.to_string()))
            } else {
                Err("MODEL_LOAD_FAILED: stored checksum is invalid".to_string())
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("MODEL_LOAD_FAILED: stored checksum could not be read".to_string()),
    }
}

fn manifest_url() -> String {
    let base = option_env!("PXM_RELEASES_BASE_URL").unwrap_or(DEFAULT_RELEASES_BASE_URL);
    format!("{}/{}", base.trim_end_matches('/'), RELEASE_MANIFEST_FILE)
}

fn hash_file(path: &Path) -> Result<(String, u64), String> {
    let mut file = fs::File::open(path).map_err(|_| "MODEL_LOAD_FAILED: could not open model".to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; 1024 * 1024];
    let mut total: u64 = 0;
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|_| "MODEL_LOAD_FAILED: could not read model".to_string())?;
        if read == 0 {
            break;
        }
        total = total.saturating_add(read as u64);
        hasher.update(&buffer[..read]);
    }
    Ok((hex::encode(hasher.finalize()), total))
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

#[tauri::command]
async fn fetch_release_manifest() -> Result<String, String> {
    let url = validate_source_url(&manifest_url(), ALLOWED_HOSTS, None)
        .map_err(|_| "MANIFEST_UNAVAILABLE: manifest URL is not allowed".to_string())?;
    let client = build_client(Some(Duration::from_secs(8)))
        .map_err(|_| "MANIFEST_UNAVAILABLE: client unavailable".to_string())?;
    let response = client
        .get(url)
        .header(header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| "MANIFEST_UNAVAILABLE: request failed".to_string())?;
    if !response.status().is_success() {
        return Err("MANIFEST_UNAVAILABLE: release server returned an error".to_string());
    }
    let final_url = response.url().clone();
    if final_url.scheme() != "https" || !host_allowed(final_url.host_str(), ALLOWED_HOSTS) {
        return Err("MANIFEST_UNAVAILABLE: unexpected redirect target".to_string());
    }
    read_limited_text(response, MAX_MANIFEST_BYTES)
        .await
        .map_err(|_| "MANIFEST_UNAVAILABLE: manifest could not be read".to_string())
}

// ---------------------------------------------------------------------------
// Download / verify / delete
// ---------------------------------------------------------------------------

#[tauri::command]
async fn download_model(
    app: AppHandle,
    state: State<'_, AppState>,
    source_url: String,
    sha256: String,
    size_bytes: u64,
) -> Result<DownloadResult, String> {
    if !is_sha256_hex(&sha256) {
        return Err("DOWNLOAD_FAILED: invalid expected checksum".to_string());
    }
    if size_bytes == 0 || size_bytes > MAX_MODEL_BYTES {
        return Err("SIZE_MISMATCH: declared size outside accepted bounds".to_string());
    }
    let url = validate_source_url(&source_url, ALLOWED_HOSTS, Some(MODEL_SOURCE_PREFIXES))?;
    let client = build_client(None)?;

    // Hold the lock for the whole operation so delete/verify cannot race a
    // partially written file.
    let _guard = state.download_lock.lock().await;
    stop_sidecar(&state).await;

    let final_path = model_path(&app)?;
    let temp_path = temp_model_path(&app)?;
    let _ = tokio_fs::remove_file(&temp_path).await;
    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressPayload {
            phase: "download",
            received_bytes: 0,
            total_bytes: size_bytes,
            percent: 0.0,
        },
    );

    let mut hasher = Sha256::new();
    let outcome: Result<(), String> = async {
        let response = client
            .get(url)
            .header(header::ACCEPT, "application/octet-stream")
            .send()
            .await
            .map_err(|_| "DOWNLOAD_FAILED: request failed".to_string())?;
        if !response.status().is_success() {
            return Err("DOWNLOAD_FAILED: model host returned an error".to_string());
        }
        let final_url = response.url();
        if final_url.scheme() != "https" || !host_allowed(final_url.host_str(), ALLOWED_HOSTS) {
            return Err("DOWNLOAD_FAILED: unexpected redirect target".to_string());
        }
        if let Some(length) = response.content_length() {
            if length != size_bytes {
                return Err("SIZE_MISMATCH: content length differs from manifest".to_string());
            }
        }

        let mut file = tokio_fs::File::create(&temp_path)
            .await
            .map_err(|_| "DOWNLOAD_FAILED: temporary file could not be created".to_string())?;
        let mut stream = response.bytes_stream();
        let mut received: u64 = 0;
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|_| "DOWNLOAD_FAILED: download interrupted".to_string())?;
            received = received
                .checked_add(chunk.len() as u64)
                .ok_or_else(|| "SIZE_MISMATCH: size overflow".to_string())?;
            if received > size_bytes {
                return Err("SIZE_MISMATCH: download exceeded manifest size".to_string());
            }
            hasher.update(&chunk);
            file.write_all(&chunk)
                .await
                .map_err(|_| "DOWNLOAD_FAILED: write failed".to_string())?;
            if last_emit.elapsed() >= Duration::from_millis(150) || received == size_bytes {
                let percent = (received as f64 / size_bytes as f64) * 100.0;
                let _ = app.emit(
                    PROGRESS_EVENT,
                    ProgressPayload {
                        phase: "download",
                        received_bytes: received,
                        total_bytes: size_bytes,
                        percent: percent.clamp(0.0, 100.0),
                    },
                );
                last_emit = Instant::now();
            }
        }

        file.flush()
            .await
            .map_err(|_| "DOWNLOAD_FAILED: flush failed".to_string())?;
        file.sync_all()
            .await
            .map_err(|_| "DOWNLOAD_FAILED: sync failed".to_string())?;
        if received != size_bytes {
            return Err("SIZE_MISMATCH: download ended before manifest size".to_string());
        }
        Ok(())
    }
    .await;

    if let Err(error) = outcome {
        let _ = tokio_fs::remove_file(&temp_path).await;
        return Err(error);
    }

    let digest = hex::encode(hasher.finalize());
    if digest != sha256 {
        let _ = tokio_fs::remove_file(&temp_path).await;
        return Err("CHECKSUM_MISMATCH: SHA-256 differs from release manifest".to_string());
    }

    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressPayload {
            phase: "verify",
            received_bytes: size_bytes,
            total_bytes: size_bytes,
            percent: 100.0,
        },
    );

    // Only after the checksum matches is the existing model replaced.
    if final_path.exists() {
        let _ = tokio_fs::remove_file(&final_path).await;
    }
    tokio_fs::rename(&temp_path, &final_path)
        .await
        .map_err(|_| "DOWNLOAD_FAILED: verified file could not be stored".to_string())?;
    if write_expected_digest(&app, &sha256).await.is_err() {
        let _ = tokio_fs::remove_file(&final_path).await;
        let _ = tokio_fs::remove_file(digest_path(&app)?).await;
        return Err("DOWNLOAD_FAILED: verified checksum could not be recorded".to_string());
    }

    Ok(DownloadResult {
        sha256: digest,
        size_bytes,
        file_path: final_path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn verify_model(app: AppHandle, expected_sha256: String) -> Result<VerifyResult, String> {
    if !is_sha256_hex(&expected_sha256) {
        return Err("MODEL_LOAD_FAILED: invalid expected checksum".to_string());
    }
    let path = model_path(&app)?;
    if !path.is_file() {
        return Ok(VerifyResult {
            status: "missing",
            expected: Some(expected_sha256),
            actual: None,
            size_bytes: None,
            message: "No model file is stored on this device yet.",
        });
    }

    let blocking_path = path.clone();
    let (actual, size) = tokio::task::spawn_blocking(move || hash_file(&blocking_path))
        .await
        .map_err(|_| "MODEL_LOAD_FAILED: verification task failed".to_string())?
        .map_err(|_| "MODEL_LOAD_FAILED: model could not be read".to_string())?;

    if actual == expected_sha256 {
        if write_expected_digest(&app, &expected_sha256).await.is_err() {
            return Err("MODEL_LOAD_FAILED: verified checksum could not be recorded".to_string());
        }
        Ok(VerifyResult {
            status: "verified",
            expected: Some(expected_sha256),
            actual: Some(actual),
            size_bytes: Some(size),
            message: "SHA-256 matches the release manifest.",
        })
    } else {
        Ok(VerifyResult {
            status: "mismatch",
            expected: Some(expected_sha256),
            actual: Some(actual),
            size_bytes: Some(size),
            message: "The stored model does not match the release manifest. Delete it and download again.",
        })
    }
}

#[tauri::command]
async fn delete_model(app: AppHandle, state: State<'_, AppState>) -> Result<DeleteResult, String> {
    let _guard = state.download_lock.lock().await;
    stop_sidecar(&state).await;
    let final_path = model_path(&app)?;
    let temp_path = temp_model_path(&app)?;
    let digest = digest_path(&app)?;
    let mut deleted = false;
    for path in [final_path, temp_path, digest] {
        if path.exists() {
            match tokio_fs::remove_file(&path).await {
                Ok(()) => deleted = true,
                Err(_) => return Err("DOWNLOAD_FAILED: stored model could not be deleted".to_string()),
            }
        }
    }
    Ok(DeleteResult { deleted })
}

// ---------------------------------------------------------------------------
// Runtime: Ollama probe + bundled llama.cpp sidecar
// ---------------------------------------------------------------------------

async fn ollama_has_model() -> bool {
    let client = match Client::builder()
        .timeout(Duration::from_millis(1600))
        .connect_timeout(Duration::from_millis(800))
        .no_proxy()
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };
    let response = match client.get(OLLAMA_TAGS_URL).send().await {
        Ok(response) if response.status().is_success() => response,
        _ => return false,
    };
    let text = match read_limited_text(response, MAX_SPAWN_RESPONSE_BYTES).await {
        Ok(text) => text,
        Err(_) => return false,
    };
    let value: serde_json::Value = match serde_json::from_str(&text) {
        Ok(value) => value,
        Err(_) => return false,
    };
    let prefix = format!("{MODEL_ID}:");
    value
        .get("models")
        .and_then(|models| models.as_array())
        .map(|models| {
            models.iter().any(|entry| {
                let name = entry
                    .get("name")
                    .and_then(|name| name.as_str())
                    .or_else(|| entry.get("model").and_then(|name| name.as_str()))
                    .unwrap_or("");
                name == MODEL_ID || name.starts_with(&prefix)
            })
        })
        .unwrap_or(false)
}

fn sidecar_binary_name() -> &'static str {
    if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

fn find_sidecar(app: &AppHandle) -> Option<PathBuf> {
    let name = sidecar_binary_name();
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        dirs.push(resource_dir.join("resources").join("llama"));
        dirs.push(resource_dir.join("resources"));
        dirs.push(resource_dir.join("llama"));
        dirs.push(resource_dir);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.join("resources").join("llama"));
            dirs.push(parent.join("resources"));
            dirs.push(parent.join("llama"));
            dirs.push(parent.to_path_buf());
            dirs.push(parent.join("bin"));
        }
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        dirs.push(data_dir.join("bin"));
    }
    dirs.into_iter()
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

async fn stop_sidecar(state: &AppState) {
    let mut guard: MutexGuard<'_, Option<RunningSidecar>> = state.sidecar.lock().await;
    if let Some(mut running) = guard.take() {
        let _ = running.child.kill();
        let _ = running.child.wait();
    }
}

async fn ensure_sidecar(app: &AppHandle, state: &AppState) -> Result<u16, String> {
    let mut guard = state.sidecar.lock().await;
    if let Some(running) = guard.as_mut() {
        match running.child.try_wait() {
            Ok(None) => return Ok(running.port),
            _ => {
                if let Some(mut dead) = guard.take() {
                    let _ = dead.child.kill();
                    let _ = dead.child.wait();
                }
            }
        }
    }

    let model = model_path(app)?;
    if !model.is_file() {
        return Err("NOT_DOWNLOADED: model file is missing".to_string());
    }
    let expected = read_expected_digest(app)
        .await?
        .ok_or_else(|| "MODEL_LOAD_FAILED: model integrity must be verified before inference".to_string())?;
    let verify_path = model.clone();
    let (actual, actual_size) = tokio::task::spawn_blocking(move || hash_file(&verify_path))
        .await
        .map_err(|_| "MODEL_LOAD_FAILED: verification task failed".to_string())?
        .map_err(|_| "MODEL_LOAD_FAILED: stored model could not be read".to_string())?;
    if actual != expected || actual_size == 0 {
        return Err("MODEL_LOAD_FAILED: stored model failed integrity verification".to_string());
    }
    let binary = find_sidecar(app).ok_or_else(|| "MODEL_LOAD_FAILED: bundled runtime not found".to_string())?;

    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|_| "MODEL_LOAD_FAILED: no loopback port available".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "MODEL_LOAD_FAILED: no loopback port available".to_string())?
        .port();
    drop(listener);

    let threads = std::thread::available_parallelism()
        .map(|count| count.get().clamp(2, 8))
        .unwrap_or(4);

    let mut command = Command::new(&binary);
    command
        .arg("-m")
        .arg(&model)
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg(port.to_string())
        .arg("-c")
        .arg("8192")
        .arg("-t")
        .arg(threads.to_string())
        .arg("-np")
        .arg("1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }

    let child = command
        .spawn()
        .map_err(|_| "MODEL_LOAD_FAILED: bundled runtime could not start".to_string())?;
    *guard = Some(RunningSidecar { child, port });

    let health_client = Client::builder()
        .timeout(Duration::from_millis(800))
        .connect_timeout(Duration::from_millis(400))
        .no_proxy()
        .build()
        .map_err(|_| "MODEL_LOAD_FAILED: health client unavailable".to_string())?;
    let health_url = format!("http://127.0.0.1:{port}/health");

    let mut ready = false;
    for _ in 0..80 {
        if let Some(running) = guard.as_mut() {
            if let Ok(Some(_)) = running.child.try_wait() {
                break;
            }
        }
        if let Ok(response) = health_client.get(&health_url).send().await {
            if response.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }

    if !ready {
        if let Some(mut running) = guard.take() {
            let _ = running.child.kill();
            let _ = running.child.wait();
        }
        return Err("MODEL_LOAD_FAILED: bundled runtime did not become ready".to_string());
    }
    Ok(port)
}

#[tauri::command]
async fn get_runtime_status(app: AppHandle, _state: State<'_, AppState>) -> Result<RuntimeStatus, String> {
    let ollama = ollama_has_model().await;
    let path = model_path(&app).ok();
    let (present, size) = match path.as_ref() {
        Some(candidate) if candidate.is_file() => (
            true,
            fs::metadata(candidate).ok().map(|metadata| metadata.len()),
        ),
        _ => (false, None),
    };
    let sidecar_ready = find_sidecar(&app).is_some();

    let (engine, label) = if ollama {
        ("ollama", format!("Ollama · {MODEL_ID}"))
    } else if present && sidecar_ready {
        ("llama.cpp", "llama.cpp · on-device model ready".to_string())
    } else if present {
        ("none", "Ollama not detected · bundled llama.cpp runtime unavailable".to_string())
    } else {
        ("none", "Ollama not detected on localhost:11434".to_string())
    };

    Ok(RuntimeStatus {
        platform: "desktop",
        platform_label: "Desktop · Tauri",
        managed_by_native: true,
        model_present: present,
        model_size_bytes: size,
        model_path: if present {
            path.map(|candidate| candidate.to_string_lossy().to_string())
        } else {
            None
        },
        inference_engine: engine,
        inference_label: label,
    })
}

// ---------------------------------------------------------------------------
// Inference
// ---------------------------------------------------------------------------

fn validate_chat_request(
    messages: &[ChatMessage],
    system_prompt: &str,
    temperature: f64,
    top_p: f64,
    max_tokens: u32,
) -> Result<(), String> {
    let system_trimmed = system_prompt.trim();
    if system_trimmed.is_empty() || system_trimmed.chars().count() > MAX_SYSTEM_PROMPT_CHARS {
        return Err("INFERENCE_FAILED: invalid system prompt".to_string());
    }
    if !temperature.is_finite() || !(0.0..=1.5).contains(&temperature) {
        return Err("INFERENCE_FAILED: invalid temperature".to_string());
    }
    if !top_p.is_finite() || !(0.1..=1.0).contains(&top_p) {
        return Err("INFERENCE_FAILED: invalid top-p".to_string());
    }
    if !(MIN_TOKENS..=MAX_TOKENS).contains(&max_tokens) {
        return Err("INFERENCE_FAILED: invalid token limit".to_string());
    }
    if messages.is_empty() || messages.len() > MAX_MESSAGES {
        return Err("INFERENCE_FAILED: invalid message count".to_string());
    }
    for message in messages {
        if message.role != "user" && message.role != "assistant" {
            return Err("INFERENCE_FAILED: invalid message role".to_string());
        }
        let content = message.content.trim();
        if content.is_empty() || content.chars().count() > MAX_PROMPT_CHARS {
            return Err("INFERENCE_FAILED: invalid message content".to_string());
        }
    }
    Ok(())
}

async fn ollama_chat(
    messages: &[ChatMessage],
    system_prompt: &str,
    temperature: f64,
    top_p: f64,
    max_tokens: u32,
) -> Result<String, String> {
    let client = Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .connect_timeout(Duration::from_secs(3))
        .no_proxy()
        .build()
        .map_err(|_| "INFERENCE_FAILED: client unavailable".to_string())?;

    let mut wire: Vec<serde_json::Value> = Vec::with_capacity(messages.len() + 1);
    wire.push(serde_json::json!({ "role": "system", "content": system_prompt.trim() }));
    for message in messages {
        wire.push(serde_json::json!({ "role": message.role, "content": message.content.trim() }));
    }

    let body = serde_json::json!({
        "model": MODEL_ID,
        "messages": wire,
        "stream": false,
        "think": false,
        "options": {
            "temperature": temperature,
            "top_p": top_p,
            "num_predict": max_tokens,
            "top_k": 20
        }
    });

    let response = client
        .post(OLLAMA_CHAT_URL)
        .json(&body)
        .send()
        .await
        .map_err(|_| "INFERENCE_FAILED: Ollama did not answer".to_string())?;
    if !response.status().is_success() {
        return Err("INFERENCE_FAILED: Ollama returned an error".to_string());
    }
    let text = read_limited_text(response, MAX_SPAWN_RESPONSE_BYTES)
        .await
        .map_err(|_| "INFERENCE_FAILED: Ollama response could not be read".to_string())?;
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "INFERENCE_FAILED: invalid Ollama response".to_string())?;
    let content = value
        .pointer("/message/content")
        .and_then(|content| content.as_str())
        .unwrap_or("")
        .trim();
    if content.is_empty() {
        return Err("INFERENCE_FAILED: empty Ollama response".to_string());
    }
    Ok(content.to_string())
}

async fn sidecar_chat(
    app: &AppHandle,
    state: &AppState,
    messages: &[ChatMessage],
    system_prompt: &str,
    temperature: f64,
    top_p: f64,
    max_tokens: u32,
) -> Result<String, String> {
    let port = ensure_sidecar(app, state).await?;
    let client = Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .connect_timeout(Duration::from_secs(3))
        .no_proxy()
        .build()
        .map_err(|_| "INFERENCE_FAILED: client unavailable".to_string())?;

    let mut wire: Vec<serde_json::Value> = Vec::with_capacity(messages.len() + 1);
    wire.push(serde_json::json!({ "role": "system", "content": system_prompt.trim() }));
    for message in messages {
        wire.push(serde_json::json!({ "role": message.role, "content": message.content.trim() }));
    }

    let body = serde_json::json!({
        "model": MODEL_FILE,
        "messages": wire,
        "stream": false,
        "temperature": temperature,
        "top_p": top_p,
        "top_k": 20,
        "max_tokens": max_tokens,
        "chat_template_kwargs": { "enable_thinking": false }
    });

    let response = client
        .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
        .json(&body)
        .send()
        .await
        .map_err(|_| "INFERENCE_FAILED: bundled runtime did not answer".to_string())?;
    if !response.status().is_success() {
        return Err("INFERENCE_FAILED: bundled runtime returned an error".to_string());
    }
    let text = read_limited_text(response, MAX_SPAWN_RESPONSE_BYTES)
        .await
        .map_err(|_| "INFERENCE_FAILED: bundled runtime response could not be read".to_string())?;
    let value: serde_json::Value = serde_json::from_str(&text)
        .map_err(|_| "INFERENCE_FAILED: invalid bundled runtime response".to_string())?;
    let content = value
        .pointer("/choices/0/message/content")
        .and_then(|content| content.as_str())
        .unwrap_or("")
        .trim();
    if content.is_empty() {
        return Err("INFERENCE_FAILED: empty bundled runtime response".to_string());
    }
    Ok(content.to_string())
}

#[tauri::command]
async fn load_model(app: AppHandle, state: State<'_, AppState>) -> Result<LoadResult, String> {
    if ollama_has_model().await {
        return Ok(LoadResult { engine: "ollama" });
    }
    let path = model_path(&app)?;
    if !path.is_file() {
        return Err("NOT_DOWNLOADED: model file is missing".to_string());
    }
    ensure_sidecar(&app, &state).await?;
    Ok(LoadResult { engine: "llama.cpp" })
}

#[tauri::command]
async fn stop_model(state: State<'_, AppState>) -> Result<(), String> {
    stop_sidecar(&state).await;
    Ok(())
}

#[tauri::command]
async fn generate_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    messages: Vec<ChatMessage>,
    system_prompt: String,
    temperature: f64,
    top_p: f64,
    max_tokens: u32,
) -> Result<ChatResult, String> {
    validate_chat_request(&messages, &system_prompt, temperature, top_p, max_tokens)?;

    let model_file = model_path(&app).ok().filter(|path| path.is_file());
    let sidecar_ready = find_sidecar(&app).is_some();

    if ollama_has_model().await {
        match ollama_chat(&messages, &system_prompt, temperature, top_p, max_tokens).await {
            Ok(content) => {
                return Ok(ChatResult {
                    content: truncate_chars(&content, MAX_OUTPUT_CHARS),
                    runtime: "ollama",
                });
            }
            Err(error) => {
                if model_file.is_none() || !sidecar_ready {
                    return Err(error);
                }
            }
        }
    }

    match model_file {
        Some(_) if sidecar_ready => {
            let content = sidecar_chat(
                &app,
                &state,
                &messages,
                &system_prompt,
                temperature,
                top_p,
                max_tokens,
            )
            .await?;
            Ok(ChatResult {
                content: truncate_chars(&content, MAX_OUTPUT_CHARS),
                runtime: "llama.cpp",
            })
        }
        Some(_) => Err("MODEL_LOAD_FAILED: bundled runtime unavailable".to_string()),
        None => Err("NOT_DOWNLOADED: model file is missing".to_string()),
    }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_runtime_status,
            fetch_release_manifest,
            download_model,
            verify_model,
            delete_model,
            load_model,
            generate_chat,
            stop_model
        ])
        .build(tauri::generate_context!())
        .expect("error while building PXM AI")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut guard) = state.sidecar.try_lock() {
                        if let Some(mut running) = guard.take() {
                            let _ = running.child.kill();
                            let _ = running.child.wait();
                        }
                    }
                }
            }
        });
}
