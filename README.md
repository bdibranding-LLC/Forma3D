# Forma3D

Forma3D is a local 3D editor for creating characters and objects, arranging them in shared scenes, comparing variations, and exporting editable Blender files.

See [Create a character and direct a shot](docs/directing.md) for photo fitting, automatic rigging, wardrobe design, animation layers, interactions, hair and cloth, camera sequences, movie rendering and Unreal handoff.

The [Round 2 production guide](docs/directing.md#round-2-production-tools) covers playable movement, webcam capture, motion cleanup, 3D paint, actor behavior, shared props, floor plans, terrain brushes, weather, speech-driven animation and baking for Blender and Unreal.

See [Direct a realistic shot](docs/realism.md) for film portraits, skin and hair, scanned materials, terrain and rooms, wet surfaces, character physics, camera controls, Cycles animation and optional AI finishing.

## Install on Windows

Download `Forma3D-Setup-<version>-<build>-x64.exe` from the [latest release](https://github.com/bdibranding-LLC/Forma3D/releases/latest). Compare its SHA-256 with the value in the release notes, then run it. Setup installs for the current Windows account and needs no administrator rights.

The installer is unsigned, so Windows SmartScreen shows a warning. Choose **More info**, check that the filename matches, then choose **Run anyway**.

Open Forma3D from the desktop or Start menu. The editor opens in its own window and runs on this PC only. Close that window to stop Forma3D. The window uses Microsoft Edge or Google Chrome with a separate profile; to work in your own browser, choose **Forma3D in a browser tab** from the Start menu folder and keep its console window open. Double-clicking a `.forma3d` project file opens it in Forma3D for review before anything is imported. With **Check for updates** on, later releases can be installed from the editor with **Update and restart**; see [Settings](docs/settings.md). Projects, settings and exports are stored in `%LOCALAPPDATA%\Forma3D User Data` and remain after an uninstall. Blender 5.2 is optional and is needed for Blender scenes and renders.

## Run from source

Use Node.js 24 with npm. In PowerShell, open the project folder and run the following commands.

```powershell
npm ci
npm run build
npm start
```

Open the **private one-time link** printed by `npm start`. It works once within two minutes. Keep the terminal open while editing. After building once, you can also double-click **Launch Forma3D.cmd** on Windows to open the editor in its own window, already signed in. Run `node tools/launch.mjs --tab` to keep a console and a browser tab.

On Windows, double-click **Launch Forma3D.cmd** again to open a fresh tab from the same running copy. You can also press **Enter** in the running terminal for another link. A reload in the same tab keeps the session. After a server restart, use the new link. If the old tab has pending edits, paste the fresh link into that tab and retry saving. Keep launch links and screenshots of the terminal private.

If the 3D view goes blank after the computer sleeps or the graphics driver restarts, Forma3D rebuilds it by itself. If it does not return within a few seconds, choose **Restore 3D view**. Your project and pending edits are unaffected.

If a screen reads **This view stopped working**, your saved projects are intact. Choose **Try again**, **Undo last edit** if the problem followed a change, or **Browse projects** to open another project. **Error details → Copy details** gives the version, the error and where it happened, without project content, for a problem report.

To report a problem, open **Settings → About → Report a problem** and choose **Copy report**. The summary lists the version, browser, graphics card, graphics settings, 3D view measurements and errors from the current tab. It holds no project names, file names or folders, and nothing is sent from the editor. Paste it into a [new issue](https://github.com/bdibranding-LLC/Forma3D/issues/new) with a description of what you were doing.

If the workspace cannot open, choose **Open a backup**, select a readable autosave and choose **Open as a copy**. Forma3D switches to a new folder containing the recovered projects and available media. It leaves the damaged file intact. Forma3D keeps a small index so it can list unchanged backups quickly. Opening a backup always reads the original file. Cancel to keep the current folder. Switching between projects preserves the last selection without using up the autosave history. Scene packages and portable imports wait for pending saves to finish.

The default port is 47831. To change it, run `$env:FORMA_PORT = '8405'` in PowerShell before starting Forma3D in the same window. Use the same port for the optional MCP server. The Windows launcher needs `dist/index.html`.

The server listens on this computer only. The editor uses WebGL. Blender 5.2 is needed for Blender scenes and still renders. Forma3D detects machine-wide Windows installations across local drives. For portable copies, set `$env:FORMA_BLENDER` to the full path of `blender.exe` before starting the server.

Press **?** for the keyboard shortcuts. The [keyboard guide](docs/keyboard.md) lists them, including orbiting the 3D view with the arrow keys.

Open **Settings** with the gear in the header or **App settings** in the project menu. The [settings guide](docs/settings.md) covers Blender, local storage, recovery, asset libraries, graphics and export defaults.

For a first offline project, [try Scout](#try-the-included-character) or create a local object or environment. You can build and edit projects without the studio library or tracking models.

Choose **Browse projects** from the project menu to search saved projects by name or mode. Under **Settings → General → Startup project**, choose the project picker, resume the last active project or open a specific project at launch. When you start at the picker, Forma3D loads a short list of names and modes. It reads the full workspace when you open a project, create one, import a portable project or review autosaves. If another tab has saved a change, review the refreshed list and select again.

## Work on a second PC

For an installed copy of Forma3D, use **Settings → About** to compare the release version and build ID on the two PCs. Use a portable project to move one editable project between installations. Configure Blender and storage independently on each PC.

### Save and open a portable project

1. Choose **Export → Portable project (.forma3d)**. Review **Included files**. By default, disabled models, hidden placements and reference photos or videos stay on the original PC. You can opt in to hidden parts and, for standalone projects, reference media. Check the estimated size and largest files before saving. Reused assets count once. Forma3D verifies the final file sizes, including any unknown at preview time.
2. Select **Save .forma3d**. Forma3D reads each source file in chunks. You can cancel while it packages the project. The browser downloads one file with the selected source assets, embedded textures, material overrides, animations, lighting and project settings. A scene includes its placed snapshots and the original character behind each video take. Complete source files can contain identifying information. Review them before sharing.
3. In the project picker or project menu, choose **Open .forma3d**, select the file and review the list. **Import as new copy** verifies the embedded files and creates fresh project and asset IDs. Scenes create editable sources for distinct snapshots. Repeated placements of the same snapshot share one source. Reopening a file makes another independent copy.

### Asset packs

A pack is one `.forma3dpack` file of reusable pieces: hair presets, pose presets, garments and materials. Save a hair preset under **Appearance → Hair presets** and a hand and arm pose under **Animation → Arms and fingers → Pose presets**; both are kept for every project in the workspace.

Open the project menu and choose **Asset packs**. **Make a pack** lists your presets, the garments in the open character and the materials in your library; tick what to include, name the pack and download it. **Open a pack** checks the file, lists what it holds and adds what you tick. Anything that would replace a preset or material you already have starts unticked. Garments are added to the open character.

A pack holds up to 200 items and 256 MB. Hair presets name a style in the hair library rather than carrying the hair itself, so they work for anyone with the same library installed.

The first format supports up to 512 files, 200 MiB each, 256 MiB total and 4 MiB of metadata. During import, Forma3D writes incoming assets to temporary files and verifies each one before adding the project. Notes, undo history, credentials, generation tasks and application preferences stay local. Studio templates, library hair and studio-derived rigs cannot travel. Hide those placements or use standalone models. Keep regular workspace backups for the complete history. The earlier workflow ZIP remains a separate review export.

### Develop from source on two PCs

Keep a separate checkout on each PC's local disk. On the second PC, install Git and Node.js 24. From a local parent folder, run `git clone -b main "<repository or bundle path>" Forma3D`, then `cd Forma3D` and follow [Run from source](#run-from-source). The first dependency install needs registry access or a populated npm cache. Set the Git author name and email in each checkout before committing.

A Git bundle is a snapshot with commit history and author details. For ongoing work with a shared repository, run `git pull --ff-only` before editing and push reviewed commits to that repository before switching PCs. Rebuild after pulling changes. Projects, local assets, generated exports, settings and keys stay on the computer that created them. Configure Blender and storage independently on each PC.

### Try an Unreal Engine handoff

For a GLB prop, create an **Object** project and import [Scout.glb](examples/Scout.glb). Adjust the pivot, tint or stretch. Choose **Settings → Game Development → Unreal Engine 5** and save. In **Export**, select **Game asset (.glb + .forma.json)** and click **Save game asset**. Both files go into a fresh local folder. Review the [handoff settings](docs/settings.md#game-development) before importing the GLB into a test project. This route also supports environments, local walks and individual video takes.

Choose **Inspect model** before saving to review triangle count, textures, materials, size, origin and skeleton data. The checks use the selected profile's targets. After saving, **Inspect game files** opens the actual output. You can orbit the main mesh while the other levels of detail and collision mesh load. Each level becomes selectable when ready. A warning identifies any file that failed to load. If a GLB has animations, choose a clip and play, pause or scrub it without losing your camera angle. Facial takes can use animated blendshapes alone. A walk needs a skeleton and animation. Each level of detail has its own texture and normal checks. Select a warning to view the affected mesh.

**Keep imported animations** preserves supported rigid position, rotation and scale clips when exporting props or a Blender + Unreal scene package. A baked timeline plays the first supported clip per prop part alongside any rotation loop. Review the list of skipped clips before saving. A clip with unsupported channels is skipped in full. Clear the option for a static copy and disable any separate rotation loop.

Switch between available LODs at the same camera angle, turn on the collision box, or switch shading to wireframe or normals. The viewer compares each LOD's bounds to LOD 0 with a tolerance of 0.5% per axis or 0.1 mm, whichever is greater. Inspection links expire after 15 minutes, a server restart or eviction by newer exports. Verify the result in the target editor.

For a complete layout, choose **Export → Blender + Unreal scene package (.zip)** in a scene. **Before you export** lists incompatible placements together. Choose **Select** by a name to go to the item, then hide it or fix the source and refresh the copy. Staged motion and Director shots automatically enable **Bake the full timeline**. For a simple walk, spin or take, you can choose whether to bake it.

Extract the ZIP. Run `ImportBlender.py` in Blender 5.2 or `ImportForma.py` in Unreal Editor 5.7 to place the visible assets and create animation and camera tracks. The GLBs carry local motion. `Scene.forma.json` supplies world movement, interactions and camera cuts. Keep the files together. See the [import guide](docs/unreal-import.md) for setup, timing and limits.

Under **Settings → Game Development → Local PBR materials**, replacing a scan opens a side-by-side preview under the same light at the same physical width. Change **Sample width** or **Side light** to check texture scale and relief. Both samples update together in the background. For a normal map imported from an image, toggle **DirectX normal map** to flip the proposed green channel. Choose **Replace** to save the previewed maps or **Keep current** to leave the library unchanged.

For an FBX via Blender, follow these steps.

Start with [Scout](#try-the-included-character). Choose **Export → Save Blender copy**, open the saved `.blend` and select the meshes you want. In Blender, use **File → Export → FBX** with **Selected Objects**. For a static prop, export meshes with animation off. For a rigged character, include the armature and any animation you want to test. Import the FBX into a test folder in Unreal Editor. Check scale, facing direction, pivot and materials before using it in a level. For a character, also check the skeleton and play the imported animation.

## Create an object

On an imported GLB, click a surface or choose a **Material slot**. **Highlight** locates the selected material. Use **Matte**, **Metal** or **Neon** as a starting point, then adjust base color, roughness, metalness, emissive color and glow. Individual overrides take precedence over shared values. **Reset material** clears the current overrides. A slot shared by several surfaces affects all of them.

With UVs on every surface in a slot, add or replace a base color texture with a PNG or JPEG up to 20 MB and 8192 pixels per side. This creates an alternate GLB and keeps the previous file. Include hidden parts when saving a portable project if you want to retain both. Cleanup can reorder materials. Check the cleanup preview for overrides that cannot be matched by name.

1. Choose **New project → Object mode**, enter a name, and click **Create object project**. Object projects start with an empty scene. Existing characters keep their original workflow.
2. To work offline, drag in a self-contained GLB, a plain OBJ, a VRM avatar or a USD file (USDZ, USDA, USDC). VRM and USD files are converted to GLB once, when you add them, and appear with a `.glb` name. Pictures a USD file keeps in separate files are left out, so use USDZ to bring textures along. For GLBs, review the local [cleanup report](docs/settings.md#model-cleanup) and choose **Add cleaned copy** or **Use original**. Use **Add photos** to save local references. Switch between **Reference** and **3D model** to check your work.
3. To generate a textured GLB, add a Meshy or Tripo3D key in **Settings → API keys**, turn off **Local-only mode** and save. Choose **Generate object from photo**. Select a PNG, JPEG or WebP up to 20 MB, use a saved reference, or choose **Multiple views**. Show the entire object against a plain background.
4. Check the preview and provider before confirming the image upload and credit charge. When the task finishes, click **Add to project**. Reopen **Generate object from photo → Recent tasks** to resume a pending task without paying for a new one.

Each result is a separate object. Select it in **Objects** to move, rotate or scale it. **Modifiers** is a list of steps you can change, reorder, switch off or remove at any time: **Stretch** resizes along each axis, **Mirror** flips the model or adds a mirrored side, **Pattern** repeats it in a row with a gap, and **Align** rests the result on the origin. The steps run from top to bottom, up to 8 steps and 128 copies, and the imported file is never changed. Copies appear in scenes, Blender projects and game assets. Copies of a part that has its own imported animation stay still. **Material** lets you tint the existing texture and override roughness and metalness. **Pivot & motion** sets the local rotation center and a six-second rotation loop for each part. A moving part needs its own mesh file. Changing the scale or stretch fits the visible assembly at your current viewing angle and resets zoom to 100%. Use **Recenter model** after moving a part or changing its pivot.

Use the download icon next to the filename for the original model. **Settings → Graphics → WebGPU (experimental)** draws the 3D views and previews with WebGPU when the computer supports it, and falls back to WebGL when it does not. **Export → Game asset → Other formats** downloads the same model as **USDZ**. For a rigged walk or video take it also offers **VRM**, a VRM 1.0 avatar with the body and its skeleton but no movement, once you enter an author. The same **Download VRM** button appears under **Auto-rig body** after you add a rigged copy. The avatar is saved resting with its arms straight out, as the format expects. A USDZ copy of a rigged body is saved standing still, without its skeleton. **Export → Save Blender copy** includes edits and rotation loops on visible objects. PNG renders show the starting pose. The workflow ZIP includes settings, original assets, hidden objects and reference photos.

## Generate from multiple photos

Choose **Multiple views** in the object, head or body generator. Supply a front photo and one to three more angles of the same subject. Keep the pose, framing and lighting consistent. Use a full-length A-pose for bodies.

Select several files together to fill empty slots in order, or choose **Front**, **Left**, **Back** and **Right** individually. For a front and back pair, leave both side slots empty. Drag thumbnails or use **Move or swap** to correct the order. You can also pick reference photos already saved in the project. The input limit is 20 MB per file. Forma3D resizes large images to a maximum of 2,048 pixels on the longest side and may ask for a smaller image if the encoded PNG exceeds the request limit.

Review the previews and provider before confirming. Forma3D sends the selected photos for one paid generation. Changing a photo, angle or provider clears the confirmation. **Recent tasks** shows the number of views and lets you resume a task. If a submission was interrupted, check your provider’s dashboard before submitting again.

## Create an environment

1. Choose **New project → Environment mode** and pick **Room** or **Terrain**. These environments are generated locally from editable measurements and colors. They work offline without API keys.
2. Pick a preset, then adjust the dimensions in metres. A different preset or a reset asks before replacing the layout. Cancel or press Escape to keep your work. Undo restores the previous layout after you apply a preset. Changing room finishes, ground color, foliage or the door angle keeps the existing geometry.
   For a room, leave **Doorway** on to keep the opening, then enable **Hinged door** to add a door. **Opening angle** goes from 0° closed to 90° open. Existing rooms keep their original openings. For terrain, adjust hill height, trees, rocks and colors. **New seed** gives a different layout with the same settings. The center stays clear for characters.
3. Use **Add to scene** to place the environment with your assets. The first environment and first character both start at the origin. Additional environments start beside the existing ones. Drag props onto terrain or use **Snap to ground** after moving them. This places the bottom of the model at the surface height below its origin.
4. **Download GLB** saves the geometry and materials in one file. **Export** also supports an editable Blender file, a PNG render and a workflow ZIP. The workspace stores the settings, so changing a slider does not create new mesh files.

## Build a scene

Search the asset library by project or visible part filename. Click a matching filename to add just that part. Shift-click visible objects in the scene or the list to move them together. The first selection anchors snapping. Undo restores the entire group in one step.

Select a placement and expand **Snapping** to set grid and rotation steps. Both start off. **Snap to surface** previews the selected item over the top of another visible object. Click to place or press Escape to cancel. For room floors and terrain, use **Snap to ground**.

**Align & measure** aligns visible edges or centers along one axis. The ruler measures the distance between origins in metres. **Duplicate pattern** creates a row along an axis or a circle around the original on the XZ plane. The copy count excludes the original. Undo removes the whole pattern in one step.

1. Choose **New project → Scene mode**, name the scene and select **Create scene**. You can also open the project menu on a character, object or environment and choose **Add to scene** to send it to a new or existing scene.
2. **Asset library** lists usable characters, objects and environments from the current workspace. Generated models appear once you add them to a project. Click an asset for automatic spacing or drag it onto the floor. Expand an object with several visible parts to use just one. **Import asset** creates a reusable project from a GLB or OBJ and places it in the scene.
3. Select a model in the viewport or the scene list. Use **Move**, **Rotate** and **Scale**, or type exact values in the inspector. Position uses metres with Y up. **Snap to floor** places the lowest point on the grid. Double-click a list entry to focus it. Drag an empty area to orbit, scroll to zoom and use **Recenter scene** to frame everything.
4. **Duplicate** (Ctrl+D) creates another independent copy. Forma3D draws matching opaque parts of repeated static props together. You can still select, move and recolor each copy independently. **Remove** (Delete) affects just that placement. Use **Open source** to edit the original, then return through the project menu. **Refresh copy** applies those changes to one placement while retaining its transform. Other copies keep their saved appearance. Undo, redo and named versions work per scene.
5. Use **Lighting** and **Render** to save a PNG from the current camera, or **Export → Save Blender copy** for an editable scene. Only visible items are rendered or exported to Blender. **Workflow package** saves the layout and imported files, including hidden placements. Local studio assets stay in Forma3D.

Open **Saved cameras** below the scene list, name the current view and choose **Save view**. Choose its name in the list or camera menu to restore the position, aim, field of view and aspect ratio. The editor fits the saved frame inside the window. An asterisk means you moved the camera. **Recenter scene** recalls the saved view, and **Fit scene** returns to the full viewport. Saved views travel with portable projects. In Blender, each camera has a linked scene with its own frame dimensions. The original render view stays active. The Unreal ZIP records camera transforms, field of view and dimensions in `Scene.forma.json`.

Scenes hold up to 32 placements. Blender supports up to 100 visible imported parts and a combined four studio characters or standalone library hairstyles. Studio characters use the selected display pose. For typed transforms, press Enter or leave the field to commit one undo step. Escape discards the draft.

Use **Play** to preview Forma3D walks and object rotation loops. Pause or drag the scene timeline, then choose **Render → Current frame** for a still at that time. **Start frame** remains the default. Scenes with visible video takes or unsupported animation can only render the start. Open **Render** on the same project to cancel a queued or running image. Finished PNGs stay in the export folder.

**Export** shows the estimated size of a Blender copy or PNG and available disk space. Use **Change folders** to open **Settings → Storage**. Forma3D checks space again when each job reaches the front of the queue.

### Animate a character from a video

**Video capture is optional.** To create new takes, put one or more [approved MediaPipe models](THIRD_PARTY_NOTICES.md#optional-local-tracking-models) in one local folder. In **Settings → Assets**, choose **Tracking model folder**, select **Check tracking models**, then **Save changes**. The installed app verifies the files in place without a download or rebuild. Missing or unverified models disable only the tracks that need them. Use **Check again** in the capture dialog after replacing a file. Existing takes play without the models. **Animation → Add motion video** adds a reference. Use **Video to animation** in a scene to create a take.

Before you start a take, Forma3D checks the original imported rig for body joints, facial shapes, fingers and speech controls. The capture dialog lists skipped tracks and disables options that cannot bind. Choose any of the supported tracks.

Use your own video. For a talking close-up, turn off **Body movement** and **Finger tracking**. For face and hand motion, turn off **Body movement**. Full-body clips work with the default settings. The [three test clips](docs/native-tests.md#check-video-to-animation) are local fixtures and are optional for normal use.

1. In **Scene mode**, select a visible character. Choose **Video to animation → Choose video** and open a clip your browser can play, such as an MP4 or WebM. Film one person with a steady camera and good lighting.
2. Choose what to track. **Facial expressions** follows the brows, eyelids, cheeks and smiles. **Lip sync** adds speech articulation and enables **Tongue motion** and **Audio assist**. For body motion, keep the performer in view from head to toe. For close-ups, disable body motion. Set **Start** and **End** to select 0.5–30 seconds. Choose **Preview clip**, then **Generate animation**.
3. Play, pause or drag the timeline. With the slider focused, use the left and right arrow keys to step by one sample. Set **Take start (s)** for each character. The first pose holds until the take starts and the last pose holds until the final visible take ends. A three-second take at zero and a two-second reply at 2.5 seconds give a 4.5-second loop. Blender copies retain the offsets in editable animation strips.
4. Choose **Animated GLB** to download the character and motion, or **Export → Save Blender copy** to keep the scene placements and animated rigs. **Replace animation** changes one take. **Remove animation** restores that copy's original appearance and enables **Refresh copy**. The library project stays unchanged.

When capturing facial expressions or speech, the whole take uses 24 samples per second. Other takes use 12. **Face close-up** in the camera menu frames the selected Forma3D character. The overlay draws selected contours while the tracker uses the full face for expressions and speech. With a single rigged hand, Forma3D checks that wrist first and expands the search if needed. The saved animation can omit repeated keys inside an exact hold. Its start, end and motion timing stay the same. The tracking percentages show how often the feature was visible. **Not seen** means no usable detections for that part. **No rig** means the character lacks compatible controls for the detected motion.

Body tracking fills gaps of up to 0.75 seconds when at least 65% of the frames are tracked. A longer gap or lower coverage stops capture. Pick a missed range and choose **Jump to gap**, **End before** or **Start after** to review and trim the source clip. Times include the original trim start. After a successful capture, the take's **Jump to gap** list lets you inspect filled frames in the scene.

**Audio assist** uses sound energy, voicing and consonant cues alongside the visible lip gap and shape. Keep one speaker in view. Turn audio assist off for a soundtrack that doesn't match the speaker. Silent clips, files over 128 MiB or five minutes, and unsupported audio formats use visual timing. The tracker needs a visible face even with audio.

Use the timeline speaker button to hear the original sound on audio-assisted takes while the scene is open. Sound starts muted. Reloading or leaving the scene releases the source. Select the character, choose **Reconnect audio**, pick the original clip and choose **Play with audio**. New takes remember the trim. For older takes, set **Source start (s)** first. Forma3D saves the animated GLB, numeric timing and tracking coverage. The original video, audio, file path and detected points stay out of the take. Processing runs locally without an API key or Blender. Choose **Solo** to hear only the selected speaker while the other actors keep moving. Choose **Restore mix** to hear all linked voices at the same point in the scene.

If a detailed character skips frames during playback, try **Settings → Graphics → Viewport quality → Performance** and turn off **Shadows**. You can also pause and step through the lip movements with the arrow keys. Viewport quality does not affect the captured animation or the exported keys.

Use a locally generated Forma3D body, a Forma3D or Brandon walk, the Studio character, or a self-contained humanoid GLB with a compatible skeleton (including common Mixamo names). For imports, choose **Character** and use one visible **Body**. Static photo-generated models need a rig first. Separate imported pieces return when you remove the take. Studio hair and joint bends are approximated for the portable rig.

Forma3D bodies and Studio characters have 44 facial controls and an automatic correction that opens the mouth lining. The lips can press, roll, round and shift independently of the jaw. Tongue lift, lowering, extension and lateral motion use separate shape keys. The tracker estimates these movements from visible mouth colors, opening and closing, and available speech cues. It cannot reliably recover tongue positions hidden by teeth or lips. When editing the exported shape keys by hand, keep `lipAperture` at zero with closed lips and raise it to one as the lips part.

New captures measure eyelid and lip spacing in the video and damp small movements when the face is distant. Existing animated copies keep their original motion. To use the updated expressions, choose **Replace animation** and select the source clip again.

Forma3D binds three joints per digit on both hands. Imported characters use their own named facial blendshapes (such as `jawOpen`, `eyeBlinkLeft`, `tongueUp`, `tongueDown`, `tongueOut`, `tongueLeft` and `tongueRight`) and finger joints (such as `LeftHandIndex1` through `LeftHandIndex3`). Rigs without jaw controls can use matching speech poses such as `viseme_aa`, `viseme_PP` and `viseme_SS`. With body movement off, a GLB with named facial shapes can play a facial performance without a body skeleton.

Keep the face and fingers large enough to see, with the hands clear of the face. Mirrored footage can swap sides. Occlusions, very quick blinks, extreme mouth shapes and deep bends can cause missed movement or visible seams. Finger tracking transfers curls and spread relative to the palm. Wrist rotation, airborne jumps and travel across the floor are outside this capture mode.

## Create a body

Open **Body & outfit → Create body locally**. Blank characters also have **Create character offline** under **Head sculpt** and **Appearance**. Choose a head shape, hairstyle, outfit, colors and proportions. Drag to rotate the preview, then select **Add to character**. Forma3D saves a clothed adult in an A-pose as a static GLB with its settings. This works offline without a photo, key, Blender installation or credits. Generating again hides the previous body and keeps it in the project. Starting from the Brandon template creates a separate character.

Closing a changed design or pressing Escape offers **Keep editing** and **Discard**. After **Reset all**, use **Undo reset** before making another edit to recover the previous settings.

**Mesh detail** starts on **Detailed** for new characters and legacy projects. Choose **Game** to see a live triangle count for the lighter body. For example, Tapered, Curls and Track jacket at the default proportions use 53,844 triangles in Game and 208,980 in Detailed. Select a saved body in the file list to switch versions. **Rig and walk** uses the selected body.

For a close-up, choose **Portrait**. Drag to inspect the curved cornea, wet eyelid margins, iris detail and fine hairs along the forehead, cheeks and chin. Choose **Full body** to check the outfit. A character with Oval, Close crop and Track jacket has 388,606 triangles. Check the live count before using the character in a game.

In new Portraits the editor traces a ray through the front and back of a curved cornea to a flat iris. A narrow strip of lower roughness follows the eyelids. Standard GLB viewers and Blender use the colored iris and pupil geometry as a fallback. Existing projects retain their saved geometry and maps.

Each head shape has a distinct brow line, nose alignment, cheek contour, lip tilt and jaw. Changing height or recoloring the character preserves those differences. Hair grows in groups of varied lengths and directions. Changing hair color keeps the same locks.

New Portraits store a skin scattering mask on the surface. It moves with the character, including the eyelids and lips. The editor approximates how the skin diffuses light in real time. Blender uses the mask with its Burley subsurface model. The face maps still control pigment, pore normals and roughness. Other GLB viewers may ignore the custom `_FORMA_SSS` attribute.

In **Head → Expression preview**, try Smile, Focus, Surprise, Concern, Puff cheeks or Blink. Move **Intensity** to inspect intermediate poses. Turn the face to the side to see how a smile gathers the cheek under the lower lid. Switching sections clears the pose. **Add to character** saves the neutral body even if a preview is active.

The preview, facial takes and Unreal export use the same facial blend shapes. The shapes approximate muscle actions, including brow compression, a cheek lift, a fold alongside the nose and chin movement. A facial take can drive each side separately. The preview adds no keyframes to your project.

Portrait previews use 512 × 512 skin maps. Adjusting height scales the existing preview. Build and shoulder edits reuse the head and hair. Shoulder edits also keep the lower body. Hair, skin, eye and clothing colors update without rebuilding the mesh. Forma3D prepares each expression the first time you use it. **Add to character** saves the neutral body at its chosen height and bakes three 4096 × 4096 PNGs into each new Portrait GLB. The head and lids share a base color map tinted to your chosen complexion, a tangent-space normal map for pores and a packed map with roughness in green. The UV seam runs behind the head. The generator varies pigmentation, fine lines and pore depth across the skin. Forma3D preserves the PNGs through its local 52-bone walk and facial retargeting. Choose **Lighting → Photo** in the editor to match the preview lighting. Blender adds lip grain and skin diffusion when rendering or saving a Blender copy.

### Export a Portrait to Unreal

1. Open the original, visible Portrait body in **Body & outfit**. Use **Export → Unreal character (.zip) → Download Unreal ZIP**. This requires local Blender 5.2. The download uses the saved A-pose body at its original size. It excludes scene transforms, later outfit overrides, separate attachments and motion. A walk or video take has combined the hair with the body, so return to the source character first.
2. Extract into its own folder. Enable **Import Morph Targets** on the 52-bone skeletal FBX. Each hand has five chains with three bones apiece. Set up the three maps for the FaceSkin material and use the linear colors in `Portrait.json` for other slots. Follow [Import.txt](worker/portrait_import.txt) for the full import settings. The OpenGL normal map needs **Flip Green Channel** in Unreal.
3. For a kit with `eyeOptics` in `Portrait.json`, use the supplied `Cornea.hlsl` on both Iris and Pupil and `TearFilm.hlsl` on Sclera. Follow the Custom node connections in `Import.txt`. Test from a three-quarter view with OpticalStrength at 0 and 1.
4. For a character with hair, import the Alembic curves with identity rotation and scale. The FBX keeps only the scalp cap for binding. Create a Groom Binding with that skeletal mesh as the target, then attach the groom and binding to the mesh. Bald characters omit the Alembic file. Test hair movement and the triangle budget in your own scene.

For skin, import vertex colors with **Replace**. Create the **Subsurface Profile** from `subsurfaceProfile` in `Portrait.json`. Assign it to FaceSkin, Skin and Lips, keep these materials opaque and connect Vertex Color A to Opacity for scattering strength. The raw ZIP includes these settings in `Import.txt`. You create the profile and materials in Unreal.

Open **Morph Target Previewer** in Unreal's Skeletal Mesh Editor. Try `mouthSmileLeft` with `cheekSquintLeft` or set `jawOpen` to 0.5 and `lipAperture` to 1 to see the teeth. Set all weights to zero to return to neutral. The `morphTargets` list in `Portrait.json` names the exported controls.

Older saved Portrait bodies retain their geometry. The Unreal exporter can derive missing maps from their original vertex colors and uses uniform scattering within each skin material when the mask is absent. Generate a fresh Portrait for the latest face, skin and hair. Use **Game asset** for an existing animation. The Unreal character ZIP contains the neutral rig.

**Model cleanup** runs in local Blender 5.2 for compatible imported GLBs and completed Meshy or Tripo3D tasks. Use the two switches under **Settings → Game Development** to control the sources independently. For a previously imported GLB, select the original and choose **Clean up model**. When reviewing a local import, switch between **Before** and **After** to compare both meshes with the same camera, zoom and lights. Use **Wireframe** to inspect the edges. [Cleanup and optional game files](docs/settings.md#model-cleanup) explains how to adjust the profile and compare versions.

For optional image generation, open **Settings → API keys** and add your Meshy or Tripo3D key. You can also set `MESHY_API_KEY` or `TRIPO_API_KEY` before starting the server. Turn off **Local-only mode**, save changes and test the key. Under **Head sculpt** or **Body & outfit**, choose **Generate head from image** or **Generate body from image**. Review the image and provider before confirming the upload and credit charge. Return to **Recent tasks** to resume an existing job or add its GLB to the character.

### Rig a local body

Choose **Rig and walk** under **Body & outfit** or **Rig & physics**. Forma3D opens a separate character in **Motion**. Drag the preview to rotate, pause or scrub the timeline, or download the animated GLB. The original body and other project parts stay where they are.

- **Brandon · BodyRig** requires the local studio template and Blender 5.2. It fits the saved body to a copy of Brandon’s armature and selects `walk_forward_in_place`. The full, editable Blender file is saved to the export folder during rigging. Its 46 original actions remain available. The separate **Sole contact** action on **Forma3D | Height and floor** is specific to this walk. Clear that parent action before switching moves. The editor uses a baked GLB with only the weighted joints. Exporting that GLB again gives the playback skeleton.
- **Forma3D · 52 bones** builds a 1.1-second walk cycle in the browser with relaxed, moving fingers.

For a longer take, open **Body & outfit → Arms and fingers → Create performance**. Each side has its own pose keys. Choose **Custom pose** to move the shoulder, elbow, wrist, thumb and each finger. **Fingers only** keeps the automatic arm swing. The new character opens in **Motion** with an eight-second loop. The neutral source and original walks remain available. See [Hand animation](docs/realism.md#animate-arms-hands-and-fingers) for scans, Studio characters, imports and scene placements.

Both walk presets use the generated body’s proportions and clothing. To capture facial expressions or individual finger motion, place the walking character in a scene and use **Video to animation**.

In **Motion**, turn on **Skeleton** to see the joints over the walking character. Pause and scrub the timeline, drag to orbit, or choose **Front**, **Profile**, **Back** or **Upper body**. Gold marks the spine and head, cyan the character’s left and coral the right. The overlay follows the animated skinning joints and leaves the saved mesh and motion untouched.

## Compare facial expressions

Open **Create body locally → Portrait → Head → Compare expressions**. Choose expressions and set their intensity beside a neutral reference. The sheet reuses unchanged images as you add or remove expressions. **Save PNG** creates a labeled contact sheet at the current camera angle. Closing the sheet restores the prior preview. The character still saves in a neutral pose.

## Try the included character

The quickest way is the guide. On a new workspace, Forma3D offers **Try the sample**. It adds Scout as a character project and shows four short steps: look around, turn Scout, save a version and open Export. Each step ticks itself when you do it. Close the guide at any time. Afterwards, **Open the Scout sample** in the project list adds a fresh copy. The guide's progress is kept in your browser and nothing about it is written to the project.

To do the same by hand:

1. From a blank character, open **Body & outfit**. Leave **Part or reference** set to **Body**.
2. Click **Import files** and open [Scout.glb](examples/Scout.glb). Drag to orbit and use the wheel to zoom.
3. In **Fit part**, set the Y rotation to 18°. Wait for **Saved locally**, then refresh. The character and rotation should return.
4. With Blender installed, choose **Export → Save Blender copy**. For a still, choose **Render → Preview → Render image**.

![Scout in the character editor](examples/Scout.png)

When you import several files, a failed file leaves the rest of the batch running. **Retry failed files** repeats just the failed imports. Use **Choose replacement** for a corrected local file.

To start over, choose **New project → Character mode**. Use **Project settings** in the project menu to rename a project and manage files. **History** saves named versions. Use **Undo** on the removal notice to put a deleted version back in its original position without changing your design. **Compare** lets you inspect changes against another version or a reference image and restores the saved camera when the reference opens.

## Files and privacy

- Import a self-contained GLB or a plain OBJ without an external material library. A GLB compressed with Draco or meshopt, or with KTX2 textures, is converted to an ordinary GLB as it is added, so it takes more disk space than the file you chose. KTX2 textures become PNG images at full size, up to 8192 pixels a side. **Reduce detail** in the Transform panel lowers a GLB's triangle count: drag the slider, read the exact count the copy will have, and add it. The original stays in the project, hidden. Vertices that remain keep their exact positions, texture coordinates and skin weights. The editor also accepts PNG, JPEG, WebP, MP4 and WebM references. The upload limit is 200 MB per file.
- Back up the entire active project folder (initially `data/`) together. It contains the workspace, revisions and uploaded files. Detaching a file leaves its local copy available to older versions.
- Keep backups private. The installation's `data/` folder can also contain settings and saved Windows credentials. Local-only mode blocks online generation and key checks. Forma3D checks for updates only if you turn on **Settings → Privacy → Check for updates**. It leaves permissions for [connected apps](docs/mcp.md) under **Settings → Privacy → Local app access**. Even a read-only client can access previews and model links. Keep HTTP bridge tokens and terminal captures private.
- Blender scenes and PNGs go to `exports/` by default. A workflow ZIP includes attached files, including hidden variants. Review it before sharing.
- This checkout works without the private studio template, motion clips, reference images, fitting data or hair library. Controls for unavailable assets stay hidden. If a saved character needs missing assets, open **Version history** and choose **Open as a copy** on a compatible version. The original stays intact. You can also restore the local pack and rebuild.
- Use trusted inputs. Imported meshes remain separate objects. The walk tool only rigs bodies made by Forma3D’s local generator. Cloth simulation requires other tools.

## Connect other apps

The optional [Model Context Protocol server](docs/mcp.md) lets local apps browse the asset library, read scene layouts, list characters, search hairstyles and check exports. With writes enabled, trusted apps can also [create scenes and place assets](docs/mcp.md#assemble-a-scene), create variants, edit settings and start Blender jobs. Start Forma3D as usual, then run `node server/mcp.mjs --config` in this folder to print a read-only client configuration.

## Development

Run `npm test` for the portable Node suite. Use `npm run test:full` only on a machine with the studio assets. The [Blender and native checks](docs/native-tests.md) use synthetic fixtures. Rebuild after editing the frontend and restart the server after changing server code.

The local build copies `public/` into `dist/` and bundles installed tracking models. Build distributable files only from a clean source checkout without those local files.

Git ignores new folders by default. When adding a source directory, review its contents and explicitly allow the directory and required file types in [.gitignore](.gitignore). Keep credentials, private libraries, tracking models, game projects, exports and build packages local.

Run `npm run benchmark` after `npm run build` to time the 3D views. It opens sample projects in Microsoft Edge with a disposable data folder. For each one it prints the first and repeat load with their download size, then the time per frame while orbiting, including the graphics card. It also times each preview rebuild while moving sliders in the local body dialog. Add `--out file.json` to keep the result and `--studio` to include the studio character when its library is installed. Compare results only from the same computer.

Run `node tools/check_release.mjs` to check indexed paths against the repository rules, reject links and check local documentation links. In a clean checkout, run `node tools/check_release.mjs --build` after building to check the output and bundled notices too. Review the actual diff and sample metadata before publishing.

## License and credits

Design and development by **bdibranding LLC**. The original Forma3D code, documentation and [Scout sample](examples/README.md#scout) are available under the [MIT License](LICENSE). Copyright © 2026 bdibranding LLC.

The [bdibranding symbol](src/bdibranding-symbol-offwhite.svg) is excluded from the MIT license. © bdibranding LLC. All rights reserved. Third-party software, fonts and optional models retain their own terms. See [third-party notices](THIRD_PARTY_NOTICES.md).
