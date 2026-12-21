// FaceMinverso: detecta el rostro con la cámara y hace que una cabeza 3D copie las expresiones.
// Usa MediaPipe Face Landmarker (detección) y three.js (render 3D). Todo corre en el navegador.
import {
  FaceLandmarker,
  FilesetResolver,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const BASIS_URL = "https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/libs/basis/";
const AVATAR_URL = "models/facecap.glb";

const video = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const overlayCtx = overlay.getContext("2d");
const avatarCanvas = document.getElementById("avatar");
const avatarMsg = document.getElementById("avatarMsg");
const startBtn = document.getElementById("startBtn");
const showMesh = document.getElementById("showMesh");
const statusEl = document.getElementById("status");
const placeholder = document.getElementById("placeholder");
const exprList = document.getElementById("expressions");

// Expresiones que mostramos en las barras (nombre de MediaPipe -> etiqueta)
const SHOWN = {
  eyeBlinkLeft: "Parpadeo izq.",
  eyeBlinkRight: "Parpadeo der.",
  jawOpen: "Boca abierta",
  mouthSmileLeft: "Sonrisa izq.",
  mouthSmileRight: "Sonrisa der.",
  browInnerUp: "Cejas arriba",
  browDownLeft: "Ceño",
  mouthPucker: "Beso",
  cheekPuff: "Inflar mejillas",
};

let landmarker = null;
let drawing = null;
let lastVideoTime = -1;
let running = false;

// ---------- Barras de expresiones ----------
const bars = {};
for (const [key, label] of Object.entries(SHOWN)) {
  const li = document.createElement("li");
  li.innerHTML = `<span></span><div class="bar"><i></i></div><span class="val">0</span>`;
  li.children[0].textContent = label;
  exprList.appendChild(li);
  bars[key] = { fill: li.querySelector("i"), val: li.querySelector(".val") };
}

// ---------- Escena 3D ----------
const renderer = new THREE.WebGLRenderer({ canvas: avatarCanvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.scale.x = -1; // espejo, igual que la cámara
const camera = new THREE.PerspectiveCamera(28, 1, 1, 1000);
camera.position.set(0, 1, 62);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.3));
const key = new THREE.DirectionalLight(0xfff2e6, 2.0);
key.position.set(-20, 25, 40);
scene.add(key);
const rim = new THREE.DirectionalLight(0x88aaff, 1.2);
rim.position.set(25, 10, -30);
scene.add(rim);

// Contenedor que gira con tu cabeza
const headPivot = new THREE.Object3D();
scene.add(headPivot);

// El modelo Face Cap no está en el mismo sistema que MediaPipe: esta transformación lo
// deja de frente, en centímetros y centrado (valores del ejemplo oficial de three.js).
const registration = new THREE.Object3D();
registration.scale.setScalar(0.958);
registration.rotation.x = Math.PI / 2;
registration.position.set(0, 0.12, 1.18);
headPivot.add(registration);

let head = null, eyeL = null, eyeR = null;
const morphIndex = {}; // nombre de MediaPipe -> índice del morph target
const eyeLimit = THREE.MathUtils.degToRad(30);

const ktx2 = new KTX2Loader().setTranscoderPath(BASIS_URL).detectSupport(renderer);
new GLTFLoader()
  .setKTX2Loader(ktx2)
  .setMeshoptDecoder(MeshoptDecoder)
  .load(
    AVATAR_URL,
    (gltf) => {
      const group = gltf.scene.getObjectByName("grp_transform");
      registration.add(group);
      head = group.getObjectByName("mesh_2");
      eyeL = group.getObjectByName("eyeLeft");
      eyeR = group.getObjectByName("eyeRight");
      // Los nombres del modelo usan _L/_R; MediaPipe usa Left/Right
      for (const [name, idx] of Object.entries(head.morphTargetDictionary)) {
        const mp = name.replace(/^blendShape1\./, "").replace(/_L$/, "Left").replace(/_R$/, "Right");
        morphIndex[mp] = idx;
      }
      avatarMsg.textContent = "Esperando la cámara";
    },
    undefined,
    (err) => {
      console.error(err);
      avatarMsg.textContent = "No se pudo cargar el avatar 3D.";
    }
  );

function resizeRenderer() {
  const w = avatarCanvas.clientWidth, h = avatarCanvas.clientHeight;
  if (!w || !h) return;
  const c = renderer.domElement;
  if (c.width !== Math.round(w * renderer.getPixelRatio()) || c.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

// Valores objetivo (de la cámara) y actuales (suavizados)
const target = { scores: {}, quat: new THREE.Quaternion(), detected: false };
const tmpM = new THREE.Matrix4(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();
const neutralQuat = new THREE.Quaternion();

// ---------- Cámara y MediaPipe ----------
async function loadModel() {
  statusEl.textContent = "Cargando modelo de detección facial…";
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  };
  try {
    landmarker = await FaceLandmarker.createFromOptions(fileset, opts);
  } catch {
    opts.baseOptions.delegate = "CPU"; // si la GPU no está disponible
    landmarker = await FaceLandmarker.createFromOptions(fileset, opts);
  }
  drawing = new DrawingUtils(overlayCtx);
}

async function start() {
  startBtn.disabled = true;
  try {
    if (!landmarker) await loadModel();
    statusEl.textContent = "Pidiendo permiso para usar la cámara…";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    placeholder.hidden = true;
    running = true;
    statusEl.textContent = "Cámara activa. Mueve la cara, sonríe, abre la boca.";
    startBtn.textContent = "Apagar cámara";
    startBtn.disabled = false;
    startBtn.onclick = stop;
  } catch (err) {
    console.error(err);
    statusEl.textContent =
      err.name === "NotAllowedError"
        ? "No diste permiso para usar la cámara. Actívalo en el candado de la barra de direcciones."
        : "No se pudo iniciar: " + err.message;
    startBtn.disabled = false;
  }
}

function stop() {
  running = false;
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  placeholder.hidden = false;
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  target.detected = false;
  target.scores = {};
  statusEl.textContent = "Cámara apagada.";
  startBtn.textContent = "Encender cámara";
  startBtn.onclick = start;
}

startBtn.onclick = start;

function detect() {
  if (!running || !landmarker || video.readyState < 2) return;
  if (video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  if (overlay.width !== video.videoWidth) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
  }

  const result = landmarker.detectForVideo(video, performance.now());
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);

  const marks = result.faceLandmarks?.[0];
  target.detected = !!marks;
  if (!marks) return;

  if (showMesh.checked) {
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_TESSELATION, { color: "#5b8cff55", lineWidth: 0.6 });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, { color: "#5b8cff" });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE, { color: "#5b8cff" });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_LIPS, { color: "#ff6b8b" });
  }

  // 52 valores de 0 a 1 con la intensidad de cada gesto
  const scores = {};
  for (const c of result.faceBlendshapes?.[0]?.categories ?? []) scores[c.categoryName] = c.score;
  target.scores = scores;

  for (const k of Object.keys(SHOWN)) {
    const v = scores[k] ?? 0;
    bars[k].fill.style.width = (v * 100).toFixed(0) + "%";
    bars[k].val.textContent = (v * 100).toFixed(0);
  }

  // Giro de la cabeza: tomamos solo la rotación de la matriz de MediaPipe
  const m = result.facialTransformationMatrixes?.[0]?.data;
  if (m) {
    tmpM.fromArray(m).decompose(tmpP, target.quat, tmpS);
  }
}

function updateAvatar() {
  if (!head) return;
  const k = 0.5; // suavizado
  const s = target.detected ? target.scores : {};

  const infl = head.morphTargetInfluences;
  for (const [name, idx] of Object.entries(morphIndex)) {
    infl[idx] += ((s[name] ?? 0) - infl[idx]) * k;
  }

  // Los ojos no tienen morph targets: se giran según hacia dónde miras
  const lh = (s.eyeLookInLeft ?? 0) - (s.eyeLookOutLeft ?? 0);
  const rh = (s.eyeLookOutRight ?? 0) - (s.eyeLookInRight ?? 0);
  const lv = (s.eyeLookDownLeft ?? 0) - (s.eyeLookUpLeft ?? 0);
  const rv = (s.eyeLookDownRight ?? 0) - (s.eyeLookUpRight ?? 0);
  eyeL.rotation.z += (lh * eyeLimit - eyeL.rotation.z) * k;
  eyeR.rotation.z += (rh * eyeLimit - eyeR.rotation.z) * k;
  eyeL.rotation.x += (lv * eyeLimit - eyeL.rotation.x) * k;
  eyeR.rotation.x += (rv * eyeLimit - eyeR.rotation.x) * k;

  headPivot.quaternion.slerp(target.detected ? target.quat : neutralQuat, k);

  avatarMsg.hidden = target.detected;
  if (!target.detected && running) avatarMsg.textContent = "Buscando tu cara…";
  else if (!running && head) avatarMsg.textContent = "Esperando la cámara";
}

function loop() {
  detect();
  updateAvatar();
  resizeRenderer();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();
