'use strict';
/* Optional post-render adapter: the canonical PNG sequence remains independent. */
const fs=require('fs');
const path=require('path');
const cp=require('child_process');

function command(manifestFile,output,executable,profile) {

    const source=path.resolve(manifestFile);
    const manifestPath=fs.statSync(source).isDirectory()?
        path.join(source,'manifest.json'):source;
    const directory=path.dirname(manifestPath);
    const model=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
    if(!model||model.version!==1||model.format!=='png'||
        !Number.isFinite(model.fps)||model.fps<=0||model.fps>1000||
        !Number.isInteger(model.startFrame)||model.startFrame<0||
        !Number.isInteger(model.endFrame)||model.endFrame<model.startFrame||
        model.endFrame>99999999||!Array.isArray(model.frames)||
        model.frames.length!==model.endFrame-model.startFrame+1||
        model.frames.length>100000)
        throw new Error('Invalid animation manifest');
    model.frames.forEach(function(frame,offset) {

        const index=model.startFrame+offset;
        const expected='frame-'+String(index).padStart(4,'0')+'.png';
        if(!frame||frame.index!==index||frame.filename!==expected)
            throw new Error('Manifest must describe a contiguous canonical PNG sequence');
        const stat=fs.statSync(path.join(directory,expected));
        if(!stat.isFile()||stat.size!==frame.bytes)
            throw new Error('Missing or changed animation frame: '+expected);
    });
    const filename=path.resolve(output);
    var mode=profile||'quality';
    if(['quality','compatible','lossless'].indexOf(mode)<0)
        throw new Error('Video profile must be quality, compatible or lossless');
    if(mode==='lossless'?!/\.mkv$/i.test(filename):!/\.mp4$/i.test(filename))
        throw new Error('Use .mkv for lossless RGB or .mp4 for H.264');
    var codec=mode==='lossless'?
        ['-c:v','ffv1','-level','3','-pix_fmt','bgr0']:
        mode==='compatible'?
            ['-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-preset','slow','-crf','14','-pix_fmt','yuv420p','-movflags','+faststart']:
            ['-c:v','libx264','-preset','slow','-crf','12','-pix_fmt','yuv444p','-movflags','+faststart'];
    return {executable:executable||'ffmpeg',args:[
        '-nostdin','-n','-framerate',String(model.fps),
        '-start_number',String(model.startFrame),'-i',
        path.join(directory.replace(/%/g,'%%'),'frame-%04d.png'),
        '-frames:v',String(model.frames.length),'-an',
    ].concat(codec,[filename])};
}

function stitch(manifestFile,output,executable,profile) {

    const config=command(manifestFile,output,executable,profile);
    const result=cp.spawnSync(config.executable,config.args,{stdio:'inherit',shell:false});
    if(result.error&&result.error.code==='ENOENT')
        throw new Error('FFmpeg is optional and was not found. Install it separately or supply its executable path.');
    if(result.error)throw result.error;
    if(result.status!==0)throw new Error('FFmpeg failed; source PNG frames have been retained.');
    return path.resolve(output);
}

module.exports={command:command,stitch:stitch};
