# Import Forma3D scenes into Blender and Unreal Engine

Choose **Export scene → Blender + Unreal scene package**. Extract the complete ZIP into its own folder. Keep the scripts, `Scene.forma.json` and asset directories together. Run Python scripts only from exports you trust. The separate **Unreal character** ZIP includes only the Unreal importer.

## Bake a performance

Forma3D turns on **Bake the full timeline** automatically for scenes with staged motion or Director shots. For a scene with just walks, rotation loops or recorded takes, check that option to sample them together. Leave it unchecked to keep the original clips and start offsets.

- Set the frame rate in Director. The export follows that clock even for shots that track a moving head, reach toward a prop or pass an object between characters.
- Keep both participants and their targets visible. Rigged motion and facial weights go into the component GLBs. The two importers read world-space paths, handoffs, door hinges, camera keys and cut times from the manifest. Opening just a GLB gives you local motion.
- Each baked prop part plays its first imported clip and holds the last pose. Rotation loops continue throughout the sequence. A baked scene can contain up to 216,000 frames and 256 MiB of sampled track data. Lower the frame rate or shorten the timeline if you reach the limit.
- The Blender script recreates lights, weather, film settings and baked cloth and hair guides. Use **Render movie** to capture extra per-vertex cloth contacts. Source footage, linked HDRs and audio stay outside the ZIP. These Blender effects do not transfer to Unreal. Studio characters and studio hair cannot be packaged.

## Blender 5.2

1. In **Scripting**, open the extracted `ImportBlender.py` in the Text Editor. Run the script. It creates a new scene in the current file.
2. Scrub the timeline. Parent empties hold the placement keys. Imported actions carry joint, shape and object animation. Camera-bound markers switch views on the first frame of each shot. The first shot sets the output aspect ratio for the whole scene.
3. Review the animation and lighting, then use **Save As** to save a new `.blend`. Running the script again creates another scene. Use the regular **Blender scene** export for an editable static setup or supported studio projects.

## Unreal Engine 5.7

1. Open a test project. In **Edit → Plugins**, enable **Python Editor Script Plugin**, **Editor Scripting Utilities**, **Interchange**, and **Sequencer Scripting**. Restart Unreal Editor after changing plugins.
2. Open a writable level and save it under a stable name. Python runs in the editor. You do not need a Python installation or a network connection.
3. Choose **Tools → Execute Python Script** and open the extracted `ImportForma.py`. Allow large skeletal meshes and textures to finish importing.
4. Search the Output Log for **Forma3D**. Open the reported folder in the Content Browser under `/Game/Forma3D`. Check the generated actors in the Outliner. The script saves its imported assets. Review placement and **save the level** yourself.

## Scene review

- **Placement** uses the manifest's composed positions in centimetres, XYZW rotations and scale. The importer applies the coordinate correction during Interchange import. Leave the actor coordinates unchanged when comparing the result. Repeated placements reference the same mesh assets.
- **Materials** use Interchange's embedded glTF materials and textures. Check custom shader effects and transparent surfaces. The preview lighting preset remains in the manifest. Set up lighting in the destination level.
- **Clothing** includes the designed length, fit, layer spacing and fabric roughness for tops and trousers in each GLB. Vertex-level cloth and hair dynamics are available only in the Forma3D preview and movie export.
- **Collision** uses triangle geometry for fixed rooms and terrain to keep doors and open interiors traversable. Props retain imported simple collision or receive a box if missing. A headless editor without static mesh tools uses triangle collision. Skeletal imports request physics assets. Inspect collision before enabling simulation.
- **Animation** appears in the generated `LS_Forma` Level Sequence. A matching skeletal animation uses the component's start time and duration. Loops span the sequence. With several clips, the importer selects the first matching clip and leaves the alternatives in the Content Browser. Review first and last poses, skeletons, imported prop clips and blendshapes. If Interchange cannot convert a clip, the Output Log identifies the original GLB.
- **Cameras** appear as Cine Camera Actors. Director cuts bind them in Sequencer at the exported frame rate. Baked shots include transform, focal length, focus distance and aperture keys on each frame. Tracking follows the sampled motion. If you edit the actor in Unreal, update the camera keys or add a live tracking constraint. Unreal approximates a zero aperture diameter with f/100.

## Portrait review

The script imports the neutral FBX and three face textures, creates materials using the exported linear tints and vertex colors, and assigns a subsurface profile to the skin slots. Check the facial morph targets and material slots in the Skeletal Mesh Editor. The separate groom, groom binding, and optional cornea and tear-film shader nodes require the finishing steps in `Import.txt`. Use a scene export for animation.

## Update an existing import

Export the same Forma3D project again to a **fresh directory** and run that directory’s script in the same level. Keep the generated actor tags intact. A successful import replaces the previously generated actors for that project. To preserve customizations, duplicate the actor first and remove its Forma3D tag from the copy. New actor bindings can affect other sequences and references, so check them after replacing a set.

Unchanged mesh files reuse assets identified by their SHA-256 content digest. Changed assets and new sequences receive separate names. Earlier assets remain available for review. The importer does not delete old content assets. An unexpected or incomplete asset folder stops the import so you can inspect or move it. If a hash or file check fails, extract a fresh copy of the entire ZIP. Keep backup levels while testing a new engine release.

See Epic's [Python editor setup](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python) and [Sequencer scripting guide](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-scripting-in-sequencer-in-unreal-engine) for plugin setup and editor automation.
