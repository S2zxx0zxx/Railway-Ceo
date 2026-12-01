import { describe, expect, it } from 'vitest';
import { buildBasemapPreset, type BasemapPresetOptions } from '../src/rail/map/basemap-presets';
import { buildOfflineMapStyle, validateOfflineStyleNoExternalUrls } from '../src/rail/map/style';

const options: BasemapPresetOptions={
  pmtilesSourceUrl:'pmtiles://fixture-map07',spriteUrl:'localasset://sprites/map',glyphsUrl:'offlinefont://fonts/{fontstack}/{range}.pbf',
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
