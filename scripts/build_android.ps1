param(
    [string]$Architectures = 'arm64-v8a,armeabi-v7a',
    [switch]$ShortPath
)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
# Native dependency headers can exceed MAX_PATH even when object paths are hashed.
# Give the entire checkout a temporary short drive path, released after the build.
if (-not $ShortPath) {
    $env:REFOCUS_PHYSICAL_BUILD_ROOT = $repoRoot
    $existingMappings = (& subst.exe) -join "`n"
    $drive = @('R:', 'S:', 'T:', 'U:', 'V:', 'W:', 'X:', 'Y:', 'Z:') |
        Where-Object { -not (Test-Path "$_\") -and $existingMappings -notmatch [regex]::Escape($_) } |
        Select-Object -First 1
    if (-not $drive) { throw 'No unused drive letter is available for the temporary build path' }
    & subst.exe $drive $repoRoot
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create temporary short build path' }
    try {
        & "$drive\scripts\build_android.ps1" -Architectures $Architectures -ShortPath
    } finally {
        & subst.exe $drive /D
    }
    return
}
$toolchain = Get-Content -LiteralPath (Join-Path $repoRoot '.local/android-toolchain.json') -Raw | ConvertFrom-Json
$env:JAVA_HOME = Join-Path $repoRoot ('.local/java/' + (Split-Path -Leaf $toolchain.java_home))
$env:ANDROID_HOME = Join-Path $repoRoot '.local/android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_USER_HOME = Join-Path $repoRoot '.local/gradle'
$javaTemporary = Join-Path $repoRoot '.local/java-tmp'
New-Item -ItemType Directory -Force -Path $javaTemporary | Out-Null
# Java's Windows selector needs a socket file in a path usable by this process.
# The app's redirected default temp directory can fail before Gradle compiles anything.
$env:JAVA_TOOL_OPTIONS = "-Djava.io.tmpdir=`"$javaTemporary`" -Djdk.net.unixdomain.tmpdir=`"$javaTemporary`""
$env:PATH = "$env:JAVA_HOME/bin;$env:ANDROID_HOME/platform-tools;$env:PATH"
$env:CI = '1'
$env:NODE_ENV = 'production'
$env:REFOCUS_ALLOW_CLEARTEXT = '1'
$env:REFOCUS_ANDROID_BUILD_ROOT = $repoRoot
Push-Location $repoRoot
try {
    pnpm --filter @refocus/mobile exec expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw 'Expo prebuild failed' }
    $licenseDirectory = Join-Path $repoRoot 'apps/mobile/android/app/src/main/assets/font-licenses'
    New-Item -ItemType Directory -Force -Path $licenseDirectory | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $repoRoot 'apps/mobile/assets/fonts') -Filter '*OFL.txt' | Copy-Item -Destination $licenseDirectory
    # Keep generated C++ object paths within Ninja's Windows path limit.
    # This is local build configuration; Expo remains the native source of truth.
    $appGradle = Join-Path $repoRoot 'apps/mobile/android/app/build.gradle'
    $pathMarker = '// ReFocus local Windows CMake paths'
    $appGradleSource = Get-Content -LiteralPath $appGradle -Raw
    if ($appGradleSource.Contains($pathMarker)) {
        Set-Content -LiteralPath $appGradle -Value $appGradleSource.Substring(0, $appGradleSource.IndexOf($pathMarker))
    }
    $cmakeDirectory = (Join-Path $repoRoot '.local/cxx').Replace('\', '/')
    Add-Content -LiteralPath $appGradle -Value @"

$pathMarker
android {
    externalNativeBuild {
        cmake { buildStagingDirectory file('$cmakeDirectory') }
    }
    defaultConfig {
        externalNativeBuild {
            cmake { arguments '-DCMAKE_OBJECT_PATH_MAX=240' }
        }
    }
}
"@
    # Codegen's Windows relative-path helper cannot mix the mapped drive with
    # pnpm's physical dependency paths. Normalize just its Node task paths.
    $rootGradle = Join-Path $repoRoot 'apps/mobile/android/build.gradle'
    $rootGradleSource = Get-Content -LiteralPath $rootGradle -Raw
    $codegenMarker = '// re:Focus local Windows codegen paths'
    if ($rootGradleSource.Contains($codegenMarker)) {
        Set-Content -LiteralPath $rootGradle -Value $rootGradleSource.Substring(0, $rootGradleSource.IndexOf($codegenMarker))
    }
    Add-Content -LiteralPath $rootGradle -Value @'

// re:Focus local Windows codegen paths
def mappedRoot = System.getenv('REFOCUS_ANDROID_BUILD_ROOT')
def physicalRoot = System.getenv('REFOCUS_PHYSICAL_BUILD_ROOT')
if (mappedRoot && physicalRoot) {
    def physicalPath = { File value ->
        def path = value.absolutePath
        def prefix = mappedRoot.endsWith(File.separator) ? mappedRoot : mappedRoot + File.separator
        return path.startsWith(prefix) ? new File(physicalRoot, path.substring(prefix.length())) : value
    }
    gradle.projectsEvaluated {
        allprojects {
            tasks.matching { it.name in ['generateCodegenSchemaFromJavaScript', 'generateCodegenArtifactsFromSchema'] }.configureEach { task ->
                if (task.name == 'generateCodegenSchemaFromJavaScript') {
                    task.codegenDir.set(physicalPath(task.codegenDir.get().asFile))
                    task.jsRootDir.set(physicalPath(task.jsRootDir.get().asFile))
                } else {
                    task.reactNativeDir.set(physicalPath(task.reactNativeDir.get().asFile))
                }
                task.generatedSrcDir.set(physicalPath(task.generatedSrcDir.get().asFile))
                task.nodeWorkingDir.set(physicalPath(new File(task.nodeWorkingDir.get())).absolutePath)
            }
        }
    }
}
'@
    $sdkDirectory = $env:ANDROID_HOME.Replace('\', '/')
    Set-Content -LiteralPath 'apps/mobile/android/local.properties' -Value "sdk.dir=$sdkDirectory"
    Push-Location 'apps/mobile/android'
    try {
        & '.\gradlew.bat' :app:assembleRelease "-PreactNativeArchitectures=$Architectures" '-Pkotlin.incremental=false' --no-daemon --max-workers=2
        if ($LASTEXITCODE -ne 0) { throw 'Android APK build failed' }
    } finally { Pop-Location }
    $destination = Join-Path $repoRoot '.local/artifacts'
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    Copy-Item -LiteralPath 'apps/mobile/android/app/build/outputs/apk/release/app-release.apk' -Destination (Join-Path $destination 'refocus-demo.apk')
    Get-FileHash -LiteralPath (Join-Path $destination 'refocus-demo.apk') -Algorithm SHA256
} finally { Pop-Location }
