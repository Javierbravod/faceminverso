// FaceMinverso: detecta el rostro con la cámara y hace que un avatar copie las expresiones.
// Usa MediaPipe Face Landmarker, que corre 100% en el navegador.
import {
  FaceLandmarker,
  FilesetResolver,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const video = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const overlayCtx = overlay.getContext("2d");
const avatar = document.getElementById("avatar");
const ctx = avatar.getContext("2d");
const startBtn = document.getElementById("startBtn");
const showMesh = document.getElementById("showMesh");
const statusEl = document.getElementById("status");
const placeholder = document.getElementById("placeholder");
const exprList = document.getElementById("expressions");

// Expresiones que mostramos en las barras (nombre interno -> etiqueta)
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

// Estado suavizado del avatar (evita temblores)
const face = {
  blinkL: 0, blinkR: 0, jaw: 0, smile: 0, browUp: 0, browDown: 0,
  pucker: 0, puff: 0, yaw: 0, pitch: 0, roll: 0, lookX: 0, lookY: 0,
  detected: false,
};

let landmarker = null;
let drawing = null;
let lastVideoTime = -1;
let running = false;

// Barras de expresiones
const bars = {};
for (const [key, label] of Object.entries(SHOWN)) {
  const li = document.createElement("li");
  li.innerHTML = `<span></span><div class="bar"><i></i></div><span class="val">0</span>`;
  li.children[0].textContent = label;
  exprList.appendChild(li);
  bars[key] = { fill: li.querySelector("i"), val: li.querySelector(".val") };
}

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
    // Si la GPU no está disponible, usamos la CPU
    opts.baseOptions.delegate = "CPU";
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
  face.detected = false;
  statusEl.textContent = "Cámara apagada.";
  startBtn.textContent = "Encender cámara";
  startBtn.onclick = start;
}

startBtn.onclick = start;

const lerp = (a, b, t) => a + (b - a) * t;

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
  face.detected = !!marks;
  if (!marks) return;

  if (showMesh.checked) {
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_TESSELATION, {
      color: "#5b8cff55", lineWidth: 0.6,
    });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, { color: "#5b8cff" });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE, { color: "#5b8cff" });
    drawing.drawConnectors(marks, FaceLandmarker.FACE_LANDMARKS_LIPS, { color: "#ff6b8b" });
  }

  // Blendshapes: 52 valores de 0 a 1 con la intensidad de cada gesto
  const bs = {};
  for (const c of result.faceBlendshapes?.[0]?.categories ?? []) bs[c.categoryName] = c.score;

  for (const key of Object.keys(SHOWN)) {
    const v = bs[key] ?? 0;
    bars[key].fill.style.width = (v * 100).toFixed(0) + "%";
    bars[key].val.textContent = (v * 100).toFixed(0);
  }

  // La imagen está en espejo, así que izquierda y derecha se cruzan
  const k = 0.5;
  face.blinkL = lerp(face.blinkL, bs.eyeBlinkRight ?? 0, k);
  face.blinkR = lerp(face.blinkR, bs.eyeBlinkLeft ?? 0, k);
  face.jaw = lerp(face.jaw, bs.jawOpen ?? 0, k);
  face.smile = lerp(face.smile, ((bs.mouthSmileLeft ?? 0) + (bs.mouthSmileRight ?? 0)) / 2, k);
  face.browUp = lerp(face.browUp, bs.browInnerUp ?? 0, k);
  face.browDown = lerp(face.browDown, ((bs.browDownLeft ?? 0) + (bs.browDownRight ?? 0)) / 2, k);
  face.pucker = lerp(face.pucker, bs.mouthPucker ?? 0, k);
  face.puff = lerp(face.puff, bs.cheekPuff ?? 0, k);
  face.lookX = lerp(face.lookX, (bs.eyeLookOutRight ?? 0) - (bs.eyeLookInRight ?? 0), k);
  face.lookY = lerp(face.lookY, (bs.eyeLookDownLeft ?? 0) - (bs.eyeLookUpLeft ?? 0), k);

  // Rotación de la cabeza a partir de la matriz de transformación
  const m = result.facialTransformationMatrixes?.[0]?.data;
  if (m) {
    const yaw = Math.asin(Math.max(-1, Math.min(1, -m[2])));
    const pitch = Math.atan2(m[6], m[10]);
    const roll = Math.atan2(m[1], m[0]);
    face.yaw = lerp(face.yaw, -yaw, k);
    face.pitch = lerp(face.pitch, pitch, k);
    face.roll = lerp(face.roll, -roll, k);
  }
}

function drawAvatar() {
  const W = avatar.width, H = avatar.height;
  ctx.clearRect(0, 0, W, H);

  const cx = W / 2 + face.yaw * 120;
  const cy = H / 2 + 10 + face.pitch * 80;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(face.roll);

  // Cabeza
  const headW = 150 + face.puff * 14;
  ctx.fillStyle = face.detected ? "#ffd39b" : "#c9b08a";
  ctx.beginPath();
  ctx.ellipse(0, 0, headW, 175, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mejillas
  ctx.fillStyle = `rgba(255,120,120,${0.25 + face.smile * 0.35})`;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 90, 55, 28 + face.puff * 10, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ojos
  const eyeOffX = face.yaw * 25;
  for (const [s, blink] of [[-1, face.blinkL], [1, face.blinkR]]) {
    const ex = s * 55 + eyeOffX;
    const ey = -25;
    const open = Math.max(0.06, 1 - blink * 1.1);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(ex, ey, 30, 24 * open, 0, 0, Math.PI * 2);
    ctx.fill();
    if (open > 0.2) {
      ctx.fillStyle = "#2b2f3a";
      ctx.beginPath();
      ctx.arc(ex - face.lookX * 12 * s, ey + face.lookY * 8, 11 * Math.min(1, open + 0.2), 0, Math.PI * 2);
      ctx.fill();
    }
    // Cejas
    const by = ey - 42 - face.browUp * 22 + face.browDown * 10;
    ctx.strokeStyle = "#5a3d24";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    // El extremo interior de la ceja baja al fruncir el ceño y sube con las cejas arriba
    const innerX = ex - s * 28;
    const outerX = ex + s * 28;
    const innerY = by + face.browDown * 12 - face.browUp * 8;
    ctx.beginPath();
    ctx.moveTo(outerX, by);
    ctx.lineTo(innerX, innerY);
    ctx.stroke();
  }

  // Boca
  const my = 80;
  const mouthW = 55 * (1 + face.smile * 0.45) * (1 - face.pucker * 0.55);
  const openH = 6 + face.jaw * 60;
  ctx.fillStyle = "#7a2034";
  ctx.beginPath();
  ctx.moveTo(-mouthW, my - face.smile * 14);
  ctx.quadraticCurveTo(0, my + openH + face.smile * 20, mouthW, my - face.smile * 14);
  ctx.quadraticCurveTo(0, my + face.smile * 6 - openH * 0.15, -mouthW, my - face.smile * 14);
  ctx.fill();

  ctx.restore();

  if (!face.detected) {
    ctx.fillStyle = "#9aa3b2";
    ctx.font = "16px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(running ? "Buscando tu cara…" : "Esperando la cámara", W / 2, H - 20);
  }
}

function loop() {
  detect();
  drawAvatar();
  requestAnimationFrame(loop);
}
loop();
