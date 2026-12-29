import type { StyleSpecification, VectorSourceSpecification } from 'maplibre-gl';
import { MAP_COLOURS } from '#shared/constants.js';

/**
 * Pinpoint's own map over CARTO's vector tiles (spec: Map tiles): land, water, rivers, country
 * borders, and province borders from zoom 4. Nothing else is drawn: labels, roads, buildings and
 * built-up areas would point to cities. The names are CARTO's tile schema (Protomaps).
 */
// SPEC-QUESTION: DECISIONS 72 (which features count as rivers and provinces, and line widths)
export function mapStyle(source: VectorSourceSpecification): StyleSpecification {
  const from = { source: 'carto' } as const;
  return {
    version: 8,
    sources: { carto: source },
    layers: [
      // Water under everything, so a tile still loading is sea, not a flash of land.
      { id: 'sea', type: 'background', paint: { 'background-color': MAP_COLOURS.water } },
      {
        id: 'land',
        type: 'fill',
        ...from,
        'source-layer': 'earth',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': MAP_COLOURS.land },
      },
      {
        id: 'water',
        type: 'fill',
        ...from,
        'source-layer': 'water',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': MAP_COLOURS.water },
      },
      {
        id: 'rivers',
        type: 'line',
        ...from,
        'source-layer': 'water',
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'kind'], 'river']],
        paint: {
          'line-color': MAP_COLOURS.water,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 12, 3],
        },
      },
      {
        id: 'province-borders',
        type: 'line',
        ...from,
        'source-layer': 'boundaries',
        minzoom: 4,
        // Below zoom 6 the tiles carry only "macroregions" (Italy's regions, not its provinces).
        filter: [
          'any',
          ['==', ['get', 'kind_detail'], 4],
          ['all', ['==', ['get', 'kind'], 'macroregion'], ['<', ['zoom'], 6]],
        ],
        paint: { 'line-color': MAP_COLOURS.border, 'line-width': 1, 'line-opacity': 0.5 },
      },
      {
        id: 'country-borders',
        type: 'line',
        ...from,
        'source-layer': 'boundaries',
        filter: ['==', ['get', 'kind_detail'], 2],
        paint: {
          'line-color': MAP_COLOURS.border,
          'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1, 8, 2],
        },
      },
      {
        id: 'coastline',
        type: 'line',
        ...from,
        'source-layer': 'earth',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': MAP_COLOURS.coastline, 'line-width': 1 },
      },
    ],
  };
}
