"""Compile compressed 800 m zones for the 32 m streaming cell index.
The geometry of an object is identical in every intersecting file. Roads are
never cut at file edges. Quiet/crossing references are rebased to the local roads.
"""
import argparse,hashlib,json,math,gzip
from collections import defaultdict,Counter
from pathlib import Path
import numpy as np
from city_extract import read,write
from city_index import SIZE,BOUNDS,compress
from city_dem import build,loadtiles

FEATURES=('buildings','roads','trees','cars','walks','edges','crossings','furniture','parked','quiet','locks')

def spans(x,z,u,v,pad=0):
    for i in range(math.floor((min(x,u)-pad)/SIZE),math.floor((max(x,u)+pad)/SIZE)+1):
        for j in range(math.floor((min(z,v)-pad)/SIZE),math.floor((max(z,v)+pad)/SIZE)+1):
            yield (i,j)

def polykeys(path,pad):
    a,b=zip(*path)
    return spans(min(a),min(b),max(a),max(b),pad)

def tracekeys(path,pad=0):
    keys=set()
    for a,b in zip(path,path[1:]):keys.update(spans(*a,*b,pad))
    return sorted(keys)

def allocate(core,meta,data,grid):
    group={}
    for i,j in meta['tiles']:
        x,z=i*SIZE,j*SIZE
        ix,iz=(x-BOUNDS[0])//20,(z-BOUNDS[1])//20
        h=grid[iz:iz+41,ix:ix+41]
        assert h.shape==(41,41)
        tile={k:core[k] for k in ('source','timestamp','origin','scale','streetSchema')}
        tile.update(dict(x0=x,z0=z,tile=400,cols=2,rows=2,dem=dict(step=20,columns=41,rows=41,heights=h.ravel().tolist())))
        for f in FEATURES:tile[f]=[]
        group[i,j]=tile
    seen=Counter()
    groups=defaultdict(list)
    for cross in data.get('crossings',[]):groups[cross[7]].append(cross)
    quiet=set(data.get('quiet',[]))
    for k in ('buildings','roads','trees','cars','walks','edges','furniture','parked'):
        for n,obj in enumerate(data.get(k,[])):
            if k=='roads':keys=tracekeys(obj[3],obj[2]/2+1)
            elif k=='buildings':keys=polykeys(obj[3][0],.7)
            elif k in ('cars','walks'):keys=tracekeys(obj[0],1)
            elif k=='edges':keys=spans(*(t*.01 for t in obj[:4]))
            else:keys=[(math.floor(obj[0]/SIZE),math.floor(obj[1]/SIZE))]
            copies=0
            for key in keys:
                if key not in group:continue
                tile=group[key]
                if k=='roads':
                    local=len(tile[k])
                    if n in quiet:tile['quiet'].append(local)
                    for c in groups.get(n,[]):tile['crossings'].append(c[:7]+[local]+c[8:])
                if k=='cars':tile['locks'].append(data['locks'][n])
                tile[k].append(obj)
                copies+=1
            if not copies:
                seen[k]+=1
                if seen[k]<4:print('outside',k,str(obj)[:160])
    print('Dropped only outside streamable grid',seen)
    assert not any(seen.values()),seen
    return group

def export(public,work,source,out,draft):
    core=read(public/'kentron.json')
    ext=read(work/'geometry.json')
    meta=read(out/'index.json')
    if not draft or (work/'traffic.json').exists():ext.update(read(work/'traffic.json'))
    if not draft:ext.update(read(work/'props.json'))
    grid=build(loadtiles(work/'dem',source),core,BOUNDS)
    group=allocate(core,meta,ext,grid)
    meta['stats'].update({k:len(core[k])+len(ext.get(k,[])) for k in FEATURES if k not in ['quiet','locks']})
    meta['directory']=(out/'frontages.json.gz').exists() and (out/'places.json.gz').exists()
    stats=[]
    for (i,j),tile in sorted(group.items()):
        p=out/f'{i}_{j}.json.gz'
        compress(p,tile)
        stats.append([i,j,p.stat().st_size])
    sizes=sorted(v[2] for v in stats)
    print('Sector count:',len(group),'bytes',sum(sizes),'max',max(sizes),'median',sizes[len(sizes)//2])
    if meta['directory']:
        for k in ('places','frontages'):
            files=[json.load(gzip.open(path/(k+'.json.gz'))) for path in (public,out)]
            field='count' if k=='places' else 'names'
            meta['stats'][k]=sum(v['stats'][field] for v in files)
    if not draft:
        meta.update(read(work/'joins.json'))
        meta['active']={k:v-len(meta['omit'].get(k,[])) for k,v in meta['stats'].items()}
    print(meta['stats'])
    write(out/'index.json',meta)
    write(work/'sizes.json',stats)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('public','work','source','out'):p.add_argument(k,type=Path)
    p.add_argument('--draft',action='store_true')
    export(**vars(p.parse_args()))

