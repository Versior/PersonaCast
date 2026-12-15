import * as THREE from 'three';

/** Builds the zero-weight VRM-compatible 3D presenter used before or instead of a VRM file. */
export function createProceduralAvatar() {
  const group = new THREE.Group();
  const material = (color: number, roughness = 0.78) => new THREE.MeshStandardMaterial({ color, roughness });
  const sphere = (name: string, color: number, position: [number, number, number], scale: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material(color));
    mesh.name = name; mesh.position.set(...position); mesh.scale.set(...scale); group.add(mesh); return mesh;
  };

  sphere('torso', 0x394f78, [0, 0.05, 0], [0.82, 1.08, 0.46]);
  sphere('neck', 0xefbd9d, [0, 0.92, 0], [0.22, 0.35, 0.25]);
  const shoulder = sphere('shoulder-detail', 0x6079a7, [0, 0.56, 0.04], [0.94, 0.49, 0.5]);
  shoulder.rotation.z = Math.PI;
  const head = new THREE.Group(); head.name = 'head'; head.position.set(0, 1.57, 0.08); group.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.68, 40, 32), material(0xf0c19f)); face.scale.set(0.78, 1, 0.65); head.add(face);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.55),
    material(0x30283d),
  );
  hair.scale.set(0.84, 1, 0.74);
  hair.position.y = 0.06;
  head.add(hair);
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 18, 0, Math.PI * 2, 0.1, Math.PI * 0.48), material(0x493f58));
  fringe.position.set(-0.08, 0.23, 0.25); fringe.scale.set(1.4, 0.75, 0.72); fringe.rotation.z = -0.22; head.add(fringe);
  const eyeMaterial = material(0x2b3450, 0.36);
  const eyes = new THREE.Group(); eyes.name = 'eyes'; head.add(eyes);
  for (const x of [-0.28, 0.28]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), eyeMaterial);
    eye.position.set(x, 0.04, 0.4); eye.scale.set(1, 0.72, 0.45); eyes.add(eye);
    const highlight = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), material(0xfff4e9, 0.3));
    highlight.position.set(x - 0.022, 0.07, 0.433); eyes.add(highlight);
  }
  for (const x of [-0.47, 0.47]) {
    const blush = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), material(0xe18f86));
    blush.position.set(x, -0.16, 0.43); blush.scale.set(0.11, 0.055, 0.035); head.add(blush);
  }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 12), material(0x773d48, 0.42));
  mouth.name = 'mouth'; mouth.position.set(0, -0.3, 0.405); mouth.scale.set(0.45, 0.15, 0.35); head.add(mouth);
  const armMaterial = material(0x435982);
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.62, 4, 12), armMaterial);
  arm.name = 'raised-arm'; arm.position.set(0.87, 0.65, 0); arm.rotation.z = -0.7; group.add(arm);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), material(0xefbd9d));
  hand.name = 'raised-hand'; hand.position.set(0.98, 1.05, 0.02); group.add(hand);
  return group;
}
