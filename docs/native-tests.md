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

To check cancellation while sampling, queue order, preview bytes and paused-frame alignment with the viewport, run the following tests with Blender available. They use temporary projects, the Scout model and generated walk rigs. Use a temporary folder whose path contains no `#` or braces, which Blender interprets as placeholders.

```powershell
$env:FORMA_TEST_BLENDER = '1'
node --test --test-concurrency=1 tests/build-queue.test.mjs tests/import-cleanup.test.mjs tests/scene-frame.test.mjs
```

## Check saving and recovery

Run `node tools/check_save_recovery.mjs` with Microsoft Edge installed. The check uses simulated projects in memory and tests transform undo, recovery with missing assets, multi-project conflicts, rejected saves and retry. It also checks the save indicator and screen reader live region at phone and tablet widths.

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

Use `node tools/check_video_motion.mjs --partial` with the same clips and all three models available in `src` or `FORMA_TEST_TRACKING_DIR`. It copies the pose model into a temporary folder, omits the hand model and creates an invalid face file. It verifies body-only capture, restores each remaining model in that folder and checks the full sequence. The source files stay unchanged.

## Check editing and saved camera views

With the editor built and Microsoft Edge installed, run `node tools/check_editing.mjs`. The browser tests use temporary projects. To repeat a single check, append `startup`, `picker`, `materials`, `environment`, `portrait`, `recovery`, `size`, `scene`, `inspection` or `portable`. The startup check opens the picker, orbits a model and tests ZIP cancellation and download. The scene check covers one mesh request for four copies, filename search, a group move, undo and a ZIP during a delayed save. Set `FORMA_TEST_OUTPUT` to an existing empty folder to keep the exported expression sheet.

The `picker` check simulates a newer save during project selection. The `materials` check compares worker output with the reference sampler after scale and lighting changes. The `environment` check changes foliage color and undoes the edit.

Run `node tools/check_editing.mjs update update-pending update-tabs update-settings update-picker` for the restart checks. They intercept all update requests and simulate setup. The tests cover a failed or pending save during download, a second tab with unsaved edits, closing Settings, unapplied settings changes, a refused install and a clean restart from the picker. A blocked restart must wait for a new click and reuse the download.

The `portrait` check changes hair and skin colors, switches poses and eye color, then compares the pixels in unchanged tiles after an expression is added and removed. The `inspection` check uses Scout and simulated companion responses to delay LOD 1 and then make it unavailable. It verifies that the other meshes remain interactive. The `portable` check cancels a download, restarts it and compares every byte with the in-memory format.

Run `node tools/check_editing.mjs height` separately for a full Portrait export. It adjusts height, build and shoulders, previews a smile and checks all three 4096 × 4096 textures in the saved GLB. Allow extra time for texture generation.

To time startup, run `node tools/check_startup.mjs` on the installed build or pass the paths to two production build folders for a comparison. The script alternates builds, discards the first pass and records seven runs per build in fresh browser contexts. It reports decoded JavaScript bytes and time from navigation to the first animation frame with the project picker. The timings include local asset loading and exclude server startup, browser launch and opening a 3D project.

For a separate camera check, run the following with Blender installed.

```powershell
$env:FORMA_TEST_BLENDER = '1'
node --test tests/scene-camera-export.test.mjs
Remove-Item Env:FORMA_TEST_BLENDER
```

The check reopens the Blender file, validates the active camera and compares three landmark projections in both wide and vertical frames. It also verifies the Unreal scene manifest mathematically. It does not run Unreal Editor.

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

## Local skin profiles

Use Blender 5.2 to fit a statistical skin profile on an editable face and bake a new finish onto a separate, already fitted GLB. This is a developer workflow. The coordinates, source model, profiles and results belong in a private work directory. Both tools run locally with embedded scripts disabled.

```powershell
& $blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 $scene --python tools/reference_fit.py -- $windows $profile
& $blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 --python tools/reference_apply.py -- $target $layout $profile $output
$env:FORMA_TEST_BLENDER = '1'
node --test tests/reference-skin.test.mjs
```

Supply absolute paths. The scene must have packed maps. Use a new .npz profile path and an existing output folder. The fitter also writes a JSON report beside the profile. Keep raw references and derived profiles private.

- The windows JSON selects the head object (`head`), material slot index (`slot`), UV layer (`uv`), and packed image names under `maps` for `color`, `normal`, `roughness` and optionally `original` for higher resolution color. Roughness comes from green. The mesh uses Blender object space in meters, Z up, viewed from negative Y. Set `origin` to the face center [X, Z] in mm and `resolution` to samples per mm. Each key in `regions` names one or two sample windows [center X, center Z, width, height] in mm relative to the origin. Keep windows inside the selected material and away from hair and eye openings.
- The layout JSON selects a single static triangle `mesh` by index or name. Use a single primitive, local +Z toward the camera, Y up, non-overlapping UV0, and three equal-sized square maps embedded in the GLB. Supply `mmPerUnit`, `origin` [X, Y, Z] in mm and `bounds` [half width, bottom, top, minimum depth]. Each entry in `exclude` is a mirrored ellipse [X, Y, horizontal radius, vertical radius]. Each `weights` region contains a list of [X, Y, horizontal radius, vertical radius, weight] in the same frame. X values are distances from the midline.
- Each entry in `variants` sets an alphanumeric `name`, integer `seed`, `pigment` and `relief` gains, a `roughness` offset and an RGB `tint` offset in byte values. Optional `regionStrength` entries attenuate noisy areas. Use `depthWarp` and `depthCenter` for the wrap around the cheek. Keep names distinct from other output files. The synthetic tests supply working examples of both configurations.

The fitter learns regional channel distributions and spatial frequency relationships. Dark extrema are a visual detail proxy. They cannot establish a physical pore count. Placement and anatomical fitting require separate per-character calibration. Check close-ups for repeated texture and excessive contrast at the lips, nose, brows and temples.

## Character and movie checks

Use a built editor and the local sample clips described above. The tests run in disposable workspaces. The character test starts its own local Vite server.

```powershell
node tests/check_character_studio.mjs
node tests/check_live_performance.mjs
node tools/check_choreography.mjs --drive --movie
node tools/check_choreography.mjs --actions
node tools/check_editing.mjs paint bodypaint portraitpaint plan environment film
node tools/check_video_motion.mjs --partial --movie
```

The character check fits synthetic portraits, verifies that a front-only refit preserves manual and side-fitted depth, and exercises rig and garment downloads. The `portraitpaint` check paints a cheek, reloads the saved Portrait, creates a local walk, compares embedded texture bytes and undoes the stroke on the animated copy.

The choreography check compares exported pixels with simulation enabled and disabled. The film check stops and resumes a WebM render, reads its dimensions and duration, seeks, then inspects a PNG sequence. The video check decodes the linked speech track from a rendered WebM. See [the directing guide](directing.md) for the corresponding controls.

The live performance test uses synthetic camera frames and the local speech fixture. The drive test records a run, jump and crouch, relinks an HDR image and renders a rigged walk with weather. The actions test checks paired performances and prop transfers separately. To exercise the baked scene importer with Blender installed, set `FORMA_TEST_BLENDER=1` and run `node --test tests/scene-bake.test.mjs`.

## Cinematic head for Unreal 5.7

In a custom character, enable one imported GLB in Head sculpt. Fit both eyes with **Replace eyes and lashes** and save the fitted copy. Select **Export → Cinematic head**. The seven sliders affect this download only. Eye spacing calibrates physical size using the centers of the two visible eye openings. Start with low brow density if the source already has brow strands. A value of zero omits that region from the additional facial groom.

Use a neutral, upright triangulated GLB of at most 128 MiB with one scene, baked transforms, unique named mesh parts, one indexed primitive per part, normals and embedded images. One skin material uses a UV0 color texture. The scalp can share it. Other parts use factors and vertex colors. Keep the fitted eye mesh names and vertex order intact. Skin detail uses a glTF tangent normal map and packed scattering, roughness and metallic channels. Missing maps get flat defaults, recorded in Bust.json. A conventional occlusion map in red can only approximate scattering coverage.

The **Exertion** material parameter controls local flushing, sheen and microdroplets. Compare dry.png and exertion.png with the same lights, pose and exposure. Use `-FormaJob=Dialogue` for two additional portraits from different camera heights. The editor's signed brow controls lower from zero to −0.6 or lift to 1. The editor keeps a 0.001 left brow weight at rest so the Unreal 5.7 skin cache refreshes after a blink.

The ZIP includes an independent Unreal editor project. Extract it into a new directory and follow README.md. If you have a matching scalp groom in Unreal coordinates, add it to SourceArt as G_Scalp.abc before import. The exporter never searches a library for a hairstyle. Run the import once, check FaceImport.json, then run the capture in a fresh editor process. Inspect the foreground, eyelid joins, eye reflections, jaw and hair roots at full resolution. Compare the paired frames with optics, wrinkle relief and facial hair disabled individually. Check blink, gaze and speech transitions in the optional Motion sequence.

- SK_Bust.fbx uses one attachment bone and twelve shape targets. Use Scripts/cinematic_controls.py to drive a placed BP_CinematicHead during editor review. The independent material controls live on the skin instance. For a game, drive the morphs and nine wrinkle values together in your animation code. The editor Python controller does not run in a packaged game.
- Rigged.glb retains the source topology and expression targets. FaceCage.glb stores a separate ordered transfer surface with source triangles and barycentric weights under mesh.extras.binding. The cage covers the face. It leaves the source head, ears and skull intact.
- Iris depth and refraction use a virtual chamber shaded on the eye caps.
- Check the mouth at rest, with a smile and with `jawOpen` at 0.3 and 0.9. A standard closed head keeps its original lip seam. A head prepared with separate lip edges, `Lip lining` and fitted oral meshes should show teeth only as the lips part. Verify that the upper arch stays still and the lower arch and tongue follow the jaw. The tongue has no independent control. Export does not cut an arbitrary head or fit teeth automatically.

Run `node --test tests/cinematic-head.test.mjs` for export checks. Use Python with NumPy for `tests/test_cinematic_rig.py`. To verify the binding and GLB reload with your own fitted model, run `blender --background --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 --python tests/cinematic-cage.py -- fitted.glb`. The Blender CLI exporter takes the same GLB, a new SourceArt directory in a fresh folder and an optional settings JSON after `--` in `worker/cinematic_convert.py`. The ZIP is written beside SourceArt.
