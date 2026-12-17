# Form3D GitHub readiness checklist

**First milestone** — A new contributor can clone the source, start a blank character, import a mesh, save it, and reopen it without access to the developer's files.

**Recommended first release** — Ship the editor with a small, original sample. Keep the existing character and hair libraries local until their distribution permissions are clear.

## Local baseline · 17 December 2026

- [x] Checked the project root. It has a [README](README.md), [npm lockfile](package-lock.json), and [.gitignore](.gitignore). The original folder had no Git history.
- [x] All 243 original tests passed with the local library on Node 24.14.1 before changes.
- [x] Reviewed the original ignore rules. They exposed about 12.6 GiB, including backups, the studio library, and browser assets. The 732.8 MiB Blender template alone exceeds [GitHub's 100 MiB limit for ordinary Git files](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github#file-size-limits).

**Publication is on hold.** No remote is configured. Keep the original assets local. The only approved existing brand file is the v1 off-white SVG, credited to bdibranding LLC under Project settings.

## 1. Decide what can leave this computer

- [ ] Choose the GitHub owner, repository name, and visibility. The working project name is Form3D. The app and launcher retain **Forma**.
- [ ] Select a license for the code and new sample before distribution. MIT is a proposal only. The company logo is excluded from any code license.
- [x] Exclude the character likeness, references, game-derived hair, animations, clothing, portraits, reel, and derived data. Their redistribution permissions have not been reviewed.
- [x] Include [dependency notices](THIRD_PARTY_NOTICES.md) and the approved SVG. Check that the displayed symbol matches the supplied master.
- [x] Extend `.gitignore` for `backups/`, local environment files, Blender backups, and compiled helpers. Keep `data/`, `exports/`, `dist/`, and `node_modules/` excluded. Preserve the local originals.
- [x] Keep `studio/` and the existing media in `public/` out of the first commit. Select approved files individually. Review `docs/`, `design/`, and generated JSON for personal paths, images, and embedded model data.
- [x] Include the original [Scout GLB](examples/Scout.glb) and an [editor screenshot](examples/Scout.png).

## 2. Make the source work without private assets

- [x] Update [tag generation](tools/write_tags.mjs) and [server startup](server/app.mjs) to handle a missing hair library. An absent library is supported. An incomplete catalog still fails tag generation.
- [x] Start with a blank character in [workspace setup](src/storage.js) when the template is absent. Hide unavailable template, hair, and motion options. Verify a first launch without missing-file errors.
- [x] Separate portable tests from full-library checks. [Hair tests](tests/hair.test.mjs) expect 632 styles and [history tests](tests/history.test.mjs) verify the original models and Blender template. Keep those checks runnable locally.
- [x] Remove the machine-specific path in `blender/export_catalog_hair.py`. Document how to rebuild the optional contact-test DLLs from `tools/*.cpp` without restoring `backups/`.

## 3. Prepare the first commit

- [x] Put source setup at the top of the README. Explain that `Launch Forma.cmd` needs a built `dist/`. Document Node 24, Blender 5.2 for renders and exports, `FORMA_BLENDER`, and which features need optional assets.
- [x] Preserve the current launcher and `/api/health` name for compatibility. A product rename is a separate decision.
- [x] Describe the blank-character workflow and where local saves and exports go. Replace links into local backups in `docs/rings.md` and `docs/wrist-animation.md`.
- [x] Add GitHub Actions to install from the lockfile, build, and run the portable tests on Node 24. The source lockfile returned zero known vulnerabilities on 17 December 2026. The workflow has not been run on GitHub.
- [x] Initialize Git on `main` and inspect the staged files, sizes, and common credential patterns. The largest file is the original Scout sample. No private library files were staged.

## 4. Test a fresh local clone before pushing

- [x] Clone the local commit into an unrelated directory with no shared asset folders. Run the following from that clone.

  ```powershell
  npm ci
  npm run build
  npm test
  npm start
  ```

- [x] Check that [health](http://127.0.0.1:47831/api/health) returns `ok: true`. Open [the editor](http://127.0.0.1:47831/), import the sample GLB or OBJ, edit it, save, restart, and verify the project reopens.
- [x] In a second PowerShell window at the clone root, run the Blender 5.2 import check. Reserve `--brandon` for local testing with the template installed.

  ```powershell
  $blender = $env:FORMA_BLENDER
  if (-not $blender) { $blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' }
  & $blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python worker/smoke.py --
  ```

- [x] Export the sample from the editor as a new `.blend`, reopen it in Blender, and render a PNG. Check that `git status --short` still returns no changes.

### Verification record · 17 December 2026

The isolated clone of `b99fb1f` passed installation, build, all 144 portable tests, startup and the Blender import check. The browser test used a separate loopback port to avoid the studio workspace. All four optional asset flags were off. Scout retained an 18° Y rotation after restarting. Project settings showed the approved logo and company credit on desktop and mobile.

Blender 5.2 reopened the exported scene with 59 meshes and loaded the 809 × 960 preview. Git reported no changes in the clone. The build reported bundle size and Lucide directive warnings. Headless Edge logged WebGL warnings, and the sandbox blocked Blender's optional thumbnail cache. These warnings did not prevent the verified operations.

## 5. Publish and verify

- [ ] Confirm the remote owner and visibility, push the reviewed commit, and verify the GitHub Actions run.
- [ ] Check the rendered README and links on GitHub. Clone from GitHub and repeat the quick start before tagging the first release.
