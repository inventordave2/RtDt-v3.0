'use strict';
var assert = require('assert');
var ap = require('../rtdt_ap_math');
var physics = require('../rtdt_aetherore');

assert.strictEqual(ap.get_config().places,124);
assert.strictEqual(ap.get_config().rounding,'round');
assert.strictEqual(ap.ADD('99999999999999999999.9','0.1'),'100000000000000000000');
assert.strictEqual(ap.SUB('100000000000000000000.25','100000000000000000000'),'0.25');
assert.strictEqual(ap.MUL('-1.25','0.08'),'-0.1');
assert.strictEqual(ap.DIV('1','3',12),'0.333333333333');
assert.strictEqual(ap.SQRT('2',12),'1.414213562373');
assert.strictEqual(ap.LOG2('2',12),'1');
assert.strictEqual(ap.LOG10('2',12),'0.301029995664');
var cases = [
    ['round','3','-3','1','0.30103','-0.42'],
    ['truncate','2','-2','0','0.30102','-0.41'],
    ['round-up','3','-2','1','0.30103','-0.41'],
    ['round-down','2','-3','0','0.30102','-0.42']
];
cases.forEach(function (row) {

    ap.configure({rounding:row[0]});
    assert.strictEqual(ap.DIV('5','2',0),row[1]);
    assert.strictEqual(ap.DIV('5','-2',0),row[2]);
    assert.strictEqual(ap.SQRT('0.25',0),row[3]);
    assert.strictEqual(ap.LOG10('2',5),row[4]);
    assert.strictEqual(ap.LOG2('0.75',2),row[5]);
    assert.strictEqual(ap.SQRT('4',20),'2');
    assert.strictEqual(ap.LOG10('0.001',20),'-3');
    assert.strictEqual(ap.LOG2('0.125',20),'-3');
});
ap.configure({rounding:'round'});
assert.strictEqual(ap.SQRT('0.249999999999999999999999999999999999',0),'0');
assert.strictEqual(ap.SQRT('0.250000000000000000000000000000000001',0),'1');
assert.strictEqual(ap.SQRT('1e-100',20),'0');
assert.strictEqual(ap.DIV('0.999995','1',5),'1');
assert.throws(function () { ap.DIV('1','0'); },RangeError);
assert.throws(function () { ap.SQRT('-1'); },RangeError);
assert.throws(function () { ap.LOG2('0'); },RangeError);
assert.throws(function () { ap.LOG10('-1'); },RangeError);
assert.throws(function () { ap.configure({rounding:'invalid'}); },RangeError);
assert.throws(function () { ap.DIV('1','3',10001); },RangeError);
assert.strictEqual(ap.DIV('1','3').length,126);
var opts={precision:'decimal',ap:ap,places:20};
var vars={x:'100000000000000000000.25'};
assert.strictEqual(physics.evaluate_expression('x-100000000000000000000',vars,opts),'0.25');
assert.strictEqual(physics.evaluate_expression('sqrt(4)+log2(8)+log10(100)+6/3',{},opts),'9');
var forbidden={};
['ADD','SUB','MUL','DIV','SQRT','LOG2','LOG10'].forEach(function (name) {

    forbidden[name]=function () { throw new Error('Native path invoked AP: '+name); };
});
assert.strictEqual(physics.evaluate_expression('sqrt(4)+log2(8)+log10(100)+6/3',{}, {ap:forbidden}),9);
var model={version:1,precision:'decimal',places:20,parameters:vars,
    objects:[{id:'0',motion:{position:['x-100000000000000000000',0,0]}}]};
assert.strictEqual(physics.evaluate(model,0,{}, {ap:ap})['0'].position[0],0.25);
model.objects[0].motion.position[0]='1e400';
assert.throws(function () { physics.evaluate(model,0,{}, {ap:ap}); },/binary64/);
model.objects[0].motion.position[0]='1e-400';
assert.throws(function () { physics.evaluate(model,0,{}, {ap:ap}); },/binary64/);
console.log('AP operators, rounding, precision and native boundary passed');

/* Automatic promotion, re-used AP rvalues and delayed keyframe conversion. */
assert.strictEqual(physics.evaluate_expression('x-100000000000000000000',vars),'0.25');
assert.strictEqual(physics.evaluate_expression('x+1',{x:physics.evaluate_expression('x-100000000000000000000',vars)}),'1.25');
assert.strictEqual(physics.evaluate_expression('x+1',{x:0.25},{ap:forbidden}),1.25);
assert.strictEqual(physics.evaluate_expression('1/3',{}, {precision:'decimal'}).length,126);
var interpolation={version:1,precision:'decimal',places:40,objects:[{
    id:'0',motion:{position:[
        {time:0,value:['100000000000000000000.25',0,0]},
        {time:1,value:['-100000000000000000000.75',0,0]}
    ]}
}]};
assert.strictEqual(physics.evaluate(interpolation,0.5)['0'].position[0],-0.25);

/* Exercise the real renderer in one process with AP loaded but disabled on native paths. */
var fs=require('fs'),path=require('path'),vm=require('vm');
var sandbox={console:{log:function(){},time:function(){},timeEnd:function(){}},
    prepCanvas:function(){},renderImage:function(){}};
vm.createContext(sandbox);
var scripts=['rtdt_math.js','rtdt_core.js','rtdt_matrix-transform.js','rtdt_matrix.js',
    'rtdt_ray.js','rtdt_light.js','rtdt_material.js','rtdt_world.js','rtdt_shade.js',
    'rtdt_p+e.js','rtdt_pattern.js','rtdt_colour.js','rtdt_examples.js',
    'raytracer-core.js','rtdt_render_core.js','rtdt_ap_math.js','rtdt_aetherore.js','rtdt_job.js'];
scripts.forEach(function(name) {

    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',name),'utf8'),sandbox,{filename:name});
});
function render_pose(model,options) {

    sandbox.model=model;
    sandbox.options=options;
    return vm.runInContext('(function(){initRaytracer(16,16);scene1();'+
        'var animator=rtdt_aetherore.create_animator(model,rtdt_job.animation_bindings(RtDtState.scene),options);'+
        'var matrices=animator.at(0);'+
        'var pixels=rtdt_job.render_still({sceneState:RtDtState.scene,width:16,height:16,quality:1});'+
        'if (!matrices["0"].every(function(row){return row.every(Number.isFinite);})) throw new Error("Non-native matrix");'+
        'if (!pixels.every(function(p){return [p.r,p.g,p.b].every(Number.isFinite);})) throw new Error("Non-native RGB");'+
        'return JSON.stringify({matrices:matrices,pixels:pixels});})()',sandbox);
}
var nativePose={version:1,objects:[{id:'0',motion:{position:[0.25,0,0]}}]};
var decimalPose={version:1,places:40,parameters:vars,
    objects:[{id:'0',motion:{position:['x-100000000000000000000',0,0]}}]};
var baseline=render_pose(nativePose,{ap:forbidden});
assert.strictEqual(render_pose(decimalPose),baseline);
sandbox.rtdt_ap_math.configure({places:4,rounding:'round-down'});
assert.strictEqual(render_pose(nativePose,{ap:forbidden}),baseline);
console.log('AP automatic dispatch, interpolation and in-process native render parity passed');

/* Successive-root LOG: cold/warm caches, changing precision and rounding,
 * exact powers, near-midpoint operands and the no-BigInt runtime.
 */
var logSandbox=vm.createContext({BigInt:undefined});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../rtdt_ap_math.js'),'utf8'),logSandbox);
var portable=logSandbox.rtdt_ap_math;
var below='1.4142135623730950488016887242096980785696718753769480731766797379';
var above='1.4142135623730950488016887242096980785696718753769480731766797380';
['round','truncate','round-up','round-down'].forEach(function(mode) {

    ap.configure({rounding:mode});
    portable.configure({rounding:mode});
    [ap,portable].forEach(function(math) {

        assert.strictEqual(math.LOG10('5',12),mode==='round-up'?'0.698970004337':'0.698970004336');
        assert.strictEqual(math.LOG10('5',12),mode==='round-up'?'0.698970004337':'0.698970004336');
        assert.strictEqual(math.LOG2(below,0),mode==='round-up'?'1':'0');
        assert.strictEqual(math.LOG2(above,0),mode==='round'||mode==='round-up'?'1':'0');
        assert.strictEqual(math.LOG2('0.125',12),'-3');
        assert.strictEqual(math.LOG10('1000',5),'3');
        assert.strictEqual(math.LOG2('0.75',2),mode==='round'||mode==='round-down'?'-0.42':'-0.41');
    });
});
ap.configure({rounding:'round'});
assert.strictEqual(ap.LOG10('5',124),
    '0.6989700043360188047862611052755069732318101185378914586895725388728918107255754905130727478818138279593155228085690046209052');
assert.strictEqual(ap.LOG10('5',124),
    '0.6989700043360188047862611052755069732318101185378914586895725388728918107255754905130727478818138279593155228085690046209052');
console.log('Cached successive-root logarithms, directed rounding and portable parity passed');
