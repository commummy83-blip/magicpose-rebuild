// window._emscriptenModule = Module;
// window.ccall = Module.ccall;
// window.cwrap = Module.cwrap;

function initWasmFunctions() {
  window.Module = Module;
  window.wasm = {
    getValue: Module.getValue, // address, type

    Undo: Module.cwrap("Undo", "void", []),
    Redo: Module.cwrap("Redo", "void", []),
    PushFingerHistory: Module.cwrap("PushFingerHistory", "void", []),

    AddModel: Module.cwrap("AddModel", "void", ["string"]),
    AddProp: Module.cwrap("AddProp", "void", ["string"]),
    Remove: Module.cwrap("Remove", "void", []),
    ChangeModel: Module.cwrap("ChangeModel", "void", ["string"]),
    ResetPose: Module.cwrap("ResetPose", "void", []),

    Duplicate: Module.cwrap("Duplicate", "void", []),

    SetGridLines: Module.cwrap("SetGridLines", "void", ["number"]),
    GetGridLines: Module.cwrap("GetGridLines", "number", []),
    SetSky: Module.cwrap("SetSky", "void", ["number"]),
    GetSky: Module.cwrap("GetSky", "number", []),
    SetUnderwear: Module.cwrap("SetUnderwear", "void", ["number"]),
    GetUnderwear: Module.cwrap("GetUnderwear", "number", []),
    SetPreviewMode: Module.cwrap("SetPreviewMode", "void", ["number"]),
    GetPreviewMode: Module.cwrap("GetPreviewMode", "number", []),

    Lock: Module.cwrap("Lock", "void", ["number"]),
    GetLocked: Module.cwrap("GetLocked", "number", []),

    SetScale: Module.cwrap("SetScale", "void", ["number"]),
    GetScale: Module.cwrap("GetScale", "number", []),

    SetPropScale: Module.cwrap("SetPropScale", "void", [
      "number",
      "number",
      "number",
    ]),
    GetPropScale: Module.cwrap(
      "GetPropScale",
      "number", // address to array of 3 float
      []
    ),

    SetManipulatorMode: Module.cwrap("SetManipulatorMode", "void", ["number"]),
    GetManipulatorMode: Module.cwrap("GetManipulatorMode", "number", []),

    SetObjectPos: Module.cwrap("SetObjectPos", "void", [
      "number",
      "number",
      "number",
    ]),
    GetObjectPos: Module.cwrap(
      "GetObjectPos",
      "number", // address to array of 3 float
      []
    ),

    GetRotAxes: Module.cwrap("GetRotAxes", "void", [
      "number",
      "number",
      "number",
    ]),
    RotateAlongAxis: Module.cwrap(
      "RotateAlongAxis",
      "void",
      ["number", "number"] // axisIdx, dt
    ),

    ToggleHandMode: Module.cwrap("ToggleHandMode", "void", ["number"]),
    GetFingerMode: Module.cwrap("GetFingerMode", "number", []),
    GetFingerAmountCurl: Module.cwrap("GetFingerAmountCurl", "void", [
      "number",
      "number",
    ]),
    MoveFinger: Module.cwrap("MoveFinger", "void", ["number", "number"]),
    ApplyLeftHandPose: Module.cwrap("ApplyLeftHandPose", "void", ["number"]),
    ApplyRightHandPose: Module.cwrap("ApplyRightHandPose", "void", ["number"]),
    ApplyBodyPose: Module.cwrap("ApplyBodyPose", "void", ["number"]),

    SetPerspective: Module.cwrap("SetPerspective", "void", ["number"]),
    GetPerspective: Module.cwrap("GetPerspective", "number", []),
    FrameSelected: Module.cwrap("FrameSelected", "void", []),
    SetView: Module.cwrap("SetView", "void", ["number"]),
    SetBrightness: Module.cwrap("SetBrightness", "void", ["number"]),
    GetBrightness: Module.cwrap("GetBrightness", "number", []),
    SetGIStrength: Module.cwrap("SetGIStrength", "void", ["number"]),
    GetGIStrength: Module.cwrap("GetGIStrength", "number", []),

    SetMaterialColor: Module.cwrap("SetMaterialColor", "void", [
      "number",
      "number",
      "number",
    ]),
    GetMaterialColor: Module.cwrap(
      "GetMaterialColor",
      "number", // address to array of 3 float
      []
    ),
    SetHairMaterialColor: Module.cwrap("SetHairMaterialColor", "void", [
      "number",
      "number",
      "number",
    ]),
    GetHairMaterialColor: Module.cwrap(
      "GetHairMaterialColor",
      "number", // address to array of 3 float
      []
    ),

    AddHair: Module.cwrap("AddHair", "void", ["string"]),
    RemoveHair: Module.cwrap("RemoveHair", "void", []),

    GetSelectedPart: Module.cwrap("GetSelectedPart", "number", []),

    GetControlDOF: Module.cwrap("GetControlDOF", "number", []),

    Resize: Module.cwrap("Resize", "void", ["number", "number"]),
  };

  if (typeof Module._SetBodyMorph === "function" && typeof Module._GetBodyMorph === "function") {
    window.wasm.SetBodyMorph = Module.cwrap("SetBodyMorph", "void", ["number", "number"]);
    window.wasm.GetBodyMorph = Module.cwrap("GetBodyMorph", "number", ["number"]);
  }

  let bodyPartMorphValues = Array(9).fill(0);
  let bodyMorphProfile = 0;
  let bodyMorphTargetProfile = 0;
  let bodyMorphTargetSignature = null;
  let bodyMorphLockRequested = false;
  let bodyMorphActiveProgram = null;
  const bodyMorphLocations = new WeakMap();
  const contourPrograms = new WeakMap();
  // Vertex buffer byte lengths from the six bundled character meshes.
  const profileBySize = new Map([
    [822172, 0], [971308, 1], [985816, 2], [1097616, 3], [1929148, 4], [967772, 5],
  ]);
  const meshProfiles = new WeakMap();
  function meshProfile(gl, program) {
    const position = gl.getAttribLocation(program, "inPosition");
    if (position < 0) return null;
    const buffer = gl.getVertexAttrib(position, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
    if (!buffer) return null;
    if (!meshProfiles.has(buffer)) {
      const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const size = gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE);
      gl.bindBuffer(gl.ARRAY_BUFFER, previous);
      meshProfiles.set(buffer, profileBySize.get(size) ?? null);
    }
    return meshProfiles.get(buffer);
  }
  const applyBodyMorphForDraw = (gl, program) => {
    const signature = bodyMorphRootSignature(gl, program, bodyMorphLocations);
    const isContour = isBodyMorphContourProgram(gl, program, contourPrograms);
    if (bodyMorphLockRequested && isContour && signature) {
      bodyMorphTargetProfile = meshProfile(gl, program) ?? bodyMorphTargetProfile;
      bodyMorphTargetSignature = signature;
      bodyMorphLockRequested = false;
      window.bodyMorphTargetStatus = "locked";
      window.dispatchEvent(new CustomEvent("poser-morph-locked", { detail: bodyMorphTargetProfile }));
    }
    const isTarget = signature && bodyMorphTargetSignature && signature.every((value, index) => Math.abs(value - bodyMorphTargetSignature[index]) < 0.0001);
    const enabled = isTarget && meshProfile(gl, program) === bodyMorphTargetProfile;
    applyBodyMorphUniform(gl, program, bodyPartMorphValues, bodyMorphTargetProfile, Boolean(enabled), bodyMorphLocations);
  };
  window.bodyMorphTargetStatus = "unlocked";
  window.getBodyPartMorphValues = function () {
    return bodyPartMorphValues.slice();
  };
  window.setBodyPartMorphValues = function (values) {
    bodyPartMorphValues = Array.from({ length: 9 }, (_, index) => Math.max(-1, Math.min(1, Number(values[index]) || 0)));
    // Uniforms are uploaded at draw time after the selected mesh is bound.
  };
  window.setBodyMorphProfile = function (profile) {
    bodyMorphProfile = Math.max(0, Math.min(5, Math.round(Number(profile) || 0)));
    if (bodyMorphLockRequested) bodyMorphTargetProfile = bodyMorphProfile;
  };
  window.lockBodyMorphToSelected = function (profile = bodyMorphProfile) {
    bodyMorphTargetProfile = Math.max(0, Math.min(5, Math.round(Number(profile) || 0)));
    bodyMorphTargetSignature = null;
    bodyMorphLockRequested = true;
    window.bodyMorphTargetStatus = "waiting";
  };
  window.getBodyMorphTargetStatus = function () {
    return window.bodyMorphTargetStatus;
  };
  window.initBodyMorphShaderBridge = function () {
    const gl = Module.ctx;
    if (!gl) return false;
    if (gl.__bodyMorphBridgeInstalled) return true;

    const originalUseProgram = gl.useProgram.bind(gl);
    gl.useProgram = function (program) {
      bodyMorphActiveProgram = program;
      originalUseProgram(program);
    };
    for (const method of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
      if (typeof gl[method] !== "function") continue;
      const originalDraw = gl[method].bind(gl);
      gl[method] = function (...args) {
        const program = gl.getParameter(gl.CURRENT_PROGRAM) || bodyMorphActiveProgram;
        if (program) applyBodyMorphForDraw(gl, program);
        return originalDraw(...args);
      };
    }
    gl.__bodyMorphBridgeInstalled = true;
    return true;
  };

  var canvas = document.getElementById("canvas");
  // canvas.onresize = function() {
  window.onresize = function () {
    // window.wasm.Resize(canvas.width, canvas.height);
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    if (window.wasmReady) {
      window.wasm.Resize(window.innerWidth, window.innerHeight);
    }
  };
  window.initBodyMorphShaderBridge();
}

function bodyMorphRootSignature(gl, program, locations) {
  let uniformLocations = locations.get(program);
  if (uniformLocations === undefined) {
    uniformLocations = {
      rootRotation: gl.getUniformLocation(program, "boneTransforms1[0]"),
      rootTranslation: gl.getUniformLocation(program, "boneTransforms2[0]"),
      parts0: gl.getUniformLocation(program, "bodyPartMorphs0"),
      parts1: gl.getUniformLocation(program, "bodyPartMorphs1"),
      parts2: gl.getUniformLocation(program, "bodyPartMorphs2"),
      enabled: gl.getUniformLocation(program, "bodyMorphEnabled"),
      profile: gl.getUniformLocation(program, "bodyMorphProfile"),
    };
    locations.set(program, uniformLocations);
  }
  if (uniformLocations.rootRotation === null || uniformLocations.rootTranslation === null) return null;
  const rotation = gl.getUniform(program, uniformLocations.rootRotation);
  const translation = gl.getUniform(program, uniformLocations.rootTranslation);
  if (!rotation || !translation) return null;
  return [...Array.from(rotation).slice(0, 4), ...Array.from(translation).slice(0, 4)];
}

function isBodyMorphContourProgram(gl, program, cache) {
  const cached = cache.get(program);
  if (cached !== undefined) return cached;
  const isContour = (gl.getAttachedShaders(program) || []).some((shader) => {
    if (gl.getShaderParameter(shader, gl.SHADER_TYPE) !== gl.VERTEX_SHADER) return false;
    const source = gl.getShaderSource(shader) || "";
    return source.includes("0.05 * (morphNormal") || source.includes("0.05 * (inNormal");
  });
  cache.set(program, isContour);
  return isContour;
}

function applyBodyMorphUniform(gl, program, values, profile, enabled, locations) {
  let uniformLocations = locations.get(program);
  if (uniformLocations === undefined) {
    uniformLocations = {
      parts0: gl.getUniformLocation(program, "bodyPartMorphs0"),
      parts1: gl.getUniformLocation(program, "bodyPartMorphs1"),
      parts2: gl.getUniformLocation(program, "bodyPartMorphs2"),
      enabled: gl.getUniformLocation(program, "bodyMorphEnabled"),
      profile: gl.getUniformLocation(program, "bodyMorphProfile"),
    };
    locations.set(program, uniformLocations);
  }
  if (uniformLocations.parts0 !== null) gl.uniform4f(uniformLocations.parts0, values[0], values[1], values[2], values[3]);
  if (uniformLocations.parts1 !== null) gl.uniform4f(uniformLocations.parts1, values[4], values[5], values[6], values[7]);
  if (uniformLocations.parts2 !== null) gl.uniform4f(uniformLocations.parts2, values[8], 0, 0, 0);
  if (uniformLocations.enabled !== null) gl.uniform1f(uniformLocations.enabled, enabled ? 1 : 0);
  if (uniformLocations.profile !== null) gl.uniform1f(uniformLocations.profile, profile);
}

window.initWasmFunctions = initWasmFunctions;
