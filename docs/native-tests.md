# Optional Blender and native tests

Run these optional checks from the repository root in PowerShell on Windows. The portable Node suite (`npm test`) works without Blender, a C++ compiler or the local video fixtures.

## Check Blender import and export

The Blender 5.2 checks use synthetic inputs and copies of the included Scout sample in temporary folders and work without the studio library. If Blender is installed elsewhere, set `$env:FORMA_BLENDER` to the full path of `blender.exe`.

```powershell
$blender = $env:FORMA_BLENDER
if (-not $blender) { $blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' }
foreach ($script in @('worker/smoke.py', 'tests/blender_object_export.py', 'tests/blender_scene_export.py', 'tests/cleanup_smoke.py')) {
    & $blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 --python $script --
    if ($LASTEXITCODE -ne 0) { throw "Blender check failed for $script" }
}
```

Each script should exit successfully and print the indicated message.

| Script | Message begins with | What it verifies |
| --- | --- | --- |
| [Import](../worker/smoke.py) | `VERIFIED import` | Imports an OBJ and a GLB, saves a scene, refuses a second write and reopens the scene to check transforms. |
| [Object export](../tests/blender_object_export.py) | `VERIFIED object edits` | Checks a textured material, rotation around all three axes, PNG output and camera framing with and without an editor camera. |
| [Scene export](../tests/blender_scene_export.py) | `VERIFIED multi-project placement` | Checks independent placements, duplicate animated imports, object edits and camera framing. |
| [Model cleanup](../tests/cleanup_smoke.py) | `VERIFIED static cleanup` | Checks transforms, texture resizing, mesh reduction, aligned LOD bounds on Scout and rotated assemblies, collision and protected models. |

To exercise the [local import](../tests/import-cleanup.test.mjs) and [generated model](../tests/model-cleanup.test.mjs) routes with Scout in temporary storage, set `$env:FORMA_TEST_BLENDER = '1'` and run `node --test tests/import-cleanup.test.mjs tests/model-cleanup.test.mjs`. The tests check original bytes, review tokens, manual cleanup, workspace changes and download reuse without contacting a provider.

On a machine with the private studio pack, run the scene script separately with `--studio` after the final `--` to include two independently posed and dressed Brandon characters. Allow several gigabytes of free temporary space.

## Check Video to animation

This optional browser test requires the three local tracking models and three specific MP4 fixtures. A clean checkout excludes all six. Skip this check if you do not have the fixtures. The Blender tests above run independently.

1. Install the [editor dependencies](../README.md#run-from-source) and Microsoft Edge. To use Chrome instead, set `$env:FORMA_TEST_BROWSER = 'chrome'`.
2. Set `$env:FORMA_TEST_TRACKING_DIR` to an absolute local folder containing the [three verified tracking models](../THIRD_PARTY_NOTICES.md#optional-local-tracking-models). The test selects this directory in Settings and verifies the saved choice after reload. Leave the variable unset to test a source build with verified models bundled from `src/`.
3. Set `$env:FORMA_TEST_VIDEO_DIR` to the absolute local folder containing the three original clips below. The default is `examples/`. Leave the included [Scout GLB](../examples/Scout.glb) in the checkout as the scene prop.

| Local clip | What to check |
| --- | --- |
| `Arm-raise.mp4` | The left hand rises above its starting position. |
| `Expressions-and-fingers.mp4` | An independent take shows finger curl, blinking, smiling and jaw movement. |
| `Speech-and-expressions.mp4` | The face close-up follows the trimmed speech, including lip and tongue motion. The source audio is unavailable after reload. |

Build the editor and run the [headless browser check](../tools/check_video_motion.mjs). Changing the external model folder requires no rebuild.

```powershell
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Editor build failed' }
node tools/check_video_motion.mjs
```

The test starts a temporary workspace, rejects external page requests and checks the exported animation tracks, timeline, audio synchronization and restoration after removing a take. Look for `Verified offline takes` and exit code zero.

## Check contact geometry

Open **x64 Developer PowerShell for Visual Studio** with the MSVC C++ tools and Windows SDK installed. From the repository root, build the Windows helpers in the ignored `.temp/native/` folder.

```powershell
New-Item -ItemType Directory -Force -Path .temp/native | Out-Null
foreach ($src in @('mesh_contact', 'strand_contact', 'ear_segments')) {
    $dll = if ($src -eq 'ear_segments') { 'ear_segments_v2' } else { $src + '_refit' }
    & cl.exe /nologo /O2 /EHsc /std:c++17 /LD "/Fo.temp\native\$src.obj" "/Fe.temp\native\$dll.dll" "tools\$src.cpp"
    if ($LASTEXITCODE -ne 0) { throw "Build failed for $src" }
}
```

Run both suites using Blender's bundled Python and NumPy. These tests run separately from `npm test`.

```powershell
$blender = $env:FORMA_BLENDER
if (-not $blender) { $blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' }
$py = Join-Path (Split-Path -Parent $blender) '5.2\python\bin\python.exe'
foreach ($test in @('tests/test_contact.py', 'tests/test_ear_comb.py')) {
    & $py -B $test -v
    if ($LASTEXITCODE -ne 0) { throw "$test failed" }
}
```

Both suites should end in `OK`. The contact suite exercises the mesh and strand DLLs. The ear comb suite uses NumPy. The third DLL is for optional earring motion scans. Existing studio installations can still load previously built helpers from local backups if the corresponding DLL is absent from `.temp/native/`.

## Studio-only work

The `--brandon` smoke option, catalog generation, portrait tools, and full motion scans require additional local templates, calibration files, or source archives. Skip those steps in a clean checkout. The catalog exporter accepts `--studio` for a local template path. It also needs the matching hair catalog and strand data.
