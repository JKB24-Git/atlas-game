"""Builds src/world.js: the country pool for the worldwide round.

Pool = the 150 countries with the most people, plus the 20 biggest by area.
Population comes from the Natural Earth POP_EST field in world50.geojson.
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'world50.geojson')
DATA = os.path.join(ROOT, 'public', 'data', 'countries.json')
OUT = os.path.join(ROOT, 'src', 'world.js')

TOP_POPULATION = 150
TOP_AREA = 20


def main():
    with open(DATA, encoding='utf-8') as fh:
        countries = json.load(fh)
    with open(SRC, encoding='utf-8') as fh:
        geo = json.load(fh)

    pop = {}
    for feature in geo['features']:
        props = feature['properties']
        value = props.get('POP_EST') or 0
        for key in (props.get('ISO_A3'), props.get('ADM0_A3')):
            if key and key != '-99':
                pop.setdefault(key, value)

    known = {c['id'] for c in countries}
    by_pop = sorted(
        (c for c in countries if pop.get(c['id'])),
        key=lambda c: pop[c['id']],
        reverse=True,
    )[:TOP_POPULATION]
    by_area = sorted(countries, key=lambda c: c['area'], reverse=True)[:TOP_AREA]

    ids = []
    for c in by_pop + by_area:
        if c['id'] in known and c['id'] not in ids:
            ids.append(c['id'])

    lines = [
        '// Countries for the worldwide round.',
        '// The %d countries with the most people, plus the %d biggest by area.'
        % (TOP_POPULATION, TOP_AREA),
        '',
        'export const WORLD_IDS = [',
    ]
    row = []
    for iso in ids:
        row.append("'%s'" % iso)
        if len(row) == 10:
            lines.append('  ' + ', '.join(row) + ',')
            row = []
    if row:
        lines.append('  ' + ', '.join(row) + ',')
    lines.append('];')
    lines.append('')

    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(lines))

    print('population countries:', len(by_pop))
    print('area countries:', len(by_area))
    print('pool size:', len(ids))
    print('largest:', [c['name'] for c in by_area])
    print('smallest in pool:', by_pop[-1]['name'], pop[by_pop[-1]['id']])


main()
