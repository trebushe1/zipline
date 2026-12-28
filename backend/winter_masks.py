from pathlib import Path
import tempfile,subprocess
from . import media,tracker,heroes
def main():
    sfd,_=media.tool_paths()
    vrf=heroes.vrf_path()
    version=tracker.latest_manifest(sfd)
    work=Path(tempfile.mkdtemp())
    files=media.SteamFiles(sfd,work,[version])
    files.get(set(),{'game/citadel/gameinfo.gi'})
    models=['models/'+x+'.vmdl_c' for x in ('heroes_wip/familiar/familiar','heroes_wip/familiar/familiar_pillow','particle/xmas_santahat_model','abilities/familiar/familiar_helper_npc')]
    files.fetch_with_dependencies(set(models))
    root=media.game_root(files,version,(files.root(version).parent/'gameinfo.gi').read_text(),work)
    output=Path('/tmp/masks')
    output.mkdir()
    for i,src in enumerate(models):
        folder=work/f'model{i}'
        data=media.convert_model(vrf,root,src,folder)
        if data:
            (output/(Path(src).stem+'.glb')).write_bytes(data)
        elif (folder/'model.glb').exists():
            import shutil
            shutil.copytree(folder,output/f'raw{i}')
    for src in root.rglob('*clothes_xmas_color*.vtex_c'):
        subprocess.run([vrf,'-i',str(src),'-o',str(output/(src.stem+'.png')),'-d'],capture_output=True)
    print(list(output.iterdir()))
if __name__=='__main__':main()
