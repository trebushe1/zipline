"""One-off winter scene export. Keep the Steam depot outside the output."""
from pathlib import Path
import subprocess
import shutil
import tempfile
import json
from . import media, heroes, tracker

def main():
    out=Path('/tmp/still-scene')
    work=Path(tempfile.mkdtemp())
    sfd,_=media.tool_paths()
    vrf=heroes.vrf_path()
    version=tracker.latest_manifest(sfd)
    files=media.SteamFiles(sfd,work,[version])
    root=files.root(version)
    files.get(set(),{'game/citadel/gameinfo.gi',
        'game/citadel/maps/dl_hideout.vpk:regex:.*[.](vwrld|vwnod|vents|vmdl|vtex|vmat|vmesh|vmap|vagrp|vphys|vlightmap|vskel)_c$'})
    game=root.parent
    print('Map files',sum(1 for x in game.rglob('*') if x.is_file()))
    models=set()
    import urllib.request
    url='https://raw.githubusercontent.com/SteamDatabase/GameTracking-Deadlock/master/game/citadel/pak01_dir.txt'
    for line in urllib.request.urlopen(url):
        name=line.decode().split(' CRC:')[0].strip()
        if name.startswith('models/hideout/') and name.endswith('.vmdl_c') and '..' not in name:
            models.add(name)
    refs=set()
    for path in game.rglob('*_c'):
        if path.suffix not in ('.vtex_c','.vphys_c'):
            refs.update(media.visual_refs(path.read_bytes()))
    print('Models',len(models),'Map references',len(refs))
    files.fetch_with_dependencies(models|{r for r in refs if not r.startswith('maps/')})
    citadel=media.game_root(files,version,(game/'gameinfo.gi').read_text(),work)
    out.mkdir()
    for i,name in enumerate(sorted(models,key=lambda n:('winter' not in n and 'ornament' not in n,n))):
        folder=work/f'obj{i}'
        data=media.convert_model(vrf,citadel,name,folder)
        if data:
            dst=out/Path(name).with_suffix('.glb').name
            dst.write_bytes(data)
        shutil.rmtree(folder,ignore_errors=True)
        if i%20==0:print('Processed',i+1)
    print('Exported',len(list(out.glob('*.glb'))))
    for path in game.rglob('*_c'):
        if 'dl_hideout' in path.parts:
            dest=citadel.joinpath(*path.parts[path.parts.index('dl_hideout')+1:])
            dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(path,dest)
    worlds=list(citadel.rglob('*.vwrld_c'))
    print('Worlds',worlds)
    for world in worlds:
        dest=work/'world'/'Hideout.glb'
        dest.parent.mkdir(exist_ok=True)
        cmd=[vrf,'-i',str(world),'--game',str(citadel/'gameinfo.gi'),'-o',str(dest),'-d','--gltf_export_format','glb','--gltf_export_materials','--gltf_textures_adapt']
        res=subprocess.run(cmd,capture_output=True,text=True)
        print('World status',res.returncode,res.stdout[-600:],res.stderr[-600:])
        if dest.exists():
            shutil.copytree(dest.parent,out/'Map',dirs_exist_ok=True)
            break

if __name__=='__main__':
    main()
