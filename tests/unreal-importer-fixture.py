"""Portable regression checks. The engine commandlet is tested independently."""
from pathlib import Path
from types import SimpleNamespace
from contextlib import nullcontext
import json
import runpy
import sys

root = Path(sys.argv[1])
module = runpy.run_path(str(root / "ImportForma.py"))
doc, key, portrait = module["read_package"](root)
assert doc["schema"] == "forma3d/scene/1"
assert key.startswith("Scene_") and portrait is None
assert len(doc["instances"]) == 2 and len(doc["assets"]) == 1
assert doc["instances"][0]["components"][0]["unrealWorld"]["position"] == [300, -100, 200]
assert doc["cameraCuts"][1]["startSeconds"] == 1.5
assert module["frame"](1.5, doc["fps"]) == 45
pose = [0, 0, 0, 0, 0, 170, 20, 100, 4]
end = [10, 0, 0, 0, 0, -170, 30, 200, 8]
keys = list(module["shot_keys"](0, 24, pose, end, "smooth"))
assert keys[6][1][0] == 1.5625
assert keys[12][1][5] == 180
assert list(module["shot_keys"](0, 24, pose, end, "cut")) == [(0, pose)]


class Actor:
    def __init__(self, location):
        self.tags = []
        self.location = location
        self.static_mesh_component = self

    def set_editor_property(self, key, value):
        setattr(self, key, value)

    def get_editor_property(self, key):
        return getattr(self, key)

    def get_level(self):
        return "TestMap"

    def set_actor_label(self, name):
        self.name = name

    def set_actor_scale3d(self, scale):
        self.scale = scale

    def set_static_mesh(self, mesh):
        self.mesh = mesh

    def set_collision_profile_name(self, profile):
        self.profile = profile

    def set_folder_path(self, folder):
        self.folder = folder


class Mesh:
    pass


class Editor:
    def __init__(self):
        self.actors = [Actor((0, 0, 0))]

    def get_all_level_actors(self):
        return self.actors

    def spawn_actor_from_class(self, cls, location, rotation):
        actor = cls(location)
        self.actors.append(actor)
        return actor

    def destroy_actor(self, actor):
        self.actors.remove(actor)


editor = Editor()
external = editor.actors[0]
u = SimpleNamespace(EditorActorSubsystem=Editor, get_editor_subsystem=lambda _: editor,
                    ScopedEditorTransaction=lambda name: nullcontext(), Name=str,
                    Vector=lambda *xyz: xyz, Quat=lambda *xyzw: SimpleNamespace(rotator=lambda: xyzw),
                    StaticMeshActor=Actor, StaticMesh=Mesh, log=lambda text: None)
scene = {"instances": doc["instances"]}
assets = {doc["assets"][0]["id"]: ([Mesh()], [])}
for _ in range(2):
    actors, sequence = module["install"](u, scene, "/Game/Test", key, assets)
    assert len(editor.actors) == 3 and editor.actors[0] is external
    assert len(actors) == 2 and sequence is None
    assert actors[0].location == (300, -100, 200)
    assert actors[0].profile == "BlockAll" and actors[0].mesh is actors[1].mesh
before = list(editor.actors)
scene["instances"][1]["components"][0]["assetId"] = "missing"
try:
    module["install"](u, scene, "/Game/Test", key, assets)
    raise AssertionError("Expected an invalid asset reference")
except KeyError:
    assert before == editor.actors

manifest = root / "Scene.forma.json"
asset = root / doc["assets"][0]["file"]
asset.write_bytes(asset.read_bytes() + b"corrupt")
try:
    module["read_package"](root)
    raise AssertionError("Expected a digest failure")
except ValueError as exc:
    assert "Damaged" in str(exc)
doc["assets"][0]["file"] = "../outside.glb"
manifest.write_text(json.dumps(doc), encoding="utf-8")
try:
    module["read_package"](root)
    raise AssertionError("Expected an unsafe path failure")
except ValueError as exc:
    assert "Invalid GLB path" in str(exc)
print("FORMA IMPORT FIXTURES OK")
