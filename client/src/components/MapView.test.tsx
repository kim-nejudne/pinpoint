// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_COLOURS, WORLD_BOX } from '#shared/constants.js';
import { mercatorCentre } from '#shared/geo.js';
import type { ConfigResponse } from '#shared/types.js';
import { reportTileError, reportTileLoad, resetTiles } from '../lib/tiles.js';
import { MapView } from './MapView.js';

// MapLibre needs a real WebGL context; the stand-in marks where its canvas would be.
const vector = vi.hoisted(() => ({ added: [] as unknown[] }));
vi.mock('../lib/vectorLayer.js', async () => {
  const { default: L } = await import('leaflet');
  const Fake = L.Layer.extend({
    onAdd(this: L.Layer & { el: HTMLElement }, map: L.Map) {
      this.el = L.DomUtil.create('div', 'fake-vector', map.getPane('tilePane'));
    },
    onRemove(this: L.Layer & { el: HTMLElement }) {
      this.el.remove();
    },
  }) as unknown as new () => L.Layer;
  return {
    addVectorLayer: (map: L.Map, source: unknown) => {
      vector.added.push(source);
      return new Fake().addTo(map);
    },
  };
});

const FALLBACK = {
  url: '/tiles/fallback/{z}/{x}/{y}.png',
  attribution: 'Made with Natural Earth',
  maxNativeZoom: 6,
};
const CARTO = {
  url: 'https://carto.test/style.json?key=k',
  attribution: '© OpenStreetMap contributors © CARTO',
  maxNativeZoom: 15,
};
const SOURCE = { type: 'vector', tiles: ['https://tiles.carto.test/v/1/{z}/{x}/{y}.mvt?key=k'] };
const styleReply = () => new Response(JSON.stringify({ sources: { any: SOURCE }, layers: [] }));

function serveConfig(config: ConfigResponse, style: () => Response = styleReply) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === CARTO.url ? style() : new Response(JSON.stringify(config)),
    ),
  );
}

/** Scrolls every map on or off the screen. */
let scroll: (onScreen: boolean) => void;

/** Renders the map and lets the config fetch settle. */
async function renderMap(onLockIn = vi.fn()) {
  render(<MapView box={WORLD_BOX} worldCopyJump onLockIn={onLockIn} />);
  await act(async () => {});
  return onLockIn;
}

beforeEach(() => {
  resetTiles();
  vector.added = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        scroll = (isIntersecting) => this.report([{ isIntersecting }]);
        scroll(true);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function expectFallback() {
  expect(screen.getByText('Simplified map')).toBeTruthy();
  expect(screen.getByText(FALLBACK.attribution)).toBeTruthy();
  expect(document.querySelector('img.leaflet-tile')?.getAttribute('src')).toContain(
    '/tiles/fallback/',
  );
}

describe('MapView', () => {
  it('shows the crosshair at the centre, the zoom buttons and the map landmark', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    // 4 px amber arms, 44 px across, on a 10 px outline that leaves the 8 px centre clear.
    const [outline, arms] = screen.getByTestId('crosshair').querySelectorAll('path');
    expect(outline!.getAttribute('stroke')).toBe('var(--board-bg)');
    expect(outline!.getAttribute('stroke-width')).toBe('10');
    expect(outline!.getAttribute('d')).toBe('M22 -3V18M22 26V47M-3 22H18M26 22H47');
    expect(arms!.getAttribute('stroke')).toBe('var(--amber)');
    expect(arms!.getAttribute('stroke-width')).toBe('4');
    expect(arms!.getAttribute('d')).toBe('M22 0V18M22 26V44M0 22H18M26 22H44');
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
    expect(
      screen.getByRole('application', { name: 'Map. Pan to aim the crosshair.' }),
    ).toBeTruthy();
  });

  it('Lock in sends the map centre, as does Enter on the focused map', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    const onLockIn = await renderMap();
    fireEvent.click(screen.getByRole('button', { name: 'Lock in' }));
    const centre = mercatorCentre(WORLD_BOX);
    expect(onLockIn).toHaveBeenCalledTimes(1);
    const sent = onLockIn.mock.calls[0]![0] as { lat: number; lng: number };
    expect(sent.lat).toBeCloseTo(centre.lat, 6);
    expect(sent.lng).toBeCloseTo(centre.lng, 6);
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Enter' });
    expect(onLockIn).toHaveBeenCalledTimes(2);
  });

  it('shows CARTO with its attribution, and switches to the fallback with a badge after 4 errors', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    await vi.waitFor(() => expect(document.querySelector('.fake-vector')).toBeTruthy());
    expect(vector.added).toEqual([SOURCE]); // only the tile source of CARTO's style
    expect(screen.getByText(CARTO.attribution)).toBeTruthy();
    expect(screen.queryByText('Simplified map')).toBeNull();
    expect(document.querySelector('img.leaflet-tile')).toBeNull();
    act(() => {
      for (let i = 0; i < 4; i++) reportTileError();
    });
    expect(document.querySelector('.fake-vector')).toBeNull();
    expectFallback();
  });

  it('stays on CARTO after 4 errors when a tile has just loaded', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    act(() => {
      reportTileLoad();
      for (let i = 0; i < 4; i++) reportTileError();
    });
    expect(screen.queryByText('Simplified map')).toBeNull();
  });

  it.each([
    ['answers an error', () => new Response('no', { status: 403 })],
    ['has no vector source', () => new Response('{"sources":{}}')],
    ['is unreachable', () => Promise.reject(new TypeError('offline')) as never],
  ])("switches to the fallback when CARTO's style %s", async (_, style) => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK }, style);
    await renderMap();
    await screen.findByText('Simplified map');
    expectFallback();
    expect(vector.added).toEqual([]);
  });

  it('switches to the fallback in a browser without WebGL 2, asking CARTO for nothing', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    await screen.findByText('Simplified map');
    expectFallback();
    expect(fetch).not.toHaveBeenCalledWith(CARTO.url, expect.anything());
  });

  it('draws the vector map only while the map is on screen', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    await vi.waitFor(() => expect(document.querySelector('.fake-vector')).toBeTruthy());
    scroll(false);
    expect(document.querySelector('.fake-vector')).toBeNull();
    scroll(true);
    await vi.waitFor(() => expect(document.querySelector('.fake-vector')).toBeTruthy());
  });

  it('has a sea-blue background, so a loading map never flashes dark', async () => {
    serveConfig({ tiles: CARTO, fallbackTiles: FALLBACK });
    await renderMap();
    const el = screen.getByRole('application');
    const sea = document.createElement('i');
    sea.style.background = MAP_COLOURS.water;
    expect(el.style.background).toBe(sea.style.background);
  });

  it('uses the fallback tiles from the start without a CARTO key', async () => {
    serveConfig({ tiles: null, fallbackTiles: FALLBACK });
    await renderMap();
    expect(screen.getByText('Simplified map')).toBeTruthy();
    expect(screen.getByText(FALLBACK.attribution)).toBeTruthy();
  });
});
