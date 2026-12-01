package com.paperlog.app

import android.app.Activity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class SecureStoragePlugin(activity: Activity) : Plugin(activity) {
    private val storage = SecureStorage(activity)

    @Command
    fun secure_get(invoke: Invoke) {
        val key = invoke.getString("key")
        if (key.isNullOrEmpty()) {
            invoke.reject("secure storage key must not be empty")
            return
        }
        try {
            val result = JSObject()
            result.put("value", storage.get(key))
            invoke.resolve(result)
        } catch (error: Exception) {
            invoke.reject(error.message ?: "Android Keystore read failed")
        }
    }

    @Command
    fun secure_set(invoke: Invoke) {
        val key = invoke.getString("key")
        val value = invoke.getString("value")
        if (key.isNullOrEmpty() || value == null) {
            invoke.reject("secure storage key and value are required")
            return
        }
        try {
            storage.set(key, value)
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(error.message ?: "Android Keystore write failed")
        }
    }

    @Command
    fun secure_delete(invoke: Invoke) {
        val key = invoke.getString("key")
        if (key.isNullOrEmpty()) {
            invoke.reject("secure storage key must not be empty")
            return
        }
        try {
            storage.delete(key)
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(error.message ?: "Android Keystore delete failed")
        }
    }
}