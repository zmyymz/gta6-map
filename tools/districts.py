"""Index community district polygons offline (Open GTA 6 Map, CC BY 4.0).
The rings are in Open GTA 6 Map atlas units, NOT longitude and latitude.
No extrapolation outside a supplied polygon.
"""
import math


def assign_districts(data, boundaries, names):
    districts = []
    for d in boundaries:
        rings = []
        for pts in d['rings']:
            if len(pts)<3: continue
            xs, ys = zip(*pts); rings.append(((min(xs),max(xs),min(ys),max(ys)),pts))
        districts.append(rings)
    data['districts'] = [names.get(d['name'], d['name']) for d in boundaries]
    for cat in data['cats']:
        for m in cat['markers']:
            gx = -15872 + (((m[0]+180)/360)*256-127)*24576
            gy = 13312 - ((1-math.asinh(math.tan(math.radians(m[1])))/math.pi)*128-127)*24576
            x, y = (gx+16384)/32, (16384-gy)/32
            for i,rings in enumerate(districts):
                inside=False
                for (xmin,xmax,ymin,ymax),ring in rings:
                    if not (xmin<=x<=xmax and ymin<=y<=ymax): continue
                    ax,ay=ring[-1]
                    for bx,by in ring:
                        if (ay>y)!=(by>y) and x<(bx-ax)*(y-ay)/(by-ay)+ax: inside=not inside
                        ax,ay=bx,by
                if inside:
                    if len(m)==8: m.append({})
                    m[8]['r']=i; break
