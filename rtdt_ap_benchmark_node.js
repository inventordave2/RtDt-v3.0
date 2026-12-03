'use strict';
/* Native Node benchmark; no browser tooling or external dependencies. */
var ap=require('./rtdt_ap_math');
var physics=require('./rtdt_aetherore');
var operators=['ADD','SUB','MUL','DIV','SQRT','LOG2','LOG10'];
var duration=Number(process.env.RTDT_AP_BENCH_MS || 150);
if (!Number.isFinite(duration) || duration<10 || duration>10000)
    throw new RangeError('RTDT_AP_BENCH_MS must be between 10 and 10000');
var rows=[];
function measure(fn) {

    fn();
    var samples=[];
    for(var sample=0;sample<3;sample++) {

        var count=0,start=process.hrtime(),elapsed=0;
        do {

            fn();
            count++;
            var delta=process.hrtime(start);
            elapsed=delta[0]*1000+delta[1]/1000000;
        } while(elapsed<duration);
        samples.push(count*1000/elapsed);
    }
    samples.sort(function (a,b) { return a-b; });
    return {opsPerSecond:samples[1],microseconds:1000000/samples[1],samples:samples};
}
var native={
    ADD:function(a,b){return a+b;},SUB:function(a,b){return a-b;},
    MUL:function(a,b){return a*b;},DIV:function(a,b){return a/b;},
    SQRT:Math.sqrt,LOG2:Math.log2,LOG10:Math.log10
};
var sink;
operators.forEach(function (op) {

    var a=1.2345678901234567,b=0.9876543210987654;
    var result=measure(function () { sink=native[op](a,b); a+=Number.EPSILON; });
    rows.push(Object.assign({mode:'native',operator:op,places:null},result));
});
[16,40,124].forEach(function (places) {

    var a='1.'+'2345678901'.repeat(13).slice(0,places);
    var b='0.'+'9876543210'.repeat(13).slice(0,places);
    operators.forEach(function (op) {

        var unary=op==='SQRT'||op==='LOG2'||op==='LOG10';
        var result=measure(function () { sink=unary?ap[op](a,places):ap[op](a,b,places); });
        rows.push(Object.assign({mode:'decimal',operator:op,places:places},result));
    });
});
var tree=physics.compile_expression('sqrt(x)+log2(x)+log10(x)+x/3');
['native','decimal'].forEach(function (mode) {

    var result=measure(function () {

        sink=physics.evaluate_expression(tree,{x:mode==='native'?1.25:'1.25'},
            {precision:mode,places:16,ap:ap});
    });
    rows.push(Object.assign({mode:mode,operator:'AetherOre expression',places:mode==='native'?null:16},result));
});
console.log(JSON.stringify({node:process.version,platform:process.platform,
    arch:process.arch,sampleMilliseconds:duration,results:rows},null,2));
