"""Compute the tiny 2.7 edge exclusion list. Never edit the original map.
Only old decorative primitives whose poses overlap the newly available
road or building geometry are omitted. All source streets/buildings stay.
"""
import json, sys
from pathlib import Path
from collections import Counter,defaultdict
from shapely import STRtree,LineString,Point,Polygon
from streets import masks,pad_pose,bench_pose,frame,COS,SIN
from city_extract import read,write,CORE

def furniture(row):
    x,z,a,s,k=row
    out=[frame(x,z,a,.41,.41)]
    def obj(d,l,w):return frame(x-COS(a)*d,z-SIN(a)*d,a,l,w)
    if k in (1,3):out.append(bench_pose(row))
    elif k in (2,4):out.append(obj(1.57,.88,.71))
    else:out.append(obj(1.35,.52,.58))
    if k in (1,4):out.append(obj(2.48,1.84,.62))
    return out

def omissions(public,work):
    core=read(public/'kentron.json')
    ext=read(work/'geometry.json')
    ext.update(read(work/'traffic.json'))
    ext.update(read(work/'props.json'))
    # Retest core fixtures against the expanded asphalt alone.
    mask,_,pads,water=masks(ext,[])
    asphalt=STRtree(mask)
    cross=[frame(x,z,a,band+.54,w+3.2,k) for x,z,a,w,band,k,*_ in ext['crossings']]
    roads=STRtree(mask+pads+cross)
    crosswalks=STRtree(cross)
    moving=STRtree([LineString(r[0]) for r in ext['cars']])
    houses=STRtree([Polygon(r[0],r[1:]).buffer(0) for _,_,_,r,_ in ext['buildings']]+water)
    other=STRtree([pad_pose(r) for r in ext['parked']]+[s for r in ext['furniture'] for s in furniture(r)])
    def clash(g,tree,m):return bool(len(tree.query(g,predicate='dwithin',distance=m)))
    omit=defaultdict(list)
    tally=Counter()
    for k in ('furniture','parked','edges'):
        for i,o in enumerate(core[k]):
            if k=='edges':
                x,z,xx,zz,style=o
                edge=LineString([(x*.01,z*.01),(xx*.01,zz*.01)])
                if clash(edge,crosswalks,.10) or clash(edge,asphalt,.01):omit[k].append(i)
                continue
            x,z=o[:2]
            if min(x+1200,1200-x,z+1600,3600-z)>140:continue
            for body in ([pad_pose(o)] if k=='parked' else furniture(o)):
                if clash(body,roads,.26):reason='road'
                elif clash(body,moving,1.55):reason='traffic'
                elif clash(body,houses,.08):reason='wall'
                elif clash(body,other,.15):reason='prop'
                else:continue
                tally[k,reason]+=1
                omit[k].append(i)
                break
    print('exclusions',tally, {k:len(v) for k,v in omit.items()})
    # A few old unreserved lanes protruded past the previous clipping plane.
    # Preserve the longest usable extent of each. No cross-block rerouting.
    trims={}
    from streets import pieces
    for i,(p,*_) in enumerate(core['cars']):
        path=LineString(p)
        if not clash(path,houses,.16):continue
        assert not core['locks'][i]
        for j in sorted(houses.query(path,predicate='dwithin',distance=1.32)):
            path=path.difference(houses.geometries[j].buffer(1.33,quad_segs=6))
        line=max(pieces(path),key=lambda q:q.length,default=None)
        if line is None or line.length<49:omit['cars'].append(i)
        else:
            trims[str(i)]=[[round(x,3),round(z,3)] for x,z in line.coords]
            print('Retained lane',i,round(line.length,2),'m /',round(LineString(p).length,2))
    omit['walks']=[i for i,(p,*_) in enumerate(core['walks']) if clash(LineString(p),houses,.16)]
    print('Exclusions by type', {k:len(v) for k,v in omit.items()},'trimCars',len(trims))
    return {'omit':dict(omit),'trimCars':trims}

if __name__=='__main__':
    public,work=map(Path,sys.argv[1:3])
    omit=omissions(public,work)
    if len(sys.argv)>3:write(Path(sys.argv[3]),omit)

