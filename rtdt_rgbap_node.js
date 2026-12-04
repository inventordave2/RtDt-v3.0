'use strict';
/* Desktop adapter: use the OS's registered image viewer, no GUI dependency.
 * Keep the shared RGBAP arithmetic independent of platform-specific I/O.
 */
var fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process');
var codec=require('./rtdt_rgbap');
function parse_options(args) {

    var options={};
    for(var i=0;i<args.length;i+=2) {

        var key=args[i],value=args[i+1];
        if(value===undefined) throw new Error('Missing value for '+key);
        if(key==='--depth') {

            if(!/^\d+(?:,\d+,\d+)?$/.test(value)) throw new Error('Use --depth BITS or R,G,B');
            var depths=value.split(',').map(Number);
            if(depths.length===1) depths=[depths[0],depths[0],depths[0]];
            if(depths.some(function(n){return !Number.isSafeInteger(n)||n<1||n>10000;}))
                throw new Error('Channel depths must be 1..10000');
            options.channelBits={r:depths[0],g:depths[1],b:depths[2]};
        } else if(key==='--size') {

            if(!/^\d+x\d+$/i.test(value)) throw new Error('Use --size WIDTHxHEIGHT');
            var size=value.toLowerCase().split('x').map(Number);
            options.width=size[0];
            options.height=size[1];
            if(!size.every(function(n){return Number.isSafeInteger(n)&&n>0;})||
                options.width*options.height>4000000) throw new Error('Invalid output dimensions');
        } else throw new Error('Unknown RGBAP option: '+key);
    }
    return options;
}
function convert(image,output) {

    var extension=path.extname(output).toLowerCase();
    var bytes;
    if(extension==='.rgbap'||extension==='.rgbp') bytes=image.bytes;
    else if(extension==='.png') bytes=require('./rtdt_png').encode_rgba(codec.preview(image),image.width,image.height);
    else if(extension==='.bmp') bytes=require('./rtdt_colour').rgb_bmp(codec.pixels8(image),image.width,image.height);
    else if(extension==='.jpg'||extension==='.jpeg') bytes=require('jpeg-js').encode({
        data:Buffer.from(codec.preview(image)),width:image.width,height:image.height},85).data;
    else throw new Error('RGBAP conversion supports RGBAP, PNG, JPEG and BMP');
    fs.writeFileSync(output,bytes);
    return output;
}
function open_viewer(filename) {

    var command,args;
    if(process.platform==='win32') {

        command='rundll32.exe';
        args=['url.dll,FileProtocolHandler',filename];
    } else if(process.platform==='darwin') {

        command='open';
        args=[filename];
    } else {

        command='xdg-open';
        args=[filename];
    }
    return new Promise(function(resolve,reject) {

        var child=cp.spawn(command,args,{stdio:'ignore',windowsHide:true});
        child.once('error',reject);
        child.once('exit',function(code) {

            if(code===0) resolve();
            else reject(new Error('Desktop viewer exited with status '+code));
        });
    });
}
async function run(command,args) {

    var input=args[0],view=command==='--rgbap-view';
    if(!input||(!view&&!args[1])) throw new Error('Usage: --rgbap-view FILE [--depth R,G,B] [--size WxH] or --rgbap-convert FILE OUT [options]');
    var options=parse_options(args.slice(view?1:2));
    var image=codec.decode(fs.readFileSync(input));
    if(Object.keys(options).length) image=codec.transform(image,options);
    if(!view) {

        var output=path.resolve(args[1]);
        if(output===path.resolve(input)||(fs.existsSync(output)&&fs.realpathSync(output)===fs.realpathSync(input)))
            throw new Error('Choose a different output file to preserve the original');
        convert(image,output);
        console.log('Wrote '+output+' ('+image.width+' x '+image.height+', RGB '+
            [image.channelBits.r,image.channelBits.g,image.channelBits.b].join('/')+' bits before export)');
        return;
    }
    var directory=fs.mkdtempSync(path.join(os.tmpdir(),'rtdt-rgbap-'));
    var filename=convert(image,path.join(directory,'preview.bmp'));
    console.log('Display preview: '+filename+' (8-bit display channels)');
    try {

        await open_viewer(filename);
    } catch(error) {

        throw new Error(error.message+'; open the saved preview manually: '+filename);
    }
}
module.exports={parse_options:parse_options,convert:convert,run:run};
