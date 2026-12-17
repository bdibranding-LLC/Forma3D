# Form3D

Form3D is a local character editor for assembling 3D parts, comparing variations, and exporting editable Blender scenes. The Windows launcher and the editor currently use the name **Forma**.

## Run from source

Use Node.js 24 with npm. In PowerShell, open the project folder and run the following commands.

```powershell
npm ci
npm run build
npm start
```

Open [the editor](http://127.0.0.1:47831/). Leave the terminal open until you finish. After building once, you can also double-click **Launch Forma.cmd** on Windows. The launcher needs `dist/index.html` and uses the default port. If you set `FORMA_PORT`, start with `npm start` and open the address printed in the terminal.

The server listens on this computer only. The editor uses WebGL. Blender 5.2 is optional until you export a scene or render a still. If Blender is installed elsewhere, set `$env:FORMA_BLENDER` to the full path of `blender.exe` before starting the server.

## Try the included character

1. From a blank character, open **Body & outfit**. Leave **Part or reference** set to **Body**.
2. Click **Import files** and open [Scout.glb](examples/Scout.glb). Drag to orbit and use the wheel to zoom.
3. In **Fit part**, set the Y rotation to 18°. Wait for **Saved locally**, then refresh. The character and rotation should return.
4. With Blender installed, choose **Export → Save Blender copy**. For a still, choose **Render → Preview → Render image**.

![Scout in the character editor](examples/Scout.png)

To start over, choose **New character**. Use **Project settings** in the character menu to rename a character and manage files. **History** saves named versions. **Compare** lets you inspect changes against another version or a reference image.

## Files and privacy

- Import a self-contained, uncompressed GLB or a plain OBJ without an external material library. The editor also accepts PNG, JPEG, WebP, MP4 and WebM references. The upload limit is 200 MB per file.
- Back up the entire `data/` folder together. It contains the workspace, revisions and uploaded files. Detaching a file leaves its local copy available to older versions.
- Blender scenes and PNGs go to `exports/`. A workflow ZIP includes attached files, including hidden variants. Review it before sharing.
- This checkout works without the private studio template, motion clips, reference images, fitting data or hair library. Controls for unavailable assets stay hidden. If a saved character needs missing assets, switch to a blank character or restore the original local pack and rebuild.
- Use trusted inputs. Imported meshes remain separate objects. Automatic rigging, photo-to-model generation and cloth simulation require other tools.

## Development

Run `npm test` for the portable Node suite. Use `npm run test:full` only on a machine with the studio assets. The [Blender and native checks](docs/native-tests.md) use synthetic fixtures. Rebuild after editing the frontend and restart the server after changing server code.

The local build copies the contents of `public/` into `dist/`. Distribute builds made from a clean checkout only. A studio build can contain private files.

## Credits

Design and development by **bdibranding LLC**. The bdibranding symbol is © bdibranding LLC. All Rights Reserved.

See [third-party notices](THIRD_PARTY_NOTICES.md) for the included libraries and fonts. The [Scout sample](examples/README.md) is original to this project.
