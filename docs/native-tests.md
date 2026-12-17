# Optional Blender and native tests

The editor and its Node tests can run without Blender or a C++ compiler. The following Windows checks use small synthetic fixtures and work without the studio assets.

## Check Blender import and export

Run PowerShell at the repository root. Set `FORMA_BLENDER` to the full path of `blender.exe` if Blender 5.2 is installed elsewhere.

```powershell
$blender = $env:FORMA_BLENDER
if (-not $blender) { $blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' }
& $blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python worker/smoke.py --
```

Look for `VERIFIED import`. The worker creates an OBJ and a GLB in a temporary folder, imports both, saves a new scene, checks that a second write is refused, and reopens the scene to verify the transforms.

## Check contact geometry

Open **x64 Developer PowerShell for Visual Studio** with the MSVC C++ tools and Windows SDK installed. From the repository root, build the Windows helpers in the ignored `.temp/native/` folder.

```powershell
New-Item -ItemType Directory -Force -Path .temp/native | Out-Null
foreach ($src in @('mesh_contact', 'strand_contact', 'ear_segments')) {
    $dll = if ($src -eq 'ear_segments') { 'ear_segments_v2' } else { $src + '_refit' }
    & cl.exe /nologo /O2 /EHsc /std:c++17 /LD "/Fo.temp\native\$src.obj" "/Fe.temp\native\$dll.dll" "tools\$src.cpp"
    if ($LASTEXITCODE -ne 0) { throw "Build failed for $src" }
}
```

Run both suites using Blender's bundled Python and NumPy. These tests run separately from `npm test`.

```powershell
$blender = $env:FORMA_BLENDER
if (-not $blender) { $blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' }
$py = Join-Path (Split-Path -Parent $blender) '5.2\python\bin\python.exe'
foreach ($test in @('tests/test_contact.py', 'tests/test_ear_comb.py')) {
    & $py -B $test -v
    if ($LASTEXITCODE -ne 0) { throw "$test failed" }
}
```

Both suites should end in `OK`. The contact suite exercises the mesh and strand DLLs. The ear comb suite uses NumPy. The third DLL is for optional earring motion scans. Existing studio installations can still load previously built helpers from local backups if the corresponding DLL is absent from `.temp/native/`.

## Studio-only work

The `--brandon` smoke option, catalog generation, portrait tools, and full motion scans require additional local templates, calibration files, or source archives. Skip those steps in a clean checkout. The catalog exporter accepts `--studio` for a local template path. It also needs the matching hair catalog and strand data.
