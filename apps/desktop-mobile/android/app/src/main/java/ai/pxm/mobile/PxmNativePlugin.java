package ai.pxm.mobile;

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * PXM AI 1.0 native model manager for Android.
 *
 * Downloads the PXM 1.0 GGUF into the app's private files directory while
 * hashing on the fly, enforces the manifest size and SHA-256 before the file
 * is kept or exposed to llama.cpp, and only ever contacts allow-listed HTTPS
 * hosts. No heavy work runs on the UI thread.
 */
@CapacitorPlugin(name = "PxmNative")
public class PxmNativePlugin extends Plugin {
    private static final String TAG = "PxmNative";
    private static final String MODEL_FILE = "PXM-1.0.Q4_K_M.gguf";
    private static final String MODEL_DIGEST_FILE = MODEL_FILE + ".sha256";
    private static final String MODEL_DIR = "models";
    private static final String[] MODEL_SOURCE_PREFIXES = {
        "https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:",
        "https://huggingface.co/saidpxm/pxm-1.0/resolve/"
    };
    private static final long MAX_MODEL_BYTES = 2L * 1024 * 1024 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 60000;
    private static final int MAX_REDIRECTS = 6;
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(
        Arrays.asList(
            "github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
            "registry.ollama.ai",
            "huggingface.co",
            "cdn-lfs.huggingface.co",
            "cdn-lfs-us-1.hf.co",
            "cas-bridge.xethub.hf.co"
        )
    );

    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final Object fileLock = new Object();
    private volatile HttpURLConnection activeConnection = null;
    private String verifiedDigestCache = null;
    private long verifiedSizeCache = -1L;
    private long verifiedModifiedCache = -1L;

    private static final class CancelledException extends Exception {}

    private static final class SizeMismatchException extends Exception {}

    private File modelDir() {
        File dir = new File(getContext().getFilesDir(), MODEL_DIR);
        if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) {
            throw new IllegalStateException("model directory unavailable");
        }
        return dir;
    }

    private File modelFile() {
        return new File(modelDir(), MODEL_FILE);
    }

    private File partFile() {
        return new File(modelDir(), MODEL_FILE + ".part");
    }

    private File digestFile() {
        return new File(modelDir(), MODEL_DIGEST_FILE);
    }

    private File digestTempFile() {
        return new File(modelDir(), MODEL_DIGEST_FILE + ".tmp");
    }

    private String readStoredDigestLocked() throws IOException {
        File file = digestFile();
        if (!file.isFile()) {
            return null;
        }
        String value = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8).trim();
        if (!isSha256Hex(value)) {
            throw new IOException("stored checksum is invalid");
        }
        return value;
    }

    private void writeStoredDigestLocked(String sha256) throws IOException {
        if (!isSha256Hex(sha256)) {
            throw new IOException("invalid checksum");
        }
        File temp = digestTempFile();
        File target = digestFile();
        try (FileOutputStream out = new FileOutputStream(temp, false)) {
            out.write((sha256 + "\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.getFD().sync();
        }
        if (target.exists() && !target.delete()) {
            throw new IOException("previous checksum could not be replaced");
        }
        if (!temp.renameTo(target)) {
            //noinspection ResultOfMethodCallIgnored
            temp.delete();
            throw new IOException("checksum file could not be stored");
        }
    }

    /** Returns the matching digest, or null when the file does not match the recorded checksum. */
    private String verifyStoredLocked(File file, String expected)
        throws IOException, NoSuchAlgorithmException {
        long size = file.length();
        long modified = file.lastModified();
        if (expected.equals(verifiedDigestCache)
            && size == verifiedSizeCache
            && modified == verifiedModifiedCache) {
            return expected;
        }
        String actual = sha256OfFile(file);
        if (constantTimeEquals(actual, expected)) {
            verifiedDigestCache = expected;
            verifiedSizeCache = size;
            verifiedModifiedCache = modified;
            return expected;
        }
        verifiedDigestCache = null;
        verifiedSizeCache = -1L;
        verifiedModifiedCache = -1L;
        return null;
    }

    @PluginMethod
    public void getModelStatus(PluginCall call) {
        Thread worker = new Thread(
            () -> {
                try {
                    JSObject result = new JSObject();
                    synchronized (fileLock) {
                        File file = modelFile();
                        long size = file.length();
                        boolean present = file.isFile() && size > 0;
                        boolean verified = false;
                        if (present) {
                            try {
                                String expected = readStoredDigestLocked();
                                if (expected != null) {
                                    verified = verifyStoredLocked(file, expected) != null;
                                }
                            } catch (Exception error) {
                                Log.w(
                                    TAG,
                                    "stored model verification failed: " + error.getClass().getSimpleName()
                                );
                            }
                        }
                        result.put("present", present);
                        result.put("verified", verified);
                        result.put("sizeBytes", present ? size : 0L);
                        result.put("filePath", present ? file.getAbsolutePath() : "");
                    }
                    call.resolve(result);
                } catch (Exception error) {
                    Log.w(TAG, "status unavailable: " + error.getClass().getSimpleName());
                    call.reject("MODEL_LOAD_FAILED: model status unavailable");
                }
            },
            "pxm-model-status"
        );
        worker.setDaemon(true);
        worker.start();
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedSha = call.getString("sha256", "");
        Long sizeBox = call.getLong("sizeBytes");
        long expectedSize = sizeBox == null ? 0L : sizeBox;

        if (rawUrl == null || !isOfficialModelSource(rawUrl) || !isAllowedUrl(rawUrl)) {
            call.reject("DOWNLOAD_FAILED: source URL is not allowed");
            return;
        }
        if (expectedSha == null || !isSha256Hex(expectedSha)) {
            call.reject("DOWNLOAD_FAILED: invalid expected checksum");
            return;
        }
        if (expectedSize <= 0 || expectedSize > MAX_MODEL_BYTES) {
            call.reject("SIZE_MISMATCH: declared size outside accepted bounds");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.reject("DOWNLOAD_FAILED: download already in progress");
            return;
        }
        cancelled.set(false);

        Thread worker = new Thread(
            () -> runDownload(call, rawUrl, expectedSha, expectedSize),
            "pxm-model-download"
        );
        worker.setDaemon(true);
        worker.start();
    }

    private void runDownload(PluginCall call, String sourceUrl, String expectedSha, long expectedSize) {
        File part = partFile();
        File target = modelFile();
        long received = 0L;
        String digest = "";
        try {
            synchronized (fileLock) {
                if (cancelled.get()) {
                    throw new CancelledException();
                }
                if (part.exists() && !part.delete()) {
                    throw new IOException("stale temporary file");
                }

                HttpURLConnection connection = openFollowing(sourceUrl);
                activeConnection = connection;
                try {
                    long contentLength = connection.getContentLengthLong();
                    if (contentLength != -1L && contentLength != expectedSize) {
                        throw new SizeMismatchException();
                    }

                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    byte[] buffer = new byte[256 * 1024];
                    long lastEmit = 0L;

                    try (
                        InputStream in = new BufferedInputStream(connection.getInputStream(), 256 * 1024);
                        FileOutputStream out = new FileOutputStream(part, false)
                    ) {
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            if (cancelled.get()) {
                                throw new CancelledException();
                            }
                            received += read;
                            if (received > expectedSize) {
                                throw new SizeMismatchException();
                            }
                            md.update(buffer, 0, read);
                            out.write(buffer, 0, read);
                            long now = System.currentTimeMillis();
                            if (now - lastEmit >= 150L || received == expectedSize) {
                                lastEmit = now;
                                emitProgress(received, expectedSize);
                            }
                        }
                        out.flush();
                        try {
                            out.getFD().sync();
                        } catch (IOException ignored) {
                            // Best-effort durability; verification still gates the file.
                        }
                    }
                    digest = toHex(md.digest());
                } finally {
                    activeConnection = null;
                    connection.disconnect();
                }

                if (cancelled.get()) {
                    throw new CancelledException();
                }
                if (received != expectedSize) {
                    throw new SizeMismatchException();
                }
                if (!constantTimeEquals(digest, expectedSha)) {
                    if (part.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        part.delete();
                    }
                    call.reject("CHECKSUM_MISMATCH: SHA-256 differs from release manifest");
                    return;
                }

                emitProgress(expectedSize, expectedSize);

                // Replace the previous model only after the new file is verified.
                if (target.exists() && !target.delete()) {
                    throw new IOException("previous model could not be replaced");
                }
                if (!part.renameTo(target)) {
                    throw new IOException("verified file could not be moved into place");
                }
                try {
                    writeStoredDigestLocked(digest);
                } catch (IOException error) {
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                    throw error;
                }
                verifiedDigestCache = digest;
                verifiedSizeCache = received;
                verifiedModifiedCache = target.lastModified();

                JSObject result = new JSObject();
                result.put("sha256", digest);
                result.put("sizeBytes", received);
                result.put("filePath", target.getAbsolutePath());
                call.resolve(result);
            }
        } catch (CancelledException error) {
            cleanup(part);
            call.reject("DOWNLOAD_CANCELLED: download cancelled");
        } catch (SizeMismatchException error) {
            cleanup(part);
            call.reject("SIZE_MISMATCH: download size differs from manifest");
        } catch (SecurityException error) {
            cleanup(part);
            call.reject("DOWNLOAD_FAILED: source URL is not allowed");
        } catch (Exception error) {
            cleanup(part);
            Log.w(TAG, "download failed: " + error.getClass().getSimpleName());
            if (cancelled.get()) {
                call.reject("DOWNLOAD_CANCELLED: download cancelled");
            } else {
                call.reject("DOWNLOAD_FAILED: model download did not finish");
            }
        } finally {
            activeConnection = null;
            downloading.set(false);
        }
    }

    @PluginMethod
    public void verifyModel(PluginCall call) {
        String expectedSha = call.getString("sha256", "");
        if (expectedSha == null || !isSha256Hex(expectedSha)) {
            call.reject("MODEL_LOAD_FAILED: invalid expected checksum");
            return;
        }

        Thread worker = new Thread(
            () -> {
                try {
                    File file = modelFile();
                    JSObject result = new JSObject();
                    synchronized (fileLock) {
                        if (!file.isFile() || file.length() == 0) {
                            verifiedDigestCache = null;
                            verifiedSizeCache = -1L;
                            verifiedModifiedCache = -1L;
                            result.put("status", "missing");
                            result.put("actual", "");
                            result.put("sizeBytes", 0L);
                            call.resolve(result);
                            return;
                        }
                        String actual = sha256OfFile(file);
                        boolean matches = constantTimeEquals(actual, expectedSha);
                        if (matches) {
                            writeStoredDigestLocked(expectedSha);
                            verifiedDigestCache = expectedSha;
                            verifiedSizeCache = file.length();
                            verifiedModifiedCache = file.lastModified();
                        } else {
                            verifiedDigestCache = null;
                            verifiedSizeCache = -1L;
                            verifiedModifiedCache = -1L;
                        }
                        result.put("status", matches ? "verified" : "mismatch");
                        result.put("actual", actual);
                        result.put("sizeBytes", file.length());
                    }
                    call.resolve(result);
                } catch (Exception error) {
                    Log.w(TAG, "verification failed: " + error.getClass().getSimpleName());
                    call.reject("MODEL_LOAD_FAILED: stored model could not be verified");
                }
            },
            "pxm-model-verify"
        );
        worker.setDaemon(true);
        worker.start();
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        cancelActiveDownload();
        Thread worker = new Thread(
            () -> {
                try {
                    boolean deleted = false;
                    synchronized (fileLock) {
                        File target = modelFile();
                        File part = partFile();
                        for (File file : new File[] { target, part, digestFile(), digestTempFile() }) {
                            if (file.exists()) {
                                if (!file.delete()) {
                                    throw new IOException("stored model file could not be deleted");
                                }
                                deleted = true;
                            }
                        }
                        verifiedDigestCache = null;
                        verifiedSizeCache = -1L;
                        verifiedModifiedCache = -1L;
                    }
                    JSObject result = new JSObject();
                    result.put("deleted", deleted);
                    call.resolve(result);
                } catch (Exception error) {
                    Log.w(TAG, "delete failed: " + error.getClass().getSimpleName());
                    call.reject("DOWNLOAD_FAILED: stored model could not be deleted");
                }
            },
            "pxm-model-delete"
        );
        worker.setDaemon(true);
        worker.start();
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelActiveDownload();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        cancelActiveDownload();
        super.handleOnDestroy();
    }

    private void cancelActiveDownload() {
        cancelled.set(true);
        HttpURLConnection connection = activeConnection;
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
                // Nothing else to release.
            }
        }
    }

    private void cleanup(File part) {
        try {
            if (part.exists()) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
            }
        } catch (Exception ignored) {
            // Best-effort cleanup of the unverified temporary file.
        }
    }

    private void emitProgress(long received, long total) {
        try {
            JSObject payload = new JSObject();
            payload.put("receivedBytes", received);
            payload.put("totalBytes", total);
            payload.put("percent", total > 0 ? Math.min(100.0, (received * 100.0) / total) : 0.0);
            getBridge().execute(() -> notifyListeners("downloadProgress", payload));
        } catch (Exception ignored) {
            // Progress is advisory; download state is resolved by the call itself.
        }
    }

    private HttpURLConnection openFollowing(String raw) throws IOException {
        String current = raw;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (!isAllowedUrl(current)) {
                throw new SecurityException("blocked source");
            }
            HttpURLConnection connection = (HttpURLConnection) new URL(current).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", "application/octet-stream");
            connection.setRequestProperty("User-Agent", "PXM-AI/1.0 (Android)");
            connection.setUseCaches(false);

            int status = connection.getResponseCode();
            boolean redirect =
                status == HttpURLConnection.HTTP_MOVED_PERM ||
                status == HttpURLConnection.HTTP_MOVED_TEMP ||
                status == HttpURLConnection.HTTP_SEE_OTHER ||
                status == 307 ||
                status == 308;
            if (redirect) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null || hop == MAX_REDIRECTS) {
                    throw new IOException("redirect limit reached");
                }
                URL next = new URL(new URL(current), location);
                current = next.toString();
                continue;
            }
            if (status != HttpURLConnection.HTTP_OK) {
                connection.disconnect();
                throw new IOException("unexpected HTTP status");
            }
            return connection;
        }
        throw new IOException("redirect limit reached");
    }

    private static boolean isAllowedUrl(String raw) {
        if (raw == null || raw.length() > 2048) {
            return false;
        }
        try {
            URL url = new URL(raw);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                return false;
            }
            if (url.getUserInfo() != null) {
                return false;
            }
            int port = url.getPort();
            if (port != -1 && port != 443) {
                return false;
            }
            String host = url.getHost();
            return host != null && ALLOWED_HOSTS.contains(host.toLowerCase(Locale.ROOT));
        } catch (Exception error) {
            return false;
        }
    }

    private static boolean isOfficialModelSource(String raw) {
        if (raw == null) {
            return false;
        }
        for (String prefix : MODEL_SOURCE_PREFIXES) {
            if (raw.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isSha256Hex(String value) {
        if (value == null || value.length() != 64) {
            return false;
        }
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            boolean digit = c >= '0' && c <= '9';
            boolean lowerHex = c >= 'a' && c <= 'f';
            if (!digit && !lowerHex) {
                return false;
            }
        }
        return true;
    }

    private static String sha256OfFile(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[1024 * 1024];
        try (InputStream in = new FileInputStream(file)) {
            int read;
            while ((read = in.read(buffer)) != -1) {
                md.update(buffer, 0, read);
            }
        }
        return toHex(md.digest());
    }

    private static String toHex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            builder.append(String.format(Locale.ROOT, "%02x", value));
        }
        return builder.toString();
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) {
            return false;
        }
        return MessageDigest.isEqual(
            a.getBytes(StandardCharsets.UTF_8),
            b.getBytes(StandardCharsets.UTF_8)
        );
    }
}
