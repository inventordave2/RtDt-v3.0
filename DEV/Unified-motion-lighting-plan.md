# Unified motion, camera and lighting architecture

Status: design following source review; no new runtime capability is claimed here.

## Current implementation

- rtdt_flightpath.js creates open or closed piecewise-linear paths with explicit duration independent of FPS (legacy default timing remains). AetherOre evaluates the expansion envelope. to_phy targets an object position track.
- rtdt_aetherore.js evaluates formulas and keyframes for position, rotation, scale and shear. create_animator composes original shape transforms with evaluated poses. The current binding table in rtdt_job.animation_bindings contains only scene shapes.
- The WebApp camera dialog samples a path manually, applies a fixed target and FOV through view_transform, and can render a still. It does not register a camera track with the animation executor.
- rtdt_job.render_animation evaluates the animator at index/FPS before rendering each frame. Node and browser share this executor.
- rtdt_render_core.create_world assigns one light from sceneState.l. shade_hit calls is_shadowed once towards w.light.position and lighting once. Point lighting computes Phong ambient/diffuse/specular; reflection and refraction are separate recursive terms.
- Browser camera recreation now uses fov. Avoid bindings to stale camera instances when resolution changes.
- Scientific AP still rendering has its own numerical backend and currently supports only point lighting. It must not silently accept unsupported light or motion definitions.

## Proposed shared contracts

Trajectory geometry is independent of scene entity type. Path timing (duration and source timestamps), output FPS, open/closed behavior, interpolation, origin and expansion are separate settings. Preserve current periodic defaults for existing API calls. Position and orientation are distinct: support fixed look-at target, target track or explicit orientation. Reject zero-length viewing directions and parallel up vectors. Camera path positions are world-space by default.

Extend AetherOre with typed target bindings rather than manufacturing dummy shapes for cameras/lights. Keep old object tracks compatible. A binding reads baseline state, applies a validated pose to the current scene entity, and resets. Shape transforms remain existing matrix operations; camera poses use view_transform/inverse of camera-to-world; light pose updates emitter position and orientation. Resolve current camera dynamically after resolution changes. Use a common time sample for all tracks before every still/frame render. Validate all tracks before applying any pose.

A possible .phy extension, subject to schema tests, is:
~~~json
{
  "version": 1,
  "timeline": {"fps": 24, "duration": 8},
  "camera": {
    "motion": {
      "position": ["8*sin(t*2*pi/8)", "3+t/8", "-8*cos(t*2*pi/8)"],
      "target": [0,0,0],
      "up": [0,1,0]
    }
  },
  "lights": [
    {"id":"key", "motion":{"position":[-4,"6+sin(t)",-5]}}
  ]
}
~~~
This is illustrative proposed syntax; use a declared pi parameter or add a documented constant before enabling this example. Existing objects remain in objects. Camera and light channels need explicit validation rather than silent ignore.

## Fixed-position rotating scene eye

"Helicopter" describes virtual camera motion only; no helicopter mesh or geometry is required. A camera may stay at a fixed world-space from position and rotate its viewing direction around an explicit orthogonal cameraUp axis. This is a rotational view-path, not a translational flightpath.

Given a unit axis U, choose an initial unit forward F0 perpendicular to U. The caller can supply initialForward (validate it), or choose a documented deterministic default by projecting the least-aligned world basis axis onto the plane normal to U, with a fixed tie order. A starting direction or phase is required for user-controlled azimuth; from and cameraUp alone do not uniquely define it.

Use the existing vector operations: F(t) = F0*cos(theta(t)) + cross(U,F0)*sin(theta(t)); to(t) = from(t) + distance*F(t), where distance is any positive value for a pure direction. The orientation uses the existing camera view transformation, with cameraUp perpendicular to F(t). AetherOre evaluates theta(t), from(t), or axis tracks at the same absolute time. For a fixed axis, this generates an exact circular directional path without storing a set of polygonal samples. A full revolution in duration T uses theta(t)=2*pi*t/T. A nonzero sweep or nonuniform angle function can be used for scanning. No preceding frame is required to recover any pose.

Proposed camera inputs distinguish explicit cameraUp, derived referenceUp, and roll. World +Y remains the implicit global vertical. Reject incompatible constraints rather than letting declaration order determine orientation. If cameraUp and referenceUp are both present, either explicitly select the reference as measurement-only or reject the combination. A shape's transformed local up may supply referenceUp through a dependency-checked relationship; it is not necessarily orthogonal to the eye's forward direction. Rotation references exclude shear and nonuniform scale by default.

The directional-path generator should be shared with orientable lights or objects, not implemented in the browser controller. Both from and to may be generated or scripted independently. This is a proposed extension, not current executable .phy syntax.

## One lighting model

Point, rectangle area and spherical emitters share an emitter contract: ID, type, position/pose, RGB intensity, sampling configuration. The existing point-light constructor remains a compatible adapter. A point emitter yields one position and weight 1. An area emitter yields stratified rectangle samples. A sphere emitter yields deterministic equal-area sphere samples (or a properly weighted visible-solid-angle sampler in a later physical model). Use a common direct illumination and shadow routine for all samples; do not introduce separate raytracers.

Preserve legacy point lighting exactly for one point light. Compute albedo once per hit. Ambient is not multiplied by the sample count; combine weighted diffuse/specular terms with sample-specific occlusion. Normalize weights for the initial legacy-compatible Phong model, explicitly distinguishing it from physical radiance integration, cosine emission and inverse-square attenuation. Add physical intensity units/BRDF later as an explicit model rather than silently changing existing scenes. Reflection/refraction recursion executes once per hit, not once per emitter sample. Each shadow ray uses its sample distance and the existing casts_shadow filtering. Deterministic sample positions are precomputed per emitter pose/frame, not allocated repeatedly per pixel. No sampling overhead for the ordinary point-light fast path beyond dispatch.

An optional luminous sphere mesh is separate from an abstract sphere emitter: visible emission, occlusion and emissive geometry need explicit semantics to avoid self-shadowing. Directional variation or per-sample RGB (disco-ball style) can extend the sample contract without altering shading architecture.

Use legacy scene.light for backward compatibility, and a validated scene.lights array for multiple emitters. Define precedence by rejecting simultaneous light and lights in new scenes. Keep a compatibility adapter for existing UI and built-in scenes. AP backend can implement the same conceptual contract later; reject unsupported definitions in the meantime.

## Implementation order and acceptance

1. Extend trajectory timing/open paths and add regression tests for duration, endpoints, cycles, FPS independence and fixed targets.
2. Extend shared AetherOre binding/validation to camera and lights; verify CLI frame selection, browser playback, export, reset, FOV preservation, object track compatibility and changing resolution. Add a helicopter-style camera path sample and .rdt job.
3. Extract direct-light sample/shadow evaluation without changing legacy point results. Compare existing deterministic PNG hashes and benchmark overhead.
4. Add deterministic rectangle and sphere emitters, shared parser, multiple-light support and light-motion tracks. Verify hard shadows, partial occlusion, unobstructed samples, weight normalization, colour, orientation, degenerate limits and cross-runtime PNG equality.
5. Add static and moving light samples with identical scenes, document the CPU cost per sample, expose thin WebApp controls and CLI/pack recipes.
6. Update Guide/AetherOre.md, Guide/Scene-files.md and Guide/Sample-scenes.md only as implemented. Video match-move remains an optional trajectory provider, not a parallel animation engine.

Related: [Video match-move plan](Video-matchmove-flightpath-plan.md).
