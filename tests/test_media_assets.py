import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image
from backend import media


class Assets(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_external_mesh_deep_cycle_and_retry(self):
        files = media.SteamFiles("", self.root, ["new"])
        chain = ["x.vmdl_c", "a.vmdl_c", "b.vmdl_c", "c.vmesh_c", "d.vmat_c", "e.vtex_c"]
        tries = []
        def get(paths):
            files.requested.update(paths)
            for name in paths:
                if name == chain[-1] and not tries:
                    tries.append(name)
                    continue
                dest = files.root("new") / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(name)
        def refs(data):
            return [chain[chain.index(data.decode())+1], "x.vmdl", "../unsafe.vmat"]
        with patch.object(files, "get", get), patch.object(media, "references", refs):
            files.fetch_with_dependencies({chain[0]})
        self.assertTrue((files.root("new") / chain[-1]).exists())
        self.assertEqual(media.dependencies(files.links["new"], chain[0]), set(chain[1:]))

    def test_material_only_patch(self):
        (self.root / "old").write_text(json.dumps({"modelSources":{"house.vmdl_c":["brick.vmat_c"]}}))
        items = []
        with patch.object(media, "OUT", self.root):
            media.include_related({"subjects":[{"groups":[{"files":[{"p":"brick.vmat_c"}]}]}]},
                                  items, [{"file":"old"}])
        self.assertEqual([x["path"] for x in items], ["house.vmdl_c"])

    def test_self_contained_alpha(self):
        doc = {"meshes":[{"primitives":[{"attributes":{"POSITION":0},"material":0}]}],
               "materials":[{"extras":{"flags":{"F_ALPHA_TEST":1}},
                             "pbrMetallicRoughness":{"baseColorTexture":{"index":0}}}],
               "textures":[{"source":0}], "images":[{"uri":"a%20b.png"}]}
        js = json.dumps(doc).encode()
        model = self.root / "model.glb"
        model.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 20+len(js), len(js), 0x4E4F534A)+js)
        with self.assertRaises(FileNotFoundError):
            media.pack_glb(model)
        Image.new("RGBA", (4,4), (0,25,30,123)).save(self.root / "a b.png")
        packed, binary = media.model_diff._glb(media.pack_glb(model))
        self.assertEqual(packed["materials"][0]["alphaMode"], "MASK")
        self.assertNotIn("uri", packed["images"][0])
        self.assertTrue(binary.startswith(bytes.fromhex("89504e47")))
