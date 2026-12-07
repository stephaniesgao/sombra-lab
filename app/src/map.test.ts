import { expect, it, vi } from 'vitest';
import type { Map as MLMap } from 'maplibre-gl';
import { installLayers, setVisible } from './map';

it('keeps basemap water independent from drinking-water markers and above census shading', () => {
  const layers: any[] = [
    { id: 'water', type: 'fill', 'source-layer': 'water', layout: { visibility: 'visible' } },
    { id: 'highway-name-minor', type: 'symbol' },
  ];
  const sources = new Map();
  const map = {
    style: {},
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, source: unknown) => sources.set(id, source),
    getStyle: () => ({ layers }),
    getLayer: (id: string) => layers.find(l => l.id === id),
    addLayer: (layer: any, before?: string) => {
      if (layers.some(l => l.id === layer.id)) throw new Error(`Duplicate layer: ${layer.id}`);
      layers.splice(before ? layers.findIndex(l => l.id === before) : layers.length, 0, layer);
    },
    setLayoutProperty: (id: string, key: string, value: unknown) => {
      const layer = layers.find(l => l.id === id);
      layer.layout ??= {}; layer.layout[key] = value;
    },
  };
  vi.stubGlobal('location', { origin: 'http://localhost' });
  try {
    installLayers(map as unknown as MLMap);
    setVisible(map as unknown as MLMap, ['drinking-water'], false);
    expect(map.getLayer('water').layout.visibility).toBe('visible');
    expect(map.getLayer('drinking-water').layout.visibility).toBe('none');
    expect(layers.findIndex(l => l.id === 'census-fill')).toBeLessThan(layers.findIndex(l => l.id === 'water'));
  } finally { vi.unstubAllGlobals(); }
});
