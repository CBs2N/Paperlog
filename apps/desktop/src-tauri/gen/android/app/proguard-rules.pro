-keep class app.tauri.** { *; }
-keep class com.paperlog.app.SecureStoragePlugin { *; }
-keepclassmembers class com.paperlog.app.SecureStoragePlugin {
    public void *(app.tauri.plugin.Invoke);
}