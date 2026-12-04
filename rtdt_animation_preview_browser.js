/* Retained, session-local animation preview using the canonical PNG frame sink. */
var rtdt_animation_preview_browser=(function() {

    var LIMIT=128*1024*1024;

    function create(options) {

        var files=[],urls=[],size=0,manifest=null,timer=null;
        var position=0,started=0,startIndex=0,disposed=false;
        var image=options.image,slider=options.slider;
        var fps=options.fps;
        var raw=(options.width*4+1)*options.height;
        var estimated=(raw+5*Math.ceil(raw/65535)+63)*options.count;
        if(estimated>LIMIT)
            throw new Error('Preview exceeds 128 MiB. Choose smaller resolution or fewer frames, or export to a folder.');
        function pause() {

            if(timer!==null)clearTimeout(timer);
            timer=null;
        }

        function show(index) {

            if(!urls.length||disposed)return;
            position=Math.max(0,Math.min(urls.length-1,Math.floor(index)));
            image.src=urls[position];
            slider.max=String(urls.length-1);
            slider.value=String(position);
            if(options.on_frame)options.on_frame(position,urls.length);
        }

        function tick() {

            if(disposed)return;
            var index=startIndex+Math.floor((performance.now()-started)*fps/1000);
            show(index);
            if(index>=urls.length-1) {

                timer=null;
                return;
            }
            timer=setTimeout(tick,Math.max(1,started+(index-startIndex+1)*1000/fps-performance.now()));
        }

        function replay() {

            if(!urls.length||disposed)return;
            pause();
            startIndex=0;
            started=performance.now();
            tick();
        }

        function dispose() {

            pause();
            disposed=true;
            image.removeAttribute('src');
            urls.forEach(function(url) {

                URL.revokeObjectURL(url);
            });
            urls=[];
            files=[];
            manifest=null;
        }

        return {
            add:function(name,bytes) {

                if(disposed)throw new Error('Preview closed');
                if(size+bytes.length>LIMIT)throw new Error('Preview memory limit exceeded');
                size+=bytes.length;
                files.push({name:name,bytes:bytes});
                if(name==='manifest.json') {

                    manifest=bytes;
                    return;
                }
                urls.push(URL.createObjectURL(new Blob([bytes],{type:'image/png'})));
                show(urls.length-1);
            },
            finish:function() {

                return null;
            },
            replay:replay,pause:pause,dispose:dispose,
            seek:function(index) {

                pause();
                show(index);
            },
            count:function() { return urls.length; },
            download:function() {

                if(!urls.length)throw new Error('No rendered frames to download');
                var entries=files;
                if(!manifest) {

                    var partial={version:1,format:'png',startFrame:0,endFrame:urls.length-1,
                        fps:fps,width:options.width,height:options.height,partial:true,
                        frames:files.map(function(file,index) {

                            return {index:index,timeSeconds:index/fps,filename:file.name,
                                bytes:file.bytes.length,crc32:rtdt_png.crc32(file.bytes)};
                        })};
                    entries=files.concat([{name:'manifest.json',
                        bytes:new TextEncoder().encode(JSON.stringify(partial,null,2)+'\n')}]);
                }
                var zip=rtdt_animation_export.zip_archive(entries);
                rtdt_image_io_browser.download_blob(new Blob([zip],{type:'application/zip'}),
                    'rtdt-animation-preview.zip');
            }
        };
    }

    return {create:create};
}());
