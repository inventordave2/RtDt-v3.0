'use strict';
var assert=require('assert');
var renderer=require('../rtdt_ap_render');
var scene={version:1,precision:'decimal',places:124,render:{width:1,height:1,channelBits:{r:24,g:24,b:34}},
    background:['1','0.5','0'],objects:[]};
function payload(result) {

    var bytes=result.bytes,i=0,n=0;
    while(n<2) if(bytes[i++]===10) n++;
    return Array.from(bytes.slice(i));
}
assert.deepStrictEqual(payload(renderer.render(scene)),[255,255,255,128,0,0,0,0,0,0,0]);
scene.render={width:3,height:3,channelBits:{r:8,g:8,b:8}};
scene.background=['0','0','0'];
scene.camera={from:['0','0','-5'],to:['0','0','0']};
scene.light={position:['0','0','-5']};
scene.objects=[{type:'sphere',color:['1','0','0'],material:{ambient:'1',diffuse:'0'}}];
var pixels=payload(renderer.render(scene));
assert.strictEqual(pixels[12],255);
assert.strictEqual(pixels[13],0);
assert.strictEqual(pixels[0],0);
var offset='100000000000000000000000000000000000000';
scene.camera.from[0]=offset;
scene.camera.to[0]=offset;
scene.light.position[0]=offset;
scene.objects[0].position=[offset,'0','0'];
assert.deepStrictEqual(payload(renderer.render(scene)),pixels);
scene.objects[0].type='mesh';
assert.throws(function () { renderer.render(scene); },/Unsupported AP primitive/);
/* Force the actual automatic fallback, with BigInt absent, in a
 * browser-like context. Also exercise the explicit portable override.
 */
var fs=require('fs'),vm=require('vm'),path=require('path');
var context=vm.createContext({BigInt:undefined,Uint8Array:Uint8Array});
['rtdt_ap_math.js','rtdt_ap_render.js'].forEach(function (name) {

    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',name),'utf8'),context);
});
var fallback=context.rtdt_ap_render;
function compare_backends(model) {

    var expected=Array.from(renderer.render(model).bytes);
    assert.deepStrictEqual(Array.from(renderer.render(model,{portable:true}).bytes),expected);
    assert.deepStrictEqual(Array.from(fallback.render(model).bytes),expected);
}
var sample=JSON.parse(fs.readFileSync(path.join(__dirname,'../samples/ap-scientific.scene'),'utf8'));
sample.render.width=3;
sample.render.height=3;
sample.places=20;
compare_backends(sample);
scene.objects[0].type='sphere';
scene.render.width=1;
scene.render.height=1;
compare_backends(scene);
sample.places=124;
sample.render.width=1;
sample.render.height=1;
sample.render.channelBits={r:128,g:128,b:128};
compare_backends(sample);
sample.objects=[];
sample.background=['1','0.5','0'];
sample.render.channelBits={r:24,g:24,b:34};
assert.deepStrictEqual(payload(fallback.render(sample)),[255,255,255,128,0,0,0,0,0,0,0]);
sample.places=10;
assert.throws(function () { fallback.render(sample); },/at least 11/);
console.log('AP geometry, channel packing, large-coordinate invariance and automatic portable fallback passed');
