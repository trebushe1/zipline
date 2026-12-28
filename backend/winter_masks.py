"""Preserve original mask channels separately from glTF's adapted materials."""
from pathlib import Path
import tempfile,subprocess
from . import media,tracker,heroes
from PIL import Image

def main():
    sfd,_=media.tool_paths()
    vrf=heroes.vrf_path()
    version=tracker.latest_manifest(sfd)
    work=Path(tempfile.mkdtemp())
    files=media.SteamFiles(sfd,work,[version])
    files.get({f'panorama/images/ranked/badges/rank{i}/badge_lg_psd.vtex_c' for i in range(1,12)})
    output=Path('/tmp/masks')
    output.mkdir()
    for src in files.root(version).rglob('*.vtex_c'):
        dest=output/src.parent.name;dest.mkdir(exist_ok=True)
        subprocess.run([vrf,'-i',str(src),'-o',str(dest/(src.parent.name+'.png')),'-d'],capture_output=True)
    for pic in output.rglob('*.png'):
        im=Image.open(pic)
        print(pic.name,im.mode,im.getextrema())
if __name__=='__main__':
    main()
