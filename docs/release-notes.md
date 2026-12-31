# Release notes

## Forma3D 1.5.2

### Fixed

- **Rig and walk** now works on painted Portrait bodies, including copies saved in 1.5.1. The walk and facial animation keep each material's paint layers, baked color and original skin maps.
- **Fit from photos** with a front photo alone keeps your nose projection, chin projection and forehead slope. Include a side photo to fit depth again.
- **Update and restart** checks for unsaved changes again when the download finishes. If a save is pending or fails, finish saving and press the button again to use the downloaded update. Closing Settings cancels a restart requested there. Two windows can no longer start setup twice.

## Forma3D 1.5.1

1.5.1 is a small maintenance release. It is the first release that a copy of 1.5.0 can install with **Update and restart**. Projects made in 1.5.0 open unchanged.

### Fixed

- While a large update downloaded, Forma3D could write a warning to its log. The download itself was not affected.

### Known limits

- Downloading 1.5.0 from GitHub with Forma3D's own update code has now been checked against the published release. **Update and restart** from an installed copy against a published release is first possible with this release.
- The limits listed for 1.5.0 below still apply.

## Forma3D 1.5.0

1.5.0 makes Forma3D behave like a desktop app on Windows: it opens in its own window, opens project files from Explorer, and can update itself. Several slow spots in the editor are faster. Projects made in 1.4.0 open unchanged.

### New

- **Its own window.** On Windows, the desktop and Start menu shortcuts open the editor in its own maximised window, with no console window and no browser tab. Close the window to stop Forma3D. Use the shortcut again for a second window. The window uses Microsoft Edge or Google Chrome with a separate profile.
- **Forma3D in a browser tab.** A second Start menu shortcut keeps the earlier way of working: a console window and a tab in your own browser.
- **Open project files from Explorer.** Double-click a `.forma3d` file to open it in Forma3D. It appears in the usual review dialog, and nothing is imported until you choose **Import as new copy**. This works whether or not Forma3D is already running.
- **Update and restart.** With **Check for updates** on, an installed copy can update itself. The notice and **Settings → About → Updates** offer **Update and restart**. Nothing is downloaded until you press it. Forma3D checks the download against a description signed by bdibranding LLC, closes, lets setup replace the files and reopens. See [Settings](settings.md) for details.
- **Update notice on the project picker.** The notice now shows on the first screen, before a project is open.
- **Clearer start-up errors.** If Forma3D cannot start from a shortcut, for example because its port is in use, a message says why.

### Faster

- Dragging a head sculpt slider moves about three times as fast, and lashes, brows and moustache follow more quickly.
- 3D paint no longer slows down as a session goes on, and brush moves on models of 500,000 triangles or more take under a millisecond instead of tens.
- Scenes with several long-haired characters orbit about a third faster on automatic quality. The settled picture and movies are unchanged.
- Walking actors on detailed terrain cost less than half as much per frame.
- Creating a body locally builds its surfaces faster.
- The server starts listening sooner when Blender is not in its default folder.

### Known limits

- 1.5.0 is the first version that can update itself, so the first update installed this way will be the release after it. To get 1.5.0, download and run the installer as before.
- Downloading an update from GitHub has been checked with automated tests and stand-in files, not yet against a published release. Installing a verified download was checked in Windows Sandbox.
- **Update and restart** needs a copy installed in the usual folder and opened from its shortcut. Other copies keep the download link.
- The installer is still not signed, so Windows SmartScreen warns before a downloaded installer runs.
- The app window needs Microsoft Edge or Google Chrome. Without either, the editor opens in a browser tab. The Chrome case has not been checked.
- A desktop shortcut made by an earlier version is replaced when 1.5.0 is installed by hand.
- The limits listed for 1.4.0 below still apply.

## Forma3D 1.4.0

1.4.0 extends the experimental WebGPU setting from object projects to the whole editor. Nothing changes unless you turn the setting on, and projects made in 1.3.0 open unchanged.

### New

- **WebGPU everywhere (experimental).** **Settings → Graphics → WebGPU (experimental)**, off by default, now draws every 3D view with WebGPU when the computer supports it: characters, scenes, environments, movie rendering, the Motion view and the local body dialog, as well as objects. The small previews use it too: 3D paint, scene thumbnails, the performance preview, auto-rig, eye fit and the cleanup comparison. Where WebGPU is not available the editor uses WebGL as before.
- **The same picture.** Skin, hair and beard strands, jewelry, eyes, rain and snow, fog, the floor shadow, the film finish and depth of field were each rewritten for WebGPU and compared with WebGL. The two match to about 1 or 2 parts in 255.
- **Benchmark for both renderers.** `node tools/benchmark.mjs --webgpu` measures the editor with WebGPU, and a new time per finished frame can be compared between the two renderers.

### Known limits

- WebGPU is not faster today. On an NVIDIA RTX 5070 Ti a frame takes about 1.5 to 2 times as long as with WebGL, though every case measured stayed under 2 ms, and first loads take 0.2 to 0.5 seconds longer. Memory use is about the same. The setting is there to prepare for later hair and cloth work that needs WebGPU.
- WebGPU has been checked on one NVIDIA graphics card, in Microsoft Edge on Windows.
- A photo (HDR) backdrop has not been checked under WebGPU.
- The limits listed for 1.3.0 below still apply.

## Forma3D 1.3.0

1.3.0 adds new ways to build and share work, opens more kinds of model file, and makes the editor faster, safer to recover and easier to use from the keyboard. Projects made in 1.2.0 open unchanged.

### New

- **Modifier stack for objects.** An object can carry an ordered list of steps: stretch, mirror, pattern and align. Each step can be changed, reordered, switched off or removed. The copies appear in the editor, in scenes, in game GLB exports and in Blender projects.
- **Asset packs.** One `.forma3dpack` file carries hair presets, pose presets, garments and materials. Make and open packs from the project menu. Anything that would replace a preset or material you already have starts unticked.
- **Hair and pose presets.** Save the current hairstyle, colour and hairline under **Appearance**, and a hand and arm pose under **Animation → Arms and fingers**. Presets are available in every project.
- **VRM and USD.** VRM, USDZ, USDA and USDC files are converted to GLB when you add them. **Export → Game asset** offers a USDZ copy, and a VRM 1.0 avatar for rigged bodies, saved resting in a T-pose.
- **Compressed GLB files.** GLB files that use Draco, meshopt or KTX2 textures now open. They are stored uncompressed so every tool can read them.
- **Reduce detail.** Lower a model's triangle count in the editor with a live count.
- **Guided first project.** A short walkthrough with the Scout sample for new users.
- **Report a problem.** **Settings → About** gathers the version, error details and performance numbers into text you can copy.
- **Update notice.** An optional setting, off by default, tells you when a newer release is available.
- **WebGPU (experimental).** An optional setting, off by default, draws object projects and the model inspector with WebGPU when the computer supports it. Characters and scenes still use WebGL.

### Faster

- Files served by the local server are cached, and large models are downloaded once and kept in browser storage.
- Graphics settings, including shadows, apply without reloading the 3D view.
- Saving waits a second after the last edit, and dated backups are spaced out.
- Scenes pose actors only when the time or the scene changes, parse the studio model once for every character, and draw small, dense objects from lighter meshes.
- A performance overlay and a repeatable benchmark show frame time, draw calls and load times.

### Safer

- If the 3D view loses its graphics context, the editor restores it. If part of the editor fails, an error screen offers a way back without losing saved work.

### Easier to use

- The editor can be used from the keyboard, with visible focus and labelled controls.
- All interface text is kept in one table per language. Spanish now covers hair names, error messages and hair search, and a check stops new text from shipping untranslated.

### Known limits

- The installer is not signed, so Windows SmartScreen warns before it runs.
- Hair presets name a style in the hair library. They work for anyone who has the same library installed.
- Packs carry imported garments with their fit, fabric and colour. Saved wardrobe looks and jewelry are not included.
- VRM avatars have been checked in Blender, not in VRM programs such as VRoid or VSeeFace.
- WebGPU has been checked on one NVIDIA graphics card.
- A few messages that include a file or setting name in the middle still appear in English when Spanish is chosen.
