import test from 'node:test';
import assert from 'node:assert/strict';
import {INDIA_FRAME,MAX_ZOOM,MIN_ZOOM,fitBounds,frameIndia,panCamera,zoomAround} from '../../private-play/camera-model.mjs';

const viewport={w:390,h:844};
const initial={x:250,y:-350,zoom:1.8};
const center={x:viewport.w/2,y:viewport.h/2};
function world(camera,point,screen=viewport){
 return {x:camera.x+(point.x-screen.w/2)/camera.zoom,y:camera.y+(point.y-screen.h/2)/camera.zoom};
}
function near(a,b){
 assert.ok(Math.abs(a-b)<1e-8,`${a} does not match ${b}`);
}

test('centre zoom does not move the camera centre',()=>{
 const v=zoomAround(initial,1.35,center,viewport);
 near(v.x,initial.x);near(v.y,initial.y);near(v.zoom,initial.zoom*1.35);
});
test('wheel and pinch scale keep the anchored world point stationary',()=>{
 const anchor={x:319,y:203};
 const before=world(initial,anchor);
 let camera=initial;
 for(const factor of [1.003,1.11,.91,1.76,.53])camera=zoomAround(camera,factor,anchor,viewport);
 const after=world(camera,anchor);
 near(before.x,after.x);near(before.y,after.y);
});
test('pinch centroid movement pans and zooms as one continuous gesture',()=>{
 const oldPoint={x:128,y:222},newPoint={x:170,y:230};
 const camera=panCamera(zoomAround(initial,1.183,oldPoint,viewport),newPoint.x-oldPoint.x,newPoint.y-oldPoint.y);
 const before=world(initial,oldPoint),after=world(camera,newPoint);
 near(before.x,after.x);near(before.y,after.y);
});
test('zoom limits and invalid zoom events remain stable',()=>{
 const anchor={x:200,y:200};
 assert.equal(zoomAround(initial,100,anchor,viewport).zoom,MAX_ZOOM);
 assert.equal(zoomAround(initial,.001,anchor,viewport).zoom,MIN_ZOOM);
 for(const f of [0,-1,NaN,Infinity])assert.deepEqual(zoomAround(initial,f,anchor,viewport),initial);
});
test('Fit India keeps the rectangular physical viewport in portrait and landscape',()=>{
 for(const size of [{w:320,h:640},viewport,{w:844,h:390}]){
  const camera=frameIndia(size);
  const a=world(camera,{x:0,y:0},size),b=world(camera,{x:size.w,y:size.h},size);
  assert.ok(a.x<=INDIA_FRAME.x && a.y<=INDIA_FRAME.y);
  assert.ok(b.x>=INDIA_FRAME.x+INDIA_FRAME.width && b.y>=INDIA_FRAME.y+INDIA_FRAME.height);
 }
});
test('invalid viewports and extents cannot produce a bogus fit',()=>{
 assert.throws(()=>frameIndia({w:0,h:844}),RangeError);
 assert.throws(()=>fitBounds({x:0,y:0,width:-1,height:100},viewport),RangeError);
});
