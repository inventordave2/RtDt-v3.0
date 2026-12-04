'use strict';
var assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
var codec=require('../rtdt_rgbap');
var scene=JSON.parse(fs.readFileSync(path.join(__dirname,'../samples/ap-scientific.scene'),'utf8'));
var renderer=require('../rtdt_ap_render');
var rendered=renderer.render(scene),image=codec.decode(rendered.bytes);
assert.strictEqual(image.width,rendered.width);
assert.strictEqual(image.height,rendered.height);
var header={width:2,height:1,channelBits:{r:24,g:24,b:34},order:'RGB',
    packing:'msb-first',encoding:'linear-unsigned-normalized',places:124};
var pixels=[{r:'16777215',g:'8388608',b:'0'},{r:'0',g:'1',b:'17179869183'}];
var bytes=codec.encode(header,pixels);
[false,true].forEach(function(portable) {

    var decoded=codec.decode(bytes,{portable:portable});
    assert.deepStrictEqual(codec.pixel(decoded,0,0),pixels[0]);
    assert.deepStrictEqual(codec.pixel(decoded,1,0),pixels[1]);
    assert.deepStrictEqual(Array.from(codec.preview(decoded)),[255,128,0,255,0,0,255,255]);
    assert.deepStrictEqual(Array.from(codec.encode(header,pixels,{portable:portable})),Array.from(bytes));
});
var wide=Object.assign({},header,{width:1,channelBits:{r:128,g:128,b:128}});
var widePixels=[{r:'340282366920938463463374607431768211455',g:'170141183460469231731687303715884105728',b:'0'}];
assert.deepStrictEqual(codec.pixel(codec.decode(codec.encode(wide,widePixels)),0,0),widePixels[0]);
assert.throws(function(){codec.decode(bytes.subarray(0,bytes.length-1));},/length/);
var invalid=new Uint8Array(bytes);invalid[invalid.length-1]|=1;
assert.throws(function(){codec.decode(invalid);},/padding/);
assert.throws(function(){codec.pixel(image,-1,0);},/outside/);
var sandbox=vm.createContext({BigInt:undefined,Uint8Array:Uint8Array});
['rtdt_ap_math.js','rtdt_rgbap.js'].forEach(function(name) {

    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',name),'utf8'),sandbox);
});
assert.strictEqual(JSON.stringify(sandbox.rtdt_rgbap.pixel(sandbox.rtdt_rgbap.decode(bytes),1,0)),JSON.stringify(pixels[1]));
console.log('RGBAP exact round-trip, preview, malformed input and portable decoding passed');

/* Spatial resize and depth filtering retain exact integer semantics. */
[false,true].forEach(function(portable) {

    var source=codec.decode(bytes,{portable:portable});
    var resized=codec.transform(source,{width:4,height:2,channelBits:{r:5,g:6,b:5}});
    for(var y=0;y<2;y++) {

        for(var x=0;x<4;x++) {

            assert.deepStrictEqual(codec.pixel(resized,x,y),
                x<2?{r:'31',g:'32',b:'0'}:{r:'0',g:'0',b:'31'});
        }
    }
    assert.deepStrictEqual(codec.pixel(source,0,0),pixels[0]);
});
var desktop=require('../rtdt_rgbap_node');
assert.deepStrictEqual(desktop.parse_options(['--depth','24','--size','640x480']),
    {channelBits:{r:24,g:24,b:24},width:640,height:480});
assert.throws(function(){desktop.parse_options(['--depth','0']);},/depths/);
assert.throws(function(){desktop.parse_options(['--size','0x10']);},/dimensions/);
assert.strictEqual(scene.render.channelBits.r+scene.render.channelBits.g+scene.render.channelBits.b,72);
console.log('RGBAP depth filtering, resizing and CLI arguments passed');
