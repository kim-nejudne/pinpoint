// @vitest-environment jsdom
import type L from 'leaflet';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTiles, useTiles } from './tiles.js';
import { addVectorLayer } from './vectorLayer.js';

// MapLibre needs a real WebGL context; this keeps only its events.
const gl = vi.hoisted(() => ({ handlers: {} as Record<string, (e: object) => void> }));
vi.mock('maplibre-gl', () => ({ setWorkerUrl: () => {} }));
vi.mock('@maplibre/maplibre-gl-leaflet', () => ({
  maplibreGL: () => {
    const container = document.createElement('div');
    const map = {
      on: (type: string, handler: (e: object) => void) => (gl.handlers[type] = handler),
    };
    const layer = {
      addTo: () => layer,
      getContainer: () => container,
      getMaplibreMap: () => map,
    };
    return layer;
  },
}));

const times = (n: number, fn: () => void) => Array.from({ length: n }, fn);

beforeEach(() => {
  vi.restoreAllMocks();
  resetTiles();
  addVectorLayer({} as L.Map, { type: 'vector', tiles: [] });
});

describe("the vector map's tile events", () => {
  it('4 failed tiles switch the page to the fallback', () => {
    times(3, () => gl.handlers.error!({ tile: {}, error: new Error('403') }));
    expect(useTiles.getState().fallback).toBe(false);
    gl.handlers.error!({ tile: {}, error: new Error('403') });
    expect(useTiles.getState().fallback).toBe(true);
  });

  // As MapLibre 6.23's vector_tile_source.ts does it; checked in a real browser with every tile a 404.
  it('counts 404 tiles, which MapLibre calls loaded but gives no features', () => {
    times(4, () =>
      gl.handlers.sourcedata!({ tile: { state: 'loaded', latestFeatureIndex: null } }),
    );
    expect(useTiles.getState().fallback).toBe(true);
  });

  it('a source that fails to load switches at once, and logs its URL without the key', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('AJAXError: (403): https://carto.test/tiles.json?key=test-key&v=1');
    gl.handlers.error!({ sourceId: 'carto', error });
    expect(useTiles.getState().fallback).toBe(true);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'AJAXError: (403): https://carto.test/tiles.json?key=[redacted]&v=1',
    );
  });

  it('a loaded tile keeps CARTO, and events without a tile count for nothing', () => {
    gl.handlers.sourcedata!({ tile: { state: 'loaded', latestFeatureIndex: {} } });
    times(4, () => gl.handlers.error!({ tile: {}, error: new Error('403') }));
    expect(useTiles.getState().fallback).toBe(false);

    resetTiles();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    times(4, () => gl.handlers.error!({ error: new Error('context lost') }));
    times(4, () => gl.handlers.sourcedata!({ sourceDataType: 'metadata' }));
    expect(useTiles.getState().fallback).toBe(false);
  });
});
