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
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createYorkie } from "./yorkie.js";
import { VRM_AVATARS, createVrmAvatar } from "./vrm-avatars.js";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const BASIS_URL = "https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/libs/basis/";
const AVATAR_URL = "models/facecap.glb";
const PERSON_URL = "models/avatar.glb"; // avatar realista creado en Avaturn

const video = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const overlayCtx = overlay.getContext("2d");
const avatarCanvas = document.getElementById("avatar");
const avatarMsg = document.getElementById("avatarMsg");

const modeNote = document.getElementById("modeNote");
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
// Luz ambiental tipo estudio: da reflejos y sombras suaves realistas a la piel y la ropa
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
const camera = new THREE.PerspectiveCamera(28, 1, 1, 1000);
camera.position.set(0, 1, 62);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 0.6));
const key = new THREE.DirectionalLight(0xfff2e6, 1.6);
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

// ---------- Avatar realista (Avaturn) ----------
// Este tipo de avatar tiene la cara fija (sin gestos), así que solo copia el giro de la cabeza
// repartido entre el cuello y la cabeza.
const personGroup = new THREE.Group();
personGroup.visible = false;
scene.add(personGroup);
let personHead = null, personNeck = null;
const rest = {}; // rotación de reposo de cada hueso, en espacio local y mundo

new GLTFLoader().load(
  PERSON_URL,
  (gltf) => {
    const model = gltf.scene;
    model.scale.setScalar(100); // de metros a centímetros, como la cabeza Face Cap
    personGroup.add(model);
    model.updateMatrixWorld(true);
    personHead = model.getObjectByName("Head");
    personNeck = model.getObjectByName("Neck");
    // Bajamos los brazos de la pose en T para que se vea natural
    const armL = model.getObjectByName("LeftArm"), armR = model.getObjectByName("RightArm");
    if (armL && armR) {
      armL.rotateX(THREE.MathUtils.degToRad(70));
      armR.rotateX(THREE.MathUtils.degToRad(70));
    }
    // Centramos el avatar para que la cabeza quede en el origen
    const headPos = new THREE.Vector3();
    personHead.getWorldPosition(headPos);
    model.position.sub(headPos).add(new THREE.Vector3(0, -4, 0));
    model.updateMatrixWorld(true);
    for (const bone of [personNeck, personHead]) {
      rest[bone.name] = { local: bone.quaternion.clone(), world: bone.getWorldQuaternion(new THREE.Quaternion()) };
    }
  },
  undefined,
  (err) => console.error("No se pudo cargar avatar.glb", err)
);

const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), personQuat = new THREE.Quaternion();
// Gira un hueso para que su orientación en el mundo sea "rot" aplicada sobre la de reposo
function orientBone(bone, rot) {
  const target = tmpQ.copy(rot).multiply(rest[bone.name].world);
  const parentWorld = bone.parent.getWorldQuaternion(tmpQ2);
  bone.quaternion.copy(parentWorld.invert().multiply(target));
  bone.updateMatrixWorld(true);
}

function updatePerson() {
  if (!personHead) return;
  personQuat.slerp(target.detected ? target.quat : neutralQuat, 0.5);
  const neckPart = new THREE.Quaternion().slerp(personQuat, 0.4);
  orientBone(personNeck, neckPart);
  orientBone(personHead, personQuat);
}

// ---------- Yorkshire (hecho con formas, sin archivo) ----------
const yorkie = createYorkie();
yorkie.group.visible = false;
scene.add(yorkie.group);

// ---------- Avatares VRM (100Avatars, CC0) ----------
const vrmAvatars = {};
const modesBox = document.querySelector(".modes");
for (const [id, info] of Object.entries(VRM_AVATARS)) {
  const av = createVrmAvatar(id, (msg) => {
    if (mode !== id) return;
    avatarMsg.hidden = !msg;
    if (msg) avatarMsg.textContent = msg;
  });
  scene.add(av.group);
  vrmAvatars[id] = av;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mode";
  btn.dataset.mode = id;
  btn.textContent = info.label;
  modesBox.appendChild(btn);
}

// ---------- Selector de avatar ----------
let mode = "face";
const CAMERA = {
  face: { y: 1, z: 62, look: 0 },
  person: { y: -6, z: 110, look: -8 },
  dog: { y: 4, z: 72, look: -4 },
  vrm: { y: 0, z: 70, look: -4 },
};
function setMode(m) {
  mode = m;
  headPivot.visible = m === "face";
  personGroup.visible = m === "person";
  yorkie.group.visible = m === "dog";
  for (const [id, av] of Object.entries(vrmAvatars)) av.group.visible = m === id;
  if (vrmAvatars[m]) vrmAvatars[m].load().catch(() => {});
  const c = CAMERA[m] ?? CAMERA.vrm;
  camera.position.set(0, c.y, c.z);
  camera.lookAt(0, c.look, 0);
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
  modeNote.textContent = {
    person: "Tu avatar de Avaturn copia el giro de tu cabeza. Su cara es fija: este tipo de avatar no trae gestos.",
    face: "Copia 52 gestos: parpadeo, sonrisa, boca, cejas, mirada y giro de cabeza.",
    dog: "El yorkshire gira la cabeza, parpadea, abre la boca, mueve los ojos, para las orejas con tus cejas y mueve la cola cuando sonríes.",
  }[m] ?? "Avatar VRM de la colección gratuita 100Avatars (CC0). Gira la cabeza, parpadea, abre la boca y sonríe contigo.";
}
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
setMode("person");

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

// ---------- Modo demo: mueve el avatar sin cámara ----------
const demoBtn = document.getElementById("demoBtn");
const params = new URLSearchParams(location.search);
let demo = params.has("demo");
const demoFixed = params.get("t"); // tiempo fijo, para pruebas
demoBtn.onclick = () => {
  demo = !demo;
  demoBtn.classList.toggle("active", demo);
  if (!demo) { target.detected = false; target.scores = {}; }
};
demoBtn.classList.toggle("active", demo);
function showBars(scores) {
  for (const k of Object.keys(SHOWN)) {
    const v = scores[k] ?? 0;
    bars[k].fill.style.width = (v * 100).toFixed(0) + "%";
    bars[k].val.textContent = (v * 100).toFixed(0);
  }
}
function runDemo(t) {
  const sec = t / 1000;
  const blink = (sec % 3.2) < 0.15 ? 1 : 0;
  const smile = Math.max(0, Math.sin(sec * 0.9));
  const jaw = Math.max(0, Math.sin(sec * 1.7 + 1)) * 0.7;
  target.detected = true;
  target.scores = {
    eyeBlinkLeft: blink, eyeBlinkRight: blink, jawOpen: jaw,
    mouthSmileLeft: smile, mouthSmileRight: smile,
    browInnerUp: Math.max(0, Math.sin(sec * 0.6 + 2)) * 0.8,
  };
  showBars(target.scores);
  target.quat.setFromEuler(new THREE.Euler(Math.sin(sec * 0.8) * 0.15, Math.sin(sec * 0.5) * 0.5, Math.sin(sec * 0.7) * 0.12));
}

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

  showBars(scores);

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

let lastTime = performance.now();
function loop() {
  if (demo && !running) runDemo(demoFixed ? Number(demoFixed) : performance.now());
  if (params.get("m") && !loop.started) { loop.started = true; setMode(params.get("m")); }
  detect();
  updateAvatar();
  updatePerson();
  if (mode === "dog") yorkie.update(target.scores, target.quat, target.detected);
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  vrmAvatars[mode]?.update(target.scores, target.quat, target.detected, dt);
  resizeRenderer();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();
