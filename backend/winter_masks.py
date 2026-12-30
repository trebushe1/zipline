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
    models=['models/'+x+'.vmdl_c' for x in (
        'winter/broker_hut/broker_hut_01',
        'npc/ghosts_passive/broker_winter_01',
        'props_gameplay/shop/shop_xmas_01',
        'props_gameplay/shop/open_sign_01',
        'props_gameplay/shop/shop_props_01',
        'props_gameplay/shop/shop_01',
        'props_gameplay/shop/shop_model',
        'winter/candy_cane_01',
        'winter/candy_cane_02',
        'winter/poinsettia_plant_01',
        'winter/winter_01_tree_01',
        'winter/winter_christmas_tree_01',
        'clutter/mug_diner_01',
        'diner/diner_coffee_pot_01',
        'hideout/hideout_pitcher',
        'hideout/hideout_winter_garland01',
        'hideout/hideout_winter_garland02',
        'hideout/hideout_winter_wreath01',
        'hideout/hideout_cozy_stringlights',
        'hideout/hideout_winter_mistletoe',
        'particle/events_christmas_star',
        'props_gameplay/item_container_breakable/xmas_giftbox',
        'props_gameplay/item_container_breakable/xmas_giftbox02',
        'props_gameplay/item_container_breakable/xmas_giftbox03',
        'park/park_lantern_01/park_lantern_wall_01',
    )]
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
