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
