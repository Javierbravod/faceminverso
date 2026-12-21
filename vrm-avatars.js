// Avatares VRM (el formato más usado por VTubers) de la colección gratuita 100Avatars de
// Polygonal Mind, con licencia CC0. Los archivos se cargan desde Arweave (almacenamiento
// permanente) usando el catálogo de opensourceavatars.com.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

export const VRM_AVATARS = {
  rabbit: { label: "Conejo", url: "https://arweave.net/RymRtrmhHx_f9ZDvtvIQb1noTHvILdjoTg5G7L2DR-8", zoom: 2.2 },
  robot: { label: "Robot", url: "https://arweave.net/DUR8v-IugXppdMBxPdE1rDO2dZCJJ7ZgBTXSRgPJFNo" },
  astronaut: { label: "Astronauta", url: "https://arweave.net/T0c0z_XEPQHy3vyXz31XB22s_6JTqHdnau8exq_I8tI" },
  alien: { label: "Alien", url: "https://arweave.net/FB3g343NrNmQrr4V0191V93pbzOVwTiQWF3PEcL4MNg" },
  frog: { label: "Rana", url: "https://arweave.net/0iS8IZahQQDqY27djsEsshpDmWJHEoOSfxwYVJ1Opys" },
  teddy: { label: "Osito", url: "https://arweave.net/KbaYR3YmtjweLgEcJAWekeh3MNAlF9ZWOYJkbNfi8MM" },
};

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

// Crea un avatar VRM listo para animar. Se carga cuando se elige por primera vez.
export function createVrmAvatar(id, onStatus) {
  const group = new THREE.Group();
  group.visible = false;
  let vrm = null;
  let loading = null;
  const q = new THREE.Quaternion(), neckQ = new THREE.Quaternion(), neutral = new THREE.Quaternion();
  const restWorld = {};
  const cur = {};

  function load() {
    if (loading) return loading;
    onStatus?.("Cargando " + VRM_AVATARS[id].label.toLowerCase() + "…");
    loading = new Promise((resolve, reject) => {
      loader.load(
        VRM_AVATARS[id].url,
        (gltf) => {
          vrm = gltf.userData.vrm;
          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          VRMUtils.combineSkeletons?.(gltf.scene);
          VRMUtils.rotateVRM0(vrm); // los VRM 0.x miran hacia -Z
          const model = vrm.scene;
          group.add(model);
          // Bajar los brazos de la pose en T
          const h = vrm.humanoid;
          h.getNormalizedBoneNode("leftUpperArm")?.rotation.set(0, 0, 1.2);
          h.getNormalizedBoneNode("rightUpperArm")?.rotation.set(0, 0, -1.2);
          vrm.update(0);
          // Cada avatar tiene otro tamaño: lo escalamos para que mida 40 unidades y lo centramos
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          model.scale.setScalar((40 * (VRM_AVATARS[id].zoom ?? 1)) / Math.max(size.y, 1e-6));
          model.updateMatrixWorld(true);
          // Centramos en la cabeza para ver cara y hombros
          const headPos = new THREE.Vector3();
          h.getRawBoneNode("head").getWorldPosition(headPos);
          box.setFromObject(model);
          // Punto medio entre el hueso de la cabeza y la parte de arriba (orejas, cascos, etc.)
          const focusY = (headPos.y + box.max.y) / 2;
          model.position.sub(new THREE.Vector3(headPos.x, focusY, headPos.z)).add(new THREE.Vector3(0, -4, 0));
          for (const name of ["neck", "head"]) {
            const b = h.getNormalizedBoneNode(name);
            if (b) restWorld[name] = b.quaternion.clone();
          }
          onStatus?.(null);
          resolve();
        },
        undefined,
        (err) => {
          console.error(err);
          onStatus?.("No se pudo cargar el avatar.");
          reject(err);
        }
      );
    });
    return loading;
  }

  const smooth = (key, value, k = 0.5) => (cur[key] = (cur[key] ?? 0) + (value - (cur[key] ?? 0)) * k);

  function update(scores, headQuat, detected, dt) {
    if (!vrm) return;
    const s = detected ? scores : {};
    const em = vrm.expressionManager;

    // Las imágenes están en espejo: el ojo izquierdo del usuario es el derecho del avatar
    const bl = smooth("bl", s.eyeBlinkLeft ?? 0);
    const br = smooth("br", s.eyeBlinkRight ?? 0);
    const jaw = smooth("jaw", s.jawOpen ?? 0);
    const smile = smooth("smile", ((s.mouthSmileLeft ?? 0) + (s.mouthSmileRight ?? 0)) / 2);
    const pucker = smooth("pucker", s.mouthPucker ?? 0);
    const funnel = smooth("funnel", s.mouthFunnel ?? 0);
    const browUp = smooth("browUp", s.browInnerUp ?? 0);
    const browDown = smooth("browDown", ((s.browDownLeft ?? 0) + (s.browDownRight ?? 0)) / 2);

    if (em) {
      const set = (n, v) => em.getExpression(n) && em.setValue(n, Math.min(1, Math.max(0, v)));
      if (em.getExpression("blinkLeft") && em.getExpression("blinkRight")) {
        set("blinkLeft", bl * 1.1);
        set("blinkRight", br * 1.1);
      } else {
        set("blink", ((bl + br) / 2) * 1.1);
      }
      set("aa", jaw * 1.3);
      set("ou", pucker);
      set("oh", funnel);
      set("happy", smile * 0.9);
      set("surprised", browUp * 0.8);
      set("angry", browDown * 0.8);
    }

    // Giro de cabeza: 40% en el cuello y el resto en la cabeza
    q.copy(detected ? headQuat : neutral);
    const h = vrm.humanoid;
    const neck = h.getNormalizedBoneNode("neck"), head = h.getNormalizedBoneNode("head");
    // Los huesos normalizados de VRM miran hacia +Z: invertimos X y Z del giro
    const fixed = new THREE.Quaternion(-q.x, q.y, -q.z, q.w);
    neckQ.identity().slerp(fixed, 0.4);
    if (neck) neck.quaternion.slerp(neckQ.clone().multiply(restWorld.neck), 0.5);
    if (head) head.quaternion.slerp(new THREE.Quaternion().identity().slerp(fixed, 0.6).multiply(restWorld.head), 0.5);

    vrm.update(dt);
  }

  return { group, load, update, get loaded() { return !!vrm; } };
}
