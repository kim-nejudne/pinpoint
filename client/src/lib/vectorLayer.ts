// MapLibre inside Leaflet. Its own chunk (about 415 KB gzipped): import() it, only for CARTO.
import 'maplibre-gl/dist/maplibre-gl.css';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import type L from 'leaflet';
import { setWorkerUrl, type VectorSourceSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { mapStyle } from './mapStyle.js';
import { reportTileError, reportTileLoad, switchToFallback } from './tiles.js';

setWorkerUrl(workerUrl); // our own origin, for the CSP

/** Adds CARTO's vector map to a Leaflet map, its tile events feeding the page's fallback switch. */
export function addVectorLayer(map: L.Map, source: VectorSourceSpecification): L.Layer {
  const layer = maplibreGL({ style: mapStyle(source), interactive: false });
  try {
    layer.addTo(map);
  } catch (err) {
    // No WebGL context after all. Leaflet has already registered the layer, and the plugin's own
    // onRemove needs the map that was never made.
    layer.onRemove = () => {
      layer.getContainer().remove();
      return layer;
    };
    layer.remove();
    throw err;
  }
  // The Leaflet element is the labelled one; MapLibre's canvas calls itself a "Map" region too.
  layer.getContainer().setAttribute('aria-hidden', 'true');
  const gl = layer.getMaplibreMap();
  gl.on('sourcedata', ({ tile }) => {
    if (tile?.state !== 'loaded') return;
    // MapLibre calls a 404 tile loaded, with no features in it, and fires no 'error' event.
    if (tile.latestFeatureIndex) reportTileLoad();
    else reportTileError();
  });
  gl.on('error', (e) => {
    if ('tile' in e) return reportTileError();
    // The message can hold a CARTO URL with the key in it.
    console.error(e.error.message.replace(/([?&]key=)[^&\s]*/g, '$1[redacted]'));
    if ('sourceId' in e) switchToFallback(); // the source itself failed: no tile will ever come
  });
  return layer;
}
