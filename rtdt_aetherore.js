/* RtDt AetherOre: .phy evaluator and keyframe world animator.
 * Version 1 documents are JSON, not executable JavaScript.
 * Requires RtDt matrix modules for compose/apply; optional rtdt_ap_math for
 * quoted decimal expressions. Node.js 10 and browser compatible.
 */
var rtdt_aetherore = (function () {

    var safe_math = {
        sqrt:Math.sqrt, sin:Math.sin, cos:Math.cos, tan:Math.tan,
        abs:Math.abs, exp:Math.exp, min:Math.min, max:Math.max,
        log10:function (x) { return Math.log(x)/Math.LN10; },
        log2:function (x) { return Math.log(x)/Math.LN2; }
    };

    function validate_component(value) {

        if (typeof value === 'string') {

            compile_expression(value);
            return;
        }
        if (typeof value !== 'number' || !isFinite(value))
            throw new Error('Invalid .phy numeric or formula component');
    }

    function validate_parameters(parameters,decimal) {

        if (parameters === undefined) return;
        if (!parameters || Array.isArray(parameters) || typeof parameters !== 'object')
            throw new Error('.phy parameters must be a mapping');
        Object.keys(parameters).forEach(function (key) {

            if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(key) || key === 't' ||
                key === '__proto__' || key === 'constructor' || key === 'prototype')
                throw new Error('Invalid or reserved .phy parameter: '+key);
            if (decimal && typeof parameters[key] === 'string' &&
                /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(parameters[key])) return;
            if (typeof parameters[key] !== 'number' || !isFinite(parameters[key]))
                throw new Error('Parameter '+key+' must be a finite number');
        });
    }

    function validate_channel(channel,key,length) {

        
        if (!Array.isArray(channel) || !channel.length)
            throw new Error('Invalid '+key+' motion channel');
        // A direct vector defines a continuously evaluated mathematical motion.
        if (typeof channel[0] === 'number' || typeof channel[0] === 'string') {

            if (channel.length !== length)
                throw new Error('Invalid '+key+' formula vector length');
            channel.forEach(validate_component);
            return;
        }
        var previous = -Infinity;
        channel.forEach(function (frame) {

            if (!frame || typeof frame.time !== 'number' || !isFinite(frame.time) ||
                frame.time < 0 || frame.time <= previous || !Array.isArray(frame.value) ||
                frame.value.length !== length)
                throw new Error('Invalid '+key+' keyframe');
            frame.value.forEach(validate_component);
            previous = frame.time;
        });
    }

    function validate_camera(track) {

        if(!track||typeof track!=='object'||Array.isArray(track))
            throw new Error('Invalid .phy camera track');
        Object.keys(track).forEach(function(key) {

            if(['from','to','forward','cameraUp','referenceUp','roll'].indexOf(key)<0)
                throw new Error('Unsupported camera channel: '+key);
        });
        if(track.from===undefined||
            (track.to===undefined)===(track.forward===undefined))
            throw new Error('Camera track requires from and exactly one of to or forward');
        if(track.cameraUp!==undefined&&(track.referenceUp!==undefined||track.roll!==undefined))
            throw new Error('Choose cameraUp or referenceUp/roll, not both');
        ['from','to','forward','cameraUp','referenceUp'].forEach(function(key) {

            if(track[key]!==undefined)validate_channel(track[key],'camera.'+key,3);
        });
        if(track.roll!==undefined)validate_component(track.roll);
    }

    function parse_phy(source) {

        var model = typeof source === 'string' ?
            (typeof rtdt_scene_format !== 'undefined' ? rtdt_scene_format.parse(source) : JSON.parse(source)) : source;
        if (!model || typeof model !== 'object' || Array.isArray(model) || model.version !== 1)
            throw new Error('Expected .phy version 1 document');
        if (model.objects !== undefined && !Array.isArray(model.objects))
            throw new Error('.phy objects must be an array');
        if (model.timeline && model.timeline.fps !== undefined &&
            (typeof model.timeline.fps !== 'number' || !isFinite(model.timeline.fps) ||
             model.timeline.fps <= 0))
            throw new Error('Invalid .phy fps');
        if (model.precision !== undefined && model.precision !== 'decimal' &&
            model.precision !== 'native' && model.precision !== 'auto') throw new Error('Invalid .phy precision');
        if (model.places !== undefined && (!Number.isSafeInteger(model.places) || model.places<0))
            throw new Error('Invalid .phy decimal places');
        validate_parameters(model.parameters,model.precision!=='native');
        if (model.timeline && model.timeline.duration !== undefined &&
            (typeof model.timeline.duration !== 'number' ||
             !isFinite(model.timeline.duration) || model.timeline.duration <= 0))
            throw new Error('Invalid .phy duration');
        var names = {};
        (model.objects || []).forEach(function (track) {

            if (!track || typeof track.id !== 'string' || !track.id ||
                Object.prototype.hasOwnProperty.call(names, track.id))
                throw new Error('Missing or duplicate .phy object id');
            names[track.id] = true;
            var motion = track.motion || {};
            ['position','rotation','scale','shear'].forEach(function (key) {

                if (!motion[key]) return;
                validate_channel(motion[key],key,key==='shear'?6:3);
            });
        });
        if(model.camera!==undefined)validate_camera(model.camera);
        if(model.lights!==undefined)
            throw new Error('Light animation tracks are not supported yet');
        return model;
    }

    function compile_expression(source) {

        if (typeof source !== 'string')
            throw new TypeError('Expression must be a string');
        var tokens = [], i = 0, match;
        while (i < source.length) {

            var rest = source.slice(i);
            match = /^\s+/.exec(rest);
            if (match) { i += match[0].length; continue; }
            match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
            if (match) {

                tokens.push({kind:'number',value:match[0]});
                i += match[0].length;
                continue;
            }
            match = /^[A-Za-z_][A-Za-z_0-9]*/.exec(rest);
            if (match) {

                tokens.push({kind:'name',value:match[0]});
                i += match[0].length;
                continue;
            }
            if ('()+-*/^,'.indexOf(source.charAt(i)) >= 0) {

                tokens.push({kind:'symbol',value:source.charAt(i++)});
                continue;
            }
            throw new SyntaxError('Invalid expression character at '+i);
        }
        tokens.push({kind:'end',value:''});
        var cursor = 0, precedence = {'+':10,'-':10,'*':20,'/':20,'^':30};

        function require_token(value) {

            if (tokens[cursor].value !== value)
                throw new SyntaxError('Expected '+value);
            cursor++;
        }

        function atom() {

            var token = tokens[cursor++];
            if (token.value === '+' || token.value === '-')
                return {kind:'unary',sign:token.value,arg:expression(25)};
            if (token.value === '(') {

                var inner = expression(0);
                require_token(')');
                return inner;
            }
            if (token.kind === 'number')
                return {kind:'number',value:token.value};
            if (token.kind === 'name') {

                if (tokens[cursor].value === '(') {

                    cursor++;
                    var args = [];
                    if (tokens[cursor].value !== ')') {

                        args.push(expression(0));
                        while (tokens[cursor].value === ',') {

                            cursor++;
                            args.push(expression(0));
                        }
                    }
                    require_token(')');
                    return {kind:'call',name:token.value,args:args};
                }
                return {kind:'variable',name:token.value};
            }
            throw new SyntaxError('Unexpected expression token');
        }

        function expression(minimum) {

            var left = atom();
            while (Object.prototype.hasOwnProperty.call(precedence,tokens[cursor].value) &&
                precedence[tokens[cursor].value] >= minimum) {

                var op = tokens[cursor++].value;
                left = {kind:'binary',op:op,left:left,
                    right:expression(precedence[op] + (op === '^' ? 0 : 1))};
            }
            return left;
        }
        var tree = expression(0);
        if (tokens[cursor].kind !== 'end')
            throw new SyntaxError('Unexpected trailing expression token');
        return tree;
    }

    function needs_decimal(node,vars) {

        if (node.kind==='variable') return typeof vars[node.name]==='string';
        if (node.kind==='unary') return needs_decimal(node.arg,vars);
        if (node.kind==='binary') return needs_decimal(node.left,vars)||needs_decimal(node.right,vars);
        if (node.kind==='call') return node.args.some(function(arg) {

            return needs_decimal(arg,vars);
        });
        return false;
    }

    function evaluate_expression(source, variables, options) {

        var tree = typeof source === 'string' ? compile_expression(source) : source;
        var vars = variables || {}, settings = options || {};
        var decimal = settings.precision === 'decimal' ||
            (settings.precision !== 'native' && needs_decimal(tree,vars));
        var ap = decimal ? (settings.ap || (typeof rtdt_ap_math !== 'undefined' ? rtdt_ap_math : null)) : null;
        if (decimal && !ap && typeof module !== 'undefined' && module.exports && typeof require==='function')
            ap=require('./rtdt_ap_math');
        var places = settings.places;
        if (decimal && !ap)
            throw new Error('Decimal precision requires rtdt_ap_math');

        function visit(node) {

            if (node.kind === 'number')
                return decimal ? node.value : Number(node.value);
            if (node.kind === 'variable') {

                if (!Object.prototype.hasOwnProperty.call(vars,node.name))
                    throw new Error('Unknown .phy variable: '+node.name);
                var value = vars[node.name];
                if (typeof value !== 'number' && typeof value !== 'string')
                    throw new Error('Invalid variable type: '+node.name);
                if (decimal) {

                    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(value)))
                        throw new Error('Invalid decimal variable: '+node.name);
                    return String(value);
                }
                value = Number(value);
                if (!isFinite(value)) throw new Error('Non-finite variable');
                return value;
            }
            if (node.kind === 'unary') {

                var u = visit(node.arg);
                return node.sign === '+' ? u : (decimal ? ap.SUB('0',u) : -u);
            }
            if (node.kind === 'binary') {

                var a = visit(node.left), b = visit(node.right);
                if (decimal) {

                    if (node.op === '+') return ap.ADD(a,b);
                    if (node.op === '-') return ap.SUB(a,b);
                    if (node.op === '*') return ap.MUL(a,b);
                    if (node.op === '/') return ap.DIV(a,b,places);
                    throw new Error('Decimal exponentiation not implemented');
                }
                if (node.op === '+') return a+b;
                if (node.op === '-') return a-b;
                if (node.op === '*') return a*b;
                if (node.op === '/') return a/b;
                if (node.op === '^') return Math.pow(a,b);
            }
            if (node.kind === 'call') {

                var fn = node.name.toLowerCase(), args = node.args.map(visit);
                if (decimal) {

                    if (args.length === 1 && fn === 'sqrt') return ap.SQRT(args[0],places);
                    if (args.length === 1 && fn === 'log10') return ap.LOG10(args[0],places);
                    if (args.length === 1 && fn === 'log2') return ap.LOG2(args[0],places);
                    throw new Error('Unsupported AP function: '+fn);
                }
                if (!Object.prototype.hasOwnProperty.call(safe_math,fn))
                    throw new Error('Unknown function: '+fn);
                return safe_math[fn].apply(null,args);
            }
            throw new Error('Invalid expression syntax tree');
        }

        var result = visit(tree);
        if (!decimal && !isFinite(result))
            throw new RangeError('Non-finite expression result');
        return result;
    }

    function resolved_value(value,time,variables,options) {

        if (typeof value === 'number') return value;
        var scoped = {t:time};
        Object.keys(variables || {}).forEach(function (key) {

            if (key === 't') throw new Error('t is reserved for time');
            scoped[key] = variables[key];
        });
        return evaluate_expression(value,scoped,options);
    }

    function to_render_scalar(evaluated) {

        var out = Number(evaluated);
        if (!isFinite(out) || (out===0 && typeof evaluated==='string' &&
            !/^[+-]?(?:0+(?:\.0*)?|\.0+)(?:[eE][+-]?\d+)?$/.test(evaluated)))
            throw new RangeError('Transform cannot be represented as binary64');
        return out;
    }

    function resolved(value,time,variables,options) {

        return to_render_scalar(resolved_value(value,time,variables,options));
    }

    function channel_at(frames,time,variables,options) {

        if (typeof frames[0] === 'number' || typeof frames[0] === 'string')
            return frames.map(function (value) {

                return resolved(value,time,variables,options);
            });
        if (time <= frames[0].time)
            return frames[0].value.map(function (v) { return resolved(v,time,variables,options); });
        var last = frames[frames.length-1];
        if (time >= last.time)
            return last.value.map(function (v) { return resolved(v,time,variables,options); });
        for (var i = 1; i < frames.length; i++) {

            var end = frames[i];
            if (time <= end.time) {

                var begin = frames[i-1], amount = (time-begin.time)/(end.time-begin.time);
                return begin.value.map(function (v,j) {

                    var a=resolved_value(v,time,variables,options);
                    var b=resolved_value(end.value[j],time,variables,options);
                    if (typeof a==='string' || typeof b==='string') {

                        var ap=options.ap || (typeof rtdt_ap_math !== 'undefined' ? rtdt_ap_math : null);
                        if (!ap && typeof module !== 'undefined' && module.exports && typeof require==='function')
                            ap=require('./rtdt_ap_math');
                        if (!ap) throw new Error('Decimal precision requires rtdt_ap_math');
                        var fraction=ap.DIV(ap.SUB(String(time),String(begin.time)),
                            ap.SUB(String(end.time),String(begin.time)),options.places);
                        return to_render_scalar(ap.ADD(String(a),
                            ap.MUL(ap.SUB(String(b),String(a)),fraction)));
                    }
                    return to_render_scalar(a+(b-a)*amount);
                });
            }
        }
    }

    function evaluate(model,time,variables,options) {

        parse_phy(model);
        if (typeof time !== 'number' || !isFinite(time) || time < 0)
            throw new RangeError('Time must be a nonnegative finite number');
        var result = {};
        options = Object.assign({precision:model.precision,places:model.places},options || {});
        var scoped = {};
        Object.keys(model.parameters || {}).forEach(function (key) {

            scoped[key] = model.parameters[key];
        });
        Object.keys(variables || {}).forEach(function (key) {

            if (key === 't') throw new Error('t is reserved for time');
            scoped[key] = variables[key];
        });
        (model.objects || []).forEach(function (track) {

            var pose = {}, motion = track.motion || {};
            ['position','rotation','scale','shear'].forEach(function (channel) {

                if (motion[channel])
                    pose[channel] = channel_at(motion[channel],time,scoped,options);
            });
            result[track.id] = pose;
        });
        return result;
    }

    function compose(pose) {

        if (typeof identity_matrix !== 'function' ||
            typeof m_multiply !== 'function' || typeof translation !== 'function' ||
            typeof rotation_x !== 'function' || typeof rotation_y !== 'function' ||
            typeof rotation_z !== 'function' || typeof shearing !== 'function' ||
            typeof scaling !== 'function')
            throw new Error('RtDt matrix modules must be loaded first');
        var p = pose.position || [0,0,0], r = pose.rotation || [0,0,0],
            s = pose.scale || [1,1,1], h = pose.shear || [0,0,0,0,0,0];
        var transform = translation(p[0],p[1],p[2]);
        transform = m_multiply(transform,rotation_z(r[2]));
        transform = m_multiply(transform,rotation_y(r[1]));
        transform = m_multiply(transform,rotation_x(r[0]));
        transform = m_multiply(transform,shearing.apply(null,h));
        return m_multiply(transform,scaling(s[0],s[1],s[2]));
    }

    function evaluate_camera(model,time,variables,options) {

        if(model.camera===undefined)return null;
        var scoped=Object.assign({},model.parameters||{},variables||{});
        var opts=Object.assign({precision:model.precision,places:model.places},options||{});
        var track=model.camera;
        function channel(key,constructor) {

            return track[key]===undefined?undefined:
                constructor.apply(null,channel_at(track[key],time,scoped,opts));
        }

        var from=channel('from',point);
        var to=track.to!==undefined?channel('to',point):add(from,channel('forward',vector));
        return camera_view_transform(from,to,{
            cameraUp:channel('cameraUp',vector),referenceUp:channel('referenceUp',vector),
            roll:track.roll===undefined?undefined:resolved(track.roll,time,scoped,opts)
        });
    }

    function create_animator(source,bindings,options) {

        var model = parse_phy(source), objects = bindings || {}, originals = {};
        var sceneState=options&&options.sceneState;
        if(model.camera!==undefined&&(!sceneState||!sceneState.c))
            throw new Error('Camera animation requires a scene camera binding');
        var originalCamera=model.camera===undefined?null:
            sceneState.c.transform.map(function(row) { return row.slice(); });
        Object.keys(objects).forEach(function (id) {

            if (!objects[id] || !Array.isArray(objects[id].transform))
                throw new Error('Missing original transform: '+id);
            originals[id] = objects[id].transform.map(function (row) { return row.slice(); });
        });
        (model.objects || []).forEach(function (track) {

            if (!Object.prototype.hasOwnProperty.call(objects,track.id))
                throw new Error('Unknown animation target: '+track.id);
        });
        return {
            at:function (time,variables) {

                var poses = evaluate(model,time,variables,options), result = {};
                var cameraMatrix=evaluate_camera(model,time,variables,options);
                Object.keys(poses).forEach(function (id) {

                    var matrix=m_multiply(originals[id],compose(poses[id]));
                    var det=determinant(matrix,4);
                    if(!Number.isFinite(det)||det===0||
                        !matrix.every(function(row) { return row.every(Number.isFinite); }))
                        throw new Error('Invalid animation transform: '+id);
                    result[id]=matrix;
                });
                // Resolve and validate every pose before changing scene state.
                Object.keys(result).forEach(function(id) {

                    objects[id].transform=result[id];
                    if (typeof invalidate_world_transform_cache === 'function')
                        invalidate_world_transform_cache(objects[id]);
                    else if (typeof invalidate_shape_transform_cache === 'function')
                        invalidate_shape_transform_cache(objects[id]);
                });
                if(cameraMatrix)sceneState.c.setCTransform(cameraMatrix);
                return result;
            },
            reset:function () {

                if(originalCamera)
                    sceneState.c.setCTransform(originalCamera.map(function(row) { return row.slice(); }));
                Object.keys(originals).forEach(function (id) {

                    objects[id].transform = originals[id].map(function (row) { return row.slice(); });
                    if (typeof invalidate_world_transform_cache === 'function')
                        invalidate_world_transform_cache(objects[id]);
                    else if (typeof invalidate_shape_transform_cache === 'function')
                        invalidate_shape_transform_cache(objects[id]);
                });
            }
        };
    }

    return {
        parse_phy:parse_phy,compile_expression:compile_expression,
        evaluate_expression:evaluate_expression,evaluate:evaluate,
        compose:compose,create_animator:create_animator
    };
}());

if (typeof module !== 'undefined' && module.exports)
    module.exports = rtdt_aetherore;
