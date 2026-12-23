# Android JNI libraries

`arm64-v8a/libc++_shared.so` is the Android NDK C++ shared runtime required by
`llama-cpp-capacitor`'s prebuilt `libllama-cpp-arm64.so` (`DT_NEEDED: libc++_shared.so`).

- Source: Android NDK r29-beta1 (`android-ndk-r29-beta1-linux.zip`),
  `toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so`
- Stripped with `llvm-strip --strip-unneeded` (9,248,800 -> 1,304,848 bytes)
- License: Apache-2.0 with LLVM Exceptions (LLVM/libc++)

It is packaged uncompressed and 16 KB page-aligned by the Android Gradle Plugin
together with `libllama-cpp-arm64.so` so Capacitor's startup plugin load can
resolve the dependency directly from the APK.
