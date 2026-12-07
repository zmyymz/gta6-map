"""Freeze the reviewed upstream JSON inputs. Builds never fetch the latest data implicitly."""
import datetime
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCK = ROOT / 'sources' / 'snapshot.json.gz'


def freeze():
    raw = ROOT / 'raw'
    names = ['datasets.json', 'locales/en.json', 'data/gtavi/regions.json', 'openmap/locations.json', 'openmap/districts.json']
    names += [d['path'] for d in json.loads((raw / names[0]).read_text())['datasets']]
    files = {p: json.loads((raw / p).read_text()) for p in sorted(set(names))}
    data = {'updated': datetime.date.today().isoformat(), 'files': files}
    LOCK.parent.mkdir(exist_ok=True)
    LOCK.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode(), mtime=0))


if __name__ == '__main__':
    freeze()
