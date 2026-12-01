# Paperlog 桌面与 Android 壳

当前实现遵循 C-TAURI@1 契约：Tauri 2 只加载 `apps/web` 的共享前端，不承载日记业务或 SQLite 仓库。应用标识为 `com.paperlog.app`，开发地址为 `http://localhost:4173`，生产前端目录为 `../web/dist`（相对于 `apps/desktop`）。

## 安全设备密钥

共享平台层通过 `secure_get`、`secure_set`、`secure_delete` 访问设备密钥：

- Windows、macOS、Linux 使用系统 keyring；Linux 需要可用的 Secret Service（如 GNOME Keyring 或 KWallet）。
- Android 使用 `AndroidKeyStore` 中的 AES-256-GCM 密钥，密文保存在应用私有 SharedPreferences，AAD 绑定条目的 key。
- `secure_set` 覆盖同名条目，`secure_delete` 对不存在条目仍成功。系统安全存储不可用或数据认证失败时命令返回错误；不会退化为明文存储。

## 桌面开发

要求 Node.js 20+、Rust 1.77.2+（stable）及 Tauri 2 的平台依赖。Windows 需要 MSVC Build Tools 和 WebView2，macOS 需要 Xcode Command Line Tools，Linux 需要 WebKitGTK、AppIndicator 及 Secret Service 开发包。

在仓库根安装 npm 依赖后：

```sh
npm --prefix apps/desktop run dev
npm --prefix apps/desktop run build
```

开发服务器仅绑定 `127.0.0.1:4173`。`src-tauri/icons/icon.svg` 是桌面图标源文件；需要平台原生 PNG/ICO/ICNS 时可用 `npx @tauri-apps/cli icon apps/desktop/src-tauri/icons/icon.svg -o apps/desktop/src-tauri/icons` 生成，但不要改变应用标识。

## Android 工程与工具链

工程位于 `src-tauri/gen/android`，参数固定为 `minSdkVersion 24`、`targetSdkVersion 35`、`compileSdkVersion 35`。仅声明 `INTERNET` 权限；`usesCleartextTraffic=true` 只出现在 debug Manifest，release 不开启明文流量。

精确环境要求：JDK 17、Android SDK Platform 35、Android SDK Build-Tools、NDK 与 CMake、Gradle 8.9、Rust Android targets、cargo-ndk，以及 `@tauri-apps/cli` 2.x。设置 `ANDROID_HOME`，并确保 `JAVA_HOME` 指向 JDK 17。

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cargo install cargo-ndk --locked
gradle -p apps/desktop/src-tauri/gen/android wrapper --gradle-version 8.9
npm --prefix apps/desktop run android:dev
npm --prefix apps/desktop run android:build
```

首次运行 Tauri Android 命令会准备其原生 AAR；Gradle 的 `rust` 插件通过 cargo-ndk 构建三种 ABI，debug/release 分别使用对应 Rust profile。若没有 Android SDK/NDK、模拟器或连接设备，只能保留工程并报告缺失项，不应声称生成了 APK。
