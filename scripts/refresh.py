#!/usr/bin/env python3
"""Stage, normalize and validate a fresh snapshot before replacing the release."""
import subprocess
from shutil import copyfile
import sys
from tempfile import TemporaryDirectory
from pathlib import Path
from fetch_osm import ROOT, atomic_write
from normalize import build


def refresh():
    raw = ROOT / 'data/raw'
    target = ROOT / 'public/data'
    with TemporaryDirectory(prefix='refresh-', dir=raw) as tmp:
        staged = Path(tmp)
        subprocess.run([sys.executable, str(ROOT/'scripts/fetch_osm.py'),
                        '--out', str(staged/'osm.json'), '--refresh'], check=True)
        build(staged, staged)
        copyfile(target/'terrain.json',staged/'terrain.json')
        subprocess.run([sys.executable,str(ROOT/'scripts/build_landscape.py'),'--input',str(staged/'osm.json'),
                        '--campus',str(staged/'campus.json'),'--output',str(staged/'landscape.json')],check=True)
        subprocess.run(['npm', 'run', 'validate:data', '--', str(staged)], cwd=ROOT, check=True)
        for name in ('osm.json', 'osm.meta.json'):
            atomic_write(raw/name, (staged/name).read_bytes())
        for name in ('sources.json', 'coverage.json', 'campus.json', 'landscape.json'):
            atomic_write(target/name, (staged/name).read_bytes())
    print('Validated release and raw snapshot updated.')


if __name__ == '__main__':
    try:
        refresh()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        print('Data refresh stopped:', error, file=sys.stderr)
        raise SystemExit(1)
