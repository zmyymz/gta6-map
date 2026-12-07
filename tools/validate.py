"""Read-only release checks; run after tools/build.py (standard library only)."""
import hashlib
import json
import math
import re
from collections import Counter
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / 'docs'
read = lambda path: json.loads((SITE / path).read_text(encoding='utf-8'))

def validate():
    data = read('data/map.json'); strings = data['strings']; cats = data['cats']
    has_zh = lambda v: re.search('[\u3400-\u9fff]', v)
    sections = data['sections']; groups = [g for a in sections for g in a['groups']]
    assert sorted(i for g in groups for i in g['cats']) == list(range(len(cats))), '菜单索引遗漏或重复'
    assert all(cats[i]['group'] == g['key'] for g in groups for i in g['cats'])
    assert len({c['key'] for c in cats}) == len(cats)
    assert sections[0]['title'] == '收集品' and groups[0]['key'] == 'collectible_cards'
    assert cats[groups[0]['cats'][0]]['key'] == 'native_cards_nine1nine'
    ids = set(); cards = {}
    assert len(data['districts']) == len(set(data['districts'])) and all(map(has_zh,data['districts']))
    for c in cats:
        assert has_zh(c['name']) and (SITE / 'icons' / (c['icon'] + '.png')).is_file(), c['key']
        for m in c['markers']:
            key = m[6]; assert key not in ids, key; ids.add(key)
            assert all(math.isfinite(a) for a in m[:2]) and -1.9 <= m[0] <= .5 and -.5 <= m[1] <= 1.9, key
            assert all(-1 <= i < len(strings) for i in m[2:6]) and m[2] >= 0 and 0 <= m[7] < len(strings), key
            assert all(has_zh(strings[i]) for i in m[2:5] if i >= 0), (key, strings[m[2]])
            extra = m[8] if len(m)>8 else {}
            if 'r' in extra: assert 0 <= extra['r'] < len(data['districts']), key
            assert all(0 <= i < len(strings) and has_zh(strings[i]) for i in extra.get('c', [])), key
            for i in [m[5], *extra.get('s', [])]:
                if i >= 0: assert (SITE / strings[i]).is_file(), strings[i]
            if c['group'] == 'collectible_cards': cards.setdefault(c['key'],set()).add(m[7])
    assert len(cards)==18 and sum(map(len,cards.values()))==480
    migrations = read('data/key-migration.json'); assert all(src not in ids and dst in ids for src,dst in migrations.items())
    pack = read('data/offline-pack.json'); indexed = set(); tiers = Counter()
    for b in pack['bundles']:
        blob = (SITE/b['file']).read_bytes(); offset=0
        assert hashlib.sha256(blob).hexdigest()[:16]==Path(b['file']).stem
        for path,start,n in b['entries']:
            assert path not in indexed and start==offset and (SITE/path).read_bytes()==blob[start:start+n], path
            indexed.add(path); offset+=n
        assert len(blob)==b['bytes']==offset; tiers[b['tier']]+=offset
    assets={p.relative_to(SITE).as_posix() for d in ('tiles','media') for p in (SITE/d).rglob('*') if p.is_file() and not p.name.endswith('.part')}
    assert assets==indexed and len(indexed)==pack['count'] and sum(tiers.values())==pack['bytes']
    assert tiers['base']>0 and tiers['detail']>0 and tiers['media']>0
    read('manifest.webmanifest'); print(f'验证通过：{len(cats)} 类、{len(ids)} 点、480 张不同收藏卡、{len(indexed)} 个离线资源')

if __name__=='__main__': validate()
