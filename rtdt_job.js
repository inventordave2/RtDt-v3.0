/* Shared RtDt job execution: no DOM, filesystem, timers or provider SDKs.
 * Node and browser supply only scene acquisition and destination adapters.
 */
var rtdt_job = (function () {

    function render_options(options) {

        var width = Number(options.width), height = Number(options.height);
        var quality = Number(options.quality === undefined ? 1 : options.quality);
        rtdt_render_core.validate_render(width,height,quality);
        return {width:width,height:height,quality:quality};
    }

    function job_camera(source,width,height) {

        if (!source || typeof source.ray_for_pixel !== 'function')
            throw new Error('Job requires a valid camera');
        if (source.hsize === width && source.vsize === height)
            return source;
        if (!Number.isFinite(source.fov) || source.fov <= 0 ||
            source.fov >= Math.PI || typeof camera !== 'function')
            throw new Error('Camera dimensions differ from render job and cannot be synchronized');
        // Recompute aspect, half extents and pixel size without mutating the scene.
        var resized = new camera(width,height,source.fov);
        if (!source.transform)
            throw new Error('Camera transform is missing');
        resized.setCTransform(source.transform);
        return resized;
    }

    function create_session(options) {

        var settings = render_options(options);
        var state = options.sceneState;
        if (!state || !state.c || !state.o)
            throw new Error('Job requires a loaded scene and camera');
        var renderCamera = job_camera(options.camera || state.c,settings.width,settings.height);
        var renderWorld = rtdt_render_core.create_world(state);
        var pixels = new Array(settings.width*settings.height);
        var nextRow = 0;
        var stopped = false;

        function step(rowCount) {

            if (stopped) throw new Error('Render session was cancelled');
            if (nextRow >= settings.height)
                return {done:true,row:nextRow,pixels:pixels};
            nextRow = rtdt_render_core.render_rows(renderWorld,renderCamera,pixels,
                settings.width,settings.height,settings.quality,nextRow,rowCount);
            if (options.on_progress)
                options.on_progress(nextRow,settings.height,pixels);
            return {done:nextRow===settings.height,row:nextRow,pixels:pixels};
        }

        function finish() {

            while (nextRow < settings.height)
                step(settings.height-nextRow);
            return pixels;
        }

        function cancel() {

            stopped = true;
        }

        return {step:step,finish:finish,cancel:cancel,pixels:pixels,
            settings:settings};
    }

    function render_still(options) {

        return create_session(options).finish();
    }

    function animation_bindings(sceneState) {

        if (!sceneState || !sceneState.o || !Array.isArray(sceneState.o.s))
            throw new Error('Animation requires loaded scene objects');
        var bindings = Object.create(null);
        sceneState.o.s.forEach(function (shape,index) {

            bindings[String(index)] = shape;
            if (shape.id2 &&
                !Object.prototype.hasOwnProperty.call(bindings,String(shape.id2)))
                bindings[String(shape.id2)] = shape;
        });
        return bindings;
    }

    function animation_fps(model,override) {

        var fps=override===undefined||override===null?
            (model&&model.timeline&&model.timeline.fps!==undefined?model.timeline.fps:24):override;
        if(!Number.isFinite(fps)||fps<=0||fps>1000)
            throw new Error('Invalid animation frame rate');
        return fps;
    }

    function frame_time(index,fps) {

        if (!Number.isInteger(index) || index < 0 ||
            !Number.isFinite(fps) || fps <= 0 || fps > 1000)
            throw new Error('Invalid animation index or frame rate');
        return index/fps;
    }

    // Clone the render graph, preserving constructors and repeated references.
    // External asset buffers are copied rather than shared with mutable owners.
    function clone_scene(value,seen) {

        if (value===null || typeof value!=='object') return value;
        if (!seen) seen=new Map();
        if (seen.has(value)) return seen.get(value);
        if (ArrayBuffer.isView(value)) {

            var typed=new value.constructor(value);
            seen.set(value,typed);
            return typed;
        }
        if (value instanceof ArrayBuffer) {

            var buffer=value.slice(0);
            seen.set(value,buffer);
            return buffer;
        }
        var copy=Array.isArray(value)?[]:Object.create(Object.getPrototypeOf(value));
        seen.set(value,copy);
        Object.keys(value).forEach(function(key) {

            copy[key]=clone_scene(value[key],seen);
        });
        return copy;
    }

    // Copy only animated object shells. Mesh buffers, textures and materials
    // remain shared read-only; each moving shape receives a distinct cache ID.
    function animation_scene(sceneState,model) {

        if (!sceneState || !sceneState.o || !Array.isArray(sceneState.o.s))
            throw new Error('Animation requires loaded scene objects');
        var tracks=rtdt_aetherore.parse_phy(model);
        var moving=Object.create(null);
        (tracks.objects||[]).forEach(function(track) {

            moving[track.id]=true;
        });
        var state=Object.assign({},sceneState);
        var root=Object.assign(Object.create(Object.getPrototypeOf(sceneState.o)),sceneState.o);
        root.s=sceneState.o.s.slice();
        state.o=root;
        root.s.forEach(function(shape,index) {

            if (!moving[String(index)] && !moving[String(shape.id2)]) return;
            // Nested or internally mutable graph nodes need the conservative path.
            if (shape.s || shape.children) {

                throw new Error('Nested animated groups require a private scene graph');
            }
            var copy=Object.assign(Object.create(Object.getPrototypeOf(shape)),shape);
            copy.id=GetUID();
            copy.transform=shape.transform.map(function(row) { return row.slice(); });
            copy.parent=shape.parent===sceneState.o ? root : shape.parent;
            root.s[index]=copy;
        });
        if (tracks.camera) {

            state.c=new camera(sceneState.c.hsize,sceneState.c.vsize,sceneState.c.fov);
            state.c.setCTransform(sceneState.c.transform.map(function(row) { return row.slice(); }));
        }
        return state;
    }

    async function render_animation(options) {

        if (!options.animationModel &&
            (!options.animator || typeof options.animator.at !== 'function'))
            throw new Error('Animation requires an AetherOre model or animator');
        var config = render_options(options);
        // A model can be rebound to a private graph; an already-bound animator
        // cannot be safely redirected and remains a legacy compatibility path.
        var privateScene=options.animationModel ? animation_scene(options.sceneState,options.animationModel) : options.sceneState;
        var privateAnimator=options.animationModel ?
            rtdt_aetherore.create_animator(options.animationModel,
                animation_bindings(privateScene),{sceneState:privateScene}) : options.animator;
        return rtdt_animation_batch.run({
            sink:options.sink,startFrame:options.startFrame,
            endFrame:options.endFrame,fps:options.fps,
            width:config.width,height:config.height,
            cancelled:options.cancelled,on_progress:options.on_progress,
            yield_control:options.yield_control,
            render_frame:function (index,time) {

                privateAnimator.at(time);
                if (options.on_pose) options.on_pose(index,time);
                return render_still({
                    sceneState:privateScene,
                    camera:options.animationModel ? privateScene.c : (options.camera || options.sceneState.c),
                    width:config.width,height:config.height,
                    quality:config.quality
                });
            }
        });
    }

    return {create_session:create_session,render_still:render_still,
        render_animation:render_animation,animation_bindings:animation_bindings,
        frame_time:frame_time,animation_fps:animation_fps,render_options:render_options,job_camera:job_camera,clone_scene:clone_scene,animation_scene:animation_scene};
}());
if (typeof module !== 'undefined' && module.exports)
    module.exports = rtdt_job;
