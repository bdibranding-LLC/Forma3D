# Connect an app to Forma3D

Start **Launch Forma3D.cmd** or `npm start` and keep Forma3D running. The MCP server uses the same saved workspace and Blender queue as the editor. It needs Node.js 24 and the npm dependencies. On a fresh source checkout, run `npm ci` and `npm run build` first.

Run the bridge under the same OS account as the editor. Each server start creates a separate bridge credential for its port. The bridge reads it automatically from `%LOCALAPPDATA%\Temp\Forma3D Sessions` on Windows or `~/.forma3d-sessions` on other systems. Normal server shutdown removes the file. A restart replaces a stale credential. Keep these files private. Other programs running as your account may also read them. Choose **Settings → Privacy → Local app access → Blocked** to turn off bridge access.

The browser launch link, the bridge credential and the HTTP MCP client token have different permissions. Never put the browser link or the session file contents in a client configuration. A client header alone cannot authorize a request. Changing settings, recovery history, uploads and provider operations require an editor session. A trusted app with write access can request a game export of an eligible saved project.

## Connect by command (stdio)

From the Forma3D folder, print the client configuration for this computer.

```powershell
node server/mcp.mjs --config
```

Copy the `forma` entry into your app’s `mcpServers` object. If the app has separate command and argument fields, use the printed values directly. Keep existing servers in your configuration. Your app starts the Node process and manages its lifetime. Run the command again if you move Forma3D.

The default is **read-only**. To allow a trusted app to create or edit projects, place assets in scenes, export game assets and start Blender jobs, generate its configuration with `node server/mcp.mjs --config --allow-writes`. Reconnect after changing permissions. **Settings → Privacy → Local app access** in Forma3D can further restrict connected apps.

Ask the connected app to “Check Forma3D and list my saved characters.” If your workspace is empty, save a character in the editor or use a write-enabled client to create one.

## Connect by URL (Streamable HTTP)

If a local app takes a URL and an authorization header, open a second terminal in the Forma3D folder and run

```powershell
node server/mcp.mjs --http
```

1. Keep that terminal open. Enter `http://127.0.0.1:47832/mcp` in your app.
2. Copy the private session token printed in the terminal into the app’s bearer token field. For a custom header use `Authorization: Bearer <token>`.
3. Call `forma_status` to confirm the connection. Stop the HTTP server with Ctrl+C. A new session generates a new token.

Add `--allow-writes` to the HTTP command if needed. Every client connected to that process gets the same permissions. For unattended use, set `FORMA_MCP_TOKEN` to a private random value (32–256 characters, letters, digits, dot, underscore, hyphen or tilde) in the MCP process environment. Keep it out of source control.

HTTP listens only on this computer and rejects foreign browser origins. Cloud-only integrations cannot reach it directly. Set `FORMA_MCP_PORT` to change the MCP port. If you changed Forma3D’s own port, set `FORMA_PORT` to the same value for Forma3D and the MCP process. The default Forma3D port is 47831.

## Available tools

| Tool | What the client can do |
| --- | --- |
| `forma_status` | Check Blender, installed assets, Scene Mode and Environment Mode support, the active `gameProfile` and write access. |
| `forma_list_characters` | Read character and object project IDs, the current selection and workspace revision. |
| `forma_get_character` | Inspect a character, object or environment by `projectId`. Read its settings, stage, visible mesh count, version count, game export choices and revision. Set `includeGeneratedModels` to `true` to get local GLB links for eligible generated models. |
| `forma_list_library` | List placeable characters, objects and environments in `assets`, saved scene summaries in `scenes`, the active project ID and workspace revision. |
| `forma_get_scene` | Read a saved scene by `projectId`, including placement IDs, source IDs, visibility, names, transforms, lighting, game export choices and revision. |
| `forma_search_hairstyles` | Search by `query` with the character’s `source` (`brandon` or `import`). Use the returned `hair` value for that source. |
| `forma_list_animations` | Look up installed animation IDs for `move`. |
| `forma_get_job` | Poll a `jobId` until `done` or `error`. A completed job returns its local path. Set `includeImage` to true to receive a completed preview PNG inline. |
| `forma_create_character` | With writes enabled, provide a unique `name` and a `source` (default `import`) or a `fromProjectId` to copy. The first project becomes active. |
| `forma_update_character` | With writes enabled, supply a `projectId` and only the desired `changes`. Custom assemblies accept name, hair, hair color and lighting. Brandon also supports sculpt, lip preset, facial hair, shirt color, pose and animation. |
| `forma_create_scene` | With writes enabled, save an empty scene with a unique `name` and the current `revision`. |
| `forma_place_asset` | With writes enabled, add a snapshot from the library to a saved scene. Returns the updated scene and revision. |
| `forma_export` | With writes enabled, save one game asset with `format` set to `game`, or queue a Blender job with `blend`, `preview` or `final`. Supply a `projectId` and `revision` for every export. |

Character lists, library lists and hair searches accept `offset` and `limit` (default 20, maximum 50). Library pagination applies independently to assets and scenes. Use `totalAssets` and `totalScenes` to check for more results. The tools omit original reference images, private notes and version snapshots. A connected app can still see names, settings, tags, requested previews and export paths. Check how it handles that data before connecting.

After a generated model has been added and saved in the editor, call `forma_get_character` with `{"projectId":"…","includeGeneratedModels":true}`. Each entry in `generatedModels` gives the source (`local`, `meshy` or `tripo`), kind, name and a `url` for the visible GLB. Each private link permits a GET for that one file for up to five minutes on the same computer. Request another link after switching workspaces or restarting the server. Read-only clients can retrieve eligible generated models. Private template characters and their rig derivatives are excluded.

## Inspect saved edits

Call `forma_list_library` to find the project ID, including IDs for rooms and terrain. Pass that ID to `forma_get_character`. Read-only clients can inspect these fields.

- For an object, `settings.parts` lists visible parts with a zero-based `partIndex`, name, file type, position, rotation and scale. Each part’s `objectEdits` includes axis multipliers (`size`), pivot, color, roughness, metalness and spin axis. A null material value leaves the original material unchanged. A null spin means the loop is off.
- For a locally created body, `settings.bodySettings` shows the selected visible body’s dimensions, colors, head, hairstyle, outfit and detail level (`detailed` or `game`). The separate `settings.hair` value describes a library hairstyle.
- Saved cleanup reports appear in each affected object part’s `cleanup` or in a character’s `settings.cleanedParts`.
- For an environment, `settings.environment` describes the saved layout.

Use the editor to change these details. An imported model can have edits and be eligible for game export even when `generatedModels` is empty.

## Export a game asset

1. Wait for **Saved locally**. Check `forma_status` for `allowWrites` and `gameProfile`. Set the destination and profile in the editor. The client cannot supply a file path or model bytes.
2. Inspect `gameAssets` and `revision` in `forma_get_character` or `forma_get_scene`. An empty list means there is no eligible game asset. Private template rigs are excluded.
3. For a prop, environment or standalone walk, call `forma_export` with the saved project ID, latest revision and `"format":"game"`. Omit `instanceId`. For a scene, select one visible walk or video take and include its `instanceId` from `gameAssets`. For example, replace all three identifiers below with values from `forma_get_scene`.

```json
{
  "format": "game",
  "projectId": "scene-project-id",
  "revision": "latest-workspace-revision",
  "instanceId": "selected-motion-instance-id"
}
```

The call waits for completion and returns `status` of `done`, the GLB `path`, metadata `sidecar` path, `sha256`, asset `kind` and active `profile`. Check `companions` and `lodsSkipped` when present. Optional Blender work can take several minutes. Only queued Blender jobs need `forma_get_job`. If settings or the workspace change during export, review the current settings and read the project again before retrying.

MCP preserves embedded PNG, JPEG and WebP textures. If the same texture controls both roughness and metalness and you override just one of them, use **Export → Game asset** in the editor. It can rewrite that channel while preserving the other. MCP supports leaving both original values in place or overriding both.

## Assemble a scene

1. Wait for **Saved locally**. Call `forma_list_library`. Save the `projectId` of a character, object or environment in `assets` and note the workspace `revision`.
2. Call `forma_create_scene` with a unique `name` and that `revision`. To work on an existing scene, call `forma_get_scene` with its `projectId` from `scenes`.
3. Call `forma_place_asset` using the scene ID, asset ID and the latest revision. For example, replace the identifiers below with the values from steps 1 and 2.

```json
{
  "projectId": "scene-project-id",
  "sourceId": "asset-project-id",
  "revision": "latest-workspace-revision",
  "name": "Reading light",
  "position": [1, 0.8, -2],
  "rotation": [0, 30, 0],
  "scale": 1.2
}
```

The placement name and transforms are optional. Position uses XYZ metres with Y up, rotation uses XYZ degrees, and scale is a positive uniform multiplier. Omit position for automatic spacing. Each call adds one independent placement, selects it in the scene and returns its ID as `active`. Use the returned revision for the next placement or export.

By default the entire asset is placed. For an individual object part, pass the zero-based `partIndex` listed under that object’s `parts` in `forma_list_library`. Only visible parts appear. Read the library again if the source project changes. A single-part placement includes the saved `partName` in `forma_get_scene`.

For rooms and terrain, check that `forma_status` returns `environmentMode: true`. Each environment in the library has `mode` of `environment`, a `kind` of `room` or `terrain`, and `width` and `depth` in metres. Create or edit the layout in the editor. Place the whole environment with `forma_place_asset`, omitting `partIndex`. The first environment is centered at the origin. Use `forma_export` with its own project ID to export it alone, or the scene ID to export it with other assets.

A placement captures the visible source appearance at that revision. Later source changes stay separate until you select **Refresh copy** in the editor. Use the editor to move existing placements, hide them or remove them. The library excludes empty imported projects, unavailable studio assets and other scenes. A scene holds up to 32 placements including hidden items. Blender exports include visible placements and support up to 100 imported meshes and a combined four studio characters or standalone library hairstyles.

## Work on a copy

1. Wait for **Saved locally** in Forma3D. Read `forma_list_characters` and note the revision and original project ID.
2. Call `forma_create_character` with that `revision`, the original ID as `fromProjectId` and a new `name`. For a first project use the listed null revision and omit `fromProjectId`.
3. Use the **new** project ID and revision returned by the create call. For example, set `changes` to `{"lighting":{"preset":"daylight","exposure":0.5}}` in `forma_update_character`.
4. Use the latest revision to call `forma_export` with `format` set to `preview`. Check `forma_get_job` with the returned job ID. Keep Forma3D open until the job finishes.

Every create, edit or export needs the latest workspace revision. If another app saved first, read the project again and review the changes. Each edit stores **Before MCP edit** in History. Automatic checkpoints share the 20-entry limit. Refresh saved editor tabs to see changes. If you have unsaved edits, use Forma3D’s conflict options to keep a copy before reloading.

The existing character tools also list Object Mode projects. You can copy an object project, change its name or lighting, retrieve its generated GLBs and export it. Use the editor to create a new object from a photo or edit individual parts.

Blender 5.2 writes new files in `exports`. A Brandon scene uses about 770 MB. PNGs use saved lighting and a front view, 768 × 960 for a preview and 1920 × 2400 for a final. Object Mode and Scene Mode fit the visible assembly in the frame at the starting pose. Character projects keep the fixed camera. Use the editor for a custom camera. Job IDs expire when Forma3D stops. Finished files remain on disk.
