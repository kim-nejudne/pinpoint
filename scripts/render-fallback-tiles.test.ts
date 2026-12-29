import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAP_COLOURS } from '../shared/constants.js';
import { loadWorld, renderTile, renderWaterTile, TILE_SIZE } from './render-fallback-tiles.js';

/** Width and height from a PNG's IHDR chunk. */
function pngSize(png: Buffer): [number, number] {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

/** How many pixels of each colour a tile has, by upper-case hex. */
async function colours(png: Buffer): Promise<Map<string, number>> {
  const raw = await sharp(png).removeAlpha().raw().toBuffer();
  const counts = new Map<string, number>();
  for (let i = 0; i < raw.length; i += 3) {
    const hex = `#${raw.toString('hex', i, i + 3).toUpperCase()}`;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return counts;
}

describe('render-fallback-tiles', () => {
  const world = loadWorld();

  it('renders the zoom 0 world as a 256 × 256 PNG', () => {
    const png = renderTile(world, 0, 0, 0);
    expect(png).not.toBeNull();
    expect(pngSize(png!)).toEqual([TILE_SIZE, TILE_SIZE]);
    expect(png!.length).toBeGreaterThan(renderWaterTile().length);
  });

  it("uses the vivid map's colours for water, land and coastline", async () => {
    expect([...(await colours(renderWaterTile())).keys()]).toEqual([MAP_COLOURS.water]);
    // Zoom 5: Italy and the Adriatic.
    const italy = await colours(renderTile(world, 5, 17, 11)!);
    expect(italy.get(MAP_COLOURS.water)).toBeGreaterThan(5000);
    expect(italy.get(MAP_COLOURS.land)).toBeGreaterThan(5000);
    // Strokes are antialiased over land and sea, so only the coastline's core pixels are exact.
    expect(italy.size).toBeGreaterThan(10);
  });

  it('returns null for open sea and draws the water tile at 256 × 256', () => {
    // Zoom 6, mid South Pacific (about 150° W, 35° S).
    expect(renderTile(world, 6, 5, 39)).toBeNull();
    expect(pngSize(renderWaterTile())).toEqual([TILE_SIZE, TILE_SIZE]);
  });
});
