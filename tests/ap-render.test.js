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
console.log('AP geometry, 82-bit output, large-coordinate invariance and feature rejection passed');
