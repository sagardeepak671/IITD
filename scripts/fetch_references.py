#!/usr/bin/env python3
"""Optional small reference downloads for local inspection, not redistribution."""
from pathlib import Path
from urllib.request import Request, urlopen
import hashlib
import json
from datetime import datetime, timezone

OUT = Path(__file__).resolve().parents[1] / 'references/downloaded'
SOURCES = {
    'iitk-readme.md': 'https://raw.githubusercontent.com/nisarg3176/iitk-3d-map/main/README.md',
    'devclub-readme.md': 'https://raw.githubusercontent.com/devclub-iitd/IITDAppWebsite/master/README.md',
    'campus-map.pdf': 'https://www.cse.iitd.ac.in/~shweta/iitdmap.pdf',
    'campus-tour.html': 'https://international.iitd.ac.in/campus-tour/',
    'hostel-board.html': 'https://bhm.iitd.ac.in/'
}

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    failures = 0
    for name, url in SOURCES.items():
        try:
            path = OUT / name
            metadata = OUT / (name + '.meta.json')
            if path.exists() and metadata.exists():
                old = json.loads(metadata.read_text())
                if old.get('sha256') == hashlib.sha256(path.read_bytes()).hexdigest():
                    manifest[name] = old
                    print('Cached:', name)
                    continue
            with urlopen(Request(url, headers={'User-Agent':'IITD3DStudentProject/0.1'}), timeout=25) as response:
                raw = response.read(20_000_001)
            if not raw or len(raw) > 20_000_000 or (name.endswith('.pdf') and not raw.startswith(b'%PDF')):
                raise ValueError('Invalid or oversized response')
            path.write_bytes(raw)
            info = {'url':url,'retrievedAt':datetime.now(timezone.utc).isoformat(),'sha256':hashlib.sha256(raw).hexdigest(),'usage':'reference only; verify rights independently'}
            metadata.write_text(json.dumps(info, indent=2))
            manifest[name] = info
            print('Saved:', name)
        except (OSError, ValueError) as e:
            failures += 1
            print('Failed:', name, str(e))
    (OUT/'manifest.json').write_text(json.dumps(manifest, indent=2))
    return int(failures > 0)

if __name__ == '__main__':
    raise SystemExit(main())
