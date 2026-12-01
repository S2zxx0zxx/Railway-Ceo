import { describe, expect, it } from 'vitest';
import { buildBasemapPreset, switchBasemapPaint, visibleBasemapLayerIds, type BasemapPresetOptions } from '../src/rail/map/basemap-presets';
import {registerOfflineProtocols} from '../src/rail/map/pmtiles-adapter';
import { buildOfflineMapStyle, validateOfflineStyleNoExternalUrls } from '../src/rail/map/style';

const options: BasemapPresetOptions={
  pmtilesSourceUrl:'pmtiles://fixture-map07',spriteUrl:'localasset://sprites/map',glyphsUrl:'offlinefont://{fontstack}/{range}.pbf',
  attribution:'Synthetic fixture', center:[0.5,0.5],bounds:[0,0,1,1],zoom:10,minZoom:0,maxZoom:14,
};
const policy={allowedArchiveIds:['fixture-map07']};
const layers=(s:Record<string,unknown>)=>s.layers as Record<string,unknown>[];
describe('MAP-07 offline basemap presentation',()=>{
  it('standard preserves original layers and sources',()=>{
    const style=buildBasemapPreset('standard',options,policy);
    const original=buildOfflineMapStyle(options);
    expect(style.layers).toEqual(original.layers);
    expect(style.sources).toEqual(original.sources);
  });
  it('focus changes basemap paint only, not routing or overlay semantics',()=>{
    const a=buildBasemapPreset('standard',options,policy),b=buildBasemapPreset('railway-focus',options,policy);
    expect(a.sources).toEqual(b.sources);
    expect(layers(a).map(l=>l.id)).toEqual(layers(b).map(l=>l.id));
    expect(layers(a).filter(l=>String(l.id).startsWith('c03-'))).toEqual(layers(b).filter(l=>String(l.id).startsWith('c03-')));
    expect(layers(a).find(l=>l.id==='background')).not.toEqual(layers(b).find(l=>l.id==='background'));
    for(const [i,l] of layers(a).entries()){
      const {paint:_,...rest}=l;
      const {paint:__,...next}=layers(b)[i];
      expect(next).toEqual(rest);
    }
  });
  it('both are deterministic and offline validated',()=>{
    for(const id of ['standard','railway-focus'] as const){
      const style=buildBasemapPreset(id,options,policy);
      expect(style).toEqual(buildBasemapPreset(id,options,policy));
      expect(validateOfflineStyleNoExternalUrls(style,policy)).toEqual({ok:true});
      expect(layers(style).some(l=>l.id==='soi-approved-boundary-line')).toBe(false);
    }
  });
  it('rejects unregistered and nested external archives',()=>{
    for(const url of ['pmtiles://unknown','pmtiles://https://bad.example/a','https://bad.example/a']){
      expect(()=>buildBasemapPreset('standard',{...options,pmtilesSourceUrl:url},policy)).toThrow();
    }
    expect(()=>buildBasemapPreset('standard',options,{})).toThrow();
  });
  it('rejects external sprites and glyphs',()=>{
    expect(()=>buildBasemapPreset('standard',{...options,spriteUrl:'https://bad.example/sprite'},policy)).toThrow();
    expect(()=>buildBasemapPreset('railway-focus',{...options,glyphsUrl:'//bad.example/font'},policy)).toThrow();
  });
  it('requires an explicit valid camera and attribution',()=>{
    for(const changed of [{center:[2,2] as const},{zoom:15},{bounds:[1,0,0,1] as const},{center:[NaN,0] as const},{attribution:' '}])
      expect(()=>buildBasemapPreset('standard',{...options,...changed},policy)).toThrow();
  });
});

describe('MAP-07 presentation transition contract', () => {
  function target() {
    const standard = buildBasemapPreset('standard', options, policy);
    const state = new Map<string, unknown>();
    for (const layer of layers(standard)) {
      for (const [key, value] of Object.entries(layer.paint as Record<string, unknown> ?? {}))
        state.set(String(layer.id) + ':' + key, value);
    }
    const ids = new Set(layers(standard).map(l => String(l.id)));
    const calls: string[] = [];
    const map = {
      getLayer: (id: string) => ids.has(id),
      getPaintProperty: (id: string, key: string) => state.get(id + ':' + key),
      setPaintProperty: (id: string, key: string, value: unknown) => {
        calls.push(id);
        if (value == null) state.delete(id + ':' + key);
        else state.set(id + ':' + key, value);
      },
    };
    return {map, state, ids, calls};
  }
  it('round trips exact geographic paint without touching any overlay', () => {
    const t = target(), original = [...t.state.entries()].sort();
    const m = switchBasemapPaint(t.map,'standard','railway-focus',options,policy);
    expect(m.changedProperties).toBeGreaterThan(0);
    expect(m.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(t.calls.every(id => id === 'background' || id.startsWith('basemap-'))).toBe(true);
    expect(switchBasemapPaint(t.map,'railway-focus','railway-focus',options,policy).changedProperties).toBe(0);
    switchBasemapPaint(t.map,'railway-focus','standard',options,policy);
    expect([...t.state.entries()].sort()).toEqual(original);
  });
  it('preflights all affected layers before writes', () => {
    const t = target(); t.ids.delete('basemap-water');
    expect(() => switchBasemapPaint(t.map,'standard','railway-focus',options,policy)).toThrow('BASEMAP_LAYER_UNAVAILABLE');
    expect(t.calls).toHaveLength(0);
  });
  it('rolls back partial paint changes when a write fails', () => {
    const t = target(), original = [...t.state.entries()].sort();
    let calls=0;
    const map = {...t.map,setPaintProperty(id:string,key:string,value:unknown) {
      t.map.setPaintProperty(id,key,value);
      if (++calls === 3) throw new Error('fixture failure');
    }};
    expect(() => switchBasemapPaint(map,'standard','railway-focus',options,policy)).toThrow('BASEMAP_PAINT_SWITCH_FAILED');
    expect([...t.state.entries()].sort()).toEqual(original);
  });
  it('uses the existing deterministic zoom thresholds in both presets', () => {
    const a = buildBasemapPreset('standard',options,policy);
    const b = buildBasemapPreset('railway-focus',options,policy);
    for (const z of [0,2.99,3,4,5,6,7,8,9,9.99,10,14,16])
      expect(visibleBasemapLayerIds(a,z)).toEqual(visibleBasemapLayerIds(b,z));
    expect(visibleBasemapLayerIds(a,2.99)).not.toContain('basemap-place-city');
    expect(visibleBasemapLayerIds(a,3)).toContain('basemap-place-city');
    expect(visibleBasemapLayerIds(a,9.99)).not.toContain('basemap-place-village');
    expect(visibleBasemapLayerIds(a,10)).toContain('basemap-place-village');
    expect(() => visibleBasemapLayerIds(a,NaN)).toThrow();
  });
  it('rejects incorrect glyph path prefix without relaxing C04', () => {
    expect(() => buildBasemapPreset('standard',{...options,glyphsUrl:'offlinefont://fonts/{fontstack}/{range}.pbf'},policy)).toThrow('BASEMAP_OFFLINE_RESOURCE_REJECTED');
  });
});

describe('MAP-07 strict glyph protocol',()=>{
  const setup=(strictMissingRanges:boolean)=>{
    const registrar={addProtocol(){},removeProtocol(){}};
    class Protocol {add(){} async tile(){return {data:new Uint8Array()};}}
    class Archive {constructor(_source:unknown){}}
    return registerOfflineProtocols(registrar,Protocol,Archive,new Map(),{
      ranges:new Map([['Inter Regular/0-255.pbf',new Uint8Array([1,2,3])],['Inter Regular/256-511.pbf',new Uint8Array()]]),
      fallbackEmptyRange:new Uint8Array([4]),strictMissingRanges,
    });
  };
  it('strict mode returns copied known range and rejects missing or empty bytes',async()=>{
    const p=setup(true),url='offlinefont://Inter%20Regular/0-255.pbf';
    const first=new Uint8Array((await p.loadOfflineFont({url})).data);first[0]=9;
    expect([...new Uint8Array((await p.loadOfflineFont({url})).data)]).toEqual([1,2,3]);
    for(const range of ['256-511','512-767'])await expect(p.loadOfflineFont({url:'offlinefont://Inter%20Regular/'+range+'.pbf'})).rejects.toThrow('OFFLINE_FONT_RANGE_MISSING');
    p.dispose();
  });
  it('legacy caller retains explicit fallback and strict mode still rejects traversal',async()=>{
    const p=setup(false);expect([...new Uint8Array((await p.loadOfflineFont({url:'offlinefont://Inter%20Regular/512-767.pbf'})).data)]).toEqual([4]);
    const strict=setup(true);await expect(strict.loadOfflineFont({url:'offlinefont://../0-255.pbf'})).rejects.toThrow('FORBIDDEN_OFFLINE_FONT_URL');
    p.dispose();strict.dispose();
  });
});
