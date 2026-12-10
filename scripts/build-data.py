"""Build a lean country dataset for the map guessing game.

Source: Natural Earth 1:50m Admin 0 countries (public domain).
Output: public/data/countries.json  (name, continent, label point, geometry)
"""

import json, os, math

SRC = 'scripts/world50.geojson'
OUT = 'public/data/countries.json'

CONTINENTS = {
    'Africa': 'africa',
    'Asia': 'asia',
    'Europe': 'europe',
    'North America': 'north-america',
    'South America': 'south-america',
    'Oceania': 'oceania',
}

# Display names where Natural Earth's name looks odd in a quiz.
RENAME = {
    'Dem. Rep. Congo': 'Democratic Republic of the Congo',
    'Central African Rep.': 'Central African Republic',
    'Dominican Rep.': 'Dominican Republic',
    'Eq. Guinea': 'Equatorial Guinea',
    'S. Sudan': 'South Sudan',
    'Solomon Is.': 'Solomon Islands',
    'Bosnia and Herz.': 'Bosnia and Herzegovina',
    'Czechia': 'Czech Republic',
    'Macedonia': 'North Macedonia',
    'United Kingdom': 'United Kingdom',
    'United States of America': 'United States',
    'Fr. S. Antarctic Lands': 'French Southern Territories',
    'Côte d\'Ivoire': 'Ivory Coast',
    'eSwatini': 'Eswatini',
    'W. Sahara': 'Western Sahara',
    'Falkland Is.': 'Falkland Islands',
    'N. Cyprus': 'Northern Cyprus',
    'Somaliland': 'Somaliland',
    'Timor-Leste': 'East Timor',
    'Vatican': 'Vatican City',
}


def round_coords(coords, nd=3):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], nd), round(coords[1], nd)]
    return [round_coords(c, nd) for c in coords]


def ring_area(ring):
    a = 0.0
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2


def geom_area(g):
    if g['type'] == 'Polygon':
        rings = [g['coordinates'][0]]
    else:
        rings = [p[0] for p in g['coordinates']]
    return sum(ring_area(r) for r in rings)


# Not playable as quiz countries: dependencies, territories and disputed strips.
SKIP_NAMES = {
    'Siachen Glacier',
    'Australian Indian Ocean Territories',
    'Ashmore and Cartier Islands',
    'Bir Tawil',
    'N. Cyprus',
    'Northern Cyprus',
    'Turkish Republic of Northern Cyprus',
    'Somaliland',
    'Antarctica',
    'Hong Kong',
    'Macau',
    'Guernsey',
    'Jersey',
    'Isle of Man',
    'Åland',
    'Aruba',
    'Curaçao',
    'Sint Maarten',
    'Bermuda',
    'Cayman Islands',
    'Turks and Caicos Islands',
    'British Virgin Islands',
    'Anguilla',
    'Montserrat',
    'Falkland Islands',
    'French Southern Territories',
    'Pitcairn Islands',
    'Norfolk Island',
    'Niue',
    'Cook Islands',
    'American Samoa',
    'Guam',
    'Northern Mariana Islands',
    'United States Virgin Islands',
    'Puerto Rico',
    'French Polynesia',
    'New Caledonia',
    'Wallis and Futuna',
    'Saint Pierre and Miquelon',
    'Saint Barthélemy',
    'Saint Martin',
    'Saba',
    'Bonaire',
    'Sint Eustatius',
}


def main():
    src = json.load(open(SRC, encoding='utf-8'))
    out = []
    for f in src['features']:
        p = f['properties']
        cont = CONTINENTS.get(p.get('CONTINENT'))
        if not cont:
            continue
        if p.get('TYPE') == 'Dependency':
            continue
        name = (p.get('NAME_EN') or p.get('NAME') or '').strip()
        if name in SKIP_NAMES:
            continue
        name = RENAME.get(name, name)
        iso = p.get('ISO_A3')
        if not iso or iso == '-99':
            iso = p.get('ADM0_A3')
        g = f['geometry']
        if not g or g['type'] not in ('Polygon', 'MultiPolygon'):
            continue
        g = {'type': g['type'], 'coordinates': round_coords(g['coordinates'])}
        area = geom_area(g)
        # Skip specks that can never be clicked (tiny remote islets).
        if g['type'] == 'MultiPolygon' and area < 0.02:
            continue
        out.append({
            'id': iso,
            'name': name,
            'continent': cont,
            'label': [round(p.get('LABEL_X') or 0, 2), round(p.get('LABEL_Y') or 0, 2)],
            'tiny': int(p.get('TINY') or 0),
            'area': round(area, 4),
            'geometry': g,
        })

    out.sort(key=lambda c: c['name'])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))

    by_cont = {}
    for c in out:
        by_cont.setdefault(c['continent'], []).append(c['name'])
    for k, v in by_cont.items():
        print(k, len(v))
    print('total', len(out), 'bytes', os.path.getsize(OUT))
    print('names:', sorted(c['name'] for c in out if c['area'] < 0.4))
    print('dep:', [c['name'] for c in out if c['continent'] == 'x'])
    print('dupe ids:', len(out) - len({c['id'] for c in out}))


main()
