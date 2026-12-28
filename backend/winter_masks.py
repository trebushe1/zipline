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
    files.get({'regex:^models/hideout/materials/hideout_winter_(fir_leaves|str|garland|light).*vtex_c$'})
    output=Path('/tmp/masks')
    output.mkdir()
    for src in files.root(version).rglob('*.vtex_c'):
        subprocess.run([vrf,'-i',str(src),'-o',str(output/(src.stem+'.png')),'-d'],capture_output=True)
    for pic in output.rglob('*.png'):
        im=Image.open(pic)
        print(pic.name,im.mode,im.getextrema())
if __name__=='__main__':
    main()
