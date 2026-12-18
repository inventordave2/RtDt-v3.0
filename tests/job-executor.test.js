'use strict';
/* Shared executor regression: chunked WebApp, synchronous CLI and batch paths. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const imageIO = require('../rtdt_image_io_node');

const ROOT = path.resolve(__dirname,'..');
const scripts = [
    'rtdt_math.js','rtdt_core.js','rtdt_matrix-transform.js','rtdt_matrix.js',
    'rtdt_ray.js','rtdt_light.js','rtdt_material.js','rtdt_world.js',
    'rtdt_shade.js','rtdt_p+e.js','rtdt_pattern.js','rtdt_colour.js',
    'rtdt_examples.js','raytracer-core.js','rtdt_render_core.js',
    'rtdt_ap_math.js','rtdt_aetherore.js',
    'rtdt_png.js','rtdt_ppm.js','rtdt_animation_export.js',
    'rtdt_animation_destination.js','rtdt_animation_batch.js',
    'rtdt_job.js','rtdt_scene_assets.js','rtdt_scene_format.js',
    'rtdt_scene_browser.js'
];
const sandbox = {console:{log(){},time(){},timeEnd(){}},
    TextEncoder:TextEncoder,Uint8Array:Uint8Array};
sandbox.prepCanvas = function () {};
sandbox.renderImage = function () {};
vm.createContext(sandbox);
for (const name of scripts) {

    vm.runInContext(fs.readFileSync(path.join(ROOT,name),'utf8'),sandbox,{
        filename:name
    });
}

function setup_scene() {

    const model = sandbox.rtdt_scene_browser.parse(
        fs.readFileSync(path.join(ROOT,'samples','prism-garden.scene'),'utf8'));
    sandbox.rtdt_scene_browser.load(model,24,16,{files:{},entries:[]});
    return sandbox.RtDtState.scene;
}

function check_stills() {

    const sceneState = setup_scene();
    const width=24,height=16,quality=2;
    const world = sandbox.rtdt_render_core.create_world(sceneState);
    const direct = sandbox.rtdt_render_core.render_pixels(world,sceneState.c,
        width,height,quality);
    const sync = sandbox.rtdt_job.render_still({
        sceneState:sceneState,width:width,height:height,quality:quality
    });
    const stepped = sandbox.rtdt_job.create_session({
        sceneState:sceneState,width:width,height:height,quality:quality
    });
    let current;
    do {

        current = stepped.step(3);
    } while (!current.done);
    assert.equal(current.row,height);
    assert.deepEqual(JSON.parse(JSON.stringify(stepped.pixels)),
        JSON.parse(JSON.stringify(direct)));
    assert.deepEqual(JSON.parse(JSON.stringify(sync)),
        JSON.parse(JSON.stringify(direct)));
    const sharedPPM = Buffer.from(sandbox.rtdt_ppm.encode(sync,width,height));
    assert.deepEqual(sharedPPM,imageIO.encodePPM(sync,width,height),
        'Browser and Node PPM bytes must be identical');
    const doomed = sandbox.rtdt_job.create_session({
        sceneState:sceneState,width:width,height:height,quality:quality
    });
    doomed.step(1);
    doomed.cancel();
    assert.throws(function () {

        doomed.step(1);
    },/cancelled/);
    assert.throws(function () {

        sandbox.rtdt_job.create_session({
            sceneState:sceneState,width:0,height:height,quality:quality
        });
    },/Invalid render/);
    const bindings = sandbox.rtdt_job.animation_bindings(sceneState);
    assert.ok(bindings['0']);
    assert.equal(sandbox.rtdt_job.frame_time(12,24),0.5);
    console.log('Shared still sessions, cancellation, validation and PPM parity passed');
}

function check_camera_contract() {

    const sceneState=setup_scene();
    const original=JSON.stringify(sceneState.c.transform);
    const originalFov=sceneState.c.fov;
    const model={version:1,parameters:{omega:Math.PI/4},camera:{
        from:[0,3,0],forward:['sin(omega*t)',0,'cos(omega*t)'],
        cameraUp:[0,1,0]
    }};
    const animator=sandbox.rtdt_aetherore.create_animator(model,
        sandbox.rtdt_job.animation_bindings(sceneState),{sceneState:sceneState});
    animator.at(2);
    const frame=JSON.stringify(sceneState.c.transform);
    const settings={sceneState:sceneState,width:24,height:16,quality:1};
    const first=JSON.stringify(sandbox.rtdt_job.render_still(settings));
    animator.at(6);
    animator.at(0);
    sceneState.c=new sandbox.camera(24,16,originalFov);
    animator.at(2);
    assert.equal(JSON.stringify(sceneState.c.transform),frame);
    const stepped=sandbox.rtdt_job.create_session(settings);
    assert.equal(JSON.stringify(stepped.finish()),first);
    animator.reset();
    assert.equal(JSON.stringify(sceneState.c.transform),original);
    const matrix=sandbox.view_transform(sandbox.point(3,5,-8),sandbox.point(1,0,2));
    for(let i=0;i<3;i++)for(let j=0;j<3;j++) {

        const dot=matrix[i].slice(0,3).reduce((sum,value,k)=>sum+value*matrix[j][k],0);
        assert.ok(Math.abs(dot-(i===j?1:0))<1e-9);
    }
    assert.throws(()=>sandbox.view_transform(sandbox.point(0,0,0),sandbox.point(0,0,0)),/forward/);
    assert.throws(()=>sandbox.rtdt_aetherore.parse_phy({version:1,camera:{
        from:[0,0,0],to:[0,0,1],cameraUp:[0,1,0],roll:0
    }}),/Choose cameraUp/);
    const vertical=sandbox.view_transform(sandbox.point(0,0,0),sandbox.point(0,1,0));
    assert.ok(vertical.every(row=>row.every(Number.isFinite)));
    sandbox.rtdt_scene_browser.load({version:1,objects:[{
        type:'sphere',position:[1,2,3],rotation:[0,Math.PI/2,0],
        scale:[2,1,1],shear:[0,0,0,0,0,0]
    }]},16,16);
    const transformed=sandbox.mul(sandbox.RtDtState.scene.o.s[0].transform,sandbox.point(1,0,0));
    assert.ok(Math.abs(transformed.x-1)<1e-9&&Math.abs(transformed.y-2)<1e-9&&Math.abs(transformed.z-1)<1e-9);
    console.log('Camera orientation, deterministic frames, camera recreation and static transformation passed');
}

async function check_animation() {

    const sceneState = setup_scene();
    const times = [], files = new Map();
    const result = await sandbox.rtdt_job.render_animation({
        sceneState:sceneState,width:8,height:8,quality:1,
        fps:24,startFrame:2,endFrame:3,
        animator:{at:function (time) {

            times.push(time);
        }},
        sink:{add:async function (name,bytes) {

            files.set(name,Buffer.from(bytes));
        },finish:async function () {

            return true;
        }}
    });
    assert.deepEqual(times,[2/24,3/24]);
    assert.equal(result.manifest.frames.length,2);
    assert.ok(files.has('frame-0002.png'));
    assert.ok(files.has('frame-0003.png'));
    assert.ok(files.has('manifest.json'));
    const png = files.get('frame-0002.png');
    assert.deepEqual(Array.from(png.subarray(0,8)),
        [137,80,78,71,13,10,26,10]);
    const originalScene=setup_scene();
    const originalTransform=JSON.stringify(originalScene.o.s[0].transform);
    const motion={version:1,objects:[{id:'0',motion:{position:['t',0,0]}}]};
    const captured=[];
    await sandbox.rtdt_job.render_animation({
        sceneState:originalScene,animationModel:motion,
        width:8,height:8,quality:1,fps:24,startFrame:0,endFrame:1,
        on_pose:function () {

            captured.push(JSON.stringify(originalScene.o.s[0].transform));
        },
        sink:{add:async function () {},finish:async function () {return true;}}
    });
    assert.deepEqual(captured,[originalTransform,originalTransform],
        'Animation must not mutate the caller-owned scene');
    assert.equal(JSON.stringify(originalScene.o.s[0].transform),originalTransform);
    // Populate all three transform caches, then verify pose invalidation.
    const cacheScene=sandbox.rtdt_job.animation_scene(originalScene,motion);
    const cacheShape=cacheScene.o.s[0];
    const cacheAnimator=sandbox.rtdt_aetherore.create_animator(motion,
        sandbox.rtdt_job.animation_bindings(cacheScene),{sceneState:cacheScene});
    cacheAnimator.at(0);
    sandbox.intersect(cacheShape,new sandbox.ray(sandbox.point(0,0,-5),
        sandbox.vector(0,0,1)));
    sandbox.world_to_object(cacheShape,sandbox.point(0,0,0));
    sandbox.normal_to_world(cacheShape,sandbox.vector(0,1,0));
    assert.ok(sandbox.ist[cacheShape.id]);
    assert.ok(sandbox.wto_ic[cacheShape.id]);
    assert.ok(sandbox.ntw_ic[cacheShape.id]);
    cacheAnimator.at(1);
    assert.equal(sandbox.ist[cacheShape.id],undefined);
    assert.equal(sandbox.wto_ic[cacheShape.id],undefined);
    assert.equal(sandbox.ntw_ic[cacheShape.id],undefined);
    cacheAnimator.reset();
    const light=sandbox.rtdt_job.animation_scene(originalScene,motion);
    assert.notEqual(light.o.s[0],originalScene.o.s[0]);
    assert.notEqual(light.o.s[0].id,originalScene.o.s[0].id);
    assert.strictEqual(light.o.s[0].material,originalScene.o.s[0].material,
        'Static material resources should be shared');
    assert.strictEqual(light.o.s[0].parent,light.o,
        'Animated shape parent must point to private root');
    assert.notStrictEqual(light.o.s[0].transform,originalScene.o.s[0].transform);
    const staticModel={version:1,objects:[]};
    const staticScene=sandbox.rtdt_job.animation_scene(originalScene,staticModel);
    assert.strictEqual(staticScene.o.s[0],originalScene.o.s[0],
        'Unanimated geometry must not be cloned');
    const independent=sandbox.rtdt_job.clone_scene(originalScene);
    assert.notEqual(independent.o.s[0],originalScene.o.s[0]);
    independent.o.s[0].transform[0][3]=123;
    assert.equal(JSON.stringify(originalScene.o.s[0].transform),originalTransform);
    console.log('Shared AetherOre frame scheduling, PNG output and manifest passed');
}

function check_ap_render_boundary() {

    const sceneState=setup_scene();
    const bindings=sandbox.rtdt_job.animation_bindings(sceneState);
    const shape=bindings['0'];
    const original=JSON.stringify(shape.transform);
    const model={version:1,precision:'decimal',places:20,
        parameters:{offset:'100000000000000000000.25'},
        objects:[{id:'0',motion:{
            position:['(offset-100000000000000000000)*sqrt(4)/2+log2(8)-log10(100)-1',0,0]
        }}]};
    const animator=sandbox.rtdt_aetherore.create_animator(model,bindings);
    const native=sandbox.rtdt_aetherore.create_animator({
        version:1,objects:[{id:'0',motion:{position:[0.25,0,0]}}]
    },bindings);
    const options={sceneState:sceneState,width:24,height:16,quality:1};
    animator.at(0);
    shape.transform.forEach(function (row) {

        row.forEach(function (value) {

            assert.strictEqual(typeof value,'number');
            assert.ok(Number.isFinite(value));
        });
    });
    const apMatrix=JSON.stringify(shape.transform);
    const pixels=sandbox.rtdt_job.render_still(options);
    pixels.forEach(function (pixel) {

        ['r','g','b'].forEach(function (channel) {

            assert.strictEqual(typeof pixel[channel],'number');
            assert.ok(Number.isFinite(pixel[channel]));
        });
    });
    const apPixels=JSON.stringify(pixels);
    animator.reset();
    native.at(0);
    assert.strictEqual(JSON.stringify(shape.transform),apMatrix);
    const names=['ADD','SUB','MUL','DIV','SQRT','LOG2','LOG10'];
    const saved={};
    names.forEach(function (name) {

        saved[name]=sandbox.rtdt_ap_math[name];
        sandbox.rtdt_ap_math[name]=function () { throw new Error('Native renderer invoked AP'); };
    });
    try {

        native.at(0);
        assert.strictEqual(JSON.stringify(sandbox.rtdt_job.render_still(options)),apPixels);
    } finally {

        names.forEach(function (name) { sandbox.rtdt_ap_math[name]=saved[name]; });
        native.reset();
    }
    assert.strictEqual(JSON.stringify(shape.transform),original);
    console.log('AP pose conversion, native transform and pixel parity passed');
}

check_stills();
check_camera_contract();
check_ap_render_boundary();
check_animation().catch(function (error) {

    console.error(error);
    process.exitCode=1;
});
