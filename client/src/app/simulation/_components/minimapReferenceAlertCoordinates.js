import { LUMIA_MINIMAP_REFERENCE_IMAGE, LUMIA_MINIMAP_VIEWBOX } from '../_lib/simulationConstants.js';

// All corners lie on the source pixel grid. Its alternating horizontal and
// vertical runs need just one signed length each, without rounding deltas.
export function decodeAlertCoverage(paths) {
  const { width, height } = LUMIA_MINIMAP_REFERENCE_IMAGE.mapBounds;
  const axes = [[], []];
  const point = (x, y) => [
    axes[0][x] ??= Number((x / width * LUMIA_MINIMAP_VIEWBOX.width).toFixed(8)),
    axes[1][y] ??= Number((y / height * LUMIA_MINIMAP_VIEWBOX.height).toFixed(8)),
  ];
  const polygons = {};
  for (const [id, [startX, startY, firstAxis, lengths]] of Object.entries(paths)) {
    let polygon;
    Object.defineProperty(polygons, id, {
      enumerable: true,
      get() {
        if (polygon) return polygon;
        let x = startX, y = startY, axis = firstAxis;
        polygon = [point(x, y)];
        for (const length of lengths) {
          if (axis === 0) x += length;
          else y += length;
          polygon.push(point(x, y));
          axis = 1 - axis;
        }
        return polygon;
      },
    });
  }
  return polygons;
}
