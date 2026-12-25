"""Self-contained UE editor project inputs. Only allow-listed files are bundled."""
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
import struct
import zlib


def flat_map(path, color):
    # A constant linear texture preserves the sampler type for heads that
    # came with pigment only. No painted pores are invented.
    def chunk(kind, data):
        return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
    row = b'\x00'+bytes(color)*16
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',16,16,8,2,0,0,0))+
                     chunk(b'IDAT',zlib.compress(row*16))+chunk(b'IEND',b''))


PROJECT = {
    'FileVersion':3,'EngineAssociation':'5.7','Category':'Characters',
    'Description':'Forma3D cinematic face review',
    'DisableEnginePluginsByDefault':True,
    'Plugins':[dict(Name=k,Enabled=True) for k in ('ACLPlugin','HairStrands','AlembicHairImporter',
               'Interchange','InterchangeEditor','PythonScriptPlugin','EditorScriptingUtilities')]
}

CONFIG = """[/Script/Engine.RendererSettings]
r.SkinCache.CompileShaders=True
r.DefaultFeature.MotionBlur=False
r.DefaultFeature.AutoExposure=False
r.AntiAliasingMethod=2
r.Shadow.Virtual.Enable=1
r.DynamicGlobalIlluminationMethod=0
r.ReflectionMethod=0
[/Script/UnrealEd.AnalyticsPrivacySettings]
bSendUsageData=False
[/Script/EngineSettings.GameMapsSettings]
EditorStartupMap=/Engine/Maps/Entry
GameDefaultMap=/Engine/Maps/Entry
"""

GUIDE = """Forma3D  /  Cinematic head
=========================

Extract into a new folder. Use Unreal Editor 5.7 on Windows with a DX12 GPU.
This is an editor review project. Its Python files run only when requested.
With the editor closed, open PowerShell in this folder and adjust $editor.

    $editor = 'C:\\Program Files\\Epic Games\\UE_5.7\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe'
    $flags = @('-RenderOffscreen','-d3d12','-sm6','-unattended','-NoSound','-NoP4','-NoHttp','-NoEpicPortal','-NoLauncher','-NoAnalytics')
    & $editor "$PWD\\Portrait.uproject" "-ExecutePythonScript=$PWD\\Scripts\\cinematic_import.py" @flags
    Get-Content .\\FaceImport.json -Raw | ConvertFrom-Json | Select-Object state,morphs
    & $editor "$PWD\\Portrait.uproject" "-ExecutePythonScript=$PWD\\Scripts\\cinematic_capture.py" -FormaJob=Review @flags

Check that both FaceImport.json and Review/report.json contain state "done".
The capture renders frontal, three-quarter, profile and macro views, matched
lighting, expressions and effect controls. Use a fresh -FormaJob name for
another run. Replace -FormaJob=Review with -FormaJob=Motion for the optional
96-frame test at 24 fps or -FormaJob=Dialogue for two alternate eye lines.
Keep the project separate. After import, place BustReview/BP_CinematicHead
in an empty scene. Open SK_Bust to inspect the twelve shape targets. The
facial groom uses a skin binding. An optional aligned scalp groom is rigid.
To include an existing scalp, put G_Scalp.abc beside SK_Bust.fbx BEFORE
import. Use centimetres with Z up, +Y forward, at the head's rest transform.
No scalp hairstyle or studio library is collected automatically.

Scripts/cinematic_controls.py applies absolute controls to a placed instance.
Use Face(actor, assets) with the loaded FaceImport.json dictionary, then
apply a pose dictionary. Blink and brow use Left and Right suffixes.
Brow accepts -0.6 to 1 in the editor. Use exertion=1.0 for a flushed,
damp finish and 0.0 for dry skin. Compare dry.png and exertion.png.
The neutral editor pose uses a 0.001 brow weight to refresh the skin cache.
smile, squint, pucker and jawOpen take 0 to 1. gazeX and gazeY take -1 to 1.
The nine expression strengths are independent scalars on the skin material.
In gameplay drive them alongside the morphs with the mapping in cinematic_skin.py.
The editor controller is Python and is not part of packaged runtime logic.

Rigged.glb preserves the original identity, appearance and source units with
morph targets. FaceCage.glb is a separate low-resolution transfer surface.
Neither GLB carries Unreal shaders or the optional Alembic grooms.
The FBX has one head bone for attachment. Eye refraction uses a virtual iris
behind an opaque curved cap. Heads prepared with separate lip edges and the
Forma3D oral meshes open under jawOpen. The upper arch stays fixed while
the lower teeth, gums and tongue follow the jaw. Closed source mouths
retain their surface deformation and do not gain teeth during export.
Bust.json records scale, material channels, any flat fallback textures, UV
repairs and groom counts. Normal maps use the glTF convention and the packed
channels are scattering, roughness and metalness. If an input uses AO in red,
that channel only approximates skin coverage. Check the scattering slider.
"""


def write_package(out, meta):
    scripts = Path(__file__).parent
    with ZipFile(out.parent/'Cinematic.zip','x',compression=ZIP_DEFLATED,compresslevel=2) as z:
        z.writestr('Portrait.uproject',json.dumps(PROJECT,indent=2))
        z.writestr('Config/DefaultEngine.ini',CONFIG)
        z.writestr('README.md',GUIDE)
        z.writestr('Content/','')
        for k in ('controls','capture','eye','skin','import','motion'):
            name = 'cinematic_'+k+'.py'
            z.write(scripts/name,'Scripts/'+name)
        for name in ('SK_Bust.fbx','Bust.json','Rigged.glb','FaceCage.glb',*meta['textures'].values()):
            z.write(out/name,'SourceArt/'+name,compress_type=ZIP_STORED if name.endswith(('.png','.jpg')) else ZIP_DEFLATED)
        if meta.get('facial'):
            z.write(out/'G_Facial.abc','SourceArt/G_Facial.abc')
