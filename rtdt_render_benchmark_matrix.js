'use strict';
/* Four-way end-to-end benchmark: identical scene specification, fresh render
 * acquisition, ray generation, intersections, lighting and image encoding.
 * Browser uses the real WebApp scripts in headless Chromium.
 */
const fs=require('fs'),path=require('path'),http=require('http'),vm=require('vm');
const os=require('os'),crypto=require('crypto'),assert=require('assert');
const ROOT=__dirname;
const modules=['rtdt_math.js','rtdt_core.js','rtdt_matrix-transform.js','rtdt_matrix.js',
    'rtdt_ray.js','rtdt_light.js','rtdt_material.js','rtdt_world.js','rtdt_shade.js',
    'rtdt_p+e.js','rtdt_pattern.js','rtdt_colour.js','rtdt_examples.js','raytracer-core.js',
    'rtdt_objfile.js','rtdt_render_core.js','rtdt_scene_assets.js','rtdt_scene_format.js',
    'rtdt_metal_surfaces.js','rtdt_scene_browser.js','rtdt_ap_math.js','rtdt_ap_render.js',
    'rtdt_job.js','rtdt_png.js'];
const WIDTH=64,HEIGHT=64;
const scene=JSON.parse(fs.readFileSync(path.join(ROOT,'samples/ap-scientific.scene'),'utf8'));
scene.render={width:WIDTH,height:HEIGHT,channelBits:{r:8,g:8,b:8}};
/* Match field of view; integer shininess and opaque sphere supported by both.
 * AP uses halfView; native loader expects FOV in degrees.
 */
const native=JSON.parse(JSON.stringify(scene),function(key,value) {

    return typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)?Number(value):value;
});
delete native.precision;
delete native.places;
delete native.render;
native.camera.fov=2*Math.atan(native.camera.halfView)*180/Math.PI;
delete native.camera.halfView;
const nativeText=JSON.stringify(native),apText=JSON.stringify(scene);
function execute_render(mode,text,width,height) {

    if(mode==='ap') return rtdt_ap_render.render(rtdt_scene_format.parse(text)).bytes;
    rtdt_scene_browser.load(text,width,height,{files:{},entries:[]});
    var pixels=rtdt_job.render_still({sceneState:RtDtState.scene,width:width,height:height,quality:2});
    return rtdt_png.encode(pixels,width,height);
}
function measure(mode,text,width,height,render,clock) {

    var times=[],length=0,checksum=0;
    for(var i=0;i<4;i++) {

        var start=clock(),bytes=render(mode,text,width,height),elapsed=clock()-start;
        var hash=2166136261;
        for(var k=0;k<bytes.length;k++) hash=Math.imul(hash^bytes[k],16777619)>>>0;
        if(i&&hash!==checksum) throw new Error('Non-deterministic output');
        checksum=hash;
        length=bytes.length;
        if(i) times.push(elapsed);
    }
    times.sort(function(a,b){return a-b;});
    return {mode:mode,medianMs:times[1],samplesMs:times,pixelsPerSecond:width*height*1000/times[1],
        outputBytes:length,checksum:checksum};
}
async function main() {

    const sandbox={console:{log(){},time(){},timeEnd(){}},prepCanvas(){},renderImage(){},Uint8Array};
    vm.createContext(sandbox);
    for(const name of modules) vm.runInContext(fs.readFileSync(path.join(ROOT,name),'utf8'),sandbox,{filename:name});
    vm.runInContext(execute_render.toString(),sandbox);
    const results=[];
    for(const mode of ['native','ap']) {

        const text=mode==='ap'?apText:nativeText;
        const row=measure(mode,text,WIDTH,HEIGHT,sandbox.execute_render,()=>Number(process.hrtime.bigint())/1e6);
        results.push(Object.assign({runtime:'Node.js'},row));
    }
    const server=http.createServer((req,res)=>{

        const file=path.resolve(ROOT,'.'+new URL(req.url,'http://localhost').pathname);
        if(!file.startsWith(ROOT+path.sep)) return res.writeHead(403).end();
        fs.readFile(file,(err,bytes)=>{

            if(err) return res.writeHead(404).end();
            res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream'});
            res.end(bytes);
        });
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    let browser;
    try {

        browser=await require('playwright').chromium.launch({headless:true});
        const page=await browser.newPage();
        await page.goto('http://127.0.0.1:'+server.address().port+'/webapp.html',{waitUntil:'load'});
        const rows=await page.evaluate(({renderSource,measureSource,nativeText,apText,width,height})=>{

            const render=new Function('return ('+renderSource+')')();
            const measure=new Function('return ('+measureSource+')')();
            return ['native','ap'].map(mode=>Object.assign({runtime:'Chromium WebView proxy'},
                measure(mode,mode==='ap'?apText:nativeText,width,height,render,()=>performance.now())));
        },{renderSource:execute_render.toString(),measureSource:measure.toString(),nativeText,apText,width:WIDTH,height:HEIGHT});
        for(const row of rows) results.push(row);
        for(const mode of ['native','ap']) {

            const pair=results.filter(r=>r.mode===mode);
            assert.strictEqual(pair[0].checksum,pair[1].checksum,mode+' runtime output mismatch');
        }
        const report={node:process.version,chromium:browser.version(),cpu:os.cpus()[0].model,
            width:WIDTH,height:HEIGHT,places:scene.places,outputBits:24,
            scope:'scene parse/load, render and encode; excludes runtime startup, UI/download and disk write',
            note:'Native PNG vs AP RGBAP; same opaque sphere scene, different encoders; cross-runtime hashes compared within each backend.',
            results};
        fs.mkdirSync(path.join(ROOT,'benchmarks/results'),{recursive:true});
        fs.writeFileSync(path.join(ROOT,'benchmarks/results/four-way.json'),JSON.stringify(report,null,2));
        console.log(JSON.stringify(report,null,2));
    } finally {

        if(browser) await browser.close();
        await new Promise(resolve=>server.close(resolve));
    }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
