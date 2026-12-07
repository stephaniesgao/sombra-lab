"""Losslessly package prepared pipeline outputs for the static app."""
import argparse
import gzip
import shutil
from pathlib import Path

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('source',type=Path)
parser.add_argument('--output',type=Path,default=Path(__file__).resolve().parents[1]/'data/processed')
args=parser.parse_args()
if args.source.resolve()==args.output.resolve(): parser.error('Use a separate staging directory, such as work/processed, for source outputs.')
count=0
for p in args.source.rglob('*'):
 if not p.is_file() or p.suffix=='.gz': continue
 if p.suffix=='.pmtiles' and p.name!='buildings-qc.pmtiles': continue
 dest=args.output/p.relative_to(args.source)
 dest.parent.mkdir(parents=True,exist_ok=True)
 if p.suffix in ['.json','.geojson','.csv']:
  dest=Path(str(dest)+'.gz')
  with p.open('rb') as source,dest.open('wb') as target,gzip.GzipFile(filename='',fileobj=target,mode='wb',compresslevel=6,mtime=0) as compressed: shutil.copyfileobj(source,compressed)
 else: shutil.copy2(p,dest)
 count+=1
print(f'Packaged {count} files into {args.output}')
