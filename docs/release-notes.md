# Release notes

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
