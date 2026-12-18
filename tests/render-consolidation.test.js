'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname,'..');
const sandbox = {console:{log(){},time(){},timeEnd(){}},setTimeout(){throw Error('Unexpected timer');},clearTimeout(){}};
vm.createContext(sandbox);
for (const name of ['rtdt_math.js','rtdt_core.js','rtdt_matrix-transform.js','rtdt_matrix.js',
    'rtdt_ray.js','rtdt_light.js','rtdt_material.js','rtdt_world.js','rtdt_shade.js',
    'rtdt_p+e.js','rtdt_pattern.js','rtdt_examples.js','raytracer-core.js',
    'rtdt_render_core.js','rtdt_job.js']) {

    vm.runInContext(fs.readFileSync(path.join(ROOT,name),'utf8'),sandbox,{filename:name});
}
sandbox.initRaytracer(24,16);
const state = sandbox.RtDtState.scene;
state.o = {s:[]};
const originalCamera = state.c;
const resized = sandbox.rtdt_job.job_camera(originalCamera,12,8);
assert.equal(resized.hsize,12);
assert.equal(resized.vsize,8);
assert.equal(resized.fov,originalCamera.fov);
assert.equal(resized.aspect,12/8);
assert.equal(originalCamera.hsize,24);
assert.equal(originalCamera.vsize,16);
assert.deepEqual(JSON.stringify(resized.transform),JSON.stringify(originalCamera.transform));
const session = sandbox.rtdt_job.create_session({sceneState:state,width:12,height:8,quality:1});
assert.equal(session.pixels.length,96);
assert.equal(session.finish().length,96);
const other = sandbox.rtdt_job.create_session({sceneState:state,width:8,height:12,quality:1});
assert.equal(other.settings.width,8);
assert.equal(other.settings.height,12);
assert.equal(session.pixels.length,96);
other.cancel();
assert.throws(()=>other.step(1),/cancelled/);
assert.throws(()=>sandbox.rtdt_job.job_camera({hsize:1,vsize:1,ray_for_pixel(){}},12,8),/cannot be synchronized/);
console.log('Camera projection synchronization and independent job sessions passed');
