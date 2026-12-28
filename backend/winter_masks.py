"""Static props for the holiday hideout study."""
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
    models=['models/'+x+'.vmdl_c' for x in ('npc/patron_amber/patron_amber','npc/patron_amber/patron_amber_particle_antlers','particle/soul_gem','props_gameplay/powerup_idol/powerup_souls','props_gameplay/powerup_idol/powerup_stopwatch','props_gameplay/powerup_tomes/powerup_damage_tome','props_gameplay/powerup_tomes/powerup_health_tome','props_gameplay/powerup_tomes/powerup_spirit_tome')]
    files.fetch_with_dependencies(set(models)|{'materials/models/particle/soul_orb_selfillum_png_adf32903.vtex_c','models/npc/patron_amber/material/amber_effigy_emissive_psd_efc15fa9.vtex_c'})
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
    for src in root.rglob('*.vtex_c'):
        if 'amber_effigy_emissive' in src.name or 'soul_orb_selfillum' in src.name:
            subprocess.run([vrf,'-i',str(src),'-o',str(output/(src.stem+'.png')),'-d'],capture_output=True)
    print(list(output.iterdir()))
if __name__=='__main__':main()
