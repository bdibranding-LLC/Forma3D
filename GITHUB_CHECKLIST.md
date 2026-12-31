# Forma3D GitHub readiness checklist

**25 December 2026 · Forma3D 1.2.0 · Published privately to GitHub**

The repository is **`bdibranding-LLC/Forma3D`**, with **public** visibility since 26 December 2026. The owner published `main` there from GitHub Desktop on 25 December 2026. The portable editor builds without the private studio library or tracking models. The owner chose on 25 December 2026 to make the repository public and to publish the Windows installer as release `v1.2.0`. The owner made the repository public and published release `v1.2.0` on 26 December 2026.

## Before publication

- [x] Confirm the owner, repository name and private visibility. Account access and name availability remain unverified until GitHub setup.
- [x] Standardize author and committer addresses on `main` to `brandon@bdibranding.com`. Restored a local backup and verified identical file trees for all five original commits. New commits use the same address. Use this branch for publication. Older local bundles retain the original identities.
- [x] Ran the authorized online `npm audit --package-lock-only --ignore-scripts` against the public npm registry from an isolated checkout on 20 December 2026. The report listed 69 dependencies and zero known vulnerabilities across all severity levels. The lockfile SHA-256 starts with `e60a3b0696f99b97`. Repeat if dependencies change.
- [x] Repeated the npm audit for 1.2.0 on 25 December 2026 from a clean clone of `701243c`, after TensorFlow.js 4.11.0 and the UpscalerJS default model were added. The report listed 136 dependencies and zero known vulnerabilities across all severity levels. The lockfile SHA-256 starts with `ef31ca239ff0b43b`. Repeat if dependencies change.
- [x] Repeated the build, release check and portable suite in a clean clone of the published commit `4cd023b`. Walked through the app at `7ecb4a9`, one stylesheet change earlier, and checked the fixed backup list at `4cd023b`. Scanned the 1.2.0 commits for common credential patterns and developer paths with no matches. The Blender synthetic checks and the optional motion test were not repeated. Later commits are recorded under [local checks for 1.2.0](#local-checks-for-120).
- [x] The owner approved and made the first push on 25 December 2026.

### Recommended before wider distribution

- [x] Added single-use launch links, authenticated editor requests and separate bridge credentials. Checked editor and MCP permissions, including read-only and blocked modes, short-lived GLB links and restart behavior.
- [x] Added verified Windows update cleanup for obsolete bundles, including the two earlier Forma3D installers. Tests cover edited and unknown files, projects, exports, custom storage, links and interrupted updates.
- [x] Added profile-based cleanup for completed Meshy and Tripo3D downloads. Checked the original, clean copy, static LODs, collision and metadata locally with Scout and synthetic meshes. Paid services were not contacted.
- [x] Verified offline head, hair and outfit options with saved character settings and local walk tests.
- [x] Added automatic and manual local GLB cleanup, protected rigged and animated files and checked that imported originals remain available.
- [x] Aligned both static LODs with the main prop’s bounds and checked Scout, rotated assemblies, flat geometry and collision output.
- [x] Verified Game mesh detail on an offline character, including a 22-bone walk and facial animation.
- [x] Extended [MCP inspection and game exports](docs/mcp.md). Checked write permissions, revision changes, embedded materials and selected scene takes with local fixtures.
- [x] Added the project display name to `forma3d/handoff/1` and clarified which exports AIO Studio accepts in Props. Verified local file timestamps, original filenames in metadata, file size and checksum. Existing LOD and collision roles are unchanged.
- [x] Verified automatic object framing after scale and stretch, room and terrain preset confirmation, undo, and the searchable project picker on startup. Existing last-active and pinned-project preferences remain available.
- [x] Added editable portable project copies with file integrity checks, collision-free import, private asset exclusions and local recovery tests. Git ignores `.forma3d` files and the release check rejects them.
- [x] Checked per-material GLB edits, texture variants, geometry inspection, fixed-camera LOD comparisons, surface snapping, alignment, pattern duplication and scene packages with local fixtures.
- [x] Separated the semantic release number from the seven-character build ID in About and the Windows installer. Version the portable project and scene formats independently.
- [x] Verified a game handoff and a scene package in Unreal Engine 5.7.1 on 25 December 2026, using exports from a clone of `1ab27b0`. See [Unreal Engine checks for 1.2.0](#unreal-engine-checks-for-120). The checks read asset and actor data from scripts. Nobody has yet watched the walk play or the door swing in a viewport.

## Completed locally

### Licensing and asset boundaries

- [x] Added the [MIT license](LICENSE) for original Forma3D code, documentation and [Scout](examples/README.md#scout), copyright 2026 bdibranding LLC. Updated package metadata, the README and **Settings → About**.
- [x] Verified that the approved [off-white symbol](src/bdibranding-symbol-offwhite.svg) matches the v1 master byte-for-byte and credits bdibranding LLC. The symbol retains its separate terms. The rest of the brand package stays local.
- [x] Excluded the three tracking models, three video fixtures, all studio and public media folders, calibration files, credentials, local saves, backups, generated builds and exports. The only indexed artwork and example media are the two SVGs, Scout GLB, Scout preview and the [CC0 Poly Haven materials](THIRD_PARTY_NOTICES.md#poly-haven-artwork) added in 1.2.0. The Juniper and Slate scans and portraits are optional local files. Git ignores them, the release check has no exception for them, and **Scanned people** reports that they are not installed.
- [x] Kept video capture optional. The portable build includes the tracking runtime and reads the three verified models from **Settings → Assets**. No model files are redistributed. Existing takes remain playable without them. See [model sources and hashes](THIRD_PARTY_NOTICES.md#optional-local-tracking-models).
- [x] Kept the three MP4 fixtures local, including the speech clip. Any later distribution of models or clips requires a separate review of the model terms, rendered material and synthesized voice.
- [x] Included the upstream [MediaPipe license](docs/mediapipe/LICENSE.txt) and [notice](docs/mediapipe/NOTICE.txt) verbatim. Documented the Blender checks and optional three-clip test in [native tests](docs/native-tests.md).

### Source, privacy and build review

- [x] Restricted [Git tracking](.gitignore) to reviewed source directories, documentation and sample files. The release check rejects ignored files even when force-added, as well as links and unresolved index entries. [Regression tests](tests/release-privacy.test.mjs) exercise both allowed and private paths.
- [x] Reviewed `src/brandonWalkRig.js` and `worker/brandon_walk.py`. They contain rig names, fitting code and parameters. The scan, template and animation files are separate local inputs.

### Earlier build checks

The second PC confirmed the installed build `e5c61c5`, matching installer and sample checksums, and migration to separate storage. The same source tree is now `e97ac6a` after the email change. This installer predates the new room door and prop label changes. The local portable suite passed 359 tests and the studio suite passed 469, each with one platform-specific skip.

- [x] Reviewed 431 indexed paths, including 170 changed files. Checked the staged diff, sizes, private paths, prior history and common credential patterns. No matches for the secret or developer-specific path patterns checked. No private folders appeared in either earlier commit.
- [x] Added [a local release check](tools/check_release.mjs) and wired it into [Windows CI](.github/workflows/ci.yml). It checks indexed paths, repository documentation links, portable build contents and bundled notices. Review the diff and media metadata separately.
- [x] Matched all 13 direct dependency declarations to the lockfile and verified 43 installed packages. The other 26 entries were optional platform dependencies. Reviewed the registry URLs and integrity fields offline.
- [x] Checked local-only defaults, provider consent, credential handling and [read-only MCP behavior](docs/mcp.md) using local fixtures and mocked providers. No real keys or paid generation were used. Connected apps have separate permissions under **Settings → Privacy**.
- [x] Inspected workflow ZIPs. A sample shared scene contained its project file, environment index, room GLB and two attached GLBs. Hidden attachments and reference media can be included by design. Review each archive before sharing.

### Verification record for the initial portable build

| Check | Local result |
| --- | --- |
| Portable build | Windows, Node 24.14.1 and npm 11.12.1. Installed from the local npm cache and built without studio media, tracking models or MP4 fixtures. Bundle-size and Lucide directive warnings remain. |
| Portable suite | 330 passed, 0 failed, 1 platform-specific skip. |
| Full studio suite | 440 passed, 0 failed, 1 platform-specific skip. The two suites overlap. |
| Browser workflow | Scout retained an 18° Y rotation after restart. Settings persisted, autosave recovery restored the earlier rotation, and a local body, object, environment and shared scene survived reload. The capture control explained the missing models. |
| Video to animation | Reproduced the original automated range-input timeout. Replaced both programmatic fills with pointer drags. Two offline runs reached 1.40 s and 1.20 s and passed the arm, finger, face, speech, audio synchronization, restoration and reload checks. |
| Blender 5.2.0 LTS | Synthetic import and reopen, object edits and still rendering, and multi-project scene export passed without the private library. |
| Windows junction isolation | The sandbox used the missing-path fallback. A separate test with a real temporary directory junction passed. |

### Local checks for 1.2.0

All results are from 25 December 2026. Clean clones had no scanned people, studio library or tracking models.

| Check | Result |
| --- | --- |
| Portable build and release check | Passed in a clean clone of `4cd023b` with 829 indexed paths. |
| Portable suite | 767 passed, 0 failed, 1 platform-specific skip at `5ab084c`. The same result with the temporary folder given in its 8.3 short form. |
| Full studio suite | 896 passed, 0 failed, 1 platform-specific skip at `5ab084c` on the studio PC with the local library. The two suites overlap. |
| GitHub Actions | Run 1 on `4cd023b` failed 17 tests. Runs 2 and 3, on `18a2f83` and `5ab084c`, passed every step. |
| Browser workflow | Clean clone of `7ecb4a9`. Unauthenticated `/api/health` returned 401. Scout kept an 18° Y rotation after restart. **Scanned people** reported the missing files. A local body, object, room and four-item scene, a Blender copy, a Cycles preview and a workflow ZIP all worked. A damaged workspace opened from a backup as a copy. |
| Blender 5.2.0 LTS | Clean clone of `6efbbb3`. The import, object export, scene export and model cleanup scripts each exited with zero and printed their `VERIFIED` line. With `FORMA_TEST_BLENDER=1`, the build queue, import cleanup, model cleanup, scene frame, scene camera export and scene bake tests passed 28 of 28. |
| Video to animation | Passed at `1ab27b0` on the studio PC with the three local models and clips. `tools/check_video_motion.mjs` verified offline takes, blinks, smile, jaw, finger curl, tongue, trimmed and reconnected audio, staggered starts, close-up, reload and restoration. The `--partial` variant was not run. |
| Clone from GitHub | Cloned `1ab27b0` from `bdibranding-LLC/Forma3D` into an unrelated folder. Install, build and release check passed. The portable suite passed 767 with 1 skip. Unauthenticated `/api/health` returned 401. Scout imported through the Blender cleanup and survived a reload. `git status --short` stayed empty. |

Fixes made after the walkthrough:

- `4cd023b` shows backup names in **Open a backup**. The list was blank because a global input style stretched the radio buttons.
- `18a2f83` runs the CI tests from the runner's full-length temporary folder. Sixteen tests had failed because GitHub's Windows runners give that folder an 8.3 short name. The Windows remembered-keys test timed out in PowerShell on the hosted runner and is skipped there only. The cause is unknown, and the test still runs locally.
- `5ab084c` accepts folders typed with 8.3 short names in Settings. Links and junctions are still refused. Checked in a copy launched from a short-name path.

### Unreal Engine checks for 1.2.0

A blank Unreal Engine 5.7.1 project imported exports made by a clone of `1ab27b0` on 25 December 2026. Scripts ran the imports and read the results. No import reported an error.

| Check | Result |
| --- | --- |
| Embedded walk | The walk GLB became a skeletal mesh with 52 bones, a skeleton, a physics asset and a 1.1 s animation with 51 bone tracks and no root motion. |
| Named materials | The prop kept its `rock_07` slot and the character kept all 20 named slots. Every room mesh kept its slot name. |
| LODs | `lod1.glb` and `lod2.glb` attached to the prop as LOD 1 and LOD 2. Source triangles were 14,844, 7,422 and 3,710, with identical bounds. |
| Collision | `collision.glb` imported as a 12-triangle box with the prop's exact bounds. Adding a box collision to the prop succeeded. |
| Room groups | The hierarchy arrived as Room, then Floor and Walls, then Side wall and Rear wall, then Door with its leaf and hardware. |
| Door pivot | The Door actor sat at the hinge, (-280.9, 114.4, 0) cm, matching the GLB. |
| Scene placement and axes | `ImportForma.py` placed three tagged actors at the manifest's `unrealWorld` positions and rotations: the room at the origin, the walk at (50, 100, 0) cm with -90° yaw and the prop at (-100, -150, 0) cm with -30° yaw. The room's 6 m width lay along Unreal Y and its 5 m depth along X. The character's toes pointed along -Y with its left hand at lower X, so the scene is turned correctly and is not mirrored. |
| Running the importer twice | The second run reused the imported assets and left three actors in the level. It created a second Level Sequence. |

Findings to keep in mind:

- The room has two materials each named Plaster and Millwork. Unreal renamed the second of each to `Plaster1` and `Millwork1`.
- The walk arrived as 33 frames at 30 fps. The handoff sidecar states 60 fps. The duration is correct.
- Room roles such as Door reach Unreal as actor names. They are not actor tags.
- The scene package merges the room into one mesh, so the door pivot is only available from the game handoff.
- `ImportForma.py` crashed the editor with a divide-by-zero when Unreal ran with `-nullrhi`. It completed with rendering enabled.
- Collision on the scene package's meshes was not inspected.

### Windows installer checks for 1.2.0

Built on 25 December 2026 from a fresh clone of `82d5193` with Node 24.14.1 and NSIS. The installer is `Forma3D-Setup-1.2.0-82d5193-x64.exe`, 73,414,396 bytes, SHA-256 starting `bb2462beca4a269b`. It is unsigned. This test build stayed local; the published build is under [Release v1.2.0](#release-v120).

Both runs used Windows Sandbox with networking off. A script pressed the wizard's buttons and saved screenshots.

| Check | Result |
| --- | --- |
| Silent install | Exit 0 with 1,346 files. The bundled runtime reported Node 24.14.1. The launcher self-check passed. Unauthenticated `/api/health` returned 401. Silent uninstall exited 0. |
| Setup wizard | The welcome and finish pages appeared and setup exited 0. |
| Shortcuts and Apps entry | Setup created the desktop shortcut and the Start menu folder with Forma3D, Quick start and Scout sample. The Apps entry read Forma3D, 1.2.0 (82d5193), bdibranding LLC. |
| Editor | The desktop shortcut opened the editor in Edge on a new project. Projects went to the separate `Forma3D User Data` folder. |
| Uninstall wizard | It removed the files, shortcuts, Start menu folder and Apps entry. The user data folder and the install marker remained, as designed. |

Fixes needed before 1.2.0 could be packaged:

- `2258141` bundles `fflate`, which the server's material bake imports.
- `82d5193` lets setup accept the texture, sample model and upscaler weight bundles added in 1.2.0.

Not checked on this build: work inside the installed editor beyond opening it, and the SmartScreen warning for an unsigned download. The wizard's side panel shows the stock NSIS picture.

### Release v1.2.0

The published installer was rebuilt on 25 December 2026 from a fresh clone of `a0610a1`, the commit the `v1.2.0` tag points at. It is `Forma3D-Setup-1.2.0-a0610a1-x64.exe`, 73,415,063 bytes, SHA-256 `192c141307fe3a1bf1d3e90efe5fb3a8a85c9bc2f6efc932060e4e6cbb36b8de`. It is unsigned.

| Check | Result |
| --- | --- |
| Upgrade from 1.1.0 in Windows Sandbox | The 1.2.0 wizard ran over an installed 1.1.0 (517daf1) and exited 0. The Apps entry changed to 1.2.0 (a0610a1), the 34 old editor bundles were replaced by 101 new ones, and the launcher self-check passed. |
| Saved project after the upgrade | Setup left the project data unchanged. The project made in 1.1.0 was listed in the 1.2.0 project picker. |
| CI on the tagged commit | Actions run 9 on `a0610a1` passed. |
| Published release, checked signed out on 26 December 2026 | The repository reads as public. The tag `v1.2.0` points at `a0610a1`, and `releases/latest` opens it. GitHub reports the installer at 73,415,063 bytes with the SHA-256 above, and the published `SHA256.txt` matches the local file. |

Not checked: a fresh wizard install and an uninstall with the `a0610a1` build, which were checked on `82d5193` only, and a download and run of the published file on another PC.

### Windows installer checks for 1.3.0

Built on 27 December 2026 from a local clone of `7f505eb` with Node 24.14.1 and NSIS. The installer is `Forma3D-Setup-1.3.0-7f505eb-x64.exe`, 74,018,218 bytes, SHA-256 starting `1e9753999ed14901`. It is unsigned. This is a test build and stayed local. Build the published installer again from the commit the `v1.3.0` tag points at.

| Check | Result |
| --- | --- |
| Staging | 1,369 files. The bundled runtime reported Node 24.14.1. |
| Launcher self-check on a copy of the staged files | Passed: the server started, `/api/health` answered and the editor page was served. |
| Staged build in Edge | The project menu listed Asset packs. A GLB with KTX2 textures imported with no page errors. Settings → About showed version 1.3.0. |

The installer was then rebuilt from a local clone of `dcaca38`, the merge of pull request 8. It is `Forma3D-Setup-1.3.0-dcaca38-x64.exe`, 74,016,408 bytes, SHA-256 `6a8a91c74ce2fb172de49608c52242ae9746b25edc3e5e0e609b42dbce923336`. It is unsigned. The checks below ran on that file on 27 December 2026 in Windows Sandbox with networking off.

| Check | Result |
| --- | --- |
| Fresh install with the setup wizard | The wizard ran its three pages and closed. The Apps entry read 1.3.0 (dcaca38). All 1,369 installed files matched the payload digests, with the marker and the uninstaller as the only extras. The launcher self-check passed. |
| Shortcuts | The desktop shortcut and the three Start menu shortcuts were created. The desktop shortcut started the server and opened the editor in Edge. |
| Uninstall with the wizard | The program files, the shortcuts and the Apps entry were removed. The marker file stayed, as designed. The saved project data was unchanged. |
| Silent install and uninstall | Both exited 0. The silent install passed the launcher self-check and read the project saved earlier. As designed, it adds no shortcuts and no Apps entry. |
| Upgrade from 1.2.0 | The 1.3.0 wizard ran over an installed 1.2.0 (a0610a1). The Apps entry changed to 1.3.0 (dcaca38), 101 editor bundles became 114, and all files matched the payload digests. Setup left the project data unchanged, and the project made in 1.2.0 was listed in the 1.3.0 project picker. |

### Release v1.3.0

The published installer is the `dcaca38` build checked above. The annotated tag `v1.3.0` points at `dcaca38`.

| Check | Result |
| --- | --- |
| CI on the merged commit | "Portable build and tests" passed on pull request 8 before the merge. |
| Published release, checked signed out on 27 December 2026 | `releases/latest` opens `v1.3.0`, published and not a pre-release. GitHub reports the installer at 74,016,408 bytes with the SHA-256 above, and its digest for the published `SHA256.txt` matches the local file. |

Not checked: a download and run of the published file on another PC, and Windows SmartScreen, which needs a downloaded file.

Fix needed before 1.3.0 could be packaged:

- `7f505eb` lets packaging include the KTX2 texture decoder, pinned by SHA-256. The guard had rejected its `.wasm` file.

### Windows installer checks for 1.4.0

Built on 28 December 2026 from a local clone of `66db3fe`, the merge of pull request 10, with Node 24.14.1 and NSIS. The installer is `Forma3D-Setup-1.4.0-66db3fe-x64.exe`, 74,056,186 bytes, SHA-256 `deabb4d5d203e489a05e61f7b6d682a31561f909ae65707f4ade4c1af49df219`. It is unsigned. The clone reused the packages installed for the 1.3.0 build, since the dependencies in `package-lock.json` are unchanged; `npm ci` was not run again. The checks below ran on that file the same day in Windows Sandbox with networking off.

| Check | Result |
| --- | --- |
| Staging | 1,374 files. The bundled runtime reported Node 24.14.1. |
| Fresh install with the setup wizard | The wizard ran its three pages and closed. The Apps entry read 1.4.0 (66db3fe). All 1,374 installed files matched the payload digests, with the marker and the uninstaller as the only extras. The launcher self-check passed. |
| Shortcuts | The desktop shortcut and the three Start menu shortcuts were created. The desktop shortcut started the server and opened the editor in Edge. |
| Uninstall with the wizard | The program files, the shortcuts and the Apps entry were removed. The marker file stayed, as designed. The saved project data was unchanged. |
| Silent install and uninstall | Both exited 0. The silent install passed the launcher self-check and read the project saved earlier. As designed, it adds no shortcuts and no Apps entry. |
| Upgrade from 1.3.0 | The 1.4.0 wizard ran over an installed 1.3.0 (dcaca38). The Apps entry changed to 1.4.0 (66db3fe), 114 editor bundles became 118, and all files matched the payload digests. Setup left the project data unchanged, and the project made in 1.3.0 was listed in the 1.4.0 project picker. |

Not checked on this build: the WebGPU setting inside the installed editor (the sandbox has no graphics card), and Windows SmartScreen.

### Release v1.4.0

The published installer is the `66db3fe` build checked above. The annotated tag `v1.4.0` points at `66db3fe`.

| Check | Result |
| --- | --- |
| CI on the merged branch | The `check` job passed on pull request 10, for the push and for the pull request, before the merge. |
| Published release, checked signed out on 28 December 2026 | `releases/latest` opens `v1.4.0`, published and not a pre-release. GitHub reports the installer at 74,056,186 bytes with the SHA-256 above, and its digest for the published `SHA256.txt` matches the local file. |

Not checked: a download and run of the published file on another PC, and Windows SmartScreen, which needs a downloaded file.


### Windows installer checks for 1.5.0

Built on 30 December 2026 from a local clone of `4ae6377`, the tip of pull request 12 at the time, with Node 24.14.1 and NSIS. The installer is `Forma3D-Setup-1.5.0-4ae6377-x64.exe`, 74,082,882 bytes, SHA-256 `eab9b59ec3605054b37bd862ee589ac605cb51619187d1e6b61fbf9821e8c4ee`. It is unsigned and has no signed update description. This is a test build and stayed local. Build the published installer again from the commit the `v1.5.0` tag points at, then sign it as described under [Windows updates from the editor](#windows-updates-from-the-editor). The clone reused the installed packages, since `package-lock.json` changed only in its version number. The checks below ran the same day in Windows Sandbox with networking off.

| Check | Result |
| --- | --- |
| Staging | 1,377 files. The release check passed in the clone. |
| Fresh install with the setup wizard | The wizard ran its three pages and closed. The Apps entry read 1.5.0 (4ae6377). All 1,377 installed files matched the payload digests, with the marker and the uninstaller as the only extras. The launcher self-check passed. |
| Shortcuts and file type | The desktop shortcut and four Start menu shortcuts were created, including **Forma3D in a browser tab**. The two Forma3D shortcuts start minimised. `.forma3d` was registered to the installed launcher. |
| Desktop shortcut | One hidden server and one app window with its own profile, and no visible console. Closing the window stopped the server and left no Forma3D or Edge processes. |
| Uninstall with the wizard | The program files, shortcuts, Apps entry and both file-type keys were removed. The marker file stayed, as designed. The saved project data was unchanged. |
| Silent install and uninstall | Both exited 0. The silent install passed the launcher self-check and read the project saved earlier. As designed, it adds no shortcuts and no Apps entry. |
| Upgrade from the published 1.4.0 | The 1.5.0 wizard ran over an installed 1.4.0 (66db3fe). The Apps entry changed to 1.5.0 (4ae6377), the shortcuts changed to start minimised, the browser-tab shortcut and file type were added, and all files matched the payload digests. The project made in 1.4.0 was listed in the 1.5.0 project picker. |

Checked earlier the same week on test builds of this branch, and not repeated on `4ae6377`: double-clicking a `.forma3d` file with Forma3D closed and open, the browser-tab shortcut, the port-in-use message, and the in-app update.

Not checked on this build: the 3D view inside the installed window (the sandbox has no graphics card), Chrome as the fallback when Edge is missing, and Windows SmartScreen.

### Release build of 1.5.0

Pull request 12 was merged on 30 December 2026 as `10b72bf`. CI passed on its last commit, `5e9ad5f`, for the push and for the pull request, before the merge. The installer was rebuilt the same day from a local clone of `10b72bf` with Node 24.14.1 and NSIS, reusing the installed packages as before. It is `Forma3D-Setup-1.5.0-10b72bf-x64.exe`, 74,083,315 bytes, SHA-256 `10f20ab9b476b861ef9d7567aae5e1a50db360b3cbad79b92b734a254887f301`. The installer itself is unsigned. `update.json` and `update.json.sig` were made for it with the release key, and the signing tool verified them against the public key in `server/updater.mjs`.

The Windows Sandbox checks listed for `4ae6377` above were repeated on this file with networking off, and every one gave the same result: fresh install with the wizard (Apps entry 1.5.0 (10b72bf), all 1,377 files matching), shortcuts and file type, the desktop shortcut's window, uninstall with the wizard, silent install and uninstall, and the upgrade from the published 1.4.0 with its project kept.

### Release v1.5.0

The published installer is the `10b72bf` build checked above. The annotated tag `v1.5.0` points at `10b72bf`. The owner attached the installer to the draft, and the release was published on 30 December 2026 with `SHA256.txt`, `update.json` and `update.json.sig`.

| Check | Result |
| --- | --- |
| CI on the merge commit | Run 51 on `10b72bf` passed. |
| Published release, checked signed out on 30 December 2026 | `releases/latest` returns `v1.5.0`, published and not a pre-release. GitHub reports the installer at 74,083,315 bytes with the SHA-256 above, and its digests for `SHA256.txt`, `update.json` and `update.json.sig` match the local files. |
| Update check and download against the published release | Forma3D's own update code, run from source as if it were an installed 1.4.0, found 1.5.0 as installable, verified the signed description and downloaded the installer in 5 seconds. The saved file had the SHA-256 above. Requests went only to `api.github.com`, `github.com` and `release-assets.githubusercontent.com`. Run as 1.5.0, it refused with "No update is available to install here". Setup was not started. |

Not checked: a download and run of the published file on another PC, Windows SmartScreen, and **Update and restart** from an installed copy against a published release, which needs the release after 1.5.0.

Found during the download check and fixed after the release, in `server/updater.mjs`: Node printed a listener warning during a long download. The download itself was unaffected.

### Test build of 1.5.1 and the update from published 1.5.0

On 30 December 2026 a test installer was built from `14e89d1` on `release/1.5.1` in the clean clone, with Node 24.14.1 and NSIS, reusing the installed packages. It is `Forma3D-Setup-1.5.1-14e89d1-x64.exe`, 74,081,154 bytes, SHA-256 `108e1473546dac867a778e7625f2c85f078d32ae2e364c1df07549540bb19de8`, and its update description was signed with the release key. It is a test build: the release installer must be rebuilt from the merge commit.

In Windows Sandbox with networking off, the published 1.5.0 installer (`10b72bf`, SHA-256 checked) was installed with the wizard and one project was saved. The signed 1.5.1 files were placed where a finished download is kept, and the desktop shortcut was deleted.

| Check | Result |
| --- | --- |
| Notice in 1.5.0 | "Forma3D 1.5.1 is downloaded and ready to install", with **Update and restart** enabled. |
| One click on **Update and restart** | The window closed, setup ran with no pages to answer, and Forma3D reopened in its own window in about 19 seconds. The Apps entry read 1.5.1 (14e89d1). |
| After the update | "Forma3D was updated to 1.5.1" was shown. All 1,377 installed files matched the 1.5.1 payload digests. The project was still there. The download folder was empty. The deleted desktop shortcut stayed deleted, and the Start menu shortcuts and file type were unchanged. |
| Closing the window | The server stopped. |

Not checked: the download step from GitHub for 1.5.1, which needs 1.5.1 published. The same step was checked for 1.5.0 above.

### Release build of 1.5.1

Pull request 14 was merged on 30 December 2026 as `e28ddff`. CI passed on its last commit, `04b0178`, for the push and for the pull request, before the merge. The installer was rebuilt the same day from the clean clone at `e28ddff` with Node 24.14.1 and NSIS, reusing the installed packages. It is `Forma3D-Setup-1.5.1-e28ddff-x64.exe`, 74,079,599 bytes, SHA-256 `2d21f1c3be69997272f93a52aa748203446a86136517425860349623878a0427`. The release check passed and the payload has 1,377 files. `update.json` and `update.json.sig` were made with `tools/sign_release.mjs`, which verified the signature against the key in `server/updater.mjs`.

Both Windows Sandbox runs had networking off.

| Check | Result |
| --- | --- |
| **Update and restart** from the published 1.5.0 (`10b72bf`) with the signed 1.5.1 files in the download folder | One click. Setup ran with no pages to answer and Forma3D reopened in about 19 seconds with `--updated`. The Apps entry read 1.5.1 (e28ddff), all 1,377 files matched, the project was kept, the download folder was empty, and the deleted desktop shortcut stayed deleted. Closing the window stopped the server. |
| Fresh install with the wizard | Apps entry 1.5.1 (e28ddff). All 1,377 files matched. Five shortcuts and the file type were present. The launcher self-check passed. |
| Desktop shortcut | One hidden server, one app window, no console window. Closing the window stopped the server. |
| Uninstall with the wizard | Shortcuts, Apps entry and file type removed. User data kept. |
| Silent install and uninstall | Both exited 0. The silent install passed the launcher self-check and read the project saved earlier. As designed, it adds no shortcuts and no Apps entry. |
| Upgrade from the published 1.4.0 | Apps entry 1.5.1 (e28ddff), all 1,377 files matched, the project was kept, and the desktop shortcut opened the app window. |

The first attempt at the second run failed to start because the previous Sandbox had not finished shutting down; it was repeated once that had ended.

### Release v1.5.1

The published installer is the `e28ddff` build checked above. CI run 58 on `e28ddff` passed. The annotated tag `v1.5.1` points at `e28ddff`. The owner attached the installer to the draft, and the release was published on 31 December 2026 with `SHA256.txt`, `update.json` and `update.json.sig`.

| Check | Result |
| --- | --- |
| Published release, checked signed out on 31 December 2026 | `releases/latest` returns `v1.5.1`, published and not a pre-release. GitHub reports the installer at 74,079,599 bytes with the SHA-256 above, and its digests for `SHA256.txt`, `update.json` and `update.json.sig` match the local files. |
| **Update and restart** from an installed copy against the published release | In Windows Sandbox with networking on, the published 1.5.0 was installed with the wizard, one project was saved, **Check for updates** was turned on through the server's settings route, and the desktop shortcut was deleted. Nothing was placed in the download folder. Opened from its shortcut, 1.5.0 showed "Forma3D 1.5.1 is available. You have 1.5.0." within 12 seconds. One click on **Update and restart** downloaded the installer from GitHub in about 9 seconds, ran setup with no pages to answer and reopened Forma3D with `--updated` about 26 seconds after the click. The Apps entry read 1.5.1 (e28ddff), all 1,377 files matched, the project was kept, the download folder was empty, and the deleted desktop shortcut stayed deleted. Closing the window stopped the server. |

A first attempt at this run stalled when the download began, while the host's C: drive had under 2 GB free. It was stopped and repeated once space was free.

Not checked: a download and run of the published file on another PC, Windows SmartScreen, the browser-tab shortcut's update path, and the app window with Chrome in place of Edge.

## Recheck the exact commit before sharing

Record the tested commit ID and results locally. The original studio build copies private `public/` files and can include local tracking models. Only use a separate clean clone for a distributable build. See [working on a second PC](README.md#work-on-a-second-pc) for the source transfer procedure.

1. Clone the reviewed local commit into an unrelated folder. Confirm that `git rev-parse HEAD` matches the reviewed hash. Use Node 24 in that clone.

   ```powershell
   npm ci
   npm run build
   node tools/check_release.mjs --build
   npm test
   $env:FORMA_PORT = '48731'
   npm start
   ```

   For offline verification with a populated local npm cache, substitute `npm ci --offline --no-audit --no-fund`. Use an unused loopback port to keep the test separate from the studio server.

2. Confirm that an unauthenticated request to `/api/health` returns HTTP 401. Open the terminal's one-time link. Verify local-only mode, four unavailable studio packages, [Scout import](README.md#try-the-included-character), edit, save, restart and recovery.
3. Try a local body, object, room and shared scene. Inspect a workflow ZIP. Save Scout as a Blender scene, reopen it and check a PNG preview.
4. Run the [synthetic Blender checks](docs/native-tests.md#check-blender-import-and-export). Run the [optional motion test](docs/native-tests.md#check-video-to-animation) separately in a local model-enabled build. Keep the private fixtures out of the clean clone.
5. Confirm `git status --short` is empty after all checks. Keep the test projects and exports local.

## GitHub steps after explicit approval

- [x] Published the reviewed `main` branch at `4cd023b` to `bdibranding-LLC/Forma3D` as the only remote. Unauthenticated requests to the repository return 404. No scanned-people files are in the pushed tree. Backup bundles and internal refs stayed local.
- [x] Verified GitHub Actions. Run 3 on `5ab084c` passed the install, build, release check, portable suite and clean-checkout steps.
- [x] Reviewed the pages on GitHub at `2f7dc9b`. All ten Markdown pages render. Their 98 links resolve, including 28 repository targets, every heading anchor and 20 external sites. GitHub detects the MIT license and marks the repository private. The Scout GLB and preview download with the same size and SHA-256 as the local files.
- [x] Cloned `1ab27b0` from GitHub and repeated the quick start. See [local checks for 1.2.0](#local-checks-for-120). Repeat on the exact commit before tagging a release.
- [x] The owner made the repository public and published release `v1.2.0` at `a0610a1` on 26 December 2026. See [Release v1.2.0](#release-v120).

## Windows updates from the editor

Built on 30 December 2026 for 1.5.0. An installed copy offers **Update and restart** when a newer release carries a signed description. See [Settings](docs/settings.md) for what the user sees.

### Publishing a release that installed copies can install

1. Build and check the installer as before, from the tagged commit.
2. Sign it. The private key is `release-signing-key.pem` in the `.forma3d` folder of the owner's Windows profile. It is not in the repository. Keep a backup somewhere safe.

   ```powershell
   node tools/sign_release.mjs <kit>\Forma3D-Setup-<version>-<build>-x64.exe $env:USERPROFILE\.forma3d\release-signing-key.pem
   ```

3. Upload `update.json` and `update.json.sig` with the installer and `SHA256.txt`. A release without them still shows the download link.
4. The tag must be `v<version>` and the installer must keep its packaged file name. The editor builds the download address from those.

If the key is lost, generate a new one with `--new-key`, put its public key in `server/updater.mjs`, and publish that release without a signed description. Users then update once by hand.

### What is enforced

- The server builds every address from this repository's releases and follows redirects only to GitHub's release storage over HTTPS. The editor and MCP clients cannot name a file, address or command.
- The description must carry a valid Ed25519 signature, name Forma3D for Windows x64, be newer than the installed version, and match the installer's name, size and SHA-256. The file is hashed again just before setup starts.
- Only a managed copy in `%LOCALAPPDATA%\Forma3D`, started by its launcher, updates itself. A source checkout never does.
- The update is refused while renders, exports or generation are running, and the button waits for the project to finish saving.
- Setup's `/UPDATE` mode waits up to a minute for Forma3D to close and changes nothing if it stays open. It then runs the same checks as a manual install.

### Checks on 30 December 2026

Unit tests cover the signature, each field, redirects, short, long and altered downloads, a file changed after download, leftovers and the server endpoints. The portable suite passed 911 with 1 platform-specific skip at `52a4b09`.

Windows Sandbox, networking off, with two local test builds of `52a4b09`: 1.4.0 and a throwaway 1.4.1 signed with the release key. The signed files were placed where a finished download is kept. Both test installers and the signed description were deleted afterwards.

| Check | Result |
| --- | --- |
| Notice on opening | The project picker showed "Forma3D 1.4.1 is downloaded and ready to install" with **Update and restart**. |
| One click, nothing else touched | The window closed, setup showed only its progress page, and the editor reopened in about 19 seconds. The Apps entry read 1.4.1. All 1,377 files matched the payload digests. |
| After the update | The new window showed "Forma3D was updated to 1.4.1". The project saved in 1.4.0 was listed. The downloaded installer had been cleared. A desktop shortcut deleted beforehand stayed deleted. |
| Setup with `/UPDATE` while Forma3D stays open | After a minute setup said nothing was changed and named the installer to run again. The installed files still matched. This ran on an earlier build of the same day, `32a2de7`. |

Not checked: the download itself against GitHub, which first runs for real with the release after 1.5.0; Windows SmartScreen on a file Forma3D downloaded; the browser-tab shortcut's update path; a failure partway through extraction; low disk space; and a second PC.
