use tauri::{plugin::{Builder as PluginBuilder, TauriPlugin}, Runtime};
#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

const SERVICE_NAME: &str = "com.paperlog.app";

#[cfg(target_os = "android")]
struct AndroidSecureStorage<R: Runtime>(PluginHandle<R>);

fn validate_key(key: &str) -> Result<(), String> {
    if key.is_empty() {
        Err("secure storage key must not be empty".to_owned())
    } else {
        Ok(())
    }
}

#[cfg(not(target_os = "android"))]
fn entry(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE_NAME, key).map_err(|error| error.to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn secure_get(key: String) -> Result<Option<String>, String> {
    validate_key(&key)?;
    match entry(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn secure_set(key: String, value: String) -> Result<(), String> {
    validate_key(&key)?;
    entry(&key)?.set_password(&value).map_err(|error| error.to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn secure_delete(key: String) -> Result<(), String> {
    validate_key(&key)?;
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "android")]
#[derive(serde::Deserialize)]
struct SecureValue {
    value: Option<String>,
}

#[cfg(target_os = "android")]
fn android_plugin<R: Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<tauri::State<'_, AndroidSecureStorage<R>>, String> {
    app.try_state::<AndroidSecureStorage<R>>()
        .ok_or_else(|| "Android secure storage is unavailable".to_owned())
}

#[cfg(target_os = "android")]
#[tauri::command]
fn secure_get<R: Runtime>(app: tauri::AppHandle<R>, key: String) -> Result<Option<String>, String> {
    validate_key(&key)?;
    let plugin = android_plugin(&app)?;
    let response: SecureValue = plugin
        .0
        .run_mobile_plugin("secure_get", serde_json::json!({ "key": key }))
        .map_err(|error| error.to_string())?;
    Ok(response.value)
}

#[cfg(target_os = "android")]
#[tauri::command]
fn secure_set<R: Runtime>(
    app: tauri::AppHandle<R>,
    key: String,
    value: String,
) -> Result<(), String> {
    validate_key(&key)?;
    let plugin = android_plugin(&app)?;
    plugin
        .0
        .run_mobile_plugin::<serde_json::Value>(
            "secure_set",
            serde_json::json!({ "key": key, "value": value }),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
fn secure_delete<R: Runtime>(app: tauri::AppHandle<R>, key: String) -> Result<(), String> {
    validate_key(&key)?;
    let plugin = android_plugin(&app)?;
    plugin
        .0
        .run_mobile_plugin::<serde_json::Value>(
            "secure_delete",
            serde_json::json!({ "key": key }),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn secure_storage_plugin<R: Runtime>() -> TauriPlugin<R> {
    PluginBuilder::new("paperlog-secure-storage")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin("com.paperlog.app", "SecureStoragePlugin")?;
                app.manage(AndroidSecureStorage(handle));
            }
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(secure_storage_plugin())
        .invoke_handler(tauri::generate_handler![secure_get, secure_set, secure_delete])
        .run(tauri::generate_context!())
        .expect("error while running Paperlog");
}