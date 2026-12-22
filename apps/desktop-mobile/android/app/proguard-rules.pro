# PXM AI 1.0 release shrinker rules.
# Keep the Capacitor bridge, our native plugin and llama.cpp JNI bindings intact.

-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keep class ai.pxm.mobile.** { *; }
-keep class ai.annadata.plugin.capacitor.** { *; }
-keep class com.getcapacitor.** { *; }
-keep class com.getcapacitor.annotation.** { *; }

-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.CapacitorPlugin <fields>;
}

-keepclasseswithmembernames class * {
    native <methods>;
}

# WebView JavaScript interface safety: nothing in this app exposes a broad
# @JavascriptInterface bridge; Capacitor's own annotated plugin methods stay.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
