package com.paperlog.app.kotlin

import com.android.build.gradle.AppExtension
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.api.tasks.Exec
import java.io.File

open class RustExtension {
    var rootDirRel: String = "../../.."
}

class RustPlugin : Plugin<Project> {
    override fun apply(project: Project) {
        val extension = project.extensions.create("rust", RustExtension::class.java)
        project.afterEvaluate {
            val android = project.extensions.getByName("android") as AppExtension
            val targets = android.defaultConfig.ndk.abiFilters.map { abi ->
                when (abi) {
                    "arm64-v8a" -> "aarch64-linux-android"
                    "armeabi-v7a" -> "armv7-linux-androideabi"
                    "x86_64" -> "x86_64-linux-android"
                    "x86" -> "i686-linux-android"
                    else -> error("Unsupported Android ABI: $abi")
                }
            }

            android.applicationVariants.all {
                val variantName = name.replaceFirstChar { it.uppercase() }
                val release = !buildType.isDebuggable
                val outputDir = File(project.buildDir, "rust/jniLibs/$name")
                android.sourceSets.getByName(buildType.name).jniLibs.srcDir(outputDir)

                val buildRust = project.tasks.register("rustBuild$variantName", Exec::class.java) {
                    workingDir = File(project.projectDir, extension.rootDirRel).canonicalFile
                    val arguments = mutableListOf("ndk", "--platform", "24", "-o", outputDir.absolutePath)
                    targets.forEach { arguments.addAll(listOf("-t", it)) }
                    arguments.add("build")
                    if (release) arguments.add("--release")
                    if (System.getProperty("os.name").startsWith("Windows")) {
                        commandLine("cmd", "/C", "cargo", *arguments.toTypedArray())
                    } else {
                        commandLine("cargo", *arguments.toTypedArray())
                    }
                }
                project.tasks.named("pre${variantName}Build").configure { dependsOn(buildRust) }
            }
        }
    }
}