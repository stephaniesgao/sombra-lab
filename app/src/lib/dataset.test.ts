import { expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { decodeDataset } from './dataset';

it('reads the same census values and refuge CSV from compressed static files', async () => {
  const payload = { radio_id: '020071314', nbi_share: 0.0276, pop_2022: 650 };
  const gz = (s: string) => new Response(new Uint8Array(gzipSync(s)));
  expect(await decodeDataset(gz(JSON.stringify(payload)), 'census.geojson')).toEqual(payload);
  expect(await decodeDataset(gz('id,name\n1,Refugio\n'), 'refuges.csv')).toBe('id,name\n1,Refugio\n');
});

it('handles server-decoded gzip and reports missing datasets', async () => {
  expect(await decodeDataset(new Response('{"areas":[1]}', { headers: { 'content-encoding': 'gzip' } }), 'index.json')).toEqual({ areas: [1] });
  await expect(decodeDataset(new Response('', { status: 404 }), 'missing.json')).rejects.toThrow('HTTP 404');
});
