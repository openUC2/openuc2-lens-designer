import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import initOpenCascade from "opencascade.js/dist/opencascade.full.js";

// ─── DOM REFS ────────────────────────────────────────────────────────
const loadingOverlay = document.getElementById("loading-overlay");
const loadingText    = document.getElementById("loading-text");
const processingOvl  = document.getElementById("processing-overlay");
const statusDot      = document.getElementById("status-dot");
const statusTextEl   = document.getElementById("status-text");
const errorLog       = document.getElementById("error-log");
const btnGenerate    = document.getElementById("btn-generate");
const btnReset       = document.getElementById("btn-reset");
const btnExportStep  = document.getElementById("btn-export-step");
const btnExportStl   = document.getElementById("btn-export-stl");
const btnFit         = document.getElementById("btn-fit");
const btnWireframe   = document.getElementById("btn-wireframe");
const infoBadge      = document.getElementById("info-badge");

const paramRadius    = document.getElementById("param-radius");
const paramThickness = document.getElementById("param-thickness");
const paramDiameter  = document.getElementById("param-diameter");
const paramAxisHole  = document.getElementById("param-axis-hole");
const paramAxisDia   = document.getElementById("param-axis-dia");
const paramZOffset   = document.getElementById("param-z-offset");
const paramFilename  = document.getElementById("param-filename");

function setStatus(text, type) {
  statusTextEl.textContent = text;
  statusDot.className = "dot " + (type || "");
}

function showError(msg) {
  errorLog.style.display = "block";
  errorLog.textContent = msg;
}

// ─── THREE.JS SETUP ─────────────────────────────────────────────────
const canvas   = document.getElementById("three-canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setClearColor(0x0e1117, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;

const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
camera.position.set(40, 30, 50);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// Lights
scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const d1 = new THREE.DirectionalLight(0xffffff, 1.0);  d1.position.set(50, 80, 60);  scene.add(d1);
const d2 = new THREE.DirectionalLight(0x88aaff, 0.4);  d2.position.set(-40, 20, -30); scene.add(d2);
const d3 = new THREE.DirectionalLight(0xffaa88, 0.2);  d3.position.set(0, -50, 20);  scene.add(d3);

// Grid + Axes
const grid = new THREE.GridHelper(100, 50, 0x1a2030, 0x141a24);
grid.position.y = -0.01;
scene.add(grid);
scene.add(new THREE.AxesHelper(15));

let currentMesh   = null;
let wireframeMode = false;

function resize() {
  const p = canvas.parentElement;
  renderer.setSize(p.clientWidth, p.clientHeight);
  camera.aspect = p.clientWidth / p.clientHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

(function loop() {
  requestAnimationFrame(loop);
  controls.update();
  renderer.render(scene, camera);
})();

function fitCamera(mesh) {
  if (!mesh) return;
  const box = new THREE.Box3().setFromObject(mesh);
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  const d = Math.max(s.x, s.y, s.z) / (2 * Math.tan((camera.fov / 2) * Math.PI / 180)) * 1.8;
  camera.position.set(c.x + d * 0.5, c.y + d * 0.4, c.z + d * 0.7);
  controls.target.copy(c);
  controls.update();
}

function makeMaterial() {
  return wireframeMode
    ? new THREE.MeshBasicMaterial({ color: 0x58a6ff, wireframe: true })
    : new THREE.MeshPhysicalMaterial({
        color: 0x9aa8b8, metalness: 0.55, roughness: 0.35,
        clearcoat: 0.1, side: THREE.DoubleSide,
      });
}

// ─── OCC shape → Three.js mesh ──────────────────────────────────────
function displayShape(oc, shape) {
  if (currentMesh) {
    scene.remove(currentMesh);
    currentMesh.geometry.dispose();
    currentMesh.material.dispose();
    currentMesh = null;
  }

  new oc.BRepMesh_IncrementalMesh_2(shape, 0.1, false, 0.3, false);

  const verts = [], norms = [], idx = [];
  let vOff = 0;

  const exp = new oc.TopExp_Explorer_2(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );

  while (exp.More()) {
    const face = oc.TopoDS.Face_1(exp.Current());
    const loc  = new oc.TopLoc_Location_1();
    const hTri = oc.BRep_Tool.Triangulation(face, loc, 0);

    if (!hTri.IsNull()) {
      const tri  = hTri.get();
      const nN   = tri.NbNodes();
      const nT   = tri.NbTriangles();
      const trsf = loc.Transformation();

      for (let i = 1; i <= nN; i++) {
        const p = tri.Node(i).Transformed(trsf);
        verts.push(p.X(), p.Y(), p.Z());
        p.delete();
      }

      const nn = Array.from({ length: nN }, () => new THREE.Vector3());
      const orient = face.Orientation_1();

      for (let i = 1; i <= nT; i++) {
        const t = tri.Triangle(i);
        let a = t.Value(1), b = t.Value(2), c = t.Value(3);
        if (orient === oc.TopAbs_Orientation.TopAbs_REVERSED) [b, c] = [c, b];
        idx.push(vOff + a - 1, vOff + b - 1, vOff + c - 1);

        const ia = (vOff + a - 1) * 3, ib = (vOff + b - 1) * 3, ic = (vOff + c - 1) * 3;
        const va = new THREE.Vector3(verts[ia], verts[ia + 1], verts[ia + 2]);
        const vb = new THREE.Vector3(verts[ib], verts[ib + 1], verts[ib + 2]);
        const vc = new THREE.Vector3(verts[ic], verts[ic + 1], verts[ic + 2]);
        const fn = new THREE.Vector3().crossVectors(
          new THREE.Vector3().subVectors(vb, va),
          new THREE.Vector3().subVectors(vc, va)
        ).normalize();
        nn[a - 1].add(fn);
        nn[b - 1].add(fn);
        nn[c - 1].add(fn);
      }
      for (let i = 0; i < nN; i++) {
        nn[i].normalize();
        norms.push(nn[i].x, nn[i].y, nn[i].z);
      }
      vOff += nN;
    }
    exp.Next();
  }
  exp.delete();

  if (!verts.length) { console.warn("Empty tessellation"); return; }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal",   new THREE.Float32BufferAttribute(norms, 3));
  geo.setIndex(idx);

  currentMesh = new THREE.Mesh(geo, makeMaterial());
  scene.add(currentMesh);
  fitCamera(currentMesh);
}

// ─── INIT OPENCASCADE ────────────────────────────────────────────────
let oc, originalShape, resultShape;

try {
  loadingText.textContent = "Loading OpenCascade WASM...";
  console.log("Calling initOpenCascade...");

  oc = await initOpenCascade();

  console.log("OpenCascade loaded ✓");
  setStatus("OCC ready — loading STEP...", "loading");
  loadingText.textContent = "Parsing STEP file...";

  // Fetch STEP from /public via Vite
  const resp = await fetch("/MAS_-_2000_-_GENERIC.stp");
  if (!resp.ok) throw new Error("Could not fetch STP file");
  const stepText = await resp.text();

  oc.FS.writeFile("/model.stp", stepText);

  const reader = new oc.STEPControl_Reader_1();
  const rr = reader.ReadFile("/model.stp");
  if (rr !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
    throw new Error("STEPControl_Reader failed (status " + rr + ")");
  }
  reader.TransferRoots(new oc.Message_ProgressRange_1());
  originalShape = reader.OneShape();
  reader.delete();

  displayShape(oc, originalShape);
  resultShape = null;

  btnGenerate.disabled = false;
  btnReset.disabled    = false;
  setStatus("Ready — model loaded", "ready");
  loadingOverlay.classList.add("hidden");
  setTimeout(() => (loadingOverlay.style.display = "none"), 500);

} catch (err) {
  console.error("Init error:", err);
  setStatus("Error: " + err.message, "error");
  loadingText.textContent = "Error: " + err.message;
  showError(err.stack || err.message);
}

// ─── GENERATE CUT ────────────────────────────────────────────────────
btnGenerate.addEventListener("click", async () => {
  if (!oc || !originalShape) return;

  const R       = parseFloat(paramRadius.value);
  const D       = parseFloat(paramDiameter.value);
  const zOff    = parseFloat(paramZOffset.value);
  const doAxis  = paramAxisHole.checked;
  const axisDia = parseFloat(paramAxisDia.value);
  const halfD   = D / 2;

  if (isNaN(R)  || isNaN(D) || R <= 0 ||  D <= 0) {
    setStatus("Invalid parameters", "error"); return;
  }
  if (halfD >= R) {
    setStatus("Lens diameter/2 must be < radius", "error"); return;
  }

  errorLog.style.display = "none";
  btnGenerate.disabled = true;
  processingOvl.classList.add("active");
  setStatus("Creating lens pocket...", "loading");
  await new Promise(r => setTimeout(r, 50));

  try {
    // Sphere: radius R, center at (0, 0, zOff - R)
    // Top of sphere at z = zOff, curving down into the holder body.
    // The cap sag = R - sqrt(R² - halfD²)
    const sphereOp  = new oc.BRepPrimAPI_MakeSphere_1(R);
    const sphereRaw = sphereOp.Shape();
    const tSph      = new oc.gp_Trsf_1();
    tSph.SetTranslation_1(new oc.gp_Vec_4(0, 0, zOff/2 - R));
    const sphX      = new oc.BRepBuilderAPI_Transform_2(sphereRaw, tSph, true);
    const sphereM   = sphX.Shape();

    // Cylinder to clip sphere to lens diameter
    const cylH   = 2 * R + 10;
    const cylOp  = new oc.BRepPrimAPI_MakeCylinder_1(halfD, cylH);
    const cylRaw = cylOp.Shape();
    const tCyl   = new oc.gp_Trsf_1();
    tCyl.SetTranslation_1(new oc.gp_Vec_4(0, 0, zOff - cylH));
    const cylX   = new oc.BRepBuilderAPI_Transform_2(cylRaw, tCyl, true);
    const cylM   = cylX.Shape();

    // Pocket = intersection of sphere and cylinder
    setStatus("Boolean intersection (cap)...", "loading");
    await new Promise(r => setTimeout(r, 20));
    const common = new oc.BRepAlgoAPI_Common_3(sphereM, cylM, new oc.Message_ProgressRange_1());
    if (common.HasErrors()) throw new Error("BRepAlgoAPI_Common failed");
    const pocket = common.Shape();

    // Cut pocket from holder
    setStatus("Boolean cut (pocket from holder)...", "loading");
    await new Promise(r => setTimeout(r, 20));
    const cut1 = new oc.BRepAlgoAPI_Cut_3(originalShape, pocket, new oc.Message_ProgressRange_1());
    if (cut1.HasErrors()) throw new Error("BRepAlgoAPI_Cut (pocket) failed");
    let result = cut1.Shape();

    // Cylindrical shoulder of depth t (full edge thickness): flat shelf where the lens edge rests
    setStatus("Cutting lens edge shoulder...", "loading");
    await new Promise(r => setTimeout(r, 20));
    const shoulderOp  = new oc.BRepPrimAPI_MakeCylinder_1(halfD, 1);
    const shoulderRaw = shoulderOp.Shape();
    const tShoulder   = new oc.gp_Trsf_1();
    tShoulder.SetTranslation_1(new oc.gp_Vec_4(0, 0, zOff - 1));
    const shoulderX   = new oc.BRepBuilderAPI_Transform_2(shoulderRaw, tShoulder, true);
    const shoulderM   = shoulderX.Shape();
    const cut1b = new oc.BRepAlgoAPI_Cut_3(result, shoulderM, new oc.Message_ProgressRange_1());
    if (cut1b.HasErrors()) throw new Error("BRepAlgoAPI_Cut (lens shoulder) failed");
    result = cut1b.Shape();

    // Optional axis through-hole
    if (doAxis && axisDia > 0) {
      setStatus("Cutting optical axis hole...", "loading");
      await new Promise(r => setTimeout(r, 20));

      const hH   = 200;
      const hOp  = new oc.BRepPrimAPI_MakeCylinder_1(axisDia / 2, hH);
      const hRaw = hOp.Shape();
      const tH   = new oc.gp_Trsf_1();
      tH.SetTranslation_1(new oc.gp_Vec_4(0, 0, -hH / 2));
      const hX   = new oc.BRepBuilderAPI_Transform_2(hRaw, tH, true);
      const hM   = hX.Shape();

      const cut2 = new oc.BRepAlgoAPI_Cut_3(result, hM, new oc.Message_ProgressRange_1());
      if (cut2.HasErrors()) throw new Error("BRepAlgoAPI_Cut (axis) failed");
      result = cut2.Shape();
      hOp.delete(); tH.delete(); hX.delete();
    }

    resultShape = result;
    setStatus("Tessellating...", "loading");
    await new Promise(r => setTimeout(r, 20));
    displayShape(oc, resultShape);

    const sag = R - Math.sqrt(R * R - halfD * halfD);
    infoBadge.style.display = "block";
    infoBadge.innerHTML =
      `<strong>Pocket:</strong> R=${R}  D=${D}  t=${1}<br>` +
      `<strong>Sag:</strong> ${sag.toFixed(3)} mm<br>` +
      `<strong>Edge seat depth:</strong> ${1} mm` +
      (doAxis ? `<br><strong>Axis hole:</strong> Ø${axisDia}` : "");

    btnExportStep.disabled = false;
    btnExportStl.disabled  = false;
    setStatus("Done — cut applied", "ready");

    sphereOp.delete(); tSph.delete(); sphX.delete();
    cylOp.delete();    tCyl.delete(); cylX.delete();
    common.delete();   cut1.delete();
    shoulderOp.delete(); tShoulder.delete(); shoulderX.delete(); cut1b.delete();

  } catch (err) {
    console.error("Generate error:", err);
    setStatus("Error: " + err.message, "error");
    showError(err.stack || err.message);
  } finally {
    btnGenerate.disabled = false;
    processingOvl.classList.remove("active");
  }
});

// ─── RESET ───────────────────────────────────────────────────────────
btnReset.addEventListener("click", () => {
  if (!oc || !originalShape) return;
  resultShape = null;
  displayShape(oc, originalShape);
  btnExportStep.disabled = true;
  btnExportStl.disabled  = true;
  infoBadge.style.display = "none";
  errorLog.style.display  = "none";
  setStatus("Reset to original", "ready");
});

// ─── EXPORT HELPERS ──────────────────────────────────────────────────
function download(data, filename) {
  const blob = new Blob([data], { type: "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

btnExportStep.addEventListener("click", () => {
  if (!oc || !resultShape) return;
  setStatus("Exporting STEP...", "loading");
  try {
    const w = new oc.STEPControl_Writer_1();
    w.Transfer(resultShape, oc.STEPControl_StepModelType.STEPControl_AsIs,
               true, new oc.Message_ProgressRange_1());
    w.Write("/output.stp");
    const data = oc.FS.readFile("/output.stp");
    w.delete();
    download(data, (paramFilename.value || "MAS-2000-CUSTOM") + ".stp");
    setStatus("STEP exported", "ready");
  } catch (err) {
    console.error(err);
    setStatus("STEP export error", "error");
    showError(err.stack || err.message);
  }
});

btnExportStl.addEventListener("click", () => {
  if (!oc || !resultShape) return;
  setStatus("Exporting STL...", "loading");
  try {
    new oc.BRepMesh_IncrementalMesh_2(resultShape, 0.05, false, 0.2, false);
    const w = new oc.StlAPI_Writer();
    w.Write(resultShape, "/output.stl", new oc.Message_ProgressRange_1());
    const data = oc.FS.readFile("/output.stl");
    w.delete();
    download(data, (paramFilename.value || "MAS-2000-CUSTOM") + ".stl");
    setStatus("STL exported", "ready");
  } catch (err) {
    console.error(err);
    setStatus("STL export error", "error");
    showError(err.stack || err.message);
  }
});

// ─── VIEWPORT BUTTONS ────────────────────────────────────────────────
btnFit.addEventListener("click", () => { if (currentMesh) fitCamera(currentMesh); });

btnWireframe.addEventListener("click", () => {
  wireframeMode = !wireframeMode;
  btnWireframe.style.color = wireframeMode ? "#58a6ff" : "";
  if (currentMesh) {
    currentMesh.material.dispose();
    currentMesh.material = makeMaterial();
  }
});
