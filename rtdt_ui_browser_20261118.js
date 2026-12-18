/* RtDt WebApp controller. Local scripts loaded in dependency order by webapp.html.
 * No eval, external framework, inline JS event handlers or Node APIs.
 */
var rtdt_ui_browser = (function () {

    var pixels = null;
    var running = false;
    var cancelled = false;
    var scene_loaded = false;
    var images = {};
    var render_index = 0;
    var phy_model = null;
    var phy_animator = null;
    var selected_image_name = null;
    var repository_request = 0;
    var active_scene_assets = [];
    var scene_load_token = 0;
    var export_active = false;
    var export_cancelled = false;
    var packFpsOverride = null;
    var packZipFilename = null;
    var packStillFilename = null;
    var cameraPath = null;
    var folderRegistry = null;
    var animationPreview = null;
    var previewRendering = false;

    function viewport_meta(message) {
        var node = element('viewportMeta');
        if (node) node.textContent = message;
    }

    function workflow(step) {
        var parent = element('workflowSteps');
        if (!parent || !parent.children) return;
        for (var i = 0; i < parent.children.length; i++) {
            parent.children[i].className = i < step ? 'is-done' :
                (i === step ? 'is-active' : '');
        }
    }

    function render_progress(percent, visible) {
        var bar = element('renderProgress');
        if (!bar) return;
        bar.value = percent;
        bar.style.display = visible ? 'block' : 'none';
    }

    function set_resolution(width, height) {
        if (running) {
            status('renderStatus', 'Stop the current render before changing resolution.', 'error');
            return;
        }
        element('renderWidth').value = String(width);
        element('renderHeight').value = String(height);
        viewport_meta(width + ' × ' + height + (scene_loaded ? ' · ready' : ' · no scene loaded'));
    }

    function playback_status(message, mode) {
        status('phyPlaybackStatus', message, mode || 'info');
    }
    function stop_animation() {

        if(previewRendering)cancel_batch();
        else if(animationPreview)animationPreview.pause();
    }

    function clear_animation_preview() {

        if(animationPreview)animationPreview.dispose();
        animationPreview=null;
        element('animationPreviewPanel').style.display='none';
    }

    function play_animation() {

        return start_batch(true);
    }

    function cloud_destination_changed() {

        var provider = element('phyExportDestination').value;
        var isCloud = ['google-drive','dropbox','onedrive'].indexOf(provider) >= 0;
        element('phyCloudSettings').style.display = isCloud ? 'block' : 'none';
        if (provider === 'google-drive')
            rtdt_cloud_auth_browser.preload_google().catch(function (error) {

                status('phyCloudStatus','Google sign-in library unavailable: '+error.message,'error');
            });
        if (isCloud) {

            status('phyCloudStatus',rtdt_cloud_auth_browser.connected(provider) ?
                'Account connected for this browser session.' :
                'Not connected. Enter your OAuth application ID and select Connect.','info');
        }
    }

    async function connect_cloud_account() {

        var provider = element('phyExportDestination').value;
        var clientId = element('phyCloudClientId').value.trim();
        try {

            status('phyCloudStatus','Authorising '+provider+'…','info');
            await rtdt_cloud_auth_browser.connect(provider,clientId);
            status('phyCloudStatus','✓ '+provider+' connected for this browser session.','success');
        } catch (error) {

            status('phyCloudStatus','Cloud login failed: '+error.message,'error');
        }
    }

    function batch_status(message, mode) {

        status('phyExportStatus',message,mode || 'info');
    }

    function export_controls(active) {

        element('btnExportPhy').disabled = active;
        element('btnCancelExportPhy').disabled = !active;
        element('btnRender').disabled = active;
        element('btnPlayPhy').disabled = active;
    }

    function cancel_batch() {

        if (!export_active) return;
        export_cancelled = true;
        batch_status('Cancelling animation export after the current frame…','info');
    }

    async function start_batch(preview) {

        preview=preview===true;

        if (running || export_active) {

            batch_status('Stop the current render or playback before exporting.','error');
            return;
        }
        if (!scene_loaded || !phy_model || !phy_animator) {

            batch_status('Load a scene and its .phy animation first.','error');
            return;
        }
        var width = Number(element('renderWidth').value);
        var height = Number(element('renderHeight').value);
        var depth = Number(element('renderQuality').value);
        var start = Number(element('phyExportStart').value);
        var end = Number(element('phyExportEnd').value);
        var fps = rtdt_job.animation_fps(phy_model,packFpsOverride);
        var destination = element('phyExportDestination').value;
        if(preview) {

            start=0;
            end=Math.round(Number(element('phyEndTime').value)*fps)-1;
            if(end<1||end>=240) {

                playback_status('Choose a preview of 2–240 frames. For longer sequences use Export animation frames.','error');
                return;
            }
        }
        if (!Number.isInteger(depth) || depth < 1 || depth > 20) {

            batch_status('Choose a valid ray recursion depth (1–20).','error');
            return;
        }
        var originalWidth = WIDTH, originalHeight = HEIGHT;
        var originalCamera = RtDtState.scene.c;
        var originalTime = Number(element('phyTime').value) || 0;
        var sink, exportStarted = false, finished = false;
        try {

            rtdt_animation_batch.settings({startFrame:start,endFrame:end,fps:fps,
                width:width,height:height,sink:{add:function(){},finish:function(){}},
                render_frame:function(){}});
            if (!preview && ['google-drive','dropbox','onedrive'].indexOf(destination) >= 0 &&
                !rtdt_cloud_auth_browser.connected(destination))
                throw new Error('Connect your '+destination+' account before exporting');
            // Ask for local folder permission from this user gesture when needed.
            if(preview) {

                clear_animation_preview();
                animationPreview=rtdt_animation_preview_browser.create({
                    image:element('animationPreviewImage'),slider:element('animationPreviewSeek'),
                    fps:fps,width:width,height:height,count:end-start+1,
                    on_frame:function(index,count) {

                        element('animationPreviewFrame').textContent='Frame '+(index+1)+' / '+count;
                    }
                });
                sink=animationPreview;
                element('animationPreviewPanel').style.display='block';
                ['btnReplayPreview','btnPausePreview','btnSavePreview','animationPreviewSeek'].forEach(function(id) {

                    element(id).disabled=true;
                });
            } else sink = await rtdt_animation_storage_browser.create(destination,
                element('phyCloudFolder').value.trim(),packZipFilename);
            if (running || !scene_loaded)
                throw new Error('Scene changed while selecting an output destination');
            export_active = true;
            export_cancelled = false;
            running = true;
            exportStarted = true;
            previewRendering=preview;
            export_controls(true);
            if(preview)element('btnStopPhy').disabled=false;
            var progress = element('phyExportProgress');
            progress.style.display = 'block';
            progress.value = 0;
            batch_status('Starting frames '+start+'–'+end+'…','info');
            WIDTH = width;
            HEIGHT = height;
            var renderCamera = new camera(width,height,
                originalCamera.fov || Math.PI / 4);
            renderCamera.setCTransform(originalCamera.transform);
            RtDtState.scene.c = renderCamera;
            var result = await rtdt_job.render_animation({
                sink:sink,animator:phy_animator,sceneState:RtDtState.scene,
                camera:renderCamera,quality:depth,
                startFrame:start,endFrame:end,fps:fps,width:width,height:height,
                cancelled:function () { return export_cancelled; },
                on_progress:function (done,total,name) {

                    progress.value = Math.round(100*done/total);
                    if(preview)playback_status('Stored '+done+' / '+total+' frames · '+name,'info');
                    else batch_status('Rendered '+done+' / '+total+' frames · '+name,'info');
                },
                yield_control:function () {

                    return new Promise(function (resolve) { setTimeout(resolve,0); });
                }
            });
            finished = true;
            if(preview) {

                element('btnSavePreview').disabled=false;
                playback_status('Animation complete: '+result.manifest.frames.length+' retained frames. Replay or download ZIP.','success');
                animationPreview.replay();
            } else batch_status('Export complete: '+result.manifest.frames.length+
                ' PNG frames and manifest.json '+(destination==='zip'?
                    'downloaded in ZIP.':destination==='folder'?
                    'written to the selected folder.':'uploaded to '+destination+'.'),'success');
        } catch (error) {

            if(preview)playback_status('Animation preview '+(export_cancelled?'stopped: ':'failed: ')+error.message,'error');
            else batch_status('Animation export '+(export_cancelled?'stopped: ':'failed: ')+
                error.message,'error');
        } finally {

            if (exportStarted) {

                WIDTH = originalWidth;
                HEIGHT = originalHeight;
                RtDtState.scene.c = originalCamera;
                try {

                    phy_animator.at(originalTime);
                } catch (error) {

                    status('phyStatus','Could not restore pose: '+error.message,'error');
                }
                running = false;
                export_active = false;
                export_cancelled = false;
                export_controls(false);
                previewRendering=false;
                if(preview) {

                    element('btnStopPhy').disabled=true;
                    ['btnReplayPreview','btnPausePreview','btnSavePreview','animationPreviewSeek'].forEach(function(id) {

                        element(id).disabled=!animationPreview||!animationPreview.count();
                    });
                }
                if (!finished)
                    element('phyExportProgress').style.display = 'none';
            }
        }
    }

    function step_phy_frame(direction) {
        if (!phy_model) {
            status('phyStatus', 'Load a .phy file before stepping frames.', 'error');
            return;
        }
        var fps = rtdt_job.animation_fps(phy_model,packFpsOverride);
        var current = Number(element('phyTime').value);
        if (!isFinite(current) || current < 0) current = 0;
        var frame = Math.max(0, Math.round(current * fps) + direction);
        element('phyTime').value = String(frame / fps);
        apply_phy();
    }

    function element(id) {

        return document.getElementById(id);
    }

    function status(id, message, mode) {

        var node = element(id);
        if (!node)
            return;

        node.textContent = message;
        node.className = 'status ' + (mode || 'info');
        node.style.display = 'block';
    }

    function open_dialog(id) {

        var node = element(id);
        if (node)
            node.className += ' show';
    }

    function close_dialog(id) {

        var node = element(id);
        if (node)
            node.className = node.className.replace(/\s*show\b/g, '');
    }


    function set_scene_source() {
        var source = element('sceneSource').value;
        element('sceneBuiltInGroup').style.display = source === 'built-in' ? 'block' : 'none';
        element('sceneRepoGroup').style.display = source === 'repo' ? 'block' : 'none';
        element('sceneLocalGroup').style.display = source === 'local' ? 'block' : 'none';
        element('scenePackGroup').style.display = source === 'pack' ? 'block' : 'none';
        element('btnLoadScene').textContent = source === 'pack' ? 'Load RtDt pack' :
            source === 'local' ? 'Load my .scene file' :
            (source === 'repo' ? 'Load repository scene' : 'Load built-in scene');
        if (!scene_loaded)
            show_scene_assets([], 'Load a scene to inspect its mesh, texture and animation dependencies.');
    }

    function set_pack_source() {

        var local = element('packSource').value === 'local';
        element('packRepoGroup').style.display = local ? 'none' : 'block';
        element('packLocalGroup').style.display = local ? 'block' : 'none';
    }

    async function load_pack() {

        if (running || export_active)
            throw new Error('Stop rendering and animation playback before opening a pack');
        var isLocal = element('packSource').value === 'local';
        status('packStatus','Validating .rdt manifest and dependencies…','info');
        var source = isLocal ?
            await rtdt_pack_browser.load_local(element('packLocalFiles').files) :
            await rtdt_pack_browser.load_hosted(element('packRepoSelect').value);
        var pack = source.pack;
        set_resolution(pack.render.width,pack.render.height);
        element('renderQuality').value = String(pack.render.quality);
        // Use the existing, validated scene construction and AetherOre paths.
        var ok = await use_scene_source(source.sceneText,source.scenePath,
            source.localFiles);
        if (!ok) throw new Error('Pack scene could not be loaded');
        if (source.phyText !== null)
            use_phy_source(source.phyText,pack.phy);
        packFpsOverride = pack.render.fps || null;
        packZipFilename = pack.output.destination === 'zip' ?
            pack.output.path.split('/').pop() : null;
        packStillFilename = pack.output.destination === 'file' ?
            pack.output.path.split('/').pop() : null;
        if (pack.render.frames) {

            if (!phy_model)
                throw new Error('Pack frame range requires an AetherOre .phy animation');
            element('phyExportStart').value = String(pack.render.frames.start);
            element('phyExportEnd').value = String(pack.render.frames.end);
            element('phyExportDestination').value = pack.output.destination;
            if (['google-drive','dropbox','onedrive'].indexOf(pack.output.destination)>=0)
                element('phyCloudFolder').value = pack.output.path;
            cloud_destination_changed();
            var timeline = element('phyBatchTools').closest('.rtdt-animation-tools');
            if (timeline) timeline.open = true;
            element('phyBatchTools').open = true;
        } else {

            element('exportFormat').value =
                pack.output.format === 'jpg' ? 'jpeg' : pack.output.format;
        }
        var message = 'RtDt pack loaded: '+(pack.name || pack.scene)+
            (pack.render.frames ? ' · '+(pack.render.frames.end -
                pack.render.frames.start+1)+' frames ready to export' :
                ' · single-image render ready');
        if (source.warnings.length)
            message += ' · '+source.warnings.length+' optional asset warning(s)';
        status('packStatus',message,'success');
        status('mainStatus',message,'success');
        return true;
    }

    function scene_assets(model) {
        return rtdt_scene_assets.definitions(model);
    }

    function show_scene_assets(assets, emptyMessage) {
        active_scene_assets = assets;
        var list = element('sceneDependencyList');
        while (list.firstChild) list.removeChild(list.firstChild);
        var note = element('sceneDependencyText');
        var pending = assets.filter(function(asset) {
            return asset.status === 'loading';
        });
        var missing = assets.filter(function(asset) {
            return asset.required && asset.status === 'missing';
        });
        var unresolved = assets.filter(function(asset) {
            return asset.required && asset.status !== 'loaded';
        });
        note.textContent = assets.length ?
            (pending.length ? 'Downloading ' + pending.length + ' asset(s)… Rendering is blocked until required downloads finish.' :
                missing.length ? missing.length + ' required asset(s) missing. Rendering is blocked.' :
                unresolved.length ? unresolved.length + ' required asset(s) unresolved. Rendering is blocked.' :
                assets.length + ' asset(s) resolved or optional.') :
            (emptyMessage || 'No external files required.');
        assets.forEach(function(asset) {
            var item=document.createElement('div');
            var state = asset.status === 'loaded' ? 'loaded' :
                asset.status === 'missing' ? 'missing' : 'loading';
            item.className='rtdt-dep-item rtdt-dep-' + state;
            var title=document.createElement('b');
            title.textContent=(state==='loaded'?'Loaded':state==='missing'?'Missing':'Downloading')+
                ' · '+(asset.required?'Required ':'Optional ')+
                (asset.kind==='obj'?'mesh':asset.kind==='image'?'texture':'animation');
            var name=document.createElement('small');
            name.textContent=asset.path+(asset.error?' · '+asset.error:'');
            item.appendChild(title); item.appendChild(name);
            if (state==='missing') {
                var action=document.createElement('button');
                action.type='button'; action.textContent='Choose replacement…';
                action.addEventListener('click',function() {
                    open_import(asset.kind,element('assetDefaultSource').value);
                });
                item.appendChild(action);
            }
            list.appendChild(item);
        });
    }

    function reset_bvh_status() {
        var node=element('bvhStatus');
        if (node) {
            node.textContent='Not optimised for this scene.';
            node.className='rtdt-bvh-status';
        }
    }

    function count_bvh_groups(node, visited) {
        if (!node || typeof node!=='object') return 0;
        visited=visited || [];
        if (visited.indexOf(node)!==-1) return 0;
        visited.push(node);
        var children=Array.isArray(node.s)?node.s:[];
        return (node.type==='group'?1:0)+children.reduce(function(sum,child) {
            return sum+count_bvh_groups(child,visited);
        },0);
    }

    function report_bvh_status() {
        var indicator=element('bvhStatus');
        if (!indicator) return;
        var seen=[], groups=0, meshSubgroups=0, triangles=0;
        function visit(node,depth) {
            if (!node || typeof node !== 'object' || seen.indexOf(node)!==-1) return;
            seen.push(node);
            if (node.type==='group') {
                groups++;
                if (depth >= 2) meshSubgroups++;
            }
            if (node.type==='triangle') triangles++;
            if (Array.isArray(node.s)) node.s.forEach(function(child) {
                visit(child,depth+1);
            });
        }
        visit(RtDtState.scene.o,0);
        if (meshSubgroups) {
            indicator.textContent='BVH active: '+meshSubgroups+
                ' mesh subgroup(s), '+triangles+' triangles, '+groups+
                ' total hierarchy groups. Auto-subdivided on scene load.';
            indicator.className='rtdt-bvh-status success';
        } else if (triangles) {
            indicator.textContent=triangles+
                ' triangles loaded; no BVH subgroups yet. Choose Optimise BVH.';
            indicator.className='rtdt-bvh-status';
        } else {
            reset_bvh_status();
        }
    }

    function index_scene_folder() {

        var input=element('sceneLocalFolder'),select=element('sceneFolderSelect');
        folderRegistry=null;
        select.textContent='';
        select.disabled=true;
        try {

            var registry=rtdt_asset_registry.index(input.files);
            if(!registry.count)throw new Error('The selected folder is empty.');
            folderRegistry=registry;
            var paths=Object.keys(registry.entries).filter(function(path) {

                return registry.entries[path].type==='scene';
            }).sort();
            if(!paths.length)throw new Error('No .scene or .scene.yaml file found.');
            paths.forEach(function(path) {

                var option=document.createElement('option');
                option.value=path;
                option.textContent=path;
                select.appendChild(option);
            });
            select.disabled=false;
            element('sceneRegistryStatus').textContent=registry.count+
                ' files indexed, '+paths.length+' scenes, '+
                (registry.count-paths.length)+' support files. No files uploaded.';
        } catch(error) {

            folderRegistry=null;
            element('sceneRegistryStatus').textContent=error.message;
        }
    }

    function load_selected_scene() {
        var source = element('sceneSource').value;
        if (source === 'built-in') return load_scene();
        if (source === 'pack') return load_pack().catch(function (error) {

            status('packStatus','Pack failed: '+error.message,'error');
            status('sceneStatus','Pack failed: '+error.message,'error');
            return false;
        });
        packFpsOverride = null;
        packZipFilename = null;
        packStillFilename = null;
        if (running) {
            status('sceneStatus', 'Stop rendering before changing scene.', 'error');
            return Promise.resolve(false);
        }
        var promise;
        if (source === 'repo') {
            // The HTML selector is the single source of truth for hosted scene paths.
            // This avoids a stale JavaScript scene registry rejecting a newer HTML option.
            var selector=element('sceneRepoSelect');
            var option=selector.options[selector.selectedIndex];
            var scenePath=option && option.getAttribute('data-scene-path');
            if (!scenePath || !/^samples\/[a-z0-9-]+\.scene(?:\.ya?ml)?$/.test(scenePath)) {
                status('sceneStatus','Select a supported repository scene.','error');
                return Promise.resolve(false);
            }
            // Preview first for triangle-heavy showcases; preserve explicit user sizes.
            if ((scenePath === 'samples/aurora-orrery.scene' ||
                 scenePath === 'samples/lee-perry-smith-head.scene') &&
                element('renderWidth').value === '800' &&
                element('renderHeight').value === '600')
                set_resolution(160, 90);
            promise=fetch(scenePath,{cache:'no-store'}).then(function(response) {
                if (!response.ok) throw new Error('Scene HTTP '+response.status+' for '+scenePath);
                return response.text();
            }).then(function(text) { return use_scene_source(text,scenePath); });
        } else {

            var chosen=element('sceneLocalFile').files[0];
            var selected=element('sceneFolderSelect').value;
            if(folderRegistry&&selected) {

                chosen=folderRegistry.entries[selected].file;
                var localFiles=Array.prototype.slice.call(
                    element('sceneLocalFolder').files||[]);
                promise=rtdt_scene_assets.read_text(chosen).then(function(text) {

                    return use_scene_source(text,selected,localFiles);
                });
            } else {

                if(!chosen) {

                    status('sceneStatus','Choose an asset folder or a .scene file.','error');
                    return Promise.resolve(false);
                }
                var associated=Array.prototype.slice.call(element('sceneLocalAssets').files||[]);
                promise=rtdt_scene_assets.read_text(chosen).then(function(text) {

                    return use_scene_source(text,chosen.name,associated);
                });
            }
        }
        return promise.then(function (ok) {
            status('sceneStatus', ok ? 'Scene loaded. Check the asset list below.' :
                'Scene not loaded. Choose a supported .scene file.',
                ok ? 'success' : 'error');
            return ok;
        }).catch(function (error) {
            status('sceneStatus', error.message, 'error');
            return false;
        });
    }

    function scene_factory(name) {

        var scenes = {
            scene1: scene1,
            scene2: scene2,
            scene3: scene3,
            cm_cube: cm_cube,
            mySkyBox: mySkyBox,
            earth: earth,
            endGame: endGame
        };
        return Object.prototype.hasOwnProperty.call(scenes, name) ? scenes[name] : null;
    }

    async function load_scene() {

        if (running || export_active) {

            status('mainStatus', 'Stop rendering before loading another scene.', 'error');
            return false;
        }
        var token=++scene_load_token;
        scene_loaded=false;
        pixels=null;
        try {

            var name = element('sceneSelect').value;
            var factory = scene_factory(name);
            if (!factory)
                throw new Error('Unknown scene: ' + name);

            var assetPath='img/earthmap1k.jpg';
            var resolved={files:{},records:[]};
            if(name==='earth') {

                var model={assets:{texture:[{path:assetPath,required:false}]},objects:[]};
                show_scene_assets([{kind:'image',path:assetPath,required:false,status:'loading'}]);
                status('sceneStatus','Downloading Earth texture…','info');
                resolved=await rtdt_scene_assets.resolve(model,'builtin.scene');
                if(token!==scene_load_token)return false;
            }
            initRaytracer(Number(element('renderWidth').value),
                Number(element('renderHeight').value));
            if(resolved.files['image:'+assetPath]) {

                RtDtState.scene.PPM[assetPath]=resolved.files['image:'+assetPath];
                images[assetPath]=resolved.files['image:'+assetPath];
            }
            factory();
            if (!RtDtState.scene.o || !RtDtState.scene.o.s)
                throw new Error('Scene did not create a group of shapes.');

            scene_loaded = true;
            reset_phy_import();
            reset_bvh_status();
            var phyFileControl = element('phyFile');
            if (phyFileControl) phyFileControl.value = '';
            viewport_meta(WIDTH + ' × ' + HEIGHT + ' · ' + name);
            show_scene_assets(resolved.records,
                'Built-in scene: no external OBJ mesh or texture required.');
            workflow(1);
            var message='Scene loaded: '+name+'. Ready to render.';
            if(name==='earth'&&!resolved.files['image:'+assetPath])
                message='Earth texture unavailable; using checkerboard fallback.';
            status('sceneStatus',message,'success');
            status('mainStatus',message,'success');
            refresh_objects();
            return true;
        } catch (error) {

            if(token===scene_load_token) {

                scene_loaded=false;
                if(element('sceneSelect').value==='earth')
                    show_scene_assets([{kind:'image',path:'img/earthmap1k.jpg',
                        required:false,status:'missing',error:error.message}]);
                status('sceneStatus',error.message,'error');
                status('mainStatus',error.message,'error');
            }
            return false;
        }
    }

    function phy_bindings() {

        return rtdt_job.animation_bindings(RtDtState.scene);
    }

    function apply_phy() {

        if (running) {

            status('phyStatus', 'Stop the current render before changing the pose.', 'error');
            return;
        }
        if (!scene_loaded || !phy_model) {

            status('phyStatus', 'Load a scene and a .phy file first.', 'error');
            return;
        }
        try {

            var t = Number(element('phyTime').value);
            if (!isFinite(t) || t < 0)
                throw new Error('Time must be a nonnegative number.');
            if (!phy_animator)
                phy_animator = rtdt_aetherore.create_animator(phy_model, phy_bindings(), {sceneState:RtDtState.scene});
            phy_animator.at(t);
            pixels = null;
            workflow(2);
            status('phyStatus', 'Applied .phy pose at t=' + t + 's. Render to view.', 'success');
        } catch (error) {

            status('phyStatus', error.message, 'error');
        }
    }

    function phy_import_indicator(message, details, state) {

        var node = element('phyImportIndicator');
        if (!node) return;
        node.className = 'rtdt-phy-indicator' +
            (state === 'loaded' ? ' is-loaded' : state === 'error' ? ' is-error' : '');
        node.replaceChildren();
        var heading = document.createElement('strong');
        heading.textContent = message;
        node.appendChild(heading);
        if (details) {

            var detail = document.createElement('small');
            detail.textContent = details;
            node.appendChild(detail);
        }
    }

    function reset_phy_import() {

        if(animationPreview&&!previewRendering)clear_animation_preview();
        phy_model = null;
        phy_animator = null;
        phy_import_indicator('○ No AetherOre animation loaded',
            'Load a .phy file after loading the scene.', 'empty');
    }

    function use_phy_source(source, filename) {
        if (!scene_loaded)
            throw new Error('Load a scene before its .phy animation.');
        if (running)
            throw new Error('Stop rendering before loading .phy.');
        var model = rtdt_aetherore.parse_phy(source);
        var animator = rtdt_aetherore.create_animator(model, phy_bindings(), {sceneState:RtDtState.scene});
        phy_model = model;
        phy_animator = animator;
        if (model.timeline && model.timeline.duration)
            element('phyEndTime').value = String(model.timeline.duration);
        element('phyTime').value = '0';
        apply_phy();
        var tracks = (model.objects || []).slice();
        if(model.camera)tracks.push({motion:model.camera});
        var formulaCount = 0, keyframeCount = 0, lastTime = 0;
        tracks.forEach(function (track) {

            Object.keys(track.motion || {}).forEach(function (channel) {

                var values = track.motion[channel];
                if (!Array.isArray(values) || !values.length) return;
                if (typeof values[0] === 'string' || typeof values[0] === 'number')
                    formulaCount++;
                else {

                    keyframeCount++;
                    lastTime = Math.max(lastTime, values[values.length - 1].time);
                }
            });
        });
        var fps = rtdt_job.animation_fps(model,packFpsOverride);
        var duration = model.timeline && model.timeline.duration || lastTime;
        if (duration > 0) element('phyEndTime').value = String(duration);
        element('phyExportStart').value = '0';
        element('phyExportEnd').value = String(Math.max(0,Math.round(duration * fps)-1));
        var summary = (model.objects||[]).length + ' object track(s) · '+(model.camera?'1 camera track · ':'') + formulaCount +
            ' formula channel(s) · ' + keyframeCount + ' keyframed channel(s) · ' +
            fps + ' FPS' + (duration > 0 ? ' · ' + duration + ' s' : '');
        phy_import_indicator('✓ AetherOre animation loaded: ' + filename,
            summary + ' · Ready to apply poses or play.', 'loaded');
        var timeline = element('phyTime').closest('details');
        if (timeline) timeline.open = true;
        status('phyStatus', 'Verified and imported ' + filename + '. ' + summary, 'success');
    }

    var repository_samples = {
        scene: {path:'samples/orbit.scene', kind:'scene'},
        rocket: {path:'samples/rocket-to-rainbow-planet.scene', kind:'scene'},
        phy: {path:'samples/orbit/orbit.phy', kind:'phy'},
        'phy-formula': {path:'samples/orbit/orbit-formula.phy', kind:'phy'},
        obj: {path:'obj/pyramid.obj', kind:'obj'},
        jpeg: {path:'img/earthmap1k.jpg', kind:'image'}
    };

    function open_import(kind, source) {
        element('importKind').value = kind || 'scene';
        element('importSource').value = source || 'repo';
        update_import_fields();
        status('repoSampleStatus', 'Choose a file to import.', 'info');
        open_dialog('importModal');
        element('importKind').focus();
    }

    function show_selected_files(inputId, outputId) {

        var input = element(inputId), output = element(outputId);
        if (!input || !output) return;
        var files = Array.prototype.slice.call(input.files || []);
        if (!files.length) {

            output.textContent = input.multiple ? 'No asset files selected' : 'No file selected';
            return;
        }
        output.textContent = (files.length > 1 ? files.length + ' files: ' : 'Selected: ') +
            files.map(function (file) {

                return file.webkitRelativePath || file.name;
            }).join(', ');
    }

    function update_import_fields() {
        var kind = element('importKind').value;
        var local = element('importSource').value === 'local';
        element('importRepoGroup').style.display = local ? 'none' : 'block';
        element('importLocalGroup').style.display = local ? 'block' : 'none';
        var choices = {scene:'scene',phy:'phy',obj:'obj',image:'jpeg'};
        element('repoSampleSelect').value = choices[kind];
        var fileInput = element('importLocalFile');
        var accepts = {scene:'.scene,.yaml,.yml',phy:'.phy',obj:'.obj',
            image:'.png,.jpg,.jpeg,.bmp,.ppm,image/png,image/jpeg,image/bmp'};
        fileInput.accept = accepts[kind];
        fileInput.value = '';
        show_selected_files('importLocalFile','importLocalFileName');
    }

    function use_scene_source(source, name, localFiles) {
        if (running)
            return Promise.reject(new Error('Stop rendering before loading another scene.'));
        var model=rtdt_scene_browser.parse(source);
        var token=++scene_load_token;
        var entries=scene_assets(model);
        scene_loaded=false;
        pixels=null;
        show_scene_assets(entries.map(function(entry) {
            return {path:entry.path,kind:entry.kind,required:entry.required,
                status:'loading',target:entry.target};
        }));
        reset_bvh_status();
        status('sceneStatus','Resolving '+entries.length+' declared asset(s)…','info');
        return rtdt_scene_assets.resolve(model,name,localFiles).then(function(resolved) {
            if (token!==scene_load_token) return false;
            rtdt_scene_browser.load(model,Number(element('renderWidth').value),
                Number(element('renderHeight').value),resolved);
            scene_loaded=true; reset_phy_import();
            report_bvh_status();
            resolved.entries.forEach(function(entry) {
                if (entry.kind==='image' && resolved.files['image:'+entry.path]) {
                    var decoded=resolved.files['image:'+entry.path];
                    images[entry.path]=decoded;
                    RtDtState.scene.PPM[entry.path]=decoded;
                }
            });
            var animation=resolved.entries.filter(function(entry) {
                return entry.kind==='phy' && resolved.files['phy:'+entry.path];
            })[0];
            if (animation) {
                use_phy_source(resolved.files['phy:'+animation.path],animation.path);
                var timeline=element('phyTime').closest && element('phyTime').closest('details');
                if (timeline) timeline.open=true;
            }
            show_scene_assets(resolved.records);
            workflow(1);
            viewport_meta(WIDTH+' × '+HEIGHT+' · '+(model.name||name));
            refresh_objects();
            status('mainStatus','Scene and assets loaded: '+(model.name||name),'success');
            status('sceneStatus','Scene ready ('+resolved.records.length+' asset(s) checked).','success');
            return true;
        }).catch(function(error) {
            if (token===scene_load_token) {
                scene_loaded=false;
                show_scene_assets(entries.map(function(entry) {
                    return {path:entry.path,kind:entry.kind,required:entry.required,
                        status:'missing',error:error.message};
                }));
                status('sceneStatus','Scene failed: '+error.message,'error');
            }
            throw error;
        });
    }

    function use_obj_source(source, name) {
        if (running) throw new Error('Stop rendering before loading an OBJ mesh.');
        RtDtState.meshImport.objFileContents = source;
        parse_obj_file();
        scene_loaded = true;
        reset_phy_import();
        pixels = null;
        ++scene_load_token;
        reset_bvh_status();
        show_scene_assets([],'OBJ mesh imported as a scene. No declared external dependencies.');
        workflow(1);
        viewport_meta(WIDTH + ' × ' + HEIGHT + ' · ' + name);
        refresh_objects();
        status('mainStatus','OBJ mesh imported: ' + name, 'success');
    }

    function use_image_file(file) {
        return new Promise(function (resolve,reject) {
            rtdt_image_io_browser.decode_file(file,function (error,image) {
                if (error) { reject(error); return; }
                images[file.name] = image;
                selected_image_name = file.name;
                RtDtState.scene.PPM[file.name] = image;
                /* The Earth sample uses this backwards-compatible texture key. */
                if (/earth/i.test(file.name)) RtDtState.scene.PPM['earth.ppm'] = image;
                element('imageInfo').textContent = file.name + ': ' +
                    image.width + ' × ' + image.height + ' RGB';
                refresh_objects();
                status('mainStatus','Image imported: ' + file.name +
                    '. Select a shape in Material texture settings to apply it.', 'success');
                resolve(true);
            });
        });
    }

    function read_local_file(file,kind) {
        if (!file) return Promise.reject(new Error('Select a file from your computer.'));
        if (kind === 'image') return use_image_file(file);
        var extension = {scene:/\.scene$/i,phy:/\.phy$/i,obj:/\.obj$/i};
        if (!extension[kind] || !extension[kind].test(file.name))
            return Promise.reject(new Error('Expected a '+kind+' file.'));
        return new Promise(function (resolve,reject) {
            var reader=new FileReader();
            reader.onerror=function () { reject(new Error('Could not read '+file.name)); };
            reader.onload=function () {
                try {
                    if (kind === 'scene') {
                        use_scene_source(reader.result,file.name,[]).then(resolve,reject);
                    } else {
                        if (kind === 'phy') use_phy_source(reader.result,file.name);
                        else use_obj_source(reader.result,file.name);
                        resolve(true);
                    }
                } catch(error) { reject(error); }
            };
            reader.readAsText(file);
        });
    }

    function import_selected_file() {
        if (running) {
            status('repoSampleStatus','Stop rendering before importing.', 'error');
            return Promise.resolve(false);
        }
        var button=element('btnImportSelected');
        button.disabled=true;
        var promise;
        if (element('importSource').value === 'repo')
            promise=load_repository_sample();
        else
            promise=read_local_file(element('importLocalFile').files[0],
                element('importKind').value);
        return promise.then(function (ok) {
            if (ok) {
                var selected = element('importSource').value === 'local' ?
                    element('importLocalFile').files[0] : null;
                status('repoSampleStatus', selected ? 'Imported ' + selected.name :
                    'Repository file imported successfully.', 'success');
                close_dialog('importModal');
                close_dialog('aboutModal');
            }
            return ok;
        }).catch(function (error) {
            if (element('importKind').value === 'phy')
                phy_import_indicator('✕ Animation import failed', error.message, 'error');
            status('repoSampleStatus',error.message,'error');
            return false;
        }).then(function (ok) {
            button.disabled=false;
            return ok;
        });
    }

    function load_repository_sample() {
        var id = element('repoSampleSelect').value;
        var sample = Object.prototype.hasOwnProperty.call(repository_samples,id) ?
            repository_samples[id] : null;
        if (!sample) {
            status('repoSampleStatus', 'Choose a repository sample.', 'error');
            return Promise.resolve(false);
        }
        if (running) {
            status('repoSampleStatus', 'Stop rendering before loading a sample.', 'error');
            return Promise.resolve(false);
        }
        var request = ++repository_request;
        var trigger = element('btnImportSelected');
        trigger.disabled = true;
        status('repoSampleStatus','Loading ' + sample.path + '…','info');
        return fetch(sample.path, {cache:'no-cache'}).then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + sample.path);
            return sample.kind === 'image' ? response.blob() : response.text();
        }).then(function (payload) {
            if (request !== repository_request)
                return false;
            if (sample.kind === 'scene') {
                return use_scene_source(payload,sample.path);
            }
            else if (sample.kind === 'phy') {
                use_phy_source(payload,sample.path);
            }
            else if (sample.kind === 'obj') {
                use_obj_source(payload,sample.path);
            }
            else if (sample.kind === 'image') {
                return new Promise(function (resolve,reject) {
                    var file = new File([payload],sample.path.split('/').pop(),
                        {type:payload.type || 'image/jpeg'});
                    use_image_file(file).then(resolve,reject);
                });
            }
            return true;
        }).then(function (ok) {
            if (request !== repository_request) return false;
            status('repoSampleStatus', 'Loaded ' + sample.path +
                (sample.kind === 'image' ?
                    '. Select a sphere and Apply to Material, or load the Earth scene.' :
                    '. Ready to render.'), 'success');
            return ok;
        }).catch(function (error) {
            if (request === repository_request)
                status('repoSampleStatus', 'Could not load sample: ' + error.message,'error');
            return false;
        }).then(function (ok) {
            if (request === repository_request) trigger.disabled = false;
            return ok;
        });
    }

    function load_phy() {

        var file = element('phyFile').files[0];
        if (!file) {

            status('phyStatus', 'Select a .phy file.', 'error');
            return;
        }
        if (!/\.phy$/i.test(file.name)) {

            status('phyStatus', 'Expected a .phy file.', 'error');
            return;
        }
        var reader = new FileReader();
        reader.onload = function () {

            try {

                use_phy_source(reader.result,file.name);
            } catch (error) {

                phy_import_indicator('✕ Animation import failed', error.message, 'error');
                status('phyStatus', error.message, 'error');
            }
        };
        reader.onerror = function () {

            phy_import_indicator('✕ Animation import failed', 'Could not read .phy file.', 'error');
            status('phyStatus', 'Could not read .phy file.', 'error');
        };
        reader.readAsText(file);
    }

    function camera_message(message,mode) {

        var node=element('cameraPathStatus');
        if(node) {

            node.textContent=message;
            node.className='rtdt-dialog-note '+(mode||'info');
        }
    }

    function camera_number(id) {

        var field=element(id),raw=String(field.value).trim(),value=Number(raw);
        if(!raw||!Number.isFinite(value))
            throw new Error('Enter a finite numeric value for '+id+'.');
        return value;
    }

    function create_camera_path() {

        try {

            if(typeof rtdt_flightpath==='undefined')
                throw new Error('The shared flightpath API was not loaded.');
            var points=JSON.parse(element('cameraPathPoints').value);
            var fps=camera_number('cameraPathFps');
            cameraPath=rtdt_flightpath.create(points,{
                fps:fps,cycles:1,scale:1,entropy:0,expansion:'1',
                duration:camera_number('cameraPathDuration'),
                closed:element('cameraPathClosed').checked
            });
            var timeField=element('cameraPathTime');
            timeField.max=String(cameraPath.duration);
            timeField.step=String(1/fps);
            element('btnSampleCameraPath').disabled=false;
            camera_message('Flightpath ready: '+cameraPath.points.length+
                ' positions, '+cameraPath.duration.toFixed(2)+
                ' seconds, '+(cameraPath.closed?'closed':'open')+'. Choose a time to apply its camera position.','success');
        } catch(error) {

            cameraPath=null;
            element('btnSampleCameraPath').disabled=true;
            camera_message('Invalid flightpath: '+error.message,'error');
        }
    }

    function sample_camera_path() {

        try {

            if(!cameraPath)
                throw new Error('Validate a flightpath first.');
            var time=camera_number('cameraPathTime');
            var position=rtdt_flightpath.sample_at(cameraPath,time);
            ['camX','camY','camZ'].forEach(function(id,axis) {

                element(id).value=String(position[axis]);
            });
            if(!scene_loaded)
                throw new Error('Flightpath sampled. Load a scene before applying the camera.');
            change_camera();
        } catch(error) {

            camera_message(error.message,'error');
        }
    }

    function change_camera() {

        if (running) {
            status('mainStatus', 'Stop rendering before updating camera settings.', 'error');
            return;
        }
        if (!scene_loaded) {

            status('mainStatus', 'Load a scene first.', 'error');
            return;
        }

        try {

            var from = point(
                camera_number('camX'),
                camera_number('camY'),
                camera_number('camZ'));
            var to = point(
                camera_number('lookX'),
                camera_number('lookY'),
                camera_number('lookZ'));
            var fov = camera_number('cameraFov');
            if (!isFinite(fov) || fov <= 0 || fov >= 180 ||
                (from.x === to.x && from.y === to.y && from.z === to.z))
                throw new Error('Invalid camera position or field of view');



            RtDtState.scene.c = new camera(WIDTH, HEIGHT, fov * Math.PI / 180);
            RtDtState.scene.c.setCTransform(view_transform(from, to));
            pixels=null;
            status('mainStatus', 'Camera updated. Render to see the new view.', 'success');
            close_dialog('cameraModal');
        } catch (error) {

            status('mainStatus', error.message, 'error');
            camera_message(error.message,'error');
        }
    }

    function camera_preset() {

        var selected=element('cameraPreset').value;
        if(selected==='') return;
        var index=Number(selected);
        if(!scene_loaded || !RtDtState.scene.presets ||
            !RtDtState.scene.presets.camera ||
            !RtDtState.scene.presets.camera[index]) {

            camera_message('Load a scene with this camera preset first.','error');
            return;
        }
        if(running) {

            camera_message('Stop rendering or animation before changing the camera.','error');
            return;
        }
        RtDtState.scene.c.setCTransform(RtDtState.scene.presets.camera[index]);
        pixels=null;
        camera_message('Camera preset applied. Render to see the new view.','success');
        status('mainStatus','Camera preset applied. Render to see the new view.','success');
    }

    function channel_byte(id) {
        var raw=String(element(id).value).trim(), value=Number(raw);
        if (!raw || !Number.isInteger(value) || value<0 || value>255)
            throw new Error('Each RGB channel must be an integer from 0 to 255.');
        return value;
    }

    function light_hex_from_channels() {
        var channels=['lightRedChannel','lightGreenChannel','lightBlueChannel'];
        return '#'+channels.map(function(id) {
            return channel_byte(id).toString(16).padStart(2,'0');
        }).join('').toUpperCase();
    }

    function light_settings_message(message,mode) {
        var node=element('lightSettingsStatus');
        if (node) { node.textContent=message; node.className='rtdt-dialog-note '+(mode||'info'); }
    }

    function sync_light_colour(hex) {
        if (!/^#[0-9a-fA-F]{6}$/.test(hex))
            throw new Error('Enter a full 24-bit RGB colour in #RRGGBB format.');
        var canonical=hex.toUpperCase();
        element('lightColour').value=canonical.toLowerCase();
        element('lightHex').value=canonical;
        element('lightRedChannel').value=String(parseInt(canonical.slice(1,3),16));
        element('lightGreenChannel').value=String(parseInt(canonical.slice(3,5),16));
        element('lightBlueChannel').value=String(parseInt(canonical.slice(5,7),16));
        element('lightPreview').style.backgroundColor=canonical;
        light_settings_message('Ready to apply '+canonical+' to the point light.','info');
        return canonical;
    }

    function open_light_settings() {
        var light=RtDtState.scene && RtDtState.scene.l;
        var rgb=light && light.intensity ?
            rtdt_colour.to_hex(light.intensity) : '#ffffff';
        sync_light_colour(rgb);
        light_settings_message(light ?
            'Point light ready. Colour is stored as 24-bit RGB.' :
            'Load a scene before applying light settings.',light?'info':'error');
        open_dialog('lightsModal');
    }

    function apply_light() {
        if (running) {
            light_settings_message('Stop rendering or animation before changing light settings.','error');
            return;
        }
        if (!scene_loaded || !RtDtState.scene.l) {
            light_settings_message('Load a scene before applying the point-light colour.','error');
            return;
        }
        try {
            var hex=sync_light_colour(element('lightHex').value.trim());
            var selected=rtdt_colour.from_hex(hex);
            RtDtState.scene.l.intensity=colour(selected.r,selected.g,selected.b);
            pixels=null;
            status('mainStatus','Point-light colour updated: '+hex+'. Render to see the result.','success');
            close_dialog('lightsModal');
        } catch(error) {
            light_settings_message(error.message,'error');
        }
    }

    function set_light(r,g,b) {
        sync_light_colour(rtdt_colour.to_hex({r:r,g:g,b:b}));
    }

    function divide_scene() {

        if (running) {
            status('mainStatus', 'Stop rendering before rebuilding BVH.', 'error');
            return;
        }
        if (!scene_loaded) {

            status('mainStatus', 'Load a scene first.', 'error');
            return;
        }
        var threshold = Number(element('bvhThreshold').value);
        if (!isFinite(threshold) || threshold < 1 || threshold !== Math.floor(threshold)) {

            status('mainStatus', 'BVH threshold must be a positive integer.', 'error');
            return;
        }
        RtDtState.renderOptions.bvhThreshold = threshold;
        var before=count_bvh_groups(RtDtState.scene.o);
        var success=doDivide();
        var after=count_bvh_groups(RtDtState.scene.o);
        var added=Math.max(0,after-before);
        var message=success ?
            (added ? 'BVH optimised: threshold '+threshold+', '+added+' subgroup(s) created.' :
                'BVH checked: threshold '+threshold+'; no new subgroups needed.') :
            'BVH optimisation failed.';
        var indicator=element('bvhStatus');
        if (indicator) {
            indicator.textContent=message;
            indicator.className='rtdt-bvh-status '+(success?'success':'error');
        }
        status('mainStatus',message,success?'success':'error');
    }

    function cancel_render() {

        cancelled = true;
    }

    function draw_scanlines(canvas, count) {

        var context = canvas.getContext('2d');
        var start = render_index - count;
        var data = context.createImageData(WIDTH, count);

        for (var row = 0; row < count; row++) {

            for (var x = 0; x < WIDTH; x++) {

                var c = colorTo255(pixels[(start + row) * WIDTH + x]);
                var p = (row * WIDTH + x) * 4;
                data.data[p] = c.r;
                data.data[p + 1] = c.g;
                data.data[p + 2] = c.b;
                data.data[p + 3] = 255;
            }
        }

        context.putImageData(data, 0, start);
    }

    function finish_render(message, mode) {

        running = false;
        element('btnAbort').style.display = 'none';
        element('btnRender').disabled = false;
        status('renderStatus', message, mode);
        render_progress(mode === 'success' ? 100 : 0, mode === 'success');
        if (mode === 'success') workflow(3);

    }

    function start_render() {

        if (running || export_active || !scene_loaded)
            return;

        if (active_scene_assets.some(function (asset) { return asset.required && asset.status !== 'loaded'; })) {
            status('renderStatus', 'Required assets have not been resolved. Load the missing scene files before rendering.', 'error');
            return;
        }
        var width = Number(element('renderWidth').value);
        var height = Number(element('renderHeight').value);
        var depth = Number(element('renderQuality').value);
        if (width < 1 || height < 1 || depth < 1 || width !== Math.floor(width) ||
            height !== Math.floor(height) || !isFinite(width * height) ||
            width * height > 4000000) {

            status('renderStatus', 'Invalid render settings.', 'error');
            return;
        }

        var previous = RtDtState.scene.c;
        WIDTH = width;
        HEIGHT = height;
        RtDtState.scene.c = new camera(width, height, previous.fov || Math.PI / 4);
        RtDtState.scene.c.setCTransform(previous.transform);

        var canvas = element('canvas');
        canvas.width = width;
        canvas.height = height;
        var session = rtdt_job.create_session({
            sceneState:RtDtState.scene,width:width,height:height,quality:depth
        });
        pixels = session.pixels;
        render_index = 0;
        cancelled = false;
        running = true;
        element('btnRender').disabled = true;
        element('btnAbort').style.display = 'block';
        render_progress(0,true);
        viewport_meta(width+' × '+height+' · rendering');
        workflow(2);
        status('renderStatus','Rendering...','info');

        function next_batch() {

            if (cancelled) {

                session.cancel();
                pixels = null;
                finish_render('Render stopped.','info');
                return;
            }
            try {

                var progress = session.step(4);
                var count = progress.row-render_index;
                render_index = progress.row;
                draw_scanlines(canvas,count);
                render_progress(Math.round(100*render_index/height),true);
                status('renderStatus','Rendering '+
                    Math.round(100*render_index/height)+'%','info');
                if (!progress.done)
                    setTimeout(next_batch,0);
                else
                    finish_render('Render complete: '+width+' × '+height,'success');
            } catch (error) {

                pixels = null;
                finish_render('Render failed: '+error.message,'error');
            }
        }

        setTimeout(next_batch, 0);
    }

    function download_image() {

        if (typeof export_rgbap_view === 'function') {

            try {

                if (export_rgbap_view(element('exportFormat').value)) {

                    status('mainStatus','Scientific preview export started. Original RGBAP precision retained.','success');
                    return;
                }
            } catch (error) {

                status('mainStatus',error.message,'error');
                return;
            }
        }
        if (!pixels) {

            status('mainStatus', 'Render an image before exporting.', 'error');
            return;
        }
        var format = element('exportFormat').value;

        try {

            if (format === 'png')
                rtdt_image_io_browser.export_png(pixels,WIDTH,HEIGHT,packStillFilename);
            else if (format === 'jpeg')
                rtdt_image_io_browser.export_canvas(element('canvas'),format,packStillFilename);
            else if (format === 'bmp')
                rtdt_image_io_browser.export_rgb_bmp(pixels,WIDTH,HEIGHT,packStillFilename);
            else if (format === 'ppm')
                rtdt_image_io_browser.export_ppm(pixels,WIDTH,HEIGHT,packStillFilename);
            else if (format === 'c64' || format === 'ansi256' || format === 'gray8')
                rtdt_image_io_browser.export_indexed_bmp(pixels, WIDTH, HEIGHT, format);
            else
                throw new Error('Unsupported export format: ' + format);

            status('mainStatus', 'Export started: ' + format + '.', 'success');
            workflow(4);
        } catch (error) {

            status('mainStatus', error.message, 'error');
        }
    }

    function refresh_objects() {

        var select = element('materialTarget');
        if (!select)
            return;

        select.options.length = 0;
        var objects = scene_loaded && RtDtState.scene.o && RtDtState.scene.o.s ? RtDtState.scene.o.s : [];
        for (var i = 0; i < objects.length; i++) {

            var option = document.createElement('option');
            option.value = i;
            option.textContent = (i + 1) + ': ' + (objects[i].type || 'shape');
            select.appendChild(option);
        }
    }

    function import_image() {

        var file = element('imageFile').files[0];
        if (!file) {

            status('mainStatus', 'Choose an image file.', 'error');
            return;
        }
        rtdt_image_io_browser.decode_file(file, function (error, image) {

            if (error) {

                status('mainStatus', error.message, 'error');
                return;
            }

            images[file.name] = image;
            selected_image_name = file.name;
            RtDtState.scene.PPM[file.name] = image;
            element('imageInfo').textContent = file.name + ': ' +
                image.width + ' × ' + image.height + ' RGB';
            status('mainStatus', 'Image imported: ' + file.name, 'success');
        });
    }

    function apply_image() {

        var file = element('imageFile').files[0];
        var image = (file && images[file.name]) ||
            (selected_image_name && images[selected_image_name]);
        var purpose = element('imagePurpose').value;
        var target_index = Number(element('materialTarget').value);

        if (!image || !scene_loaded || !RtDtState.scene.o.s[target_index]) {

            status('mainStatus', 'Load a scene and import an image first.', 'error');
            return;
        }

        if (purpose !== 'albedo') {

            status('mainStatus', 'Normal/height map shading is not implemented yet. Image retained as an asset.', 'info');
            return;
        }

        var target = RtDtState.scene.o.s[target_index];
        if (target.type !== 'sphere' && target.type !== 'plane') {

            status('mainStatus', 'Select a sphere or plane for image mapping. Mesh UV mapping is pending.', 'error');
            return;
        }

        var mapping = target.type === 'sphere' ? spherical_map : planar_map;
        target.material.pattern = texture_pattern(texture_map(image_pattern(image), mapping));
        status('mainStatus', 'Albedo texture applied to ' + target.type + '.', 'success');
        close_dialog('imageModal');
    }

    function import_obj() {

        if (running) {
            status('mainStatus', 'Stop rendering before importing a mesh.', 'error');
            return;
        }
        var file = element('objFile').files[0];
        if (!file)
            return;

        var reader = new FileReader();
        reader.onload = function () {

            try {

                RtDtState.meshImport.objFileContents = reader.result;
                parse_obj_file();
                scene_loaded = true;
                pixels = null;
                refresh_objects();
                status('mainStatus', 'OBJ mesh imported.', 'success');
            } catch (error) {

                status('mainStatus', error.message, 'error');
            }
        };
        reader.onerror = function () {

            status('mainStatus', 'Could not read OBJ file.', 'error');
        };
        reader.readAsText(file);
    }

    function bind(id, event_name, action) {

        var node = element(id);
        if (node)
            node.addEventListener(event_name, action, false);
    }

    function close_project() {

        if(export_active) {

            status('mainStatus','Stop animation generation before closing the project.','error');
            return;
        }
        cancel_render();
        pixels = null;
        scene_loaded = false;
        repository_request++;
        scene_load_token++;
        stop_animation();
        if(animationPreview&&!previewRendering)clear_animation_preview();
        reset_bvh_status();
        show_scene_assets([], 'Load a scene to inspect its dependencies.');
        render_progress(0, false);
        viewport_meta('No scene loaded');
        workflow(0);
        phy_model = null;
        phy_animator = null;
        RtDtState.scene.o = {};
        refresh_objects();
        status('mainStatus', 'Project cleared. Load a new scene.', 'info');
    }

    function bind_menubar() {

        var menus = document.querySelectorAll('.rtdt-menu');

        function close_menus() {

            for (var i = 0; i < menus.length; i++) {

                menus[i].className = menus[i].className.replace(/\s*open\b/g, '');
                menus[i].querySelector('.rtdt-menu-toggle').setAttribute('aria-expanded', 'false');
            }
        }

        for (var i = 0; i < menus.length; i++) {

            (function (menu) {

                var toggle = menu.querySelector('.rtdt-menu-toggle');
                toggle.addEventListener('click', function (event) {

                    var was_open = /\bopen\b/.test(menu.className);
                    close_menus();
                    if (!was_open) {

                        menu.className += ' open';
                        toggle.setAttribute('aria-expanded', 'true');
                    }
                    event.stopPropagation();
                });
            }(menus[i]));
        }

        document.addEventListener('click', function (event) {

            var action = event.target.getAttribute && event.target.getAttribute('data-menu-action');
            if (!action) {

                if (!event.target.closest || !event.target.closest('.rtdt-menu'))
                    close_menus();
                return;
            }

            close_menus();
            var actions = {
                'open-obj': function () { open_import('obj','local'); },
                'open-image': function () { refresh_objects(); open_dialog('imageModal'); },
                'repo-samples': function () { open_import('scene','repo'); },
                'export': download_image,
                'close-project': close_project,
                'render': start_render,
                'stop': cancel_render,
                'bvh': divide_scene,
                'bvh-threshold': function () { element('bvhThreshold').focus(); },
                'camera': function () { open_dialog('cameraModal'); },
                'lights': open_light_settings,
                'keyboard': function () { open_dialog('keyboardModal'); },
                'contents': function () { open_dialog('keyboardModal'); },
                'select-shape': function () { refresh_objects(); open_dialog('imageModal'); },
                'bug': function () { window.open('https://github.com/inventordave2/RtDt-v3.0/issues/new', '_blank'); },
                'about': function () { open_dialog('aboutModal'); }
            };
            if (actions[action])
                actions[action]();
        }, false);

        document.addEventListener('keydown', function (event) {

            if (event.key === 'Escape')
                close_menus();
        }, false);
    }

    function update_sample_command() {

        var source=element('sceneSource').value,command='';
        if(source==='repo') {

            var selector=element('sceneRepoSelect');
            var option=selector.options[selector.selectedIndex];
            if(option) command='node cli.js --scene-file '+option.getAttribute('data-scene-path')+
                ' --width 160 --height 90 --output preview.png';
        } else if(source==='built-in') {

            command='node cli.js --scene '+element('sceneSelect').value+
                ' --width 160 --height 90 --output preview.png';
        } else if(source==='pack') {

            command=element('packSource').value==='repo'?
                'node cli.js --job '+element('packRepoSelect').value:
                'node cli.js --job path/to/project.rdt';
        } else command='node cli.js --scene-file path/to/scene.scene --output preview.png';
        element('sampleCliCommand').textContent=command;
    }

    function quick_preview() {

        if(running||export_active||element('btnQuickPreview').disabled) return;
        var button=element('btnQuickPreview');
        button.disabled=true;
        if(element('sceneSource').value!=='pack') set_resolution(160,90);
        Promise.resolve().then(load_selected_scene).then(function(ok) {

            if(!ok) return;
            var close=element('rgbapClose');
            if(close&&!close.disabled) close.click();
            start_render();
        }).catch(function(error) {

            status('sceneStatus',error.message,'error');
        }).then(function() {

            button.disabled=false;
        });
    }

    function initialise() {

        if (typeof rtdt_colour === 'undefined' || typeof initRaytracer !== 'function') {

            status('mainStatus', 'Required RtDt scripts are missing.', 'error');
            return;
        }

        /* Built-in scenes call these legacy browser hooks; this controller
           deliberately separates scene construction from user-triggered render. */
        initRaytracer(800, 600);
        element('mainStatus').style.display = 'block';
        status('mainStatus', 'RtDt ready. Load a scene to begin.', 'success');

        bind_menubar();
        workflow(0);
        set_scene_source();
        bind('btnLoadScene', 'click', load_selected_scene);
        bind('btnQuickPreview','click',quick_preview);
        function load_animation_sample(scene,physics) {

            if(running||export_active)return;
            element('sceneSource').value='repo';
            set_scene_source();
            element('sceneRepoSelect').value=scene;
            update_sample_command();
            set_resolution(160,90);
            Promise.resolve(load_selected_scene()).then(function(ok) {

                if(!ok)return;
                return fetch(physics,{cache:'no-store'}).then(function(response) {

                    if(!response.ok)throw new Error('Animation HTTP '+response.status);
                    return response.text();
                }).then(function(source) {

                    use_phy_source(source,physics);
                    var timeline=element('phyTime').closest('details');
                    if(timeline)timeline.open=true;
                    status('mainStatus','Animation sample ready. Select Render & play in the timeline.','success');
                });
            }).catch(function(error) {

                status('mainStatus',error.message,'error');
            });
        }
        bind('studioOrbitPreview','click',function() {

            load_animation_sample('scene','samples/orbit/orbit-formula.phy');
        });
        bind('studioHeadPreview','click',function() {

            load_animation_sample('lee-perry-smith-head','samples/lee-perry-smith-head/turntable.phy');
        });
        bind('studioZoom','change',function() {

            var zoom=element('studioZoom').value;
            ['canvas','rgbapCanvas'].forEach(function(id) {

                var canvas=element(id);
                if(zoom==='fit') {

                    canvas.style.width='';
                    canvas.style.maxWidth='';
                    canvas.style.maxHeight='';
                } else {

                    canvas.style.width=(canvas.width*Number(zoom)/100)+'px';
                    canvas.style.maxWidth='none';
                    canvas.style.maxHeight='none';
                }
            });
        });

        bind('btnQuickFolder','click',function() {

            element('sceneSource').value='local';
            set_scene_source();
            update_sample_command();
            element('sceneLocalFolder').click();
        });
        bind('btnQuickAP','click',function() {

            if(running||export_active) return;
            var button=element('apSampleButton');
            if(button) {

                var section=button.closest('details');
                if(section) section.open=true;
                button.click();
            }
        });
        ['sceneSource','sceneRepoSelect','sceneSelect','packSource','packRepoSelect'].forEach(function(id) {

            bind(id,'change',update_sample_command);
        });
        update_sample_command();
        // Changing a built-in selection should display the newly selected scene,
        // not leave the previous canvas image on screen.
        bind('sceneSelect','change',function () {

            if (element('sceneSource').value !== 'built-in')
                return;
            if (running || export_active) {

                status('mainStatus','Stop the current render before selecting a new scene.','error');
                return;
            }
            Promise.resolve().then(load_scene).then(function (loaded) {

                if (loaded) start_render();
            }).catch(function (error) {

                status('mainStatus',error.message,'error');
            });
        });
        bind('sceneSource', 'change', set_scene_source);
        bind('sceneLocalFolder','change',index_scene_folder);
        bind('packSource','change',set_pack_source);
        set_pack_source();
        bind('btnAssetMesh', 'click', function () { open_import('obj', element('assetDefaultSource').value); });
        bind('btnAssetTexture', 'click', function () { open_import('image', element('assetDefaultSource').value); });
        bind('btnOpenImport', 'click', function () { open_import('scene','repo'); });
        bind('btnOpenSceneFile', 'click', function () { open_import('scene',element('assetDefaultSource').value); });
        bind('btnOpenPhyFile', 'click', function () { open_import('phy',element('assetDefaultSource').value); });
        bind('btnImportSelected', 'click', import_selected_file);
        bind('importKind', 'change', update_import_fields);
        bind('importSource', 'change', update_import_fields);
        [['sceneLocalFile','sceneLocalFileName'],['sceneLocalAssets','sceneLocalAssetsName'],
            ['importLocalFile','importLocalFileName'],['imageFile','imageFileName']].forEach(function (pair) {

            bind(pair[0],'change',function () { show_selected_files(pair[0],pair[1]); });
        });
        bind('btnTimeBack', 'click', function () { step_phy_frame(-1); });
        bind('btnTimeForward', 'click', function () { step_phy_frame(1); });
        var resolutionButtons = document.querySelectorAll('[data-render-size]');
        for (var preset = 0; preset < resolutionButtons.length; preset++) {
            resolutionButtons[preset].addEventListener('click', function () {
                var parts = this.getAttribute('data-render-size').split('x');
                set_resolution(Number(parts[0]), Number(parts[1]));
            });
        }
        bind('btnLoadPhy', 'click', load_phy);
        bind('btnApplyPhy', 'click', apply_phy);
        bind('btnPlayPhy', 'click', play_animation);
        bind('btnStopPhy', 'click', stop_animation);
        bind('btnReplayPreview','click',function() {

            if(animationPreview&&!previewRendering)animationPreview.replay();
        });
        bind('btnPausePreview','click',function() {

            if(animationPreview)animationPreview.pause();
        });
        bind('animationPreviewSeek','input',function() {

            if(animationPreview&&!previewRendering)animationPreview.seek(Number(this.value));
        });
        bind('btnSavePreview','click',function() {

            try {

                if(animationPreview)animationPreview.download();
            } catch(error) {

                playback_status(error.message,'error');
            }
        });
        bind('btnClosePreview','click',function() {

            if(!previewRendering)clear_animation_preview();
        });
        bind('btnExportPhy','click',start_batch);
        bind('btnCancelExportPhy','click',cancel_batch);
        bind('phyExportDestination','change',cloud_destination_changed);
        bind('btnConnectPhyCloud','click',connect_cloud_account);
        cloud_destination_changed();
        bind('btnRender', 'click', start_render);
        bind('btnAbort', 'click', cancel_render);
        bind('btnUpdateCamera', 'click', change_camera);
        bind('btnOpenCamera', 'click', function () { open_dialog('cameraModal'); });
        bind('btnCreateCameraPath','click',create_camera_path);
        bind('btnSampleCameraPath','click',sample_camera_path);
        bind('cameraPathPoints','input',function() {

            cameraPath=null;
            element('btnSampleCameraPath').disabled=true;
            camera_message('Path changed. Validate it before sampling.','info');
        });
        ['cameraPathFps','cameraPathDuration','cameraPathClosed'].forEach(function(id) {

            bind(id,'change',function() {

            cameraPath=null;
            element('btnSampleCameraPath').disabled=true;
                camera_message('Path settings changed. Revalidate the path.','info');
            });
        });
        bind('btnOpenLights', 'click', open_light_settings);
        bind('btnOpenImage', 'click', function () { refresh_objects(); open_dialog('imageModal'); });
        bind('btnShowKeyboard', 'click', function () { open_dialog('keyboardModal'); });
        bind('btnBVH', 'click', divide_scene);
        bind('cameraPreset', 'change', camera_preset);
        bind('btnApplyLight', 'click', apply_light);
        bind('lightColour', 'input', function () {
            try { sync_light_colour(element('lightColour').value); }
            catch(error) { light_settings_message(error.message,'error'); }
        });
        bind('lightHex', 'change', function () {
            try { sync_light_colour(element('lightHex').value.trim()); }
            catch(error) { light_settings_message(error.message,'error'); }
        });
        ['lightRedChannel','lightGreenChannel','lightBlueChannel'].forEach(function(id) {
            bind(id,'change',function() {
                try { sync_light_colour(light_hex_from_channels()); }
                catch(error) { light_settings_message(error.message,'error'); }
            });
        });
        bind('btnImportImage', 'click', import_image);
        bind('btnApplyImage', 'click', apply_image);
        bind('objFile', 'change', import_obj);
        bind('btnDownload', 'click', download_image);
        bind('lightWhite', 'click', function () { set_light(1, 1, 1); });
        bind('lightWarm', 'click', function () { set_light(1, 0.88, 0.67); });
        bind('lightRed', 'click', function () { set_light(1, 0.2, 0.2); });
        bind('lightGreen', 'click', function () { set_light(0.2, 1, 0.35); });
        bind('lightBlue', 'click', function () { set_light(0.25, 0.45, 1); });

        var closers = document.querySelectorAll('[data-close-dialog]');
        for (var i = 0; i < closers.length; i++) {

            closers[i].addEventListener('click', function () {

                close_dialog(this.getAttribute('data-close-dialog'));
            });
        }

        document.addEventListener('keydown', function (event) {

            var tag = (event.target.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select')
                return;
            if (event.key === 'r' || event.key === 'R')
                start_render();
            else if (event.key === 's' || event.key === 'S')
                cancel_render();
            else if (event.key === '?')
                open_dialog('keyboardModal');
            else if (event.key === 'Escape') {

                close_dialog('keyboardModal');
                close_dialog('cameraModal');
                close_dialog('lightsModal');
                close_dialog('imageModal');
                close_dialog('importModal');
            }
        });
    }

    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', initialise);
    else
        initialise();

    return {open_import: open_import, import_selected_file: import_selected_file,
        set_scene_source: set_scene_source, load_selected_scene: load_selected_scene,
        scene_assets: scene_assets,
        load_scene: load_scene, load_phy: load_phy, apply_phy: apply_phy,
        load_repository_sample: load_repository_sample,
        start_render: start_render,
        cancel_render: cancel_render, set_resolution: set_resolution,
        play_animation: play_animation, stop_animation: stop_animation,
        start_batch: start_batch, cancel_batch: cancel_batch,
        step_phy_frame: step_phy_frame, import_image: import_image,
        apply_image: apply_image, apply_light: apply_light,
        divide_scene: divide_scene};
}());

/* Legacy built-in scene constructors still call these two functions.
 * They intentionally do not initiate a second render.
 */
function prepCanvas() {}
function renderImage() {}
