/* Shared lossless RGBAP codec; previews are explicitly 8-bit RGB.
 * Original packed bytes are retained, including arbitrary channel widths.
 */
var rtdt_rgbap=(function () {

    var MAX_PAYLOAD=67108864;
    function math_backend(portable) {

        var ap=typeof rtdt_ap_math!=='undefined'?rtdt_ap_math:require('./rtdt_ap_math');
        return portable?ap.integer_backend():ap.accelerated_integer_backend();
    }
    function layout(header) {

        if(!header||!Number.isSafeInteger(header.width)||!Number.isSafeInteger(header.height)||
            header.width<1||header.height<1||header.width*header.height>4000000||
            header.order!=='RGB'||header.packing!=='msb-first'||
            header.encoding!=='linear-unsigned-normalized'||
            !Number.isSafeInteger(header.places)||header.places<1||header.places>10000||
            !header.channelBits) throw new Error('Invalid RGBAP header');
        var depths=['r','g','b'].map(function(key) {

            var n=header.channelBits[key];
            if(!Number.isSafeInteger(n)||n<1||n>10000) throw new Error('Invalid RGBAP channel depth');
            return n;
        });
        var stride=depths[0]+depths[1]+depths[2],bits=header.width*header.height*stride;
        if(bits>MAX_PAYLOAD*8) throw new RangeError('RGBAP payload exceeds 64 MiB');
        return {depths:depths,stride:stride,bits:bits,length:Math.ceil(bits/8)};
    }
    function decode(input,options) {

        if(!input||!ArrayBuffer.isView(input)||input.BYTES_PER_ELEMENT!==1)
            throw new TypeError('Expected RGBAP byte array');
        var bytes=new Uint8Array(input.buffer,input.byteOffset,input.byteLength);
        var magic='RTDT-RGBAP 1\n',start=magic.length,end=start;
        for(var j=0;j<start;j++) if(bytes[j]!==magic.charCodeAt(j)) throw new Error('Invalid RGBAP signature');
        var json='';
        while(end<bytes.length&&bytes[end]!==10&&end-start<4096) {

            if(bytes[end]>127) throw new Error('Invalid RGBAP header text');
            json+=String.fromCharCode(bytes[end++]);
        }
        if(bytes[end]!==10) throw new Error('Missing RGBAP header terminator');
        var header=JSON.parse(json),info=layout(header),offset=end+1;
        if(bytes.length!==offset+info.length) throw new Error('RGBAP payload length mismatch');
        var remainder=info.bits%8;
        if(remainder&&bytes[bytes.length-1]&((1<<(8-remainder))-1))
            throw new Error('Nonzero RGBAP padding bits');
        return {header:header,width:header.width,height:header.height,channelBits:header.channelBits,
            bytes:bytes,offset:offset,info:info,portable:!!(options&&options.portable)};
    }
    function read_channel(image,at,depth,integer) {

        var value=integer.from(0),remaining=depth;
        while(remaining>0) {

            var count=Math.min(remaining,8-at%8);
            var chunk=(image.bytes[ Math.floor(at/8)]>>(8-at%8-count))&((1<<count)-1);
            value=integer.add(integer.mul(value,integer.from(1<<count)),integer.from(chunk));
            at+=count;
            remaining-=count;
        }
        return value;
    }
    function pixel(image,x,y) {

        if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=image.width||y>=image.height)
            throw new RangeError('RGBAP pixel outside image');
        var integer=math_backend(image.portable);
        var at=image.offset*8+(y*image.width+x)*image.info.stride,result={};
        ['r','g','b'].forEach(function(key,i) {

            var depth=image.info.depths[i];
            result[key]=String(read_channel(image,at,depth,integer));
            at+=depth;
        });
        return result;
    }
    function preview(image) {

        var integer=math_backend(image.portable),one=integer.from(1),two=integer.from(2);
        var max=image.info.depths.map(function(n){return integer.sub(integer.pow2(n),one);});
        var rgba=new Uint8Array(image.width*image.height*4),at=image.offset*8;
        for(var p=0;p<rgba.length;p+=4) {

            for(var c=0;c<3;c++) {

                var depth=image.info.depths[c],v=read_channel(image,at,depth,integer);
                var q=integer.divmod(integer.mul(v,integer.from(255)),max[c]);
                if(integer.cmp(integer.mul(q.r,two),max[c])>=0) q.q=integer.add(q.q,one);
                rgba[p+c]=Number(q.q);
                at+=depth;
            }
            rgba[p+3]=255;
        }
        return rgba;
    }
    function encode(header,pixels,options) {

        var info=layout(header),integer=math_backend(options&&options.portable);
        var prefix='RTDT-RGBAP 1\n'+JSON.stringify(header)+'\n';
        if(prefix.length>4110||/[^\x00-\x7f]/.test(prefix)) throw new Error('Invalid RGBAP header text');
        if(!pixels||pixels.length!==header.width*header.height) throw new Error('RGBAP pixel count mismatch');
        var bytes=new Uint8Array(prefix.length+info.length),at=prefix.length*8;
        for(var i=0;i<prefix.length;i++) bytes[i]=prefix.charCodeAt(i);
        for(var p=0;p<pixels.length;p++) {

            ['r','g','b'].forEach(function(key,c) {

                var value=String(pixels[p][key]);
                if(!/^\d+$/.test(value)) throw new Error('Expected unsigned RGBAP integer');
                var bits=integer.binary(integer.from(value)),depth=info.depths[c];
                if(bits.length>depth) throw new RangeError('RGBAP channel overflow');
                var pad=depth-bits.length;
                for(var j=0;j<depth;j++,at++) {

                    if(j>=pad&&bits.charAt(j-pad)==='1') bytes[Math.floor(at/8)]|=1<<(7-at%8);
                }
            });
        }
        return bytes;
    }
    /* Nearest-neighbour spatial sampling and exact normalized channel
     * requantization. Never convert source channel integers to Number.
     * Pack directly into the destination rather than allocating pixel objects.
     */
    function transform(image,options) {

        options=options||{};
        var header={width:options.width===undefined?image.width:options.width,
            height:options.height===undefined?image.height:options.height,
            channelBits:options.channelBits||image.channelBits,order:'RGB',
            packing:'msb-first',encoding:'linear-unsigned-normalized',places:image.header.places};
        var info=layout(header),integer=math_backend(image.portable);
        var one=integer.from(1),two=integer.from(2);
        var srcMax=image.info.depths.map(function(n){return integer.sub(integer.pow2(n),one);});
        var dstMax=info.depths.map(function(n){return integer.sub(integer.pow2(n),one);});
        var prefix='RTDT-RGBAP 1\n'+JSON.stringify(header)+'\n';
        var bytes=new Uint8Array(prefix.length+info.length),at=prefix.length*8;
        for(var i=0;i<prefix.length;i++) bytes[i]=prefix.charCodeAt(i);
        for(var y=0;y<header.height;y++) {

            var sy=Math.floor((y+0.5)*image.height/header.height);
            for(var x=0;x<header.width;x++) {

                var sx=Math.floor((x+0.5)*image.width/header.width);
                var src=image.offset*8+(sy*image.width+sx)*image.info.stride;
                for(var c=0;c<3;c++) {

                    var v=read_channel(image,src,image.info.depths[c],integer);
                    src+=image.info.depths[c];
                    if(info.depths[c]!==image.info.depths[c]) {

                        var q=integer.divmod(integer.mul(v,dstMax[c]),srcMax[c]);
                        v=integer.cmp(integer.mul(q.r,two),srcMax[c])>=0?integer.add(q.q,one):q.q;
                    }
                    var bits=integer.binary(v),pad=info.depths[c]-bits.length;
                    for(var j=0;j<info.depths[c];j++,at++) {

                        if(j>=pad&&bits.charAt(j-pad)==='1') bytes[Math.floor(at/8)]|=1<<(7-at%8);
                    }
                }
            }
        }
        return decode(bytes,{portable:image.portable});
    }
    function pixels8(image) {

        var rgba=preview(image),pixels=[];
        for(var i=0;i<rgba.length;i+=4) pixels.push({r:rgba[i]/255,g:rgba[i+1]/255,b:rgba[i+2]/255});
        return pixels;
    }
    return {decode:decode,encode:encode,pixel:pixel,preview:preview,pixels8:pixels8,transform:transform};
}());
if(typeof module!=='undefined'&&module.exports) module.exports=rtdt_rgbap;
