"""Before/after media for patch summaries: 3D models (GLB) and textures (WebP).

For each recent build, picks the most visible changed models and textures from its
summary, downloads just those files (and the materials and textures they use) for
the build and the one before it, converts them, and uploads them to a GitHub release
named after the build. Only the newest MEDIA_BUILDS builds keep their media: older
releases are deleted, so nothing heavy ever lands in git history.

    python -m backend.media                # add media to new builds, prune old ones
    python -m backend.media --fetch DIR    # download the kept media into DIR (for the site build)

Needs STEAM_USERNAME / STEAM_PASSWORD of an account that owns Deadlock (Steam Guard off),
and the gh CLI with a token that can write releases.
"""
import hashlib
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import unquote
from pathlib import Path

from . import config, model_diff
from .patches import OUT, REPO, git, show, sync_repo

APP, DEPOT = "1422450", "1422456"
VPK = "game/citadel/pak01_dir.vpk"
MEDIA_BUILDS = int(os.environ.get("MEDIA_BUILDS", "10"))
BUDGET = int(os.environ.get("MEDIA_BUDGET_MB", "600")) * 1024 * 1024
MEDIA_VERSION = 4  # bump to redo the media of the kept builds after changing what is picked
PER_RUN = int(os.environ.get("MEDIA_PER_RUN", "3"))  # each build is a few Steam logins; Steam rate limits them
MAX_MODELS = 30
MAX_TEXTURES = 150
MAX_GLB = 25 * 1024 * 1024
TEXTURE_SIZE = 1024
TOOLS = Path(os.environ.get("MEDIA_TOOLS_DIR", config.ROOT / "data" / "tools"))
TOOLS_RELEASE = ("SteamTracking/GameTracking", "tools", "tools-linux-x64.tar.gz")


def log(msg: str) -> None:
    print(msg, flush=True)


def gh(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    res = subprocess.run(["gh", *args], capture_output=True, text=True)
    if check and res.returncode != 0:
        raise RuntimeError(f"gh {' '.join(args[:3])}: {res.stderr.strip()}")
    return res


# ── Tools ──────────────────────────────────────────────

def tool_paths() -> tuple[str, str]:
    """SteamFileDownloader and Source2Viewer-CLI: from env, else SteamDB's prebuilt Linux tools."""
    sfd, vrf = os.environ.get("SFD_PATH"), os.environ.get("VRF_PATH")
    if sfd and vrf:
        return sfd, vrf
    exe = TOOLS / "exe"
    if not exe.exists():
        TOOLS.mkdir(parents=True, exist_ok=True)
        repo, tag, asset = TOOLS_RELEASE
        gh("release", "download", tag, "--repo", repo, "--pattern", asset, "--dir", str(TOOLS), "--clobber")
        with tarfile.open(TOOLS / asset) as tar:
            tar.extractall(TOOLS, filter="tar")
        (TOOLS / asset).unlink()
    return str(exe / "SteamFileDownloader" / "SteamFileDownloader"), str(exe / "Source2Viewer" / "Source2Viewer-CLI")


# ── What to show ───────────────────────────────────────

# Only what is worth a news post: heroes, their abilities and art, items, NPCs and gameplay objects.
# Scenery, lighting, particle sprites, debris and material data maps are left out.
NEWSWORTHY = ("models/heroes", "materials/models/heroes", "models/items", "materials/models/items",
              "models/cosmetics", "models/weapons", "models/abilities", "materials/models/abilities",
              "models/npc", "materials/models/npc", "models/props_gameplay", "materials/models/props_gameplay",
              "models/hideout", "models/match_intro", "panorama/images/")
NOT_NEWSWORTHY = ("particles/", "materials/particle", "models/particle")
SKIP_MODEL = re.compile(r"(^|/)(n\d+_lr\d|.*nomerge|.*_physbox|.*_collision)")
DATA_MAP = re.compile(r"(normal|rough|ambientocclusion|_ao_|_ao\.|metal|height|mask|trans|selfillum|_rma|_orm|spec|_flow|_noise|_ramp)")
BORING = re.compile(r"(light|lamp|dust|pollen|smoke|fog|debris|decal|grime|dirt|noise|gradient|glow|flare|spark|"
                    r"cubemap|skybox|_lod\d|(^|_)(piece|gib|chunk|shard)s?(_|\d|$))")


def newsworthy(path: str, subject: dict) -> bool:
    name = path.rsplit("/", 1)[-1]
    if path.startswith(NOT_NEWSWORTHY) or BORING.search(name):
        return False
    if path.endswith(".vtex_c") and DATA_MAP.search(name):
        return False
    return subject["type"] == "hero" or path.startswith(NEWSWORTHY)


def pick(summary: dict) -> tuple[list[dict], int]:
    """Newsworthy changed models and textures, most visible subjects first, and how many were left out."""
    models, textures, boring = [], [], 0
    for subject in summary["subjects"]:
        for group in subject["groups"]:
            for f in sorted(group["files"], key=lambda f: f["s"] != "a"):
                path, status = f["p"], f["s"]
                is_model = path.endswith(".vmdl_c") and status != "r" and not SKIP_MODEL.search(path)
                if not (is_model or path.endswith(".vtex_c")):
                    continue
                if not newsworthy(path, subject):
                    boring += 1
                    continue
                item = {"path": path, "status": status, "subject": subject["title"]}
                (models if is_model else textures).append(item | {"kind": "model" if is_model else "texture"})
    # Icons and hero art first.
    textures.sort(key=lambda i: not i["path"].startswith("panorama/"))
    return models[:MAX_MODELS] + textures[:MAX_TEXTURES], boring


# ── Steam downloads ────────────────────────────────────

def manifest_id(sha: str) -> str | None:
    m = re.search(r"Manifest ID / date\s*:\s*(\d+)", show(sha, f"manifests/manifest_{DEPOT}.txt"))
    return m[1] if m else None


class SteamFiles:
    """Downloads VPK entries of two builds into <work>/depots/<depot>/<manifest>/."""

    def __init__(self, sfd: str, work: Path, manifests: list[str]):
        self.sfd, self.out, self.manifests = sfd, work / "depots", manifests
        self.requested: set[str] = set()

    def root(self, manifest: str) -> Path:
        return self.out / DEPOT / manifest / "game" / "citadel" / "pak01_dir"

    def get(self, paths: set[str], loose: set[str] = frozenset()) -> None:
        """Entries of pak01_dir.vpk and, in the same login, loose depot files (saved under <depot>/<manifest>/)."""
        paths = sorted(p for p in paths if p not in self.requested)
        loose = sorted(p for p in loose if p not in self.requested)
        if not paths and not loose:
            return
        self.requested.update(paths, loose)
        cmd = [self.sfd, "get", APP, *(f"{DEPOT}:{m}" for m in self.manifests), "--output", str(self.out),
               "--username", os.environ["STEAM_USERNAME"], "--password", os.environ["STEAM_PASSWORD"],
               "--", *(f"{VPK}:{p}" for p in paths), *loose]
        res = subprocess.run(cmd, capture_output=True, text=True)
        # 5: an old manifest is no longer served, 6: some path is gone. Both still download the rest.
        if res.returncode not in (0, 5, 6):
            raise RuntimeError(f"SteamFileDownloader exit {res.returncode}: {res.stderr.strip()[-800:]}")
        if res.returncode == 5:
            log("  [warn] Steam did not give access to one of the manifests (old build?)")

    def fetch_with_dependencies(self, paths: set[str]) -> None:
        """Traverse each build independently, including external meshes and shared materials."""
        self.links = {m: {} for m in self.manifests}
        wanted = set(paths)
        while wanted:
            batch = sorted(wanted)
            for i in range(0, len(batch), 300):
                self.get(set(batch[i:i + 300]))
            wanted = set()
            for manifest, graph in self.links.items():
                root = self.root(manifest)
                for name in batch:
                    src = root / name
                    if not src.is_file() or name.endswith(".vtex_c"):
                        continue
                    graph[name] = visual_refs(src.read_bytes())
                    wanted.update(graph[name])
            wanted -= self.requested

        # A partial Steam response can leave holes in one build. Retry just those
        # files once, without retrying removed top-level models from the other build.
        missing = {dep for m, graph in self.links.items() for deps in graph.values()
                   for dep in deps if not (self.root(m) / dep).is_file()}
        if missing and not getattr(self, "_retried", False):
            self._retried = True
            self.requested.difference_update(missing)
            previous = self.links
            self.fetch_with_dependencies(missing)
            for m, graph in previous.items():
                self.links[m].update(graph)


def visual_refs(data: bytes) -> set[str]:
    result = set()
    for ref in references(data):
        ref = ref.replace(chr(92), "/").removesuffix("_c")
        if (ref.endswith((".vmdl", ".vmesh", ".vmat", ".vtex", ".vskel"))
                and not ref.startswith("/") and ".." not in ref.split("/")):
            result.add(ref + "_c")
    return result


def dependencies(graph, name):
    pending, seen = {name}, set()
    while pending:
        path = pending.pop()
        seen.add(path)
        pending.update(graph.get(path, set()) - seen)
    return seen - {name}


def references(data: bytes) -> list[str]:
    """Resource names from the RERL block of a compiled Source 2 resource."""
    try:
        _, _, _, block_offset, count = struct.unpack_from("<IHHII", data, 0)
        pos = 8 + block_offset
        for _ in range(count):
            offset, _size = struct.unpack_from("<II", data, pos + 4)
            if data[pos:pos + 4] == b"RERL":
                start = pos + 4 + offset
                rel, n = struct.unpack_from("<II", data, start)
                out = []
                for j in range(n):
                    entry = start + rel + j * 16
                    name_at = entry + 8 + struct.unpack_from("<Q", data, entry + 8)[0]
                    out.append(data[name_at:data.index(b"\0", name_at)].decode("utf-8", "replace"))
                return out
            pos += 12
    except (struct.error, ValueError):
        pass
    return []


# ── Conversion ─────────────────────────────────────────

def game_root(files: SteamFiles, manifest: str, gameinfo: str, work: Path) -> Path:
    """Source2Viewer resolves dependencies through gameinfo.gi search paths: game/citadel/<path>."""
    if "SearchPaths" not in gameinfo:  # without it nothing a model uses is found, and it still "converts"
        raise ValueError(f"not a gameinfo.gi: {gameinfo[:80]!r}")
    citadel = work / f"root-{manifest}" / "game" / "citadel"
    if not citadel.exists():
        # Downloads are done by now; a symlink would not do, the loader resolves it back to pak01_dir.
        citadel.parent.mkdir(parents=True)
        content = files.root(manifest)
        content.mkdir(parents=True, exist_ok=True)
        content.rename(citadel)
        (citadel / "gameinfo.gi").write_text(gameinfo, "utf-8")
    return citadel


def convert_model(vrf: str, citadel: Path, path: str, tmp: Path) -> bytes | None:
    src = citadel / path
    if not src.exists():
        return None
    tmp.mkdir(parents=True)
    out = tmp / "model.glb"
    result = subprocess.run([vrf, "-i", str(src), "--game", str(citadel / "gameinfo.gi"), "-o", str(out), "-d",
                    "--gltf_export_format", "glb", "--gltf_export_materials", "--gltf_textures_adapt"], capture_output=True, text=True)
    if result.returncode or not out.exists():
        log(f"  [warn] failed model export: {path}")
        return None
    try:
        for size in (2048, TEXTURE_SIZE, 512):
            data = pack_glb(out, size)
            if len(data) <= MAX_GLB:
                return data
    except (ValueError, KeyError, IndexError, struct.error, OSError) as exc:
        log(f"  [warn] incomplete model {path}: {exc}")
        return None
    log(f"  [warn] model exceeds size limit: {path}")
    return None


def convert_texture(vrf: str, citadel: Path, path: str, tmp: Path) -> bytes | None:
    src = citadel / path
    if not src.exists():
        return None
    tmp.mkdir(parents=True)
    # The CLI writes the PNG into the folder of the -o path, under the texture's own name.
    subprocess.run([vrf, "-i", str(src), "-o", str(tmp / "texture.png"), "-d"], capture_output=True, text=True)
    pngs = sorted(tmp.rglob("*.png"))
    if not pngs:
        return None
    from PIL import Image
    with Image.open(pngs[0]) as img:
        img.thumbnail((TEXTURE_SIZE, TEXTURE_SIZE))
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=85)
    return buf.getvalue()


def pack_glb(path: Path, size: int = TEXTURE_SIZE) -> bytes:
    """Embed the PNGs Source2Viewer writes next to a .glb, shrunk, so one small file holds the model."""
    from PIL import Image
    data = path.read_bytes()
    json_len = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + json_len])
    rest = 20 + json_len
    binary = bytearray(data[rest + 8:rest + 8 + struct.unpack_from("<I", data, rest)[0]]) if rest < len(data) else bytearray()

    primitives = [p for mesh in doc.get("meshes", []) for p in mesh["primitives"]]
    if not primitives or any("POSITION" not in p["attributes"] for p in primitives):
        raise ValueError("missing geometry")
    images = doc.get("images", [])
    textures = doc.get("textures", [])
    for tex in textures:
        if not 0 <= tex.get("source", -1) < len(images):
            raise ValueError("missing texture image")
    for prim in primitives:
        if "material" not in prim and "COLOR_0" not in prim["attributes"]:
            raise ValueError("unshaded primitive")
        if "material" in prim:
            mat = doc["materials"][prim["material"]]
            for group in (mat, mat.get("pbrMetallicRoughness", {})):
                for key, info in group.items():
                    if key.endswith("Texture") and not 0 <= info["index"] < len(textures):
                        raise ValueError("broken material texture")
    for image in images:
        uri = image.get("uri")
        if not uri:
            view = doc["bufferViews"][image["bufferView"]]
            start = view.get("byteOffset", 0)
            if not view["byteLength"] or start + view["byteLength"] > len(binary):
                raise ValueError("missing embedded image")
            continue
        if uri.startswith("data:"):
            continue
        img_path = (path.parent / unquote(uri)).resolve()
        if not img_path.is_relative_to(path.parent.resolve()):
            raise ValueError("image outside export")
        del image["uri"]
        with Image.open(img_path) as img:
            img = img.convert("RGBA" if "A" in img.getbands() or "transparency" in img.info else "RGB")
            img.thumbnail((size, size), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            # Preserve alpha, normals and packed material channels without JPEG artifacts.
            if size > 512 or img.mode == "RGBA" or re.search("normal|orm|mask|rough|metal", uri, re.I):
                img.save(buf, "PNG", compress_level=4)
                image["mimeType"] = "image/png"
            else:
                img.save(buf, "JPEG", quality=94, subsampling=0)
                image["mimeType"] = "image/jpeg"
        while len(binary) % 4:
            binary.append(0)
        doc.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(binary), "byteLength": buf.tell()})
        image["bufferView"] = len(doc["bufferViews"]) - 1
        binary += buf.getvalue()
    for material in doc.get("materials", []):
        # Keep only useful shader flags, never temporary paths from the exporter.
        params = material.pop("extras", {})
        def flags(obj):
            if isinstance(obj, dict):
                for key, val in obj.items():
                    if key.upper() in {"F_TRANSLUCENT", "F_ALPHA_TEST", "F_GLASS", "F_SELF_ILLUM"} and val in (1, "1"):
                        yield key.upper()
                    yield from flags(val)
        enabled = set(flags(params))
        if enabled:
            material["extras"] = dict.fromkeys(sorted(enabled), True)
        if material.get("alphaMode", "OPAQUE") == "OPAQUE":
            if "F_ALPHA_TEST" in enabled:
                material["alphaMode"] = "MASK"
            elif "F_TRANSLUCENT" in enabled:
                material["alphaMode"] = "BLEND"
    for part in doc.get("meshes", []) + doc.get("nodes", []):
        if "name" in part:  # names carry the absolute path of the temporary input file
            part["name"] = part["name"].rsplit("/", 1)[-1]
    if binary:
        while len(binary) % 4:
            binary.append(0)
        doc.setdefault("buffers", [{}])[0]["byteLength"] = len(binary)

    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    chunks = struct.pack("<II", len(js), 0x4E4F534A) + js
    if binary:
        chunks += struct.pack("<II", len(binary), 0x004E4942) + bytes(binary)
    return struct.pack("<III", 0x46546C67, 2, 12 + len(chunks)) + chunks


# ── Per build ──────────────────────────────────────────

def asset_name(path: str, side: str, kind: str) -> str:
    return f"{hashlib.sha1(path.encode()).hexdigest()[:12]}-{side}.{'glb' if kind == 'model' else 'webp'}"


def same_picture(a: bytes, b: bytes) -> bool:
    """Textures that were only recompiled: equal after shrinking, give or take compression noise."""
    from PIL import Image, ImageChops, ImageStat
    with Image.open(io.BytesIO(a)) as x, Image.open(io.BytesIO(b)) as y:
        x, y = (i.convert("RGBA").resize((64, 64)) for i in (x, y))
        return max(ImageStat.Stat(ImageChops.difference(x, y)).mean) < 2


def include_related(summary, items, history):
    """Use actual dependencies of recent models even if only a material changed."""
    changed = {f["p"] for subject in summary["subjects"] for group in subject["groups"]
               for f in group["files"]}
    known = changed | {i["path"] for i in items}
    slots = MAX_MODELS - sum(i["kind"] == "model" for i in items)
    for older in history:
        if slots <= 0:
            return
        previous = json.loads((OUT / older["file"]).read_text("utf-8"))
        for model, deps in previous.get("modelSources", {}).items():
            if model in known:
                continue
            known.add(model)
            if changed.intersection(deps):
                subject = previous.get("media", {}).get(model, {}).get("subject", "Модели")
                items.append(dict(path=model, subject=subject, kind="model", status="m"))
                slots -= 1
                if not slots:
                    return


def make_media(summary: dict, sfd: str, vrf: str, history=()) -> tuple[str, dict, int, dict] | None:
    items, boring = pick(summary)
    include_related(summary, items, history)
    if not items:
        return None
    # Builds read from Steam by backend.tracker carry their manifests; SteamDB's are in its history.
    if summary.get("manifests"):
        old, new = summary["manifests"]["before"], summary["manifests"]["after"]
    else:
        old, new = manifest_id(summary["parent"]), manifest_id(summary["sha"])
    gameinfo = summary.get("gameinfo") or show(summary["sha"], "game/citadel/gameinfo.gi") or show("HEAD", "game/citadel/gameinfo.gi")
    if not new:
        return None
    work = Path(tempfile.mkdtemp(prefix=f"media-{summary['build']}-"))
    try:
        sides = [("after", new)] + ([("before", old)] if old and old != new else [])
        files = SteamFiles(sfd, work, [m for _, m in sides])
        files.fetch_with_dependencies({i["path"] for i in items})

        out_dir, media, unchanged = work / "out", {}, 0
        out_dir.mkdir()
        for n, item in enumerate(items):
            entry = {"kind": item["kind"], "subject": item["subject"], "status": item["status"]}
            blobs, sources = {}, {}
            for side, manifest in sides:
                if side == "before" and item["status"] == "a" or side == "after" and item["status"] == "r":
                    continue
                citadel = game_root(files, manifest, gameinfo, work)
                sources[side] = citadel / item["path"]
                convert = convert_model if item["kind"] == "model" else convert_texture
                if item["kind"] == "model":
                    deps = dependencies(files.links[manifest], item["path"])
                    if side == "after" and deps:
                        summary.setdefault("modelSources", {})[item["path"]] = sorted(deps)
                    missing = {d for d in deps if not (citadel / d).is_file()}
                    if missing:
                        log(f"  [warn] {side} {item['path']} missing {sorted(missing)[:5]}")
                        entry.setdefault("incomplete", []).append(side)
                blob = convert(vrf, citadel, item["path"], work / "tmp" / f"{n}-{side}")
                if blob:
                    blobs[side] = blob
            if item["kind"] == "model" and "after" not in blobs:
                continue  # never present an old model as the current object
            if len(blobs) == 2 and item["kind"] == "texture" and same_picture(blobs["before"], blobs["after"]):
                unchanged += 1  # Valve rebuilds hundreds of assets without touching how they look
                continue
            if len(blobs) == 2 and item["kind"] == "model":
                # A model can change only inside (ragdoll, animations, skins): say what, and that it looks the same.
                same_look = model_diff.look_signature(blobs["before"]) == model_diff.look_signature(blobs["after"])
                inner = model_diff.inner_changes(vrf, sources["before"], sources["after"])
                if same_look and not inner and not entry.get("incomplete"):
                    unchanged += 1
                    continue
                if same_look and not entry.get("incomplete"):
                    entry["sameLook"] = True
                if inner:
                    entry["inner"] = inner
            for side, blob in blobs.items():
                name = asset_name(item["path"], side, item["kind"])
                (out_dir / name).write_bytes(blob)
                entry[side] = name
            if blobs:
                media[item["path"]] = entry
        # Link to an exported parent, never guess attachment transforms from filenames.
        for parent, deps in summary.get("modelSources", {}).items():
            if parent in media and not media[parent].get("incomplete"):
                for dep in deps:
                    if dep in media and parent not in summary["modelSources"].get(dep, []):
                        media[dep].setdefault("parentModel", parent)
        if not media:
            return None

        tag = f"media-{summary['build']}-{summary['sha'][:8]}"
        gh("release", "delete", tag, "--yes", "--cleanup-tag", check=False)
        gh("release", "create", tag, "--title", f"Медиа билда {summary['build']}", "--prerelease", "--latest=false",
           "--notes", "Модели и текстуры «до/после» для страницы «Изменения». Удаляется автоматически.")
        assets = sorted(out_dir.iterdir())
        for i in range(0, len(assets), 50):
            gh("release", "upload", tag, *map(str, assets[i:i + 50]))
        return tag, media, sum(a.stat().st_size for a in assets), {"boring": boring, "unchanged": unchanged}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def drop_media(path: Path, summary: dict) -> None:
    if summary.get("mediaTag"):
        gh("release", "delete", summary["mediaTag"], "--yes", "--cleanup-tag", check=False)
    for key in ("media", "mediaTag", "mediaBytes", "mediaSkipped", "mediaDone", "mediaVersion"):
        summary.pop(key, None)
    path.write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")), "utf-8")


def main() -> int:
    if "--fetch" in sys.argv:
        return fetch(Path(sys.argv[sys.argv.index("--fetch") + 1]))
    if not (os.environ.get("STEAM_USERNAME") and os.environ.get("STEAM_PASSWORD")):
        log("STEAM_USERNAME / STEAM_PASSWORD are not set: skipping models and textures")
        return 0

    index_path = OUT / "index.json"
    index = json.loads(index_path.read_text("utf-8"))
    builds = index["builds"]
    if not (REPO / ".git").exists():
        sync_repo()

    tools = None
    old_media = [entry.get("media") for entry in builds]
    used = made_now = 0
    stopped = False
    for i, entry in enumerate(builds):
        path = OUT / entry["file"]
        summary = json.loads(path.read_text("utf-8"))
        if i >= MEDIA_BUILDS or used >= BUDGET:
            if summary.get("mediaTag") or entry.get("media"):
                log(f"build {entry['build']}: dropping old media")
                drop_media(path, summary)
                entry.pop("media", None)
            continue
        stale = summary.get("mediaVersion", 1) < MEDIA_VERSION
        if (not summary.get("mediaDone") or stale) and entry["size"] != "empty" and not stopped and made_now < PER_RUN:
            tools = tools or tool_paths()
            log(f"build {entry['build']}: making media")
            made_now += 1
            try:
                made = make_media(summary, *tools, history=builds[i+1:i+1+MEDIA_BUILDS])
            except Exception as exc:
                # Login trouble or rate limits: try again on the next run, keep what is done.
                log(f"::warning::build {entry['build']}: media failed: {exc}")
                stopped = True
                continue
            if made:
                summary["mediaTag"], summary["media"], summary["mediaBytes"], summary["mediaSkipped"] = made
                log(f"  {len(made[1])} items, {made[2] / 1e6:.1f} MB")
            else:
                if summary.get("mediaTag"):
                    gh("release", "delete", summary["mediaTag"], "--yes", "--cleanup-tag", check=False)
                for key in ("media", "mediaTag", "mediaBytes", "mediaSkipped"):
                    summary.pop(key, None)
                entry.pop("media", None)
            summary["mediaDone"], summary["mediaVersion"] = True, MEDIA_VERSION
            path.write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")), "utf-8")
        used += summary.get("mediaBytes", 0)
        if summary.get("media"):
            entry["media"] = len(summary["media"])

    if old_media != [entry.get("media") for entry in builds]:
        import time
        index["updatedAt"] = int(time.time() * 1000)
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", "utf-8")
    return 1 if stopped else 0  # a failed run shows up in Actions (and GitHub emails the owner)


def fetch(dest: Path) -> int:
    """Download the media releases of the builds in data/patches into dest/<tag>/."""
    for path in sorted(OUT.glob("*.json")):
        if path.name == "index.json":
            continue
        tag = json.loads(path.read_text("utf-8")).get("mediaTag")
        if tag:
            res = gh("release", "download", tag, "--dir", str(dest / tag), "--clobber", check=False)
            log(f"{tag}: {'ok' if res.returncode == 0 else res.stderr.strip()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
