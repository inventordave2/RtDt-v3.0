/* Shared AP still-render backend. Persistent fixed-point integer scalars;
 * native BigInt acceleration or exact portable decimal integer arithmetic.
 * Native binary64 rendering remains untouched.
 */
var rtdt_ap_render = (function () {

    function native_integers() {

        return {from:BigInt,add:function(a,b){return a+b;},
            sub:function(a,b){return a-b;},neg:function(a){return -a;},
            mul:function(a,b){return a*b;},divmod:function(a,b){return {q:a/b,r:a%b};},
            cmp:function(a,b){return a<b?-1:a>b?1:0;},
            pow10:function(n){return BigInt(10)**BigInt(n);},
            pow2:function(n){return BigInt(1)<<BigInt(n);},
            binary:function(a){return a.toString(2);}};
    }

    function backend(places,portable) {

        if (!Number.isSafeInteger(places) || places<1 || places>10000)
            throw new RangeError('AP render places must be 1..10000');
        var integer;
        if (!portable && typeof BigInt==='function') integer=native_integers();
        else {

            var ap=typeof rtdt_ap_math!=='undefined'?rtdt_ap_math:require('./rtdt_ap_math');
            integer=ap.integer_backend();
        }
        var from=integer.from,add=integer.add,sub=integer.sub,neg=integer.neg;
        var product=integer.mul,cmp=integer.cmp,divmod=integer.divmod;
        var zero=from(0),one=from(1),two=from(2),four=from(4);
        var unit=integer.pow10(places);
        function quotient(a,b) {

            if (b===zero) throw new RangeError('AP division by zero');
            var negative=(cmp(a,zero)<0)!==(cmp(b,zero)<0);
            if (cmp(a,zero)<0) a=neg(a);
            if (cmp(b,zero)<0) b=neg(b);
            var result=divmod(a,b),q=result.q;
            if (cmp(product(two,result.r),b)>=0) q=add(q,one);
            return negative?neg(q):q;
        }
        function scalar(value) {

            if (typeof value!=='string' && (typeof value!=='number' || !Number.isFinite(value)))
                throw new Error('Expected finite AP decimal scalar');
            var m=/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(String(value));
            if (!m) throw new Error('Invalid AP decimal scalar: '+value);
            var fraction=m[3]||m[4]||'',exponent=Number(m[5]||0);
            if (!Number.isSafeInteger(exponent)||Math.abs(exponent)>10000||m[0].length>20000)
                throw new RangeError('AP scalar exceeds resource limits');
            var digits=from((m[2]||'0')+fraction),shift=places+exponent-fraction.length;
            if (digits===zero) return zero;
            var result=shift>=0?product(digits,integer.pow10(shift)):quotient(digits,integer.pow10(-shift));
            if (result===zero) throw new RangeError('AP scalar underflows configured render precision');
            return m[1]==='-'?neg(result):result;
        }
        function mul(a,b) {

            return quotient(product(a,b),unit);
        }
        function div(a,b) {

            return quotient(product(a,unit),b);
        }
        function sqrt(a) {

            if (cmp(a,zero)<0) throw new RangeError('Negative AP square root');
            if (a===zero) return zero;
            var n=product(a,unit);
            var x=integer.pow2(Math.ceil(integer.binary(n).length/2));
            while (true) {

                var next=divmod(add(x,divmod(n,x).q),two).q;
                if (cmp(next,x)>=0) break;
                x=next;
            }
            var midpoint=add(product(two,x),one);
            return cmp(product(four,n),product(midpoint,midpoint))>=0?add(x,one):x;
        }
        function pow(a,n) {

            var result=unit;
            while(n>0) {

                if(n%2) result=mul(result,a);
                n=Math.floor(n/2);
                if(n) a=mul(a,a);
            }
            return result;
        }
        return {zero:zero,unit:unit,scalar:scalar,mul:mul,div:div,sqrt:sqrt,pow:pow,
            quotient:quotient,one:one,two:two,add:add,sub:sub,neg:neg,
            cmp:cmp,product:product,from:from,pow2:integer.pow2,binary:integer.binary};
    }

    function render(model,options) {

        if (!model || model.version!==1 || model.precision!=='decimal')
            throw new Error('Expected AP scene version 1 with precision decimal');
        function keys(object,allowed) {

            if (!object || typeof object!=='object' || Array.isArray(object))
                throw new Error('Invalid AP scene object');
            Object.keys(object).forEach(function(key) {

                if (allowed.indexOf(key)<0) throw new Error('Unsupported AP field: '+key);
            });
        }
        keys(model,['version','precision','places','render','camera','light','background','objects','name']);
        var settings=model.render||{};
        keys(settings,['width','height','channelBits']);
        var width=settings.width===undefined?16:settings.width;
        var height=settings.height===undefined?16:settings.height;
        if (!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>4000000)
            throw new RangeError('Invalid AP render dimensions');
        var bits=settings.channelBits||{r:24,g:24,b:24};
        keys(bits,['r','g','b']);
        var depths=['r','g','b'].map(function(channel) {

            var n=bits[channel];
            if (!Number.isSafeInteger(n)||n<1||n>10000) throw new RangeError('Channel bits must be 1..10000');
            return n;
        });
        var totalBits=depths[0]+depths[1]+depths[2];
        if (width*height*totalBits>536870912) throw new RangeError('AP output exceeds 64 MiB payload limit');
        /* Require enough decimal resolution to distinguish adjacent output
         * codes. This is a representation floor, not a shading error bound.
         * 30103/100000 is a conservative upper bound for log10(2).
         */
        var places=model.places===undefined?124:model.places;
        var minimumPlaces=Math.ceil(Math.max.apply(null,depths)*30103/100000);
        if (places<minimumPlaces)
            throw new RangeError('AP render precision must be at least '+minimumPlaces+
                ' decimal places for the requested channel depths');
        var ap=backend(places,options&&options.portable===true);
        var z=ap.zero,u=ap.unit,mul=ap.mul,div=ap.div,sqrt=ap.sqrt,scalar=ap.scalar;
        var two=scalar('2'),eps=ap.one;
        var plus=ap.add,minus=ap.sub,neg=ap.neg,cmp=ap.cmp,product=ap.product;
        function triple(v,fallback) {

            if(v===undefined) v=fallback;
            if(!Array.isArray(v)||v.length!==3) throw new Error('Expected AP RGB or 3-vector');
            return v.map(scalar);
        }
        function add(a,b) { return [plus(a[0],b[0]),plus(a[1],b[1]),plus(a[2],b[2])]; }
        function sub(a,b) { return [minus(a[0],b[0]),minus(a[1],b[1]),minus(a[2],b[2])]; }
        function scale(a,b) { return a.map(function(v) { return mul(v,b); }); }
        function dot(a,b) { return plus(plus(mul(a[0],b[0]),mul(a[1],b[1])),mul(a[2],b[2])); }
        function cross(a,b) {

            return [minus(mul(a[1],b[2]),mul(a[2],b[1])),minus(mul(a[2],b[0]),mul(a[0],b[2])),
                minus(mul(a[0],b[1]),mul(a[1],b[0]))];
        }
        function norm(a) {

            var length=sqrt(dot(a,a));
            if(length===z) throw new RangeError('Degenerate AP vector at configured precision');
            return a.map(function(v) { return div(v,length); });
        }
        function positive(a) { return cmp(a,z)>0?a:z; }
        function rgb(a,b) { return a.map(function(v,i) { return mul(v,b[i]); }); }
        var camera=model.camera||{},light=model.light||{};
        keys(camera,['from','to','up','halfView']);
        keys(light,['position','intensity']);
        var origin=triple(camera.from,[0,0,-5]);
        var forward=norm(sub(triple(camera.to,[0,0,0]),origin));
        var right=norm(cross(forward,norm(triple(camera.up,[0,1,0]))));
        var up=norm(cross(right,forward));
        var view=scalar(camera.halfView===undefined?'1':camera.halfView);
        if(cmp(view,z)<=0) throw new RangeError('Camera halfView must be positive');
        var aspect=div(scalar(width),scalar(height));
        var hw=cmp(aspect,u)>=0?view:mul(view,aspect),hh=cmp(aspect,u)>=0?div(view,aspect):view;
        var lightPos=triple(light.position,[-10,10,-10]),intensity=triple(light.intensity,[1,1,1]);
        var background=triple(model.background,[0,0,0]);
        if(!Array.isArray(model.objects)||model.objects.length>500) throw new Error('Expected up to 500 AP objects');
        var objects=model.objects.map(function(o) {

            keys(o,['type','name','position','scale','color','material']);
            if(o.type!=='sphere'&&o.type!=='plane') throw new Error('Unsupported AP primitive: '+o.type);
            var size=triple(o.scale,[1,1,1]);
            if(size.some(function(v) { return v===z; })) throw new Error('AP scale must be nonzero');
            var material=o.material||{};
            keys(material,['ambient','diffuse','specular','shininess']);
            var shine=material.shininess===undefined?32:material.shininess;
            if(!Number.isSafeInteger(shine)||shine<0||shine>1024) throw new Error('AP shininess must be integer 0..1024');
            return {type:o.type,position:triple(o.position,[0,0,0]),size:size,
                color:triple(o.color,['0.5','0.5','0.5']),
                ambient:scalar(material.ambient===undefined?'0.1':material.ambient),
                diffuse:scalar(material.diffuse===undefined?'0.9':material.diffuse),
                specular:scalar(material.specular===undefined?'0':material.specular),shine:shine};
        });
        function hit(start,direction,max) {

            var nearest=max,found=null;
            objects.forEach(function(o) {

                var p=sub(start,o.position).map(function(v,i) { return div(v,o.size[i]); });
                var d=direction.map(function(v,i) { return div(v,o.size[i]); });
                var roots=[];
                if(o.type==='plane') {

                    if(d[1]!==z) roots.push(div(neg(p[1]),d[1]));
                } else {

                    var a=dot(d,d),b=dot(p,d),c=minus(dot(p,p),u);
                    var disc=minus(mul(b,b),mul(a,c));
                    if(a!==z&&cmp(disc,z)>=0) {

                        var r=sqrt(disc);
                        roots.push(div(minus(neg(b),r),a),div(plus(neg(b),r),a));
                    }
                }
                roots.forEach(function(t) {

                    if(cmp(t,eps)>0&&(nearest===null||cmp(t,nearest)<0)) {

                        nearest=t;
                        found={object:o,t:t};
                    }
                });
            });
            return found;
        }
        function trace(direction) {

            var h=hit(origin,direction,null);
            if(!h) return background;
            var o=h.object,p=add(origin,scale(direction,h.t)),normal;
            if(o.type==='plane') normal=norm([z,div(u,o.size[1]),z]);
            else normal=norm(sub(p,o.position).map(function(v,i) { return div(div(v,o.size[i]),o.size[i]); }));
            if(cmp(dot(normal,direction),z)>0) normal=scale(normal,neg(u));
            var surface=rgb(o.color,intensity),ambient=scale(surface,o.ambient);
            var delta=sub(lightPos,p),distance=sqrt(dot(delta,delta));
            if(distance===z) return ambient;
            var lightDir=norm(delta);
            var offset=scale(normal,product(eps,ap.from(32)));
            if(hit(add(p,offset),lightDir,distance)) return ambient;
            var cosine=positive(dot(normal,lightDir));
            if(cosine===z) return ambient;
            var result=add(ambient,scale(surface,mul(o.diffuse,cosine)));
            if(o.specular!==z) {

                var reflected=sub(scale(normal,mul(two,cosine)),lightDir);
                var spec=ap.pow(positive(dot(reflected,scale(direction,neg(u)))),o.shine);
                result=add(result,scale(intensity,mul(o.specular,spec)));
            }
            return result;
        }
        var header='RTDT-RGBAP 1\n'+JSON.stringify({width:width,height:height,channelBits:bits,
            order:'RGB',packing:'msb-first',encoding:'linear-unsigned-normalized',places:model.places===undefined?124:model.places})+'\n';
        var bytes=new Uint8Array(header.length+Math.ceil(width*height*totalBits/8));
        for(var i=0;i<header.length;i++) bytes[i]=header.charCodeAt(i);
        var levels=depths.map(function(n) { return minus(ap.pow2(n),ap.one); });
        var at=header.length*8;
        function write_pixel(pixel) {

            pixel.forEach(function(value,i) {

                value=cmp(value,z)<0?z:cmp(value,u)>0?u:value;
                var encoded=ap.binary(ap.quotient(product(value,levels[i]),u));
                var padding=depths[i]-encoded.length;
                for(var b=0;b<depths[i];b++) {

                    if(b>=padding&&encoded.charAt(b-padding)==='1') bytes[Math.floor(at/8)]|=1<<(7-at%8);
                    at++;
                }
            });
        }
        var w=scalar(width),h=scalar(height);
        for(var y=0;y<height;y++) {

            var dy=mul(hh,minus(u,div(mul(two,scalar(y+0.5)),h)));
            for(var x=0;x<width;x++) {

                var dx=mul(hw,minus(div(mul(two,scalar(x+0.5)),w),u));
                write_pixel(trace(norm(add(forward,add(scale(right,dx),scale(up,dy))))));
            }
        }
        return {bytes:bytes,width:width,height:height,channelBits:bits};
    }

    return {render:render};
}());
if(typeof module!=='undefined'&&module.exports) module.exports=rtdt_ap_render;
