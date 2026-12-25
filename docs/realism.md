# Direct a realistic shot in Forma3D

Start with a saved camera and a few frames. Keep a clean render for comparison before increasing the sample count, adding a grade or running an AI pass. Existing projects keep their original detail and effects until you change them.

## Animate Juniper or Slate

Juniper and Slate are optional local files and are not part of the repository or its builds. Without them, **Scanned people** explains that they are not installed.

For a scene with both people, choose **Open .forma3d → Scanned people → Juniper and Slate together**. Select **Meet on trail** for a greeting with close-ups and a full-body view, or **Walk together** for a continuous tracking shot. Choose **Import as new copy** to open the eight-second scene in **Director**. Check **Take turns speaking (silent)** for an exchange in which Juniper starts, Slate answers and Juniper responds. Each scene uses about 215 MiB of local storage.

Select a name under **Scene** to edit that person's performance. Each has a separate character in the asset library. In **Walk together**, each person has a separate movement recording that controls the body. Facial expressions, blinking, breathing and individual hand poses can still be changed. **Clear movement** removes the selected person's recording so their body clip takes over.

1. Choose **Open .forma3d → Scanned people** and select **Juniper** or **Slate**. The full model loads locally when you import.
2. For an eight-second forest sequence, select **Portrait scene**, choose **At ease** or **Walk on trail**, then **Import as new copy**. Press Play in **Director**. The opening close-up cuts to a full-body view at 3 seconds and a three-quarter view at 6 seconds.
3. For a standalone loop, choose **Character only**. In **Motion**, use **Face** or **Mouth** to follow the expression, or **Right hand** and **Left hand** to follow either character’s fingers. **Front**, **Profile**, **Back** and **Skeleton** show the body. Scrub near 0.92 seconds for Juniper’s first blink or 1.46 seconds for Slate’s. Use **Download animated GLB** to take the rig and clip into another application.
4. To change an existing person, select the scene instance or open the character’s **Animation** step. Choose settings in **Performance**, then **Apply performance**. For an animated import made before mouth and finger controls, choose **Apply performance** once to upgrade the rig. For an earlier static import, choose **Animate Juniper** or **Animate Slate**. This replaces the selected copy with a new local asset. Other placements keep their own settings. Undo restores the previous version.

### Direct the performance

- **Natural changes** combines glances, a smile, a brief look of concern, and a second response. Choose **Warm smile**, **Attentive**, **Concerned**, or **Neutral** to hold a mood. **Blinking** and **Breathing** are independent. Use **Still body** to isolate the face and breath. For a completely fixed pose, choose **Original scan**. The original portrait has its four-second camera move.
- **Walk on trail** moves the person and camera together in an unedited portrait. The GLB itself walks in place. In a custom scene, animate the person’s path along local +Z. At unit scale, use 4.68 m for Juniper or 4.38 m for Slate over eight seconds. Edited paths and cameras stay in place when changing the body clip.
- In a scene, select the person and switch the camera from **Director** to **Face close-up** or **Follow body**. Both views follow the selected person during playback and scrubbing. Return to **Director** for the saved sequence.
- **Play as character** lets you record movement using the keyboard or a controller. Keeping a recording replaces the path. **Undo** recovers it. The recording controls the body while facial expressions, blinks and breathing continue. **Clear movement** removes the recording and returns to the selected body motion.
- While **Recorded movement** is visible, **Body motion after clearing** sets the loop that will take over when you clear the recording. **Download character loop (.glb)** saves the in-place character animation. Export the scene package to include recorded movement, routes and camera cuts.
- Render a **scene movie** with Blender Cycles at 1920 × 1080 for detailed lighting and skin. The editor approximates scattering and focus. A scene package bakes the path, body, expressions and camera sequence together. The studio lights, forest, saved cameras, focus and cuts remain editable in Forma3D.

### Animate the mouth

Under **Performance → Mouth motion**, choose **Natural** for small movements with each expression, **Talking** for a solo line, **Conversation** for alternating turns, **Laughing** for short bursts or **Closed** to keep the lips together. The loops are silent. For timing based on a voice recording, apply any pending changes, then use **Dialogue to animation** in a scene. On the current rigs, speech controls the lips while the character keeps their breathing, blinks and selected hand poses. Dialogue hand cues affect automatic arms. Choose **Fingers only** to combine a keyed curl with a speech gesture. Check the movement of the lower jaw, lips, teeth and tongue in the **Mouth** view.

### Animate arms, hands and fingers

- **Juniper and Slate** come with both hands rigged on new animated imports. On an older animated Juniper, click **Apply performance** once. On an original scan choose a body motion, then **Animate Juniper** or **Animate Slate**.
- **Local and Studio characters** have the controls in **Body & outfit**, **Rig & physics** and **Animation**. Choose **Arms and fingers → Create performance**. The new character uses the saved local body with its built-in clothing, or a copy of the visible Studio outfit. Additional parts remain on the original. A local walk fits seven strides into eight seconds. A copy made from the Brandon walk fits two repetitions of its original footwork into the same interval.
- **Imported characters** work best as a single humanoid GLB with named arms and all five finger chains on both hands. The performance starts from the bind pose. Existing clips stay in the source. For a static OBJ or GLB, face forward in an A or T pose with the fingers apart. Use **Auto-rig body** for manual joint placement. For fused or missing fingers, use **Build new hands** on the static body and inspect the result before adding the rigged copy.
- **Scene copies** have their own performance. Select one character and use **Animate character**, then **Apply performance** for later edits. The source project and other copies keep their poses. When you capture a video take, the body tracker drives the shoulders and elbows. The wrists keep their keyed rotation. Tracked fingers take over for the samples where they are visible. Hidden fingers follow the saved gesture. A hands-only take keeps the original body motion.

#### Key a gesture in Motion

1. Under **Arms and fingers**, choose **Right** or **Left** from the character’s perspective. **Automatic** follows the body motion. Try **Wave**, **Palm up**, **Point**, **Fist** or **Relaxed** on just one side.
2. Choose **Custom pose** to adjust the shoulder, elbow, palm, wrist, spread and five finger curls. Choose **Fingers only** to keep the arm moving with the body or **Arm only** to keep the default finger motion. **Wrist only** and **Wrist and fingers** leave the shoulder and elbow on automatic. Use **Wrist tilt** for a side-to-side wave.
3. Open **Pose keys**. Set the pose at 0.00 s, then scrub and choose **Add at playhead**, or enter a time and choose **Add key**. Adjust the selected key or choose **Fill selected key** to copy a preset. Each side has its own timing. The last key blends back to the starting pose at 8 s.
4. On a current animated rig, preview the hand or mouth while paused or playing. **Discard changes** restores the saved clip. Choose **Apply performance** before downloading the edited GLB. A scene with recorded movement keeps its route while the new hand animation plays.

### Model details

The animated GLBs retain the full-resolution scan textures, separate hair mesh and source credit. Juniper and Slate each have 54 joints, including three per digit. Both have 31 facial shapes, six eyelid controls, an inner lip surface and nine mouth interior shapes. Each clip lasts eight seconds at 60 Hz. Forma3D and its Blender importer use the skin and roughness attributes. Other GLB viewers use a single fallback roughness on the body.

Juniper’s original hands touched the jeans and Slate’s were joined together. The moving hands, nails, cuffs, exposed sweater and both characters’ mouth interiors are reconstructions. Extreme poses can intersect the body or clothing. Close views can show scan artifacts at hair, eyelids or clothing edges.

The source poses are HSR0015-Body-023 and HSR0042-Body-018, from [Digital Reality Lab’s HSRD-100](https://huggingface.co/datasets/digitalrealitylab/HSRD-100), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [the credits](../THIRD_PARTY_NOTICES.md#scanned-people) when sharing the models or renders.

## Make a character for a close-up

For a ready-made subject, open **Create body locally → Portrait → People** and choose **Mira** or **Elias**. Each starts with Film detail enabled. Switch between them to compare, or choose **Undo** in the People row to recover your design before editing. Adjust the face proportions in **Head → Photo likeness**. The sliders work without photographs. **Add to character** saves a new body with the edited settings.

1. Open **Create body locally**. Set **Mesh detail** to **Portrait** and turn on **Film detail**. Use a three-quarter view to check the brow, nose, cheeks and jaw. Adjust **Feature definition**, **Facial asymmetry** and **Maturity and creases** under **Head → Face and skin**.
2. Set **Freckles**, **Vein visibility** and **Perspiration**. View the face under light from the side to judge pore detail and highlights. Portrait saves use 4096 × 4096 face maps. Blender adds skin scattering and a reflective layer for moisture.
3. Under **Hair → Strand detail**, set the fine strands, flyaways, brows and lashes. Select a facial hair style. Save a local body and add it to a scene. The extra strands use narrow mesh strips with anchored roots. These controls apply to bodies generated with Film detail. Imported characters retain their own geometry.
4. With a rigged actor selected, open **Actor physics** and enable it. Check one stride with **Foot planting** and **Slope response**, then adjust **Weight transfer**, **Landing bend** and **Muscle flex**. Hip, knee and ankle joints are required for foot controls. Flex uses joint deformation. The controls approximate contact and muscle volume.
5. For loose garments and hair, enable **Simulate motion** in the hair and cloth panel, then **Approximate body collisions**. Inspect rapid turns and raised arms for penetration. Blender can replay sampled guide movement. The additional vertex contact pass is specific to the editor and its **Render movie** output.

## Dress the scene

- Go to **Settings → Game Development → Local PBR materials → Scanned surfaces · 2K**. Select forest floor, leather, timber, fabric or rusty metal. Each includes color, normal, roughness and ambient occlusion maps. Texture baking uses one tile per surface type in this workspace. Export a custom tile before replacing it if you will need it again.
- Under **Environment**, enable **Film set detail**. Terrain adds a textured floor, a winding clearing, grass, ferns, fallen leaves and branch detail. Room adds scanned wood and ceiling beams with iron brackets. **Add to scene** or refresh an existing placement. More trees add more geometry. Use a small test area first.
- In an object project, choose **Scanned objects → Add Rock 07**. Place it in the scene, then vary scale and rotation across copies.
- In **Lighting and weather**, select **Enable scene effects**. Pick **Rain** and turn on **Surface weather and wind**. Set the duration, intensity and foliage wind. Play the scene to see the change from dry to wet. Ground, fabric and glass use material or mesh names to identify surfaces. Use descriptive names such as Ground or Window glass for imported props. Wetness is a shading effect. The preview and Cycles use different shaders.
- For raking light, start around 8 a.m. with low clouds and a little mist. A local HDR selected in the editor lasts for the open session. Select the HDR separately for a Cycles render.
- For a studio portrait, place the key light slightly above eye level and off to one side. Try a **Cycles radius** of 0.3 m to soften shadows on the nose and cheeks. A smaller light makes a sharper shadow and a smaller highlight in the eyes. This control affects Cycles output.

## Frame, render and compare

1. Save a camera. Add the camera to Director for cuts, traveling shots or a focus target. **Cinema camera → Enable film look** offers a lens override across the sequence, exposure, handheld motion, distortion, vignette, grain and a color grade. **As framed** restores the stored fields of view. A 50 mm lens uses a 20.25 mm sensor height. Set handheld to zero for a locked shot.
2. Open **Export → Cycles animation** with Blender 5.2 available locally. Choose the long edge, samples, shutter angle and inclusive frame range, starting at frame 0. Try **First frame only** at 640 px and 8 samples. Check a few moving frames at 48 samples, then raise the resolution and use 128 samples for the final pass. A 180° shutter exposes for half a frame.
3. Keep Forma3D running. You can close and reopen the export panel to check progress. Completed PNGs remain in a new folder under the workspace exports. **Download WebM** encodes a silent movie. A cancelled job keeps its completed frames. The local Cycles package is limited to 256 MiB. Hide unused objects if necessary. Studio characters and library hair require a compatible local GLB or a baked take for this path.
4. To adjust the scene in Blender, use **Blender + Unreal scene package** and follow [the import guide](unreal-import.md). The two renderers have different lighting and material models. Check the actual Cycles frames before rendering an entire sequence.

## Optional AI finishing

**Render movie → Local AI enhancement · 2×** runs a bundled neural upscaler locally, one frame at a time. Compare hair edges, text and small facial features across neighboring frames. A short test helps catch flicker. A completed Cycles job also offers **AI finishing** for the WebM download at supported resolutions.

For a generative pass, select **Wan video-to-video kit** in the movie format menu or under Cycles **AI finishing**. Choose 2–81 frames from one continuous shot. Describe the desired lighting and surface detail. Keep strength low to retain the input motion. The ZIP contains the original PNGs, Take.json, Enhance.py and setup instructions. No frames are uploaded.

Extract the ZIP in a new folder. Run `python Enhance.py --validate` there to check its frame names, dimensions and settings. Inference requires a CUDA-capable Python environment and separate local Wan 2.1 T2V 1.3B Diffusers weights. Follow README.txt in the kit for the dependencies and model path. The runner works offline, scales the input to fit within 832 × 480 or its portrait equivalent and writes a new sequence and silent MP4. Inspect generated faces, hands and camera motion for drift. The original take stays available.
