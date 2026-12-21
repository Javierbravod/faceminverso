// Avatar de yorkshire terrier hecho con formas de three.js (sin archivos externos).
// Copia: giro de cabeza, parpadeo, abrir la boca (con lengua), mirada, cejas (orejas) y sonrisa (cola).
import * as THREE from "three";

const COLORS = {
  gold: 0xc89a5b,     // pelo dorado de la cara
  goldLight: 0xe0bd85,
  steel: 0x4d5a6b,    // manto gris azulado del lomo
  dark: 0x15161a,
  pink: 0xe2728a,
  bow: 0xd9283c,
  white: 0xffffff,
};

function mat(color, rough = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function sphere(r, material, sx = 1, sy = 1, sz = 1, seg = 32) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), material);
  m.scale.set(sx, sy, sz);
  return m;
}

// Mechón de pelo: un cono fino que cuelga
function tuft(len, radius, material) {
  const g = new THREE.ConeGeometry(radius, len, 8);
  g.translate(0, -len / 2, 0); // el origen queda en la raíz
  return new THREE.Mesh(g, material);
}

export function createYorkie() {
  const gold = mat(COLORS.gold);
  const goldLight = mat(COLORS.goldLight);
  const steel = mat(COLORS.steel);
  const dark = mat(COLORS.dark, 0.3);
  const pink = mat(COLORS.pink, 0.5);
  const bowMat = mat(COLORS.bow, 0.5);
  const shine = new THREE.MeshBasicMaterial({ color: COLORS.white });

  const root = new THREE.Group();

  // ---------- Cuerpo (fijo) ----------
  const body = new THREE.Group();
  body.position.set(0, -13, -6);
  root.add(body);
  const torso = sphere(8.5, steel, 1, 1.25, 1);
  body.add(torso);
  const chest = sphere(4.5, gold, 1, 1.2, 0.6);
  chest.position.set(0, 0, 6.8);
  body.add(chest);
  // Mechones largos del manto
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const t = tuft(7 + (i % 3), 1.6, i % 2 ? steel : mat(0x5c6a7d));
    t.position.set(Math.sin(a) * 7.5, -4, Math.cos(a) * 6.5);
    t.rotation.z = -Math.sin(a) * 0.25;
    t.rotation.x = Math.cos(a) * 0.25;
    body.add(t);
  }
  // Cola (se mueve con la sonrisa)
  const tail = new THREE.Group();
  tail.position.set(0, 7, -7);
  const tailMesh = tuft(6, 1.4, steel);
  tailMesh.rotation.x = Math.PI; // apunta hacia arriba
  tail.add(tailMesh);
  body.add(tail);

  // ---------- Cabeza (gira contigo) ----------
  const head = new THREE.Group();
  root.add(head);

  const skull = sphere(7, gold, 1.05, 0.95, 1);
  head.add(skull);

  // Pelo dorado alrededor de la cara (mejillas)
  for (const s of [-1, 1]) {
    const cheek = sphere(3.1, goldLight, 0.85, 1.05, 0.85);
    cheek.position.set(s * 5.2, -2.2, 2.2);
    head.add(cheek);
    for (let i = 0; i < 4; i++) {
      const t = tuft(4 + i, 1.1, goldLight);
      t.position.set(s * (4.4 + i * 0.6), -4.2, 2.2 - i);
      t.rotation.z = s * 0.25;
      head.add(t);
    }
  }

  // Flequillo y pelo de la cabeza
  for (let i = 0; i < 9; i++) {
    const a = -0.9 + (i / 8) * 1.8;
    const t = tuft(3.2, 1.2, gold);
    t.position.set(Math.sin(a) * 6.2, 5.2 - Math.abs(a) * 1.2, Math.cos(a) * 3.2);
    t.rotation.z = -Math.sin(a) * 0.9;
    t.rotation.x = 0.5;
    head.add(t);
  }

  // Moño en la cabeza con lacito rojo
  const knot = sphere(2.6, gold, 1, 1.3, 1);
  knot.position.set(0, 7, 0);
  head.add(knot);
  const bow = new THREE.Group();
  bow.position.set(0, 7.2, 1.8);
  for (const s of [-1, 1]) {
    const loop = sphere(1.3, bowMat, 1.2, 0.8, 0.45);
    loop.rotation.z = s * 0.35;
    loop.position.x = s * 1.4;
    bow.add(loop);
  }
  bow.add(sphere(0.7, bowMat));
  head.add(bow);

  // Orejas puntiagudas (se levantan con las cejas)
  const ears = [];
  for (const s of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(s * 4.6, 5, -0.5);
    const shape = new THREE.Mesh(new THREE.ConeGeometry(2.3, 6.5, 4), gold);
    shape.position.y = 3;
    shape.scale.z = 0.45;
    ear.add(shape);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4.2, 4), pink);
    inner.position.set(0, 2.6, 0.5);
    inner.scale.z = 0.3;
    ear.add(inner);
    ear.rotation.z = s * -0.35;
    head.add(ear);
    ears.push({ obj: ear, side: s });
  }

  // Hocico
  const muzzle = new THREE.Group();
  muzzle.position.set(0, -2, 5.5);
  head.add(muzzle);
  const snout = sphere(3.2, goldLight, 1.05, 0.8, 1.05);
  muzzle.add(snout);
  const nose = sphere(1.3, dark, 1.2, 0.85, 0.9);
  nose.position.set(0, 1, 3.1);
  muzzle.add(nose);
  const noseShine = sphere(0.3, shine);
  noseShine.position.set(-0.4, 1.5, 4);
  muzzle.add(noseShine);
  // Bigotes / barba
  for (const s of [-1, 0, 1]) {
    const t = tuft(4.5, 1.1, goldLight);
    t.position.set(s * 1.6, -2, 2);
    t.rotation.x = 0.3;
    muzzle.add(t);
  }

  // Boca: interior oscuro, lengua y mandíbula que baja
  const mouthInside = sphere(1.9, mat(0x5a1f2b, 0.6), 1.2, 0.6, 0.6);
  mouthInside.position.set(0, -1.5, 2.2);
  mouthInside.scale.y = 0.01;
  muzzle.add(mouthInside);
  const jaw = new THREE.Group();
  jaw.position.set(0, -1.2, -0.5);
  muzzle.add(jaw);
  const jawMesh = sphere(2.5, goldLight, 1, 0.5, 1.1);
  jawMesh.position.set(0, -0.8, 1.6);
  jaw.add(jawMesh);
  const tongue = sphere(1.2, pink, 1, 0.35, 1.5);
  tongue.position.set(0, -0.3, 2.6);
  jaw.add(tongue);

  // Ojos con párpados
  const eyes = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(s * 2.9, 1.3, 5.6);
    head.add(eye);
    const ball = sphere(1.35, dark);
    eye.add(ball);
    const glint = sphere(0.35, shine);
    glint.position.set(-0.4, 0.5, 1.2);
    ball.add(glint);
    // Párpado: media esfera dorada que baja al parpadear
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      gold
    );
    lid.rotation.x = -Math.PI / 2 + 0.2; // abierto: el párpado queda hacia arriba y atrás
    eye.add(lid);
    // Ceja: mechón sobre el ojo
    const brow = sphere(1.3, goldLight, 1.4, 0.45, 0.6);
    brow.position.set(0, 2, 0);
    eye.add(brow);
    eyes.push({ ball, lid, brow, side: s });
  }

  // ---------- Animación ----------
  const q = new THREE.Quaternion();
  const neutral = new THREE.Quaternion();
  const cur = { blinkL: 0, blinkR: 0, jaw: 0, browUp: 0, browDown: 0, smile: 0, lookX: 0, lookY: 0 };
  let t0 = performance.now();

  function update(scores, headQuat, detected) {
    const s = detected ? scores : {};
    const k = 0.45;
    const L = (a, b) => a + (b - a) * k;

    // Imagen en espejo: izquierda y derecha se cruzan
    cur.blinkL = L(cur.blinkL, s.eyeBlinkLeft ?? 0);
    cur.blinkR = L(cur.blinkR, s.eyeBlinkRight ?? 0);
    cur.jaw = L(cur.jaw, s.jawOpen ?? 0);
    cur.browUp = L(cur.browUp, s.browInnerUp ?? 0);
    cur.browDown = L(cur.browDown, ((s.browDownLeft ?? 0) + (s.browDownRight ?? 0)) / 2);
    cur.smile = L(cur.smile, ((s.mouthSmileLeft ?? 0) + (s.mouthSmileRight ?? 0)) / 2);
    cur.lookX = L(cur.lookX, (s.eyeLookInLeft ?? 0) - (s.eyeLookOutLeft ?? 0));
    cur.lookY = L(cur.lookY, (s.eyeLookDownLeft ?? 0) - (s.eyeLookUpLeft ?? 0));

    q.copy(detected ? headQuat : neutral);
    head.quaternion.slerp(q, k);

    // Párpados: rotan hacia abajo para cerrar el ojo
    for (const e of eyes) {
      const blink = e.side < 0 ? cur.blinkL : cur.blinkR;
      e.lid.rotation.x = -Math.PI / 2 + 0.2 + Math.min(1, blink * 1.15) * (Math.PI / 2 + 0.25);
      e.ball.rotation.y = cur.lookX * 0.5;
      e.ball.rotation.x = cur.lookY * 0.4;
      e.brow.position.y = 2 + cur.browUp * 0.9 - cur.browDown * 0.6;
      e.brow.rotation.z = e.side * (cur.browDown * 0.4 - cur.browUp * 0.2);
    }

    // Orejas: se paran con las cejas arriba y se echan atrás con el ceño
    for (const e of ears) {
      e.obj.rotation.z = e.side * (-0.35 + cur.browUp * 0.25 - cur.browDown * 0.35);
      e.obj.rotation.x = -cur.browDown * 0.5;
    }

    // Boca
    jaw.rotation.x = cur.jaw * 0.75;
    mouthInside.scale.y = 0.01 + cur.jaw * 0.6;
    tongue.position.z = 2.6 + cur.jaw * 0.8;

    // Cola: mueve la cola cuando sonríes
    const now = performance.now();
    const wag = Math.sin((now - t0) / 90) * cur.smile;
    tail.rotation.z = wag * 0.8;
    tail.rotation.x = -0.4 - cur.smile * 0.3;
  }

  return { group: root, update };
}
