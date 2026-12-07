"""Compare upstream using the same visible-marker filter as compile.py. Never changes the snapshot."""
import json
import gzip
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen
from snapshot import LOCK

BASE = 'https://jeanropke.github.io/GTAVIMap/'

def remote(p):
    with urlopen(BASE + p, timeout=45) as r: return json.load(r)

def counts(datasets):
    result = Counter()
    for group in datasets:
        for cat in group:
            n = sum(not m.get('hidden') for m in cat['markers'])
            if n or cat.get('showWhenEmpty'): result[cat['key']] += n
    return result

if __name__ == '__main__':
    files = json.loads(gzip.decompress(LOCK.read_bytes()))['files']
    previous = counts(files[d['path']] for d in files['datasets.json']['datasets'])
    paths = [d['path'] for d in remote('data/datasets.json')['datasets']]
    with ThreadPoolExecutor(4) as pool: current = counts(pool.map(remote, paths))
    print(f'GTAVIMap 非隐藏点位：{sum(previous.values())} → {sum(current.values())}')
    for key in sorted(previous.keys() | current.keys()):
        if current.get(key) != previous.get(key): print(f'- `{key}`: {previous.get(key,"—")} → {current.get(key,"—")}')
