import L from 'leaflet';
import { useCallback, useEffect, useState } from 'react';
import { MAP_COLOURS, MAP_MAX_ZOOM } from '#shared/constants.js';
import type { Box } from '#shared/types.js';
import {
  currentLayer,
  loadTileConfig,
  loadVectorSource,
  switchToFallback,
  useTiles,
} from './tiles.js';

export interface LeafletMapOptions {
  /** The map opens fitted to this box. */
  box: Box;
  /** The World box has no horizontal clamp (spec: Map tiles). */
  worldCopyJump?: boolean;
  /** False for the Screen's reveal map: no drag, zoom or keyboard (spec: Screen view). */
  interactive?: boolean;
  /** A round's padded box (`clampBounds`): panning stops hard at its edges. */
  maxBounds?: Box;
}

/**
 * Draws CARTO's vector map while the map is on screen: a browser keeps about 16 WebGL contexts and
 * drops the oldest past that, and a level's review has a map per place. Returns the cleanup.
 */
function showVectorMap(map: L.Map, styleUrl: string): () => void {
  let layer: L.Layer | null = null;
  let onScreen = false;
  const draw = async () => {
    try {
      const source = await loadVectorSource(styleUrl);
      const { addVectorLayer } = await import('./vectorLayer.js'); // only once it will be used
      if (onScreen) layer ??= addVectorLayer(map, source);
    } catch {
      switchToFallback();
    }
  };
  const hide = () => {
    onScreen = false;
    layer?.remove();
    layer = null;
  };
  const observer = new IntersectionObserver((entries) => {
    if (!entries.at(-1)!.isIntersecting) return hide();
    onScreen = true;
    void draw();
  });
  observer.observe(map.getContainer());
  return () => {
    observer.disconnect();
    hide();
  };
}

/**
 * A Leaflet map (no react-leaflet) in the element given the returned `ref`, fitted to `box`, with
 * the page's current layer from `/api/config`: CARTO's vector map, or the fallback tiles after the
 * page-wide switch or without a key. Returns the map once it exists, the
 * layer (for its attribution, which the caller shows) and whether it is the fallback.
 */
export function useLeafletMap({
  box,
  worldCopyJump = false,
  interactive = true,
  maxBounds,
}: LeafletMapOptions) {
  const [map, setMap] = useState<L.Map | null>(null);
  const config = useTiles((s) => s.config);
  const switched = useTiles((s) => s.fallback);

  // A callback ref (React 19 cleanup): the map is built once per element.
  const ref = useCallback((el: HTMLDivElement) => {
    void loadTileConfig();
    // Inline, over leaflet.css's grey: the sea, so a loading map never flashes dark.
    el.style.background = MAP_COLOURS.water;
    const m = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      maxZoom: MAP_MAX_ZOOM,
      worldCopyJump,
      ...(maxBounds && {
        maxBounds: [
          [maxBounds.south, maxBounds.west],
          [maxBounds.north, maxBounds.east],
        ],
        maxBoundsViscosity: 1.0,
      }),
      ...(!interactive && {
        dragging: false,
        touchZoom: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false,
      }),
    });
    m.fitBounds([
      [box.south, box.west],
      [box.north, box.east],
    ]);
    setMap(m);
    return () => {
      m.remove();
      setMap(null);
    };
    // A new box comes with a new MapView.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const layerConfig = config && currentLayer(config, switched);
  useEffect(() => {
    if (!map || !layerConfig) return;
    if (layerConfig === config?.tiles) return showVectorMap(map, layerConfig.url);
    const layer = L.tileLayer(layerConfig.url, {
      maxNativeZoom: layerConfig.maxNativeZoom,
      maxZoom: MAP_MAX_ZOOM,
      keepBuffer: 1, // fewer tile requests (spec: Map tiles, budget)
      updateWhenZooming: false,
    }).addTo(map);
    return () => void layer.remove();
  }, [map, layerConfig, config]);

  return {
    ref,
    map,
    layer: layerConfig,
    fallback: layerConfig !== null && layerConfig !== config?.tiles,
  };
}
