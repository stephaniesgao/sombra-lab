/** GitHub Pages serves the compact datasets as files; decode in the browser. */
export async function decodeDataset(response: Response, path: string): Promise<any> {
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  let decoded = response;
  // Fetch already decodes HTTP Content-Encoding; avoid decoding that response twice.
  if (!response.headers.get('content-encoding')?.includes('gzip')) {
    if (!response.body || typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress the city datasets. Please use a current browser.');
    decoded = new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
  }
  return path.endsWith('.csv') ? decoded.text() : decoded.json();
}
