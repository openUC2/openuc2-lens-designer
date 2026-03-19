import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import initOpenCascade from "opencascade.js/dist/opencascade.full.js";
import helvetikerFont from "three/examples/fonts/helvetiker_regular.typeface.json";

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

const paramEdgeThickness = document.getElementById("param-edge-thickness");
const paramDiameter      = document.getElementById("param-diameter");
const paramAxisHole      = document.getElementById("param-axis-hole");
const paramAxisDia       = document.getElementById("param-axis-dia");
const paramFilename      = document.getElementById("param-filename");

const paramTextEnable  = document.getElementById("param-text-enable");
const paramTextContent = document.getElementById("param-text-content");
const paramTextSize    = document.getElementById("param-text-size");
const paramTextDepth   = document.getElementById("param-text-depth");
const paramTextFace    = document.getElementById("param-text-face");

// ─── FONT ────────────────────────────────────────────────────────────
const font = new FontLoader().parse(helvetikerFont);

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
renderer.setClearColor(0x0a1628, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;

const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
camera.position.set(40, 30, 50);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const d1 = new THREE.DirectionalLight(0xffffff, 1.0);  d1.position.set(50, 80, 60);  scene.add(d1);
const d2 = new THREE.DirectionalLight(0x88aaff, 0.4);  d2.position.set(-40, 20, -30); scene.add(d2);
const d3 = new THREE.DirectionalLight(0xffaa88, 0.2);  d3.position.set(0, -50, 20);  scene.add(d3);

const grid = new THREE.GridHelper(100, 50, 0x0d2244, 0x091a38);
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
    ? new THREE.MeshBasicMaterial({ color: 0x1f9c7c, wireframe: true })
    : new THREE.MeshPhysicalMaterial({
        color: 0x8a9ab4, metalness: 0.55, roughness: 0.35,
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

// ─── Helper: build an OCC wire from an array of THREE.Vector2 points ─
// Points are placed on the XY plane at the given Z coordinate.
// offsetX / offsetY shift the entire contour (used for centering).
function makeWireFromPoints(oc, points, offsetX, offsetY, z) {
  const wBuilder = new oc.BRepBuilderAPI_MakeWire_1();
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    // Skip degenerate (zero-length) edges
    if (Math.sqrt(dx * dx + dy * dy) < 1e-4) continue;
    const gp1    = new oc.gp_Pnt_3(a.x - offsetX, a.y - offsetY, z);
    const gp2    = new oc.gp_Pnt_3(b.x - offsetX, b.y - offsetY, z);
    const edgeMk = new oc.BRepBuilderAPI_MakeEdge_3(gp1, gp2);
    if (edgeMk.IsDone()) wBuilder.Add_1(edgeMk.Edge());
    edgeMk.delete(); gp1.delete(); gp2.delete();
  }
  if (!wBuilder.IsDone()) { wBuilder.delete(); return null; }
  const wire = wBuilder.Wire();
  wBuilder.delete();
  return wire;
}

// ─── Helper: get Z bounding box from tessellated vertices ───────────
// (More reliable than Bnd_Box.Get with embind reference params)
function getZBounds(oc, shape) {
  new oc.BRepMesh_IncrementalMesh_2(shape, 1.0, false, 1.0, false);
  let zMin = Infinity, zMax = -Infinity;

  const exp = new oc.TopExp_Explorer_2(
    shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  while (exp.More()) {
    const face = oc.TopoDS.Face_1(exp.Current());
    const loc  = new oc.TopLoc_Location_1();
    const hTri = oc.BRep_Tool.Triangulation(face, loc, 0);
    if (!hTri.IsNull()) {
      const tri  = hTri.get();
      const trsf = loc.Transformation();
      for (let i = 1; i <= tri.NbNodes(); i++) {
        const p = tri.Node(i).Transformed(trsf);
        const z = p.Z();
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
        p.delete();
      }
    }
    exp.Next();
  }
  exp.delete();
  return { zMin, zMax };
}

// ─── INIT OPENCASCADE ────────────────────────────────────────────────
let oc, originalShape, resultShape;
let partZMin = 0, partZMax = 10; // will be computed from bounding box

try {
  loadingText.textContent = "Loading OpenCascade WASM...";
  console.log("Calling initOpenCascade...");

  oc = await initOpenCascade();

  console.log("OpenCascade loaded ✓");
  setStatus("OCC ready — loading STEP...", "loading");
  loadingText.textContent = "Parsing STEP file...";

  const resp = await fetch(import.meta.env.BASE_URL + "MAS_-_2000_-_GENERIC.stp");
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

  // Compute the actual Z bounds of the loaded part
  const bounds = getZBounds(oc, originalShape);
  partZMin = bounds.zMin;
  partZMax = bounds.zMax;
  console.log(`Part Z bounds: ${partZMin.toFixed(2)} → ${partZMax.toFixed(2)}`);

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
//
// Two simple cylinder boolean subtractions:
//
//   1) Lens pocket:  Ø = lens diameter, depth = edgeThickness / 2
//      Positioned at the BOTTOM face of the part (z = partZMin).
//      The cylinder extends from partZMin upward by cutHeight,
//      removing material from the face inward.
//
//   2) Axis hole:    Ø = axis diameter, goes through the entire part.
//
btnGenerate.addEventListener("click", async () => {
  if (!oc || !originalShape) return;

  const edgeT      = parseFloat(paramEdgeThickness.value);
  const D          = parseFloat(paramDiameter.value);
  const doAxis     = paramAxisHole.checked;
  const axisDia    = parseFloat(paramAxisDia.value);
  const doText     = paramTextEnable.checked;
  const textStr    = paramTextContent.value.trim();
  const textSize   = parseFloat(paramTextSize.value)   || 3;
  const textDepth  = parseFloat(paramTextDepth.value)  || 0.5;
  const textFaceId = paramTextFace.value; // "top" | "bottom"

  if (isNaN(edgeT) || isNaN(D) || edgeT <= 0 || D <= 0) {
    setStatus("Invalid parameters", "error"); return;
  }

  const halfD     = D / 2;
  const cutHeight = edgeT / 2;

  errorLog.style.display = "none";
  btnGenerate.disabled = true;
  processingOvl.classList.add("active");
  setStatus("Cutting lens pocket cylinder...", "loading");
  await new Promise(r => setTimeout(r, 50));

  try {
    // ── 1) Lens pocket cylinder ──
    // MakeCylinder creates along +Z from origin with given radius & height.
    // We translate it so its bottom sits at partZMin and it extends upward
    // by cutHeight into the part body.
    //
    //   Bottom of cylinder: z = partZMin
    //   Top of cylinder:    z = partZMin + cutHeight
    //
    // This removes a disc of material from the bottom face.

    const lensCylOp  = new oc.BRepPrimAPI_MakeCylinder_1(halfD, cutHeight);
    const lensCylRaw = lensCylOp.Shape();

    const tLens = new oc.gp_Trsf_1();
    tLens.SetTranslation_1(new oc.gp_Vec_4(0, 0, partZMin));
    const lensX = new oc.BRepBuilderAPI_Transform_2(lensCylRaw, tLens, true);
    const lensM = lensX.Shape();

    const cut1 = new oc.BRepAlgoAPI_Cut_3(
      originalShape, lensM, new oc.Message_ProgressRange_1()
    );
    if (cut1.HasErrors()) throw new Error("BRepAlgoAPI_Cut (lens pocket) failed");
    let result = cut1.Shape();

    // ── 2) Optical axis through-hole ──
    if (doAxis && axisDia > 0) {
      setStatus("Cutting optical axis hole...", "loading");
      await new Promise(r => setTimeout(r, 20));

      // Tall cylinder centered on Z, spanning well beyond the part
      const holeH   = (partZMax - partZMin) + 100;
      const holeOp  = new oc.BRepPrimAPI_MakeCylinder_1(axisDia / 2, holeH);
      const holeRaw = holeOp.Shape();

      const tHole = new oc.gp_Trsf_1();
      tHole.SetTranslation_1(new oc.gp_Vec_4(0, 0, partZMin - 50));
      const holeX = new oc.BRepBuilderAPI_Transform_2(holeRaw, tHole, true);
      const holeM = holeX.Shape();

      const cut2 = new oc.BRepAlgoAPI_Cut_3(
        result, holeM, new oc.Message_ProgressRange_1()
      );
      if (cut2.HasErrors()) throw new Error("BRepAlgoAPI_Cut (axis hole) failed");
      result = cut2.Shape();

      holeOp.delete(); tHole.delete(); holeX.delete();
    }

    // ── 3) Text emboss ──
    if (doText && textStr) {
      setStatus("Embossing text…", "loading");
      await new Promise(r => setTimeout(r, 20));

      // Generate 2-D glyph outline shapes via the Three.js font
      const shapes = font.generateShapes(textStr, textSize);

      // Compute bounding box of all glyph points for centering
      let bMinX = Infinity, bMaxX = -Infinity;
      let bMinY = Infinity, bMaxY = -Infinity;
      for (const shape of shapes) {
        for (const pt of shape.getPoints(8)) {
          if (pt.x < bMinX) bMinX = pt.x; if (pt.x > bMaxX) bMaxX = pt.x;
          if (pt.y < bMinY) bMinY = pt.y; if (pt.y > bMaxY) bMaxY = pt.y;
        }
      }
      const cx = (bMinX + bMaxX) / 2;
      const cy = (bMinY + bMaxY) / 2;

      // Place the face on the chosen part face, extrude inward
      const faceZ     = textFaceId === "bottom" ? partZMin : partZMax;
      const prismDirZ = textFaceId === "bottom" ? textDepth : -textDepth;

      let textSolid = null;
      for (const shape of shapes) {
        try {
          const outerPts  = shape.getPoints(8);
          const outerWire = makeWireFromPoints(oc, outerPts, cx, cy, faceZ);
          if (!outerWire) continue;

          const faceMk = new oc.BRepBuilderAPI_MakeFace_15(outerWire, false);

          // Add inner contours (holes like the inside of 'O', 'B', …)
          for (const hole of shape.holes) {
            const holeWire = makeWireFromPoints(oc, hole.getPoints(8), cx, cy, faceZ);
            if (holeWire) faceMk.Add(holeWire);
          }

          if (!faceMk.IsDone()) { faceMk.delete(); continue; }
          const face = faceMk.Face();
          faceMk.delete();

          const prismVec = new oc.gp_Vec_4(0, 0, prismDirZ);
          const prism    = new oc.BRepPrimAPI_MakePrism_1(face, prismVec, false, true);
          const charSolid = prism.Shape();
          prism.delete(); prismVec.delete();

          if (!textSolid) {
            textSolid = charSolid;
          } else {
            // Union all character solids into one tool shape before cutting
            const fuse = new oc.BRepAlgoAPI_Fuse_3(
              textSolid, charSolid, new oc.Message_ProgressRange_1()
            );
            if (!fuse.HasErrors()) textSolid = fuse.Shape();
            fuse.delete();
          }
        } catch (glyphErr) {
          console.warn("Text glyph skipped:", glyphErr);
        }
      }

      if (textSolid) {
        const cutText = new oc.BRepAlgoAPI_Cut_3(
          result, textSolid, new oc.Message_ProgressRange_1()
        );
        if (cutText.HasErrors()) throw new Error("BRepAlgoAPI_Cut (text emboss) failed");
        result = cutText.Shape();
        cutText.delete();
      }
    }

    resultShape = result;

    setStatus("Tessellating...", "loading");
    await new Promise(r => setTimeout(r, 20));
    displayShape(oc, resultShape);

    infoBadge.style.display = "block";
    infoBadge.innerHTML =
      `<strong>Lens pocket:</strong> Ø${D} × ${cutHeight.toFixed(2)} mm deep<br>` +
      `<strong>Edge thickness:</strong> ${edgeT} mm (cut = half)<br>` +
      `<strong>Face at Z:</strong> ${partZMin.toFixed(2)} mm` +
      (doAxis ? `<br><strong>Axis hole:</strong> Ø${axisDia} mm (through)` : "") +
      (doText && textStr ? `<br><strong>Text emboss:</strong> "${textStr}" · ${textSize} mm · ${textDepth} mm deep (${textFaceId})` : "");

    btnExportStep.disabled = false;
    btnExportStl.disabled  = false;
    setStatus("Done — cuts applied", "ready");

    lensCylOp.delete(); tLens.delete(); lensX.delete(); cut1.delete();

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

// ─── EXPORT ──────────────────────────────────────────────────────────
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

// ─── VIEWPORT ────────────────────────────────────────────────────────
btnFit.addEventListener("click", () => { if (currentMesh) fitCamera(currentMesh); });

btnWireframe.addEventListener("click", () => {
  wireframeMode = !wireframeMode;
  btnWireframe.style.color = wireframeMode ? "#1f9c7c" : "";
  if (currentMesh) {
    currentMesh.material.dispose();
    currentMesh.material = makeMaterial();
  }
});
