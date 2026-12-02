import { buildOfflineMapStyle, validateOfflineStyleNoExternalUrls, type OfflineStyleOptions, type OfflineUrlValidationOptions } from './style';

/** Display-only presets: do not modify archive identity, route geometry or graph access. */
export type BasemapPreset = 'standard' | 'railway-focus';
export const BASEMAP_PRESET_VERSION = 'map07-basemap-presets-v1' as const;
export interface BasemapPresetOptions extends OfflineStyleOptions {
  readonly center: readonly [number, number];
  readonly zoom: number;
  readonly bounds: readonly [number, number, number, number];
}
const focusOverrides: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  background: { 'background-color': '#f1f4f5' },
  'basemap-landuse-forest': { 'fill-color': '#e0e7df', 'fill-opacity': 0.5 },
  'basemap-landuse-park': { 'fill-color': '#dce8df', 'fill-opacity': 0.55 },
  'basemap-landuse-urban': { 'fill-opacity': 0.4 },
  'basemap-water': { 'fill-color': '#bbd9ea' },
  'basemap-waterway-river': { 'line-color': '#a0c5db' },
  'basemap-waterway-stream': { 'line-color': '#b0cedd' },
  'basemap-roads-casing': { 'line-opacity': 0.3 },
  'basemap-roads-major': { 'line-opacity': 0.45 },
  'basemap-roads-local': { 'line-opacity': 0.35 },
  'basemap-rail-pmtiles-context': { 'line-color': '#9ca9b8', 'line-opacity': 0.85 },
};
function validCamera(opts: BasemapPresetOptions): boolean {
  const [w,s,e,n]=opts.bounds;
  const [x,y]=opts.center;
  const min=opts.minZoom??0, max=opts.maxZoom??14;
  return opts.bounds.length===4 && opts.center.length===2 &&
    [w,s,e,n,x,y,min,max,opts.zoom].every(Number.isFinite) &&
    w>=-180 && e<=180 && w<e && s>=-85.05112878 && n<=85.05112878 && s<n &&
    x>=w && x<=e && y>=s && y<=n &&
    min>=0 && max<=16 && min<=max && opts.zoom>=min && opts.zoom<=max;
}
/**
 * Generate the two presentation styles using an already verified installed
 * archive. This is not package authorization or a live map host. Preserve
 * C04 styleVersion for compatibility; presetVersion is presentation metadata.
 * No implicit geographic center or external resource fallback.
 */
export function buildBasemapPreset(
  preset: BasemapPreset, opts: BasemapPresetOptions, policy: OfflineUrlValidationOptions,
): Record<string, unknown> {
  if (preset !== 'standard' && preset !== 'railway-focus') throw new TypeError('UNKNOWN_BASEMAP_PRESET');
  if (!Array.isArray(opts.bounds) || !Array.isArray(opts.center) || !validCamera(opts)) throw new TypeError('INVALID_BASEMAP_CAMERA');
  if (typeof opts.attribution !== 'string' || !opts.attribution.trim()) throw new TypeError('BASEMAP_ATTRIBUTION_REQUIRED');
  const archive = /^pmtiles:\/\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(opts.pmtilesSourceUrl);
  if (!archive || !policy.allowedArchiveIds || !new Set(policy.allowedArchiveIds).has(archive[1])) {
    throw new TypeError('BASEMAP_ARCHIVE_NOT_REGISTERED');
  }
  const style = buildOfflineMapStyle(opts);
  const check=validateOfflineStyleNoExternalUrls(style,policy);
  if(!check.ok) throw new TypeError('BASEMAP_OFFLINE_RESOURCE_REJECTED');
  const original=style.layers as Record<string,unknown>[];
  const layers=original.map(layer=>{
    const id=String(layer.id);
    const override=preset==='railway-focus'?focusOverrides[id]:undefined;
    return override ? {...layer,paint:{...(layer.paint as Record<string,unknown>),...override}} : layer;
  });
  return {...style, name:preset==='standard'?'Railway CEO Standard':'Railway CEO Railway Focus',
    metadata:{...(style.metadata as Record<string,unknown>),preset,presetVersion:BASEMAP_PRESET_VERSION},
    layers};
}

/** Presentation eligibility only; actual rendering also depends on tile coverage and collision. */
export function visibleBasemapLayerIds(style: Record<string, unknown>, zoom: number): readonly string[] {
  if (!Number.isFinite(zoom) || zoom < 0 || zoom > 16) throw new TypeError('INVALID_BASEMAP_ZOOM');
  return (style.layers as Record<string, unknown>[]).filter(l =>
    String(l.id).startsWith('basemap-') && zoom >= Number(l.minzoom ?? 0) &&
    zoom < Number(l.maxzoom ?? Infinity) &&
    (l.layout as Record<string, unknown> | undefined)?.visibility !== 'none'
  ).map(l => String(l.id));
}

export interface BasemapPaintTarget {
  getLayer(id: string): unknown;
  getPaintProperty(id: string, property: string): unknown;
  setPaintProperty(id: string, property: string, value: unknown): void;
}
export interface BasemapSwitchMetrics {
  readonly changedProperties: number;
  readonly elapsedMs: number;
}
/** Mutate only the known geographic paint properties, without replacing sources or the style. */
export function switchBasemapPaint(
  map: BasemapPaintTarget, from: BasemapPreset, to: BasemapPreset,
  opts: BasemapPresetOptions, policy: OfflineUrlValidationOptions,
): BasemapSwitchMetrics {
  const start = performance.now();
  const before = buildBasemapPreset(from, opts, policy);
  const after = buildBasemapPreset(to, opts, policy);
  const a = before.layers as Record<string, unknown>[];
  const b = after.layers as Record<string, unknown>[];
  const changes: {id: string; property: string; previous: unknown; next: unknown}[] = [];
  for (const [index, layer] of a.entries()) {
    const id = String(layer.id);
    const other = b[index];
    if (id !== other.id) throw new Error('BASEMAP_LAYER_IDENTITY_MISMATCH');
    const ap = layer.paint as Record<string, unknown> | undefined;
    const bp = other.paint as Record<string, unknown> | undefined;
    for (const property of Object.keys(bp ?? {})) {
      const next = bp![property];
      if (JSON.stringify(ap?.[property]) === JSON.stringify(next)) continue;
      if (id !== 'background' && !id.startsWith('basemap-')) throw new Error('BASEMAP_OVERLAY_MUTATION');
      if (!map.getLayer(id)) throw new Error('BASEMAP_LAYER_UNAVAILABLE:' + id);
      changes.push({id, property, previous: map.getPaintProperty(id, property), next});
    }
    // A focus-only property must be reset to its style-spec default on return to Standard.
    for (const property of Object.keys(ap ?? {})) {
      if (Object.prototype.hasOwnProperty.call(bp ?? {}, property)) continue;
      if (id !== 'background' && !id.startsWith('basemap-')) throw new Error('BASEMAP_OVERLAY_MUTATION');
      if (!map.getLayer(id)) throw new Error('BASEMAP_LAYER_UNAVAILABLE:' + id);
      changes.push({id, property, previous: map.getPaintProperty(id, property), next: null});
    }
  }
  const attempted: typeof changes = [];
  try {
    for (const change of changes) {
      attempted.push(change);
      map.setPaintProperty(change.id, change.property, change.next);
    }
  } catch (cause) {
    let rollbackFailed = false;
    for (const change of attempted.reverse()) {
      try { map.setPaintProperty(change.id, change.property, change.previous ?? null); }
      catch { rollbackFailed = true; }
    }
    if (rollbackFailed) throw new Error('BASEMAP_PAINT_ROLLBACK_FAILED', {cause});
    throw new Error('BASEMAP_PAINT_SWITCH_FAILED', {cause});
  }
  return Object.freeze({changedProperties: changes.length, elapsedMs: performance.now() - start});
}
