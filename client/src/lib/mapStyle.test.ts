import { describe, expect, it } from 'vitest';
import { MAP_COLOURS } from '#shared/constants.js';
import { mapStyle } from './mapStyle.js';

const SOURCE = { type: 'vector' as const, tiles: ['https://carto.test/{z}/{x}/{y}.mvt?key=k'] };
const style = mapStyle(SOURCE);
const layer = (id: string) => style.layers.find((l) => l.id === id)!;

describe('mapStyle', () => {
  it("draws CARTO's tile source as it is, with no text, sprite or other source", () => {
    expect(style.sources).toEqual({ carto: SOURCE });
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
  });

  it('has land, water, rivers and borders only: no text, road, building or built-up area', () => {
    expect(style.layers.map((l) => l.id)).toEqual([
      'sea',
      'land',
      'water',
      'rivers',
      'province-borders',
      'country-borders',
      'coastline',
    ]);
    for (const l of style.layers) {
      expect(['background', 'fill', 'line']).toContain(l.type);
      if (l.type !== 'background') {
        expect(['earth', 'water', 'boundaries']).toContain(
          'source-layer' in l && l['source-layer'],
        );
      }
    }
  });

  it('shows province borders from zoom 4, fainter than country borders', () => {
    expect(layer('province-borders').minzoom).toBe(4);
    expect(layer('province-borders').paint).toMatchObject({ 'line-opacity': 0.5 });
    expect(layer('country-borders').paint).not.toHaveProperty('line-opacity');
  });

  it("uses the spec's colours", () => {
    expect(MAP_COLOURS).toEqual({
      water: '#7CC4E8',
      land: '#CFE3A4',
      coastline: '#3E86AC',
      border: '#8A7F5C',
    });
    expect(layer('sea').paint).toMatchObject({ 'background-color': MAP_COLOURS.water });
    expect(layer('land').paint).toMatchObject({ 'fill-color': MAP_COLOURS.land });
    expect(layer('water').paint).toMatchObject({ 'fill-color': MAP_COLOURS.water });
    expect(layer('rivers').paint).toMatchObject({ 'line-color': MAP_COLOURS.water });
    expect(layer('coastline').paint).toMatchObject({ 'line-color': MAP_COLOURS.coastline });
    for (const id of ['province-borders', 'country-borders']) {
      expect(layer(id).paint).toMatchObject({ 'line-color': MAP_COLOURS.border });
    }
  });
});
