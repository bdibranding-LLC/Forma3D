# Forma3D settings

Click the toolbar gear or choose **App settings** from the project menu. **Save changes** applies preferences across projects. **Reset section** restores the current section’s defaults when you save.

## Blender

Scene exports and PNG renders require Blender 5.2. Choose a detected installation or browse to `blender.exe`. Click **Test connection** to verify the version and list Cycles devices. **Automatic** prefers a compatible GPU and falls back to the CPU. Forma3D checks the explicit `FORMA_BLENDER` path first, then Program Files, then machine-wide Windows install entries on local drives. Restart Forma3D after installing Blender. For a portable copy, set `FORMA_BLENDER` to the executable’s full path before starting the server.

## Storage

New Windows installations keep these folders under `%LOCALAPPDATA%\Forma3D User Data`. A source checkout keeps them in the project root. The active paths are visible here.

**When updating**, back up your projects and close Forma3D first. Setup offers to move the old default folders together, including settings, keys, media and exports. Choose **No** to keep using the existing folders. Silent updates never move them. Custom folders stay where they are. Setup refuses to merge existing destinations or move folders containing links. If an absolute setting points inside the old location, review it before retrying setup.

After verifying the new installation, Setup checks obsolete files in `dist/assets` against the previous installation's inventory. It removes only recognized bundles with matching checksums. Edited or unknown old bundles stay in place. If a changed bundle has the same filename as an incoming bundle, move your edited copy aside before retrying Setup. Store personal files outside the application folder.

- **Project folder** defaults to `data/`. Choose an empty local folder or a workspace containing `workspace.json`. Switching reloads the editor and leaves existing files in place. Back up the entire folder, including media and revisions.
- **Export folder** defaults to `exports/` and receives Blender scenes and PNGs. Your browser handles ZIP downloads.
- **Clear cache** removes finished Blender job records from the active workspace immediately after confirmation. Projects, media, backups and exports stay on disk.

## Auto-save

Choose how long to wait after the last edit. Press **Ctrl+S** to save immediately and wait for **Saved locally** before closing. **Backups to keep** applies to the whole workspace. Lowering it removes older backups on the next project save.

To recover a project, open **Review autosaves**, choose a timestamp, then select **Restore → Restore version**. Forma3D keeps the previous version in **History**.

## Assets

For **Video tracking**, put `pose_landmarker_lite.task`, `face_landmarker.task` and `hand_landmarker.task` together in an ordinary local folder. See [model sources and checksums](../THIRD_PARTY_NOTICES.md#optional-local-tracking-models). Select **Tracking model folder → Check tracking models**. When all three verify, save changes. If any file is missing or has the wrong SHA-256, replace that file with the specified version. The app reads these files in place and checks them again on use. It never downloads or copies them.

Use **Video to animation** on a compatible character in Scene mode. In a character project, **Add motion video** is for reference playback. If a drive disconnects, reconnect it or reset the tracking path. Saved takes still play. Resetting uses verified models bundled in a local source build when available.

Select the local library folder containing `public/` and `studio/`. Click **Check library** to see installed packages and missing files. The studio template also needs the original editor calibration files. You can work with imported models without these packs.

## General

Choose English or Spanish, a light or dark theme, or the system theme. **Startup project** takes effect next time you open the editor.

- **Choose a project** opens a searchable list with the current project first. Search by name or mode and press Enter when one result remains. You can also create a new project. This is the default for new settings once the workspace has been saved. The first launch in an empty workspace still opens a starter project.
- **Last active project** resumes your last workspace selection. Choose a specific title to always open that project. Existing startup settings are preserved. If a pinned project is missing, the editor shows the project list.
- From the editor, open the project menu and choose **Browse projects** to return to the list.

## Graphics

Adjust viewport quality, frame rate, shadows and anti-aliasing. For smoother interaction, try **Performance** and disable shadows. Blender renders use separate settings.

## Export

Choose a default format and filename pattern. Timestamped filenames use the local clock on the computer creating the file, in `YYYY-MM-DDTHHMMSS` format. PNGs use the current camera, with a longest edge of 960 or 2400 pixels. You can change the format and resolution in **Export**.

Choose **Export → Workflow package (.zip) → Download ZIP** for the brief, project settings, notes, prompts and attached files. **Review the ZIP before sharing.** It includes hidden parts. Studio templates and libraries stay local.

## Game Development

Pick **Unreal Engine 5**, **AIO Studio / Stage**, **Blender** or **Standard GLB**. Each profile remembers a prop scale multiplier, front axis, rotation sampling rate and loop switch. GLB uses metres and +Y up. A scale of 1 keeps the model’s size. Changing the front rotates the exported prop around its vertical axis. Start with +Z and check facing in the target importer before changing it. Spin rates are 24, 30 or 60 frames per second. They do not change viewport playback or resample a character.

Choose an existing **Studio handoff folder** on a local drive, or leave it blank for `Handoff` under your export folder. **Export → Game asset → Save game asset** saves a new subfolder containing the main GLB, matching metadata and any extra files. **Copy path** gives you the GLB path for a local importer. This action never opens Unreal or sends anything to another computer.

For the Stage, choose **AIO Studio / Stage** and bring objects or environments into **Props**. Keep the GLB, its matching `.forma.json` and any companion files together, with their original filenames. Props does not currently accept walks or video takes. You can still export them for other tools. Check support in the receiving editor before relying on LODs, collision, animated doors or spin loops.

| Selection | Contents |
| --- | --- |
| Object | Visible parts with edited transforms, materials, stretch and pivots. Short mesh and material labels are preserved when possible. Missing or unsuitable names receive unique labels. Optional rotation tracks contain one six-second turn. Enable repeat in the target application if needed. |
| Environment | One room or terrain GLB at its original size. Groups identify the floor and walls or the ground and vegetation. An optional hinged door keeps its hardware, pivot and angle. |
| Local walk | The original skinned walking body, including its walk animation. |
| Scene | Choose a single visible walk or captured video take. The body keeps its own animation, bone names, facial shapes and timing. Scene placements and other attachments stay in the scene. |

Private template characters and Brandon-rig derivatives are excluded from this handoff. A static assembled character can still use **Blender scene**. Review labels, embedded textures and author information before sharing a GLB.

For a room, turn on **Openings → Doorway → Hinged door** and set **Opening angle**. In the exported GLB the `Door` node rotates at the hinge in its parent's local coordinates. The handle and panels follow it. This is a static pose ready to animate in the target editor. The sidecar's `environment.roles` maps available names (`Floor`, `Walls`, `Window`, `Door`, `Ground`, `Trees`, `Rocks`, `Grass`) to zero-based glTF node indices. When present, `environment.door` gives the opening in degrees around the local −Y axis. A doorway without a leaf has no door node.

For a walk or take, `animation.resampled` is false. The handoff preserves the original animation and its timing. A 60 fps local walk stays at 60 fps even with a 30 fps prop spin setting.

The `.forma.json` file uses schema `forma3d/handoff/1`. Its top-level `name` records the saved project title, including when you choose a custom filename prefix. For a motion selected from a scene, this is the scene title. Use `source.instanceId` to identify the selected motion. Check the title before sharing. Older exports may omit `name`.

The file also records the profile and version, asset kind, size and SHA-256, units and axes, project ID and saved workspace revision. Props include named parts, local pivots and spin axes. Motion exports include available timing, loop, root motion, rig, bone, face-set and tracking information. Unknown values use `null`. The 22-bone local skeleton is `forma-humanoid/1`. An imported skeleton is never relabeled as that rig solely because its bone names look similar. The profile preserves existing character data and performs no retargeting.

### Model cleanup

Select a profile under **Game Development**. Blender 5.2 prepares a local copy for review. You can always choose **Use original**, including when Blender is unavailable.

- **Clean imported GLBs** runs on self-contained, single-scene GLBs in object, character and scene imports. Review multiple files one at a time. You can also select an original GLB in its source project and choose **Clean up model** with automatic cleanup off. This works offline without a provider account or credits.
- **Clean generated models on import** runs when adding a completed Meshy or Tripo3D task, including existing downloads in local-only mode. Both switches start on for new profiles. When upgrading, the imported GLB switch starts with your previous cleanup preference.
- Rigs, animations and shape keys stay on the original. OBJ files skip cleanup. Clothing and accessory parts keep their size, pivot, orientation and triangle budget. For a lighter offline character, select **Game** under **Mesh detail** when creating the body.

1. Open **Size, geometry and textures**. Objects, characters and heads have separate heights, triangle targets and pivot switches. A zero target preserves the source value. The default centers objects and characters at the base and preserves a head’s origin. Use **Source rotation** to correct a model to face +Z. The game export scale and front apply once to the assembly.
2. By default Forma3D removes loose geometry, recalculates normals, names generic materials and limits the longest texture side to 4096 pixels. Recalculating normals replaces custom shading. Merging duplicates and removing tiny disconnected pieces are optional. Compare details such as buttons, eyelashes and jewelry. Triangle targets are approximate.
3. Import a GLB or select a completed task under **Recent tasks**. Review the triangle count, dimensions, largest texture side and any skipped steps. Choose **Add cleaned copy** to keep both files in your project. Select the original or cleaned file to activate that version. To try another profile, select **Clean up model** on the original import or **Review cleanup** on the downloaded task. An unaccepted preview expires after ten minutes or when another preview replaces it. No additional generation credits are used.
4. **Game asset** includes visible object versions only. Each cleaned part records its import profile, rotation, before and after metrics, completed steps and skips in `parts[].cleanup` in the matching `.forma.json`. A **Workflow ZIP** archives project files including hidden originals. Review it before sharing.

Under **Extra files for static objects**, optionally request two levels of detail and a box collision mesh. Both options default to off. Turn off rotation loops on spinning parts first. Blender derives `lod1.glb`, `lod2.glb` and/or `collision.glb` from the final transformed prop, with file roles and checksums under `companions`. Both levels share the main model’s floor, height and bounds so the model stays in place as detail changes. If Blender cannot create two progressively smaller, aligned meshes, the export reports skipped LODs and keeps any requested collision file. Import and assign these files in the target editor as needed.

## Privacy

The editor uses a private session for this server run. The Windows shortcut opens an authorized tab. With `npm start`, follow the link in the terminal. Each link is valid once for two minutes. Press **Enter** in the terminal to get another. The tab keeps its editor credential in session storage. Media requests use separate, path-limited cookies. The editor and the optional [MCP bridge](mcp.md) use different credentials.

**Local-only mode** is on by default. It blocks external generation and API key checks and hides external service links. **Local app access** separately controls the optional [MCP bridge](mcp.md). Choose **Blocked** to disable access through the bridge.

In **API keys**, key changes take effect immediately. Session keys expire when the server stops. Windows can remember keys under your account. Online generation requires turning off local-only mode, saving the change and confirming an image upload that may cost provider credits.

## About

Find the Forma3D version, build ID, bdibranding LLC credit and third-party license notices. Release numbers use major.minor.patch. Increment the major number for incompatible changes, the minor number for compatible features and the patch number for fixes. The build ID is the first seven characters of the source commit, or `local` for a build without Git metadata. The installer uses both in its filename. Windows file metadata adds a fourth zero. Project and game export schemas keep their own versions.
