'use strict';
/* Real Node CLI integration: compare an AP-derived pose against its native equivalent. */
var assert=require('assert');
var fs=require('fs');
var os=require('os');
var path=require('path');
var child=require('child_process');
var root=path.resolve(__dirname,'..');
var dir=fs.mkdtempSync(path.join(os.tmpdir(),'rtdt-ap-'));
var nativeModel={version:1,objects:[{id:'0',motion:{position:[0.25,0,0]}}]};
var apModel={version:1,places:40,parameters:{
    x:'100000000000000000000.25',origin:'100000000000000000000'},
    objects:[{id:'0',motion:{position:['x-origin',0,0]}}]};
var explicitModel={version:1,precision:'decimal',places:40,parameters:apModel.parameters,
    objects:apModel.objects};
function render(name,model) {

    var phy=path.join(dir,name+'.phy'),out=path.join(dir,name+'.png');
    fs.writeFileSync(phy,JSON.stringify(model));
    var result=child.spawnSync(process.execPath,[path.join(root,'cli.js'),
        '--scene','scene1','--phy',phy,'--time','0','--width','16','--height','16',
        '--output',out],{cwd:root,encoding:'utf8',timeout:120000});
    assert.strictEqual(result.status,0,result.stdout+'\n'+result.stderr);
    var png=fs.readFileSync(out);
    assert.strictEqual(png.readUInt32BE(16),16);
    assert.strictEqual(png.readUInt32BE(20),16);
    return png;
}
try {

    var baseline=render('native',nativeModel);
    assert.deepStrictEqual(render('auto',apModel),baseline);
    assert.deepStrictEqual(render('decimal',explicitModel),baseline);
    assert.deepStrictEqual(render('native-again',nativeModel),baseline);
    console.log('Actual CLI AP and native poses produce identical PNG bytes');
} finally {

    fs.readdirSync(dir).forEach(function(name) {

        fs.unlinkSync(path.join(dir,name));
    });
    fs.rmdirSync(dir);
}
