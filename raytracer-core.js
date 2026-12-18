// raytracer-core.js
// Shared rendering logic - works in Node.js and Browser
// NO DOM calls, NO Canvas context, NO Browser APIs

var CANVAS_WIDTH = 500, CANVAS_HEIGHT = 281.25;
var WIDTH = CANVAS_WIDTH;
var HEIGHT = Math.round(CANVAS_HEIGHT);
var BGCOLOR = "#2222cc";
// Ray misses are handled by color_at(), not by replacing black pixels.

/** RtDt runtime state.
 * All mutable data belongs to one named owner; call resetScene() between jobs.
 * Scene geometry, import bookkeeping and render controls are distinct.
 */
function createRtDtSceneState() {
    return {
        PPM: Object.create(null), f: [], v: [], vn: [], vt: [], g: [],
        o: {}, cache: {}, c: null, l: null, background: colour(0,0,0),
        presets: {camera: [], lights: [], scenes: []}
    };
}
var RtDtState = {
    scene: createRtDtSceneState(),
    meshImport: {
        x_min: Infinity, x_max: -Infinity, y_min: Infinity, y_max: -Infinity,
        z_min: Infinity, z_max: -Infinity,
        objFileContents: '', f_begins: 0, v_begins: 0, vn_begins: 0, vt_begins: 0
    },
    renderOptions: {bvhThreshold: 100},
    resetScene: function () {
        this.scene = createRtDtSceneState();
        this.meshImport = {
            x_min: Infinity, x_max: -Infinity, y_min: Infinity, y_max: -Infinity,
            z_min: Infinity, z_max: -Infinity,
            f_begins: 0, v_begins: 0, vn_begins: 0, vt_begins: 0
        };
        this.renderOptions.bvhThreshold = 100;
        return this.scene;
    }
};

var selectedLightColour;

function applySelectedLightColour() {
	if (selectedLightColour && RtDtState.scene.l)
		RtDtState.scene.l.intensity = selectedLightColour;
}

function selectLightColour(r, g, b) {
	selectedLightColour = colour(r, g, b);
	applySelectedLightColour();
	
	if (typeof renderImage === "function")
		renderImage();
}

/** Initialization function - Call this to set up the raytracer */
function initRaytracer(width, height) {
	WIDTH = width || CANVAS_WIDTH;
	HEIGHT = height || Math.round(CANVAS_HEIGHT);
	
	RtDtState.scene.background = colour(0,0,0);
	RtDtState.scene.c = new camera(WIDTH, HEIGHT, (Math.PI/4));
	RtDtState.scene.l = new point_light(point(-20, 20, 40), colour(1,1,1));
	
	// Initialize camera presets
	RtDtState.scene.presets.camera = [];
	RtDtState.scene.presets.camera.push(view_transform(point(0,0,20), point(0,0,0), vector(0,1,0)));
	RtDtState.scene.presets.camera.push(view_transform(point(0,5,8), point(0,1,0), vector(0,1,0)));
	RtDtState.scene.presets.camera.push(view_transform(point(25,0, 25), point(0,10,0), vector(0,1,0)));
}

/** PURE RENDERING LOGIC */

function scene() {
	let o = group();
	for (let i = 0; i < arguments.length; i++)
		o.addChild(arguments[i]);
	
	return RtDtState.scene.o = o;
}

function doDivide() {
	try {
		RtDtState.scene.o.divide(RtDtState.renderOptions.bvhThreshold);
		return true;
	} catch(e) {
		return false;
	}
}

// Compatibility rendering adapter. Each new request cancels the previous session.
var g_pixels = [];
var activeRenderSession = null;
var to = null;

function render(c,w,remaining) {

    if (activeRenderSession)
        activeRenderSession.cancel();
    if (to !== null) {

        clearTimeout(to);
        to = null;
    }
    g_pixels = [];
    var sceneState = {c:c,o:{s:w.objects},l:w.light,background:w.background};
    var session = rtdt_job.create_session({
        sceneState:sceneState,camera:c,width:WIDTH,height:HEIGHT,
        quality:remaining || 1
    });
    activeRenderSession = session;
    console.time('render');

    function advance() {

        if (activeRenderSession !== session)
            return;
        var result = session.step(1);
        if (result.done) {

            g_pixels = session.pixels;
            activeRenderSession = null;
            to = null;
            console.timeEnd('render');
            return;
        }
        to = setTimeout(advance,0);
    }
    advance();
}

// Synchronous render (for Node.js CLI, no UI blocking needed)
function renderSceneSync(world, camera, renderQuality) {
	console.log("Rendering " + WIDTH + "x" + HEIGHT + "...");
	console.time("render");
	
	var pixels = rtdt_render_core.render_pixels(
        world, camera, WIDTH, HEIGHT, renderQuality || 1);
	
	console.timeEnd("render");
	console.log("Render complete");
	
	return pixels;
}

/** Helper: Convert color to 0-255 range */
function convert(c) {
	var red = c.r;
	var green = c.g;
	var blue = c.b;
	
	if (red>1)
		red = 1;
	
	if (green>1)
		green = 1;
	
	if (blue>1)
		blue = 1;
	
	if (red<0)
		red = 0;
	
	if (green<0)
		green = 0;
	
	if (blue<0)
		blue = 0;
	
	red = Math.floor(255*red);
	green = Math.floor(255*green);
	blue = Math.floor(255*blue);
	
	red = rgbToHex(red);
	blue = rgbToHex(blue);
	green = rgbToHex(green);
	
	return { x: red, y: green, z: blue };
}

function rgbToHex(rgb) { 
	var hex = rgb.toString(16);
	if (hex.length < 2)
		hex = "0" + hex;
	return hex;
}

/** Helper: Get pixel data for export (e.g., PPM) */
function colorTo255(c) {
	return {
		r: Math.floor(Math.max(0, Math.min(1, c.r)) * 255),
		g: Math.floor(Math.max(0, Math.min(1, c.g)) * 255),
		b: Math.floor(Math.max(0, Math.min(1, c.b)) * 255)
	};
}

/** Utility: Reset rendering state */
function resetRenderingState() {

    if (activeRenderSession) {

        activeRenderSession.cancel();
        activeRenderSession = null;
    }
    g_pixels = [];
    RtDtState.scene.PPM = Object.create(null);
    if (to !== null) {

        clearTimeout(to);
        to = null;
    }
}
