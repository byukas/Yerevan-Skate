"""Build the city extension in an empty output directory. No changes to 2.7.
See CITY.md for exact inputs and attribution. Only --fetch-dem permits network.
"""
import argparse,hashlib,json,os,subprocess,sys
from pathlib import Path
from city_bounds import PBF

TOOLS=Path(__file__).resolve().parent
LOCK={'kentron.json':'b5b82f16bf74adc95792249611a6d1c97fb26105c1ae2a720ef26fbcb6a71796',
      'places.json.gz':'518c1a1340111299647bd083672b750499ed034e93edd643df34b3c7c70740f7',
      'frontages.json.gz':'ee03bf37571b6ccf2ef90cf926d688d7c34e5ac41e9b13b68c20f0d4216bd7d7'}


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def compile_city(source,work,public,out,fetch_dem=False):
    pbf=source/'armenia.osm.pbf'
    if sha(pbf)!=PBF:raise ValueError('Expected a pinned 2026-12-11 Geofabrik Armenia extract')
    if any(sha(public/f)!=digest for f,digest in LOCK.items()):raise ValueError('The 2.7 core files do not match')
    if out.exists() and any(out.iterdir()):raise ValueError('Choose an empty output directory')
    if work.is_relative_to(public) or work.is_relative_to(out):raise ValueError('Keep raw caches outside the public assets')
    work.mkdir(exist_ok=True,parents=True)
    out.mkdir(exist_ok=True,parents=True)
    (work/'dem').mkdir(exist_ok=True)
    env={**os.environ,'OPENBLAS_NUM_THREADS':'1','OMP_NUM_THREADS':'1','PYTHONHASHSEED':'0'}
    def run(tool,*args):
        print('Stage:',tool,flush=True)
        subprocess.run([sys.executable,'-B','-u',TOOLS/('city_'+tool+'.py'),*args],check=True,env=env)
    if fetch_dem:run('dem',work/'dem',source)
    run('bounds',pbf,work/'bounds.json')
    run('extract',pbf,public,work)
    run('index',public,work,out)
    run('streets',public,work)
    run('props',public,work)
    run('joins',public,work,work/'joins.json')
    run('places',public,work,out)
    run('tiles',public,work,source,out)
    signature={p.name:sha(p) for p in sorted(out.iterdir())}
    (work/'manifest.json').write_text(json.dumps(signature,indent=2))
    lock=TOOLS/'city_manifest.json'
    if lock.exists() and signature!=json.loads(lock.read_text()):
        raise ValueError('Different output bytes: inspect toolchain, gzip and inputs before use')
    print('Complete:',len(signature),'files, index SHA256',signature['index.json'],flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('source','work','public','out'):p.add_argument(key,type=lambda s:Path(s).resolve())
    p.add_argument('--fetch-dem',action='store_true',help='Fetch only missing public Terrarium tiles from AWS Open Data')
    compile_city(**vars(p.parse_args()))

