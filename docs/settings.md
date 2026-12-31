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

The Blender and PNG export dialogs show free space on the work and export drives. Scenes can also require temporary storage for studio characters and generated environments. Forma3D combines allowances for folders on the same drive. Its estimate includes about 770 MB for a full studio character and a margin for imported geometry. Compression, packing and temporary files can change the final requirement. If the estimate exceeds available space, use **Change folders** or free up space and choose **Check again**. A drive marked **Space unknown** could not be measured.

## Auto-save

Choose how long to wait after the last edit. The default is one second. Press **Ctrl+S** to save immediately and wait for **Saved locally** before closing. Forma3D also saves when you switch to another tab or window.

**Backups to keep** applies to the whole workspace. Lowering it removes older backups on the next project save. While you keep editing, Forma3D adds a dated backup about once a minute, so the list covers a working session. It always keeps the state before a project is added or removed. The version before your most recent save is kept separately and is offered at startup if the workspace cannot open.

The indicator beside **Settings** shows save progress even on small screens. If a save fails, keep the tab open. Follow the guidance and choose **Retry save**. For an oversized workspace, undo a large edit or remove unwanted versions first. For connection failures, reconnect to the local server. Pending edits stay in memory until you close or reload the tab.

If another window has saved a different revision, review the list of locally changed projects. Keeping local copies preserves each listed project and its version history alongside the saved originals. A project missing library assets can also be recovered from **Version history** by choosing **Open as a copy** on a compatible version.

To recover a project, open **Review autosaves**, choose a timestamp, then select **Restore → Restore version**. Forma3D keeps the previous version in **History**.

## Assets

For **Video tracking**, place one or more approved models in a local folder. Use `pose_landmarker_lite.task` for body motion, `face_landmarker.task` for expressions and lip sync, and `hand_landmarker.task` for fingers. See [model sources and checksums](../THIRD_PARTY_NOTICES.md#optional-local-tracking-models). Select **Tracking model folder → Check tracking models**. When at least one file verifies, save changes. Each model is checked again before capture. Replace missing or invalid files and select **Check again** in the capture dialog.

Use **Video to animation** on a compatible character in Scene mode. In a character project, **Add motion video** is for reference playback. If a drive disconnects, reconnect it or reset the tracking path. Saved takes still play. Resetting uses verified models bundled in a local source build when available.

Select the local library folder containing `public/` and `studio/`. Click **Check library** to see installed packages and missing files. The studio template also needs the original editor calibration files. You can work with imported models without these packs.

## General

Choose English or Spanish, a light or dark theme, or the system theme. **Startup project** takes effect next time you open the editor. [Translating Forma3D](translating.md) explains how to add another language.

- **Choose a project** opens a searchable list with the current project first. Search by name or mode and press Enter when one result remains. You can also create a new project. This is the default for new settings once the workspace has been saved. The first launch in an empty workspace still opens a starter project.
- **Last active project** resumes your last workspace selection. Choose a specific title to always open that project. Existing startup settings are preserved. If a pinned project is missing, the editor shows the project list.
- From the editor, open the project menu and choose **Browse projects** to return to the list.

## Graphics

**Automatic** temporarily lowers the viewport resolution as you orbit, transform objects or play animation. Stopping restores the original detail. Choose **High detail** for a consistently sharp view or **Performance** for a lower pixel count. You can also adjust frame rate, shadows and anti-aliasing. These settings leave saved camera dimensions, Blender renders and exported models unchanged. Detail, frame rate and shadows apply at once and keep the loaded models. Changing anti-aliasing reloads the 3D view.

In a scene, a dense imported object that is small on screen is drawn from a lighter copy of its mesh, made automatically for objects of 20,000 triangles or more. The copy is accurate to about two pixels and switches back to the full mesh as you move closer. Final renders, exports, selection and snapping always use the full mesh. Characters and animated objects are never replaced.

Turn on **Performance overlay** to see how the 3D view is running. It shows the frame rate, the work per frame, draw calls, triangles and the drawing resolution in the lower-left corner. The 3D view draws only when something changes, so the overlay reads **Idle** until you orbit, edit or play. Include these numbers when reporting a slow view.

Models larger than 8 MB are kept in the browser's storage for the editor's local address, so reopening a project does not read them again. Forma3D keeps the eight most recent and checks each one against the file on disk before using it. Clearing the browser's site data for that address removes them. The next load reads the files again.

For portrait work, select **Lighting → Photo** in the editor and adjust exposure for the current project. The lights follow the camera. The preview generates softbox reflections locally on supported GPUs and uses directional lights on other hardware. **Create body locally → Portrait** uses Photo for its preview automatically. Pick **Game** for a lighter mesh or **Detailed** to return to the original body style.

## Export

Choose a default format and filename pattern. Timestamped filenames use the local clock on the computer creating the file, in `YYYY-MM-DDTHHMMSS` format. PNGs use the current camera, with a longest edge of 960 or 2400 pixels. You can change the format and resolution in **Export**.

Choose **Export → Workflow package (.zip) → Download ZIP** for the brief, project settings, notes, prompts and attached files. Forma3D packs the files in the background. Keep the export window open to finish or use **Cancel** to stop. **Review the ZIP before sharing.** It includes hidden parts. Studio templates and libraries stay local.

## Game Development

### Local PBR materials

Choose **Settings → Game Development → Local PBR materials**. Import a Forma3D `.tile` or select **Create from images**. Give the surface a name and choose its type. Set the real width of one repeat in metres. Supply a square PNG or JPEG base color, then optional tangent normal, roughness and ambient occlusion maps. Use separate grayscale images for the last two. Select DirectX for a normal map with a downward green axis. Forma3D stores the converted maps at up to 1024 × 1024 in the current workspace, one tile per surface type. Changes take effect immediately. The original files are untouched.

Use **Save game asset** with the Unreal Engine or AIO profile, or export a scene package. For eligible static triangles, Forma3D creates UVs and bakes vertex colors once. Slot names like `Oak planks`, `Plaster`, `Door hardware` and `Denim` select a surface automatically. Local tiles take precedence. Missing materials use procedural detail. A metallic surface uses the material's metalness factor if supplied. Rounded wear and local crevice shading follow the angles between connected faces. The packed map stores occlusion in red, roughness in green and metalness in blue. A uniform unrecognized color may use a material factor alone.

The exported copy can use maps up to 2048 × 2048 per slot with a combined budget of 16 megapixels of atlas area. Existing texture sets, rigged or morphing faces, varying transparency and unsupported or oversized geometry stay unchanged. The standard GLB profile keeps the source appearance. The workspace library stays local. Anyone receiving an exported model can see its embedded textures.

The cinematic head workflow preserves existing UVs and separate eye and mouth shaders. Its specialized skin shader uses the red channel of the packed skin texture for scattering coverage. When the head supplies a separate glTF occlusion map, the Unreal importer reads that map as a linear mask and respects its strength.

### Portraits

Choose **Portrait → Head → Expression preview** in the body generator to inspect a smile, blink or other expression. Use **Intensity** to check the motion partway through. Drag to inspect the eyelids or hairline in profile. The preview resets when you switch sections. Your character always starts neutral.

The selected head shape sets subtle left and right differences across the brows, cheeks, nose, lips and jaw. These features and the hair distribution stay consistent when recoloring the character. The editor approximates skin scattering automatically on new Portraits. Blender uses the stored mask to vary the effect over the surface. For the same mask in Unreal, import vertex colors and follow the **Skin scattering** section of the exported `Import.txt`.

New Portraits generate skin tone variation, fine grain and pores on the neutral 3D face. The eyelids share the surrounding skin texture and move with each blink. The forehead, nose, cheeks and chin reflect light differently. The generator uses your selected complexion and works without a private skin library.

Create a new Portrait to try the updated eyes, cheek contours and lips. Opening an existing project preserves its saved mesh and maps. Use **Photo** lighting and compare the neutral face with **Blink** for lid closure and **Smile** for cheek lift, lip corners and teeth. Rotate to a three-quarter view to check how the lower lid meets the cheek.

**Export → Unreal character (.zip)** is available on a visible offline Portrait body in its original A-pose. This format uses the browser download location and local Blender 5.2. It contains a skeletal FBX with facial morph targets, head maps, material values and a strand groom for characters with hair. New Portraits include 4K maps and shader code for corneal refraction and the tear film. Enable **Import Morph Targets** in Unreal and follow the [Unreal import steps](../worker/portrait_import.txt) to wire the materials. Prop scale, rotation and the Studio handoff folder apply to the separate **Game asset** workflow.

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

The file also records the profile and version, asset kind, size and SHA-256, units and axes, project ID and saved workspace revision. Props include named parts, local pivots and spin axes. Motion exports include available timing, loop, root motion, rig, bone, face-set and tracking information. Unknown values use `null`. The local `forma-humanoid/1` rig has 22 core joints. Current local walks and performances add 30 finger joints. Check the exported bone list for the joints present in a specific asset. An imported skeleton is never relabeled as that rig solely because its bone names look similar. The profile preserves existing character data and performs no retargeting.

### Model cleanup

Select a profile under **Game Development**. Blender 5.2 prepares a local copy for review. You can always choose **Use original**, including when Blender is unavailable.

- **Clean imported GLBs** runs on self-contained, single-scene GLBs in object, character and scene imports. Review multiple files one at a time. You can also select an original GLB in its source project and choose **Clean up model** with automatic cleanup off. This works offline without a provider account or credits.
- **Clean generated models on import** runs when adding a completed Meshy or Tripo3D task, including existing downloads in local-only mode. Both switches start on for new profiles. When upgrading, the imported GLB switch starts with your previous cleanup preference.
- Rigs, animations and shape keys stay on the original. OBJ files skip cleanup. Clothing and accessory parts keep their size, pivot, orientation and triangle budget. For a lighter offline character, select **Game** under **Mesh detail** when creating the body.

**Replacing eyes on an imported head**

In the Head stage, import a static GLB or select the original GLB and choose **Clean up model**. After the first cleanup report, choose **Replace eyes and lashes**. The model should face the camera with both eyes open and unobstructed. Adjust **Source rotation** first if needed.

1. Zoom in and draw one box per eye. Include the white and iris from corner to corner, ending at the lash line. Keep brows and surrounding skin outside the guides.
2. Move or resize the guides, choose the iris tint and select **Review with new eyes**. Forma3D cuts the front surface in each marked region and fits the Portrait eye layers, new lid margins and individual upper and lower lash hairs. The added geometry can put the result above the base triangle target.
3. Choose **Add cleaned copy** and inspect the front and side views. The original stays available. If a cut includes skin or misses old lash geometry, return to the original and adjust the guides.

Guide height controls the opening between the lids. The iris and pupil stay round on the curved eye surface, so the lids can cover their edges. Check that the lower moisture line follows the lid and that the lashes emerge at the rim. If the eyes look too wide open, reduce guide height while keeping both corners in place.

This tool produces a static mesh. It works best on a dense, textured face with the eyes sculpted into the surface. An angled head, closed lids, glasses, a sparse mesh or separate eyeballs can give a poor fit. A rejected fit leaves the original alone. The tool doesn't create a face rig, blinking animation or an Unreal Groom asset.

**General cleanup controls**

1. Open **Size, geometry and textures**. Objects, characters and heads have separate heights, triangle targets and pivot switches. A zero target preserves the source value. The default centers objects and characters at the base and preserves a head’s origin. Use **Source rotation** to correct a model to face +Z. The game export scale and front apply once to the assembly.
2. By default Forma3D removes loose geometry, recalculates normals, names generic materials and limits the longest texture side to 4096 pixels. Recalculating normals replaces custom shading. Merging duplicates and removing tiny disconnected pieces are optional. Compare details such as buttons, eyelashes and jewelry. Triangle targets are approximate.
3. Import a GLB or select a completed task under **Recent tasks**. Review the triangle count, dimensions, largest texture side and any skipped steps. Choose **Add cleaned copy** to keep both files in your project. Select the original or cleaned file to activate that version. To try another profile, select **Clean up model** on the original import or **Review cleanup** on the downloaded task. An unaccepted preview expires after ten minutes or when another preview replaces it. No additional generation credits are used.
4. **Game asset** includes visible object versions only. Each cleaned part records its import profile, rotation, before and after metrics, completed steps and skips in `parts[].cleanup` in the matching `.forma.json`. A **Workflow ZIP** archives project files including hidden originals. Review it before sharing.

Under **Extra files for static objects**, optionally request two levels of detail and a box collision mesh. Both options default to off. Turn off rotation loops on spinning parts first. Blender derives `lod1.glb`, `lod2.glb` and/or `collision.glb` from the final transformed prop, with file roles and checksums under `companions`. Both levels share the main model’s floor, height and bounds so the model stays in place as detail changes. If Blender cannot create two progressively smaller, aligned meshes, the export reports skipped LODs and keeps any requested collision file. Import and assign these files in the target editor as needed.

## Privacy

The editor uses a private session for this server run. The Windows shortcut opens an authorized tab. With `npm start`, follow the link in the terminal. Each link is valid once for two minutes. Press **Enter** in the terminal to get another. The tab keeps its editor credential in session storage. Media requests use separate, path-limited cookies. The editor and the optional [MCP bridge](mcp.md) use different credentials.

**Local-only mode** is on by default. It blocks external generation and API key checks and hides external service links. **Local app access** separately controls the optional [MCP bridge](mcp.md). Choose **Blocked** to disable access through the bridge.

**Check for updates** is off by default and works independently of local-only mode. When it is on, Forma3D asks GitHub once a day for the latest release and shows a notice when a newer version exists. The request carries nothing about your computer or projects. **Dismiss** hides the notice until the next release.

On a copy installed with the Windows installer in its usual folder, the notice and **Settings → About → Updates** offer **Update and restart**. Nothing is downloaded until you press it. Forma3D then downloads the installer from this project's GitHub releases and checks it against a description signed by bdibranding LLC. Anything unsigned, altered or not newer is discarded.

You can keep editing during the download. Forma3D checks again just before restarting. If a save is pending, fails or needs a conflict resolved, the download stays ready. Wait for **Saved locally** and press **Update and restart** again. Closing **Settings** during a download you started there also cancels that restart. Reopen **About** to continue. Save or discard pending settings changes first.

Windows connected to the same editor in the same browser profile coordinate this check and pause editing during the final verification. Save your work separately in any other browser or profile. Forma3D also refuses to update during exports or generation. Once verification succeeds, Forma3D closes, setup shows its progress, and the editor reopens on the new version. Projects, exports and settings stay where they are. If setup reports a problem, run the same installer again from the `Forma3D Update` folder beside the install folder, or from the releases page.

Everywhere else, including a source checkout and releases published without a signed description, **Release notes and download** opens the release page in your browser. While it is off, Forma3D contacts nothing, and **Settings → About → Updates** links to the releases page instead.

In **API keys**, key changes take effect immediately. Session keys expire when the server stops. Windows can remember keys under your account. Online generation requires turning off local-only mode, saving the change and confirming an image upload that may cost provider credits.

## About

Find the Forma3D version, build ID, bdibranding LLC credit and third-party license notices. Release numbers use major.minor.patch. Increment the major number for incompatible changes, the minor number for compatible features and the patch number for fixes. The build ID is the first seven characters of the source commit, or `local` for a build without Git metadata. The installer uses both in its filename. Windows file metadata adds a fourth zero. Project and game export schemas keep their own versions.
