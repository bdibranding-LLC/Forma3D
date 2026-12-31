# Create a character and direct a shot in Forma3D

For a quick test, place a generated walk in a scene, select it, open **Path & foot contact** and choose **Step forward**. Save one camera at the starting position and another at the destination. Add both to **Camera sequence**, set the first shot to **Smooth**, then choose **Preview cuts** and play. Use **Render movie** at 320 × 180 for a small test.

## Prepare the character

1. **Photo likeness** is under **Local body → Portrait → Head**. Load a clear, neutral front view and optionally a three-quarter side view, then select **Fit from photos**. Use one face per image. A strict profile can hide needed landmarks. A front photo updates jaw, cheek and chin widths while keeping your current nose projection, chin projection and forehead slope. Add a side photo to estimate those three depth controls too. Use **Remove side photo** before refitting if you want to keep the previous depth. You can adjust all six sliders before building the character. The fit stores proportions only. The source photos and detected points stay out of the saved fit.
2. **Auto-rig body** works on a visible static Body OBJ or self-contained GLB. Choose a symmetric, upright humanoid with arms apart. Face it forward, select A or T pose and align the guides. Check the shoulders, elbows and knees with **Test bend**. Open hands receive finger joints automatically. For fused or missing fingers, choose **Build new hands**, set the color and size, then check **Right hand** and **Left hand** in the rig view. The replacement starts at each wrist guide. **Add rigged copy** keeps the source. The base skeleton has 22 joints and each fitted hand adds 15. **Download rigged GLB** exports the rig. Use [Arms and fingers](realism.md#animate-arms-hands-and-fingers) to key a performance.
3. **Garment designer** adjusts length, fit, layer clearance, fabric and roughness. Local body settings shape the generated outfit. For a visible imported top or trousers, use **Check pose clipping** on each pose you care about. It samples visible surfaces, so open meshes and small intersections can escape detection. **Download garment GLB** bakes the visible garment at its current pose. Blender character copies retain the imported garment's original cut.

## Stage a performance

4. **Animation layers** lists available Forma walks and video takes. **Keep this take before replacing** preserves a take for reuse. Append a clip or layer it at the playhead. Drag a clip or use the arrow keys to change its start. Set trims, speed, fades, weight and the body, face or hands layer. **Blend with previous** overlaps the clips. Use **Pose keys** to adjust local joint rotations at chosen times. The target needs compatible bone or facial morph names. Dialogue follows the base video take.
5. In **Path & foot contact**, add position and turn keys. Offsets use metres relative to the actor placement. **Step forward** adds a stride and **Follow terrain · Foot IK** adjusts legs to the environment under each foot. Tune ankle height for footwear. Pair a path with a walk clip for a walking gait. For steep terrain check knee reach, ground contact and sliding.
6. Select a prop and open **Prop interaction**. Choose **Reach · Hand IK** for an arm target, **Open door** for a local pivot and swing, or **Pick up & release** to follow a hand between two times. Place the prop first and use **Match placed grip here** to keep the pickup aligned. On release the prop stays at the hand's final position. Each prop has one action.
7. Enable **Hair and cloth → Simulate motion**. Adjust wind speed and direction, gravity and damping. The simulation uses linked spring guides on recognized hair, strands and clothing. Body collisions approximate the head and torso. Scrubbing can reset the springs. Review motion in playback or a rendered range.

## Direct and deliver

8. In **Saved cameras**, save the views you want. Add them in order to **Camera sequence**. A cut holds until the next shot. Linear and smooth moves travel to the next saved view over the current shot. Set **Track** for a moving subject. Focus 0 uses target distance. Use different focus distances on adjacent views for a focus pull. Aperture is the lens opening in millimetres. Zero keeps the frame sharp. The last shot holds if scene action continues.
9. **Render movie** uses the viewport renderer and an exact frame clock. Choose WebM or a ZIP of numbered PNGs. Set a start and exclusive end, frame rate, resolution and background. The output aspect ratio determines the crop. Four or more samples enable lens blur. Set the shutter angle to 0° for a sharp instant, or increase it for motion blur. **Include linked dialogue** is opt-in for WebM and respects trims, offsets and solo. Relink audio after reopening a scene. The renderer uses the browser's VP8 and Opus encoders. PNG is silent. Each range can contain up to 36,000 frames. For a ZIP approaching 4 GiB, export shorter ranges.

   With resume enabled, completed frames remain in this browser until the download is prepared. After stopping, use the same workspace, scene, view and render settings to reuse them. The cache contains images only. **Clear saved frames** removes this scene's unfinished renders.
10. **Blender + Unreal scene package** bakes the staged timeline and includes both import scripts. See [the Blender and Unreal guide](unreal-import.md). Use the separate **Unreal character** export for a Portrait. Finish its groom binding, optional eye shaders and lighting in Unreal.

Save an editable **.forma3d** project to keep the sequence and choreography for supported local assets. Use movie export for the simulated hair, clothing, lighting and weather. Reconnect linked source audio and HDR environments after reopening a scene.

## Round 2 production tools

### Record movement

In **Scene mode**, select a visible character and choose **Play as character**. A follow camera appears and the editor records up to 180 seconds. Use a rigged character for limb motion. A static mesh moves as a single object. The player checks the ground, walls and static props. Check clearance around narrow openings and complex moving objects.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move | W A S D | Left stick |
| Turn camera | Left and right arrows | Right stick |
| Run | Hold Shift | Hold right bumper |
| Jump | Space | A |
| Crouch | Hold C | Hold B |

Choose **Keep movement** to replace the previous movement path. Undo restores it. Choose **Discard** or press Escape to exit without saving. Review the take in the scene timeline and add camera shots afterward.

### Record and refine a performance

- **Live webcam** opens a preview for the selected actor. Choose available tracking channels, then **Start camera**. Allow video input when your browser asks. Choose **Record movement**, stop, review and **Save webcam take**. Record 0.5 to 30 seconds at 12 fps. Tracking runs locally. The app saves the animated GLB and releases the camera. It captures no microphone audio.
- **Dialogue to animation** accepts a local, browser-decodable recording up to five minutes and 128 MiB. Select 0.5 to 30 seconds, then **Analyze speech**. The 24 fps take estimates mouth shapes, expressions and gestures from speech. Adjust the strength, mood and timing. Add up to 48 explicit cues, such as closed lips, an open jaw or a nod. **Save dialogue take** stores the motion and controls. Use **Reconnect audio** after reopening a scene, then **Edit dialogue** to revise the take.
- **Motion cleanup → Scan motion** checks a take or animation layer for jitter, twisting, posture and possible foot sliding. Review flagged frames before using **Apply suggested fixes**. An in-place walk can look like sliding. Pin a foot only when it should remain planted. Corrections can be turned off and preserve the original take.
- **Actor behavior → Add idle behavior** adds breathing, blinking, shifts of weight and timed reactions. Choose a moving target under **Look at**. Eye and eyelid motion depend on the controls available on the model.
- **Paired actions → Add paired action** links two actors for a handshake or hug. Set the time and alignment, then check arm reach. For a shared prop use **Pick up & release → Second carrier** and choose **Pass to partner** or **Carry together**. Keep both people visible.

### Paint a model

Select the GLB in a character, clothing or object project. Choose **Paint in 3D** and pick a material. Use **Orbit** to change the camera, then brush directly on the surface. Add a layer for lettering, makeup or wear. For a logo, choose a PNG, JPEG or WebP under 10 MB, adjust the radius and click the model to stamp it. The editor can store four decals per material at up to 384 pixels on the longest side.

Use **Undo stroke**, the eraser, visibility and opacity controls to refine each layer. **Save painted copy** creates an alternate GLB with an embedded base-color PNG and editable paint layers. Reopen the copy in Forma3D to continue. Save one material at a time. Each material supports eight layers and 16,000 brush samples. The editor works on the primary texture coordinates and generates a projection for untextured meshes without UVs. Check seams and any mirrored UVs. The new texture is limited to 2048 pixels on the longest side. Keep the original for full-resolution source maps.

For a locally generated Portrait, you can select a painted copy and choose **Rig and walk**. The animated GLB retains the original skin maps and the paint layers on each material. Open **Body & outfit → Paint in 3D** in the walk project to edit the layers again. The separate Unreal Portrait package still requires the original unpainted A-pose.

### Build the set

In **Environment mode → Room → Draw floor plan**, drag between grid points. Shared endpoints join automatically. Choose Door or Window and tap a wall to insert an opening, or draw a wall with that tool. Openings require at least 1.4 m. **Enclose room** replaces the layout with four perimeter walls. **Restore preset walls** returns to the default two-wall arrangement. Custom plans support up to 96 wall segments.

In **Terrain → Sculpt terrain**, drag to raise or lower the ground and paint up to 256 extra trees. The map shows brush edits over the procedural terrain. Clearing painted trees leaves procedural trees intact. **Add to scene** places the result. Refresh an existing placement to pick up source edits.

### Light and export the scene

Open **Lighting and weather → Enable scene effects**. Adjust clouds, fog, rain or snow. Turn on **Animate time of day** for a sunrise or sunset. The clock moves forward and wraps at midnight. Add up to eight point lights with start and end positions and brightness in candelas. **Duration** sets the transition length. An optional Radiance .hdr file provides reflections and a sky background. It stays local to the open scene. Use **Render movie** for the finished look.

For editable animation in other tools, choose **Export scene → Blender + Unreal scene package**. **Bake the full timeline** samples the motion, facial controls, prop transfers, paths and camera cuts at the sequence frame rate. The ZIP contains GLBs, a manifest and scripts for Blender 5.2 and Unreal Engine 5.7. Follow [the import guide](unreal-import.md). Studio characters and studio hair are excluded. Blender reconstructs lighting, weather and sampled cloth and hair guide movement. Original recordings, linked HDRs and the additional per-vertex collision pass stay outside the package. See [Direct a realistic shot](realism.md) for the Cycles renderer, film controls and local AI finishing.
