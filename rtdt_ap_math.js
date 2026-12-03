/* RtDt AP decimal mathematics. Ported from inventordave2/APLIB:
 * aplib.c column arithmetic, native.c Newton SQRT and fractional-root LOG.
 * Node 10, no dependencies, decimal-string operands and results.
 * ADD/SUB/MUL exact; DIV/SQRT/LOG use configurable rounding at the requested decimal places.
 */
var rtdt_ap_math = (function () {

    /* Twice the conservative 62-place Pi precision for a Planck-length
     * circumference error at observable-universe diameter. */
    var DEFAULT_PRECISION = 124;
    var DEFAULT_MAX_PRECISION = 10000;
    var defaultPlaces = DEFAULT_PRECISION;
    var maxPlaces = DEFAULT_MAX_PRECISION;
    var DEFAULT_ROUNDING = 'round';
    var roundingMode = DEFAULT_ROUNDING;

    function validate_precision(places, limit) {

        if (!Number.isSafeInteger(places) || places < 0 || places > limit)
            throw new RangeError('places must be an integer from 0 to '+limit);
        return places;
    }

    function precision(places) {

        return validate_precision(places === undefined ? defaultPlaces : places,maxPlaces);
    }

    function configure(options) {

        if (!options || typeof options !== 'object' || Array.isArray(options))
            throw new TypeError('AP precision configuration must be an object');
        var limit = options.maxPlaces === undefined ? maxPlaces : options.maxPlaces;
        validate_precision(limit,Number.MAX_SAFE_INTEGER-30);
        var places = options.places === undefined ? defaultPlaces : options.places;
        validate_precision(places,limit);
        var rounding = options.rounding === undefined ? roundingMode : options.rounding;
        if (rounding !== 'truncate' && rounding !== 'round' &&
            rounding !== 'round-up' && rounding !== 'round-down')
            throw new RangeError('Unknown AP rounding mode: '+rounding);
        roundingMode = rounding;
        maxPlaces = limit;
        defaultPlaces = places;
        return get_config();
    }

    function get_config() {

        return {places:defaultPlaces,maxPlaces:maxPlaces,rounding:roundingMode};
    }

    function trim(s) {

        return s.replace(/^0+(?=\d)/, '') || '0';
    }

    function make(sign, digits, scale) {

        digits = trim(digits);
        if (digits === '0') return {sign:0,digits:'0',scale:0};
        while (scale > 0 && digits.charAt(digits.length-1) === '0') {

            digits = digits.slice(0,-1);
            scale--;
        }
        return {sign:sign < 0 ? -1 : 1,digits:digits,scale:scale};
    }

    function parse(s) {

        if (typeof s !== 'string') throw new TypeError('AP operands must be decimal strings');
        var m = /^\s*([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?\s*$/.exec(s);
        if (!m) throw new SyntaxError('Invalid decimal: '+s);
        var whole=m[2]||'0', frac=m[3]||m[4]||'', exp=m[5]===undefined?0:Number(m[5]);
        if (!isFinite(exp)||Math.abs(exp)>10000||whole.length+frac.length>10000)
            throw new RangeError('Decimal input exceeds limits');
        return make(m[1]==='-'?-1:1,whole+frac,frac.length-exp);
    }

    function format(n) {

        if (!n.sign) return '0';
        var s=n.digits;
        if (n.scale<0) s+=new Array(-n.scale+1).join('0');
        else if (n.scale>=s.length&&n.scale>0) s='0.'+new Array(n.scale-s.length+1).join('0')+s;
        else if (n.scale>0) s=s.slice(0,-n.scale)+'.'+s.slice(-n.scale);
        return (n.sign<0?'-':'')+s;
    }

    function cmpd(a,b) {

        a=trim(a);b=trim(b);
        if (a.length!==b.length) return a.length>b.length?1:-1;
        return a===b?0:(a>b?1:-1);
    }

    function addd(a,b) {

        var i=a.length-1,j=b.length-1,carry=0,result='';
        while(i>=0||j>=0||carry) {

            var v=carry+(i>=0?a.charCodeAt(i--)-48:0)+(j>=0?b.charCodeAt(j--)-48:0);
            result=String(v%10)+result;
            carry=Math.floor(v/10);
        }
        return trim(result);
    }

    function subd(a,b) {

        var i=a.length-1,j=b.length-1,borrow=0,result='';
        while(i>=0) {

            var v=a.charCodeAt(i--)-48-borrow-(j>=0?b.charCodeAt(j--)-48:0);
            borrow=v<0?1:0;
            result=String(v<0?v+10:v)+result;
        }
        return trim(result);
    }

    function muld(a,b) {

        if (a==='0'||b==='0') return '0';
        var cells=[],i,j,k,v,carry;
        for(i=0;i<a.length+b.length;i++) cells.push(0);
        for(i=a.length-1;i>=0;i--) {

            carry=0;
            for(j=b.length-1;j>=0;j--) {

                k=i+j+1;
                v=(a.charCodeAt(i)-48)*(b.charCodeAt(j)-48)+cells[k]+carry;
                cells[k]=v%10;
                carry=Math.floor(v/10);
            }
            cells[i]+=carry;
        }
        return trim(cells.join(''));
    }

    function align(a,b) {

        var scale=Math.max(a.scale,b.scale);
        return {a:a.digits+new Array(scale-a.scale+1).join('0'),
            b:b.digits+new Array(scale-b.scale+1).join('0'),scale:scale};
    }

    function cmp(a,b) {

        if (a.sign!==b.sign) return a.sign>b.sign?1:-1;
        if (!a.sign) return 0;
        var v=align(a,b);
        return a.sign*cmpd(v.a,v.b);
    }

    function add(a,b) {

        if (!a.sign) return b;
        if (!b.sign) return a;
        var v=align(a,b);
        if (a.sign===b.sign) return make(a.sign,addd(v.a,v.b),v.scale);
        var c=cmpd(v.a,v.b);
        if (!c) return make(0,'0',0);
        return make(c>0?a.sign:b.sign,c>0?subd(v.a,v.b):subd(v.b,v.a),v.scale);
    }

    function neg(a) {

        return {sign:-a.sign,digits:a.digits,scale:a.scale};
    }

    function mul(a,b) {

        return make(a.sign*b.sign,muld(a.digits,b.digits),a.scale+b.scale);
    }

    function divd(a,b) {

        if (b==='0') throw new RangeError('Division by zero');
        var quotient='',remainder='0';
        for(var i=0;i<a.length;i++) {

            remainder=trim(remainder==='0'?a.charAt(i):remainder+a.charAt(i));
            var digit=0;
            while(cmpd(remainder,b)>=0) {

                remainder=subd(remainder,b);
                digit++;
            }
            quotient+=String(digit);
        }
        return {quotient:trim(quotient),remainder:remainder};
    }

    /* Round to nearest with ties away from zero, or direct the
     * result toward positive/negative infinity. Exact values never move.
     * midpointComparison compares the discarded magnitude to half a unit.
     */
    function increment_magnitude(inexact,midpointComparison,sign,rounding) {

        if (!inexact || rounding === 'truncate') return false;
        if (rounding === 'round-up') return sign > 0;
        if (rounding === 'round-down') return sign < 0;
        return midpointComparison >= 0;
    }

    function div(a,b,places,rounding) {

        if (!b.sign) throw new RangeError('Division by zero');
        if (!a.sign) return make(0,'0',0);
        var shift=places+b.scale-a.scale,top=a.digits,bottom=b.digits;
        if (shift>=0) top+=new Array(shift+1).join('0');
        else bottom+=new Array(-shift+1).join('0');
        var result=divd(top,bottom);
        var sign=a.sign*b.sign;
        if (rounding !== 'truncate' &&
            increment_magnitude(result.remainder!=='0',
                cmpd(muld(result.remainder,'2'),bottom),sign,rounding))
            result.quotient=addd(result.quotient,'1');
        return make(sign,result.quotient,places);
    }

    function round(a,p,rounding) {

        return div(a,parse('1'),p,rounding);
    }

    function sqrt(a,places,rounding) {

        if (a.sign<0) throw new RangeError('Negative square root');
        if (!a.sign) return a;

        /* Scale to integer units of the requested decimal precision.
         * floor(sqrt(floor(x))) equals floor(sqrt(x)) for x >= 0.
         * Integer Newton iteration starts above the root and decreases
         * monotonically, so neither zero division nor oscillation occurs.
         */
        var shift=2*places-a.scale;
        var scaled=shift>=0 ? a.digits+new Array(shift+1).join('0') :
            trim(a.digits.slice(0,Math.max(0,a.digits.length+shift)));
        var root='0';
        if (scaled!=='0') {

            var guess='1'+new Array(Math.ceil(scaled.length/2)+1).join('0');
            while (true) {

                var quotient=divd(scaled,guess).quotient;
                var next=divd(addd(guess,quotient),'2').quotient;
                if (cmpd(next,guess)>=0) {

                    root=guess;
                    break;
                }
                guess=next;
            }
        }

        /* Compare the exact operand with the squared rounding midpoint:
         * 4*a versus (2*root+1)^2 * 10^(-2*places).
         * This avoids double rounding even arbitrarily close to a tie.
         */
        if (rounding === 'truncate' || rounding === 'round-down')
            return make(1,root,places);
        if (rounding === 'round-up') {

            var squared=make(1,muld(root,root),2*places);
            if (cmp(a,squared)>0) root=addd(root,'1');
            return make(1,root,places);
        }
        var midpoint=addd(muld(root,'2'),'1');
        var threshold=make(1,muld(midpoint,midpoint),2*places);
        if (increment_magnitude(true,cmp(mul(a,make(1,'4',0)),threshold),1,rounding))
            root=addd(root,'1');
        return make(1,root,places);
    }

    /* Positive outward rounding for certified logarithm intervals. */
    function upper_bound(value,places) {

        var lower=round(value,places,'truncate');
        return cmp(lower,value)===0 ? lower : add(lower,make(1,'1',places));
    }

    function logarithm(x,base,places,rounding) {

        if (x.sign<=0) throw new RangeError('LOG requires positive operand');
        var one=parse('1'),b=parse(String(base)),half=parse('0.5');
        var inverseBase=base===2 ? half : parse('0.1');
        var whole=0,target=x;
        /* Normalisation is exact for both supported bases. */
        while(cmp(target,b)>=0) {

            target=mul(target,inverseBase);
            if (++whole>20000) throw new RangeError('LOG exponent too large');
        }
        while(cmp(target,one)<0) {

            target=mul(target,b);
            if (--whole< -20000) throw new RangeError('LOG exponent too small');
        }
        var integerPart=parse(String(whole));
        if (cmp(target,one)===0) return integerPart;

        /* Extract binary fractional logarithm digits by repeated squaring.
         * Every operation encloses the true value with outward rounding.
         * A rational decimal has a rational log in base 2 or 10 only
         * at integer powers, already handled above. Thus no remaining
         * input can lie exactly on a decimal rounding boundary.
         */
        var work=places+18;
        while (true) {

            var lower=round(target,work,'truncate');
            var upper=upper_bound(target,work);
            var fraction=make(0,'0',0),weight=one;
            while (true) {

                var left=add(integerPart,fraction);
                var right=add(left,weight);
                var roundedLeft=round(left,places,rounding);
                var roundedRight=round(right,places,rounding);
                if (cmp(roundedLeft,roundedRight)===0) return roundedLeft;

                var lowerSquare=mul(lower,lower);
                var upperSquare=mul(upper,upper);
                weight=mul(weight,half);
                if (cmp(lowerSquare,b)>=0) {

                    fraction=add(fraction,weight);
                    lowerSquare=mul(lowerSquare,inverseBase);
                    upperSquare=mul(upperSquare,inverseBase);
                } else if (cmp(upperSquare,b)>=0) {

                    /* Insufficient precision to certify the next bit. */
                    break;
                }
                lower=round(lowerSquare,work,'truncate');
                upper=upper_bound(upperSquare,work);
            }
            if (work>Math.floor((Number.MAX_SAFE_INTEGER-30)/2))
                throw new RangeError('LOG working precision exceeds limits');
            work*=2;
        }
    }

    /* Exact signed integers for runtimes without BigInt. Keep intermediate
     * integers outside the public decimal parser's input-size limit.
     */
    function integer_backend() {

        function from(value) {

            var text=String(value),negative=text.charAt(0)==='-';
            var digits=trim(negative?text.slice(1):text);
            if (!/^\d+$/.test(digits)) throw new Error('Invalid integer');
            return negative && digits!=='0'?'-'+digits:digits;
        }
        function parts(value) {

            return value.charAt(0)==='-'?make(-1,value.slice(1),0):make(1,value,0);
        }
        function negative(value) {

            return value==='0'?'0':value.charAt(0)==='-'?value.slice(1):'-'+value;
        }
        function plus(a,b) {

            return format(add(parts(a),parts(b)));
        }
        function times(a,b) {

            return format(mul(parts(a),parts(b)));
        }
        function divide(a,b) {

            var x=parts(a),y=parts(b);
            var result=divd(x.digits,y.digits);
            return {q:format(make(x.sign*y.sign,result.quotient,0)),
                r:format(make(x.sign,result.remainder,0))};
        }
        function power_two(n) {

            var result='1',factor='2';
            while(n>0) {

                if(n%2) result=times(result,factor);
                n=Math.floor(n/2);
                if(n) factor=times(factor,factor);
            }
            return result;
        }
        function binary(value) {

            if(value==='0') return '0';
            var chunks=[];
            /* Small exact integer division; the remainder times 10 fits
             * comfortably in binary64's exact integer range.
             */
            while(value!=='0') {

                var remainder=0,quotient='';
                for(var i=0;i<value.length;i++) {

                    var digit=remainder*10+value.charCodeAt(i)-48;
                    quotient+=String(Math.floor(digit/16777216));
                    remainder=digit%16777216;
                }
                value=trim(quotient);
                var chunk=remainder.toString(2);
                chunks.push(value==='0'?chunk:('000000000000000000000000'+chunk).slice(-24));
            }
            return chunks.reverse().join('');
        }
        return {from:from,add:plus,sub:function(a,b){return plus(a,negative(b));},
            neg:negative,mul:times,divmod:divide,
            cmp:function(a,b){return cmp(parts(a),parts(b));},
            pow10:function(n){return '1'+new Array(n+1).join('0');},
            pow2:power_two,binary:binary};
    }

    return {
        DEFAULT_PRECISION:DEFAULT_PRECISION,
        integer_backend:integer_backend,
        DEFAULT_ROUNDING:DEFAULT_ROUNDING,
        configure:configure,
        get_config:get_config,
        ADD:function(a,b){return format(add(parse(a),parse(b)));},
        SUB:function(a,b){return format(add(parse(a),neg(parse(b))));},
        MUL:function(a,b){return format(mul(parse(a),parse(b)));},
        DIV:function(a,b,p){return format(div(parse(a),parse(b),precision(p),roundingMode));},
        SQRT:function(a,p){return format(sqrt(parse(a),precision(p),roundingMode));},
        LOG10:function(a,p){return format(logarithm(parse(a),10,precision(p),roundingMode));},
        LOG2:function(a,p){return format(logarithm(parse(a),2,precision(p),roundingMode));}
    };
}());

if (typeof module !== 'undefined' && module.exports)
    module.exports = rtdt_ap_math;
