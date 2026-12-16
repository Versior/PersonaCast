import * as THREE from 'three';

/** Builds the zero-weight VRM-compatible 3D presenter used before or instead of a VRM file. */
export function createProceduralAvatar() {
  const group = new THREE.Group();
  const material = (color: number, roughness = 0.78) => new THREE.MeshStandardMaterial({ color, roughness });
  const sphere = (
    parent: THREE.Object3D,
    name: string,
    color: number,
    position: [number, number, number],
    scale: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material(color));
    mesh.name = name;
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    parent.add(mesh);
    return mesh;
  };

  const spine = new THREE.Group();
  spine.name = 'spine';
  group.add(spine);
  sphere(spine, 'torso', 0x394f78, [0, 0.05, 0], [0.82, 1.08, 0.46]);

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.y = 0.55;
  spine.add(chest);
  const shoulderDetail = sphere(chest, 'shoulder-detail', 0x6079a7, [0, 0, 0.04], [0.94, 0.49, 0.5]);
  shoulderDetail.rotation.z = Math.PI;

  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.82, 0);
  spine.add(neck);
  sphere(neck, 'neck-shape', 0xefbd9d, [0, 0.14, 0], [0.22, 0.35, 0.25]);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.58, 0.08);
  neck.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.68, 40, 32), material(0xf0c19f));
  face.scale.set(0.78, 1, 0.65);
  head.add(face);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.55),
    material(0x30283d),
  );
  hair.scale.set(0.84, 1, 0.74);
  hair.position.y = 0.06;
  head.add(hair);
  const fringe = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 24, 18, 0, Math.PI * 2, 0.1, Math.PI * 0.48),
    material(0x493f58),
  );
  fringe.position.set(-0.08, 0.23, 0.25);
  fringe.scale.set(1.4, 0.75, 0.72);
  fringe.rotation.z = -0.22;
  head.add(fringe);

  const eyeMaterial = material(0x2b3450, 0.36);
  const eyes = new THREE.Group();
  eyes.name = 'eyes';
  head.add(eyes);
  for (const x of [-0.28, 0.28]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), eyeMaterial);
    eye.position.set(x, 0.04, 0.4);
    eye.scale.set(1, 0.72, 0.45);
    eyes.add(eye);
    const highlight = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), material(0xfff4e9, 0.3));
    highlight.position.set(x - 0.022, 0.07, 0.433);
    eyes.add(highlight);
  }
  for (const x of [-0.47, 0.47]) {
    const blush = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), material(0xe18f86));
    blush.position.set(x, -0.16, 0.43);
    blush.scale.set(0.11, 0.055, 0.035);
    head.add(blush);
  }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 12), material(0x773d48, 0.42));
  mouth.name = 'mouth';
  mouth.position.set(0, -0.3, 0.405);
  mouth.scale.set(0.45, 0.15, 0.35);
  head.add(mouth);

  const armMaterial = material(0x435982);
  const createArm = (side: 'left' | 'right', direction: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.name = `${side}Shoulder`;
    shoulder.position.set(direction * 0.74, -0.02, 0.02);
    chest.add(shoulder);
    sphere(shoulder, `${side}-shoulder-cap`, 0x6079a7, [0, 0, 0], [0.28, 0.22, 0.31]);

    const upperArm = new THREE.Group();
    upperArm.name = `${side}UpperArm`;
    upperArm.position.set(direction * 0.03, -0.05, 0);
    shoulder.add(upperArm);
    const upperSegment = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.48, 4, 12), armMaterial);
    upperSegment.position.y = -0.3;
    upperArm.add(upperSegment);

    const lowerArm = new THREE.Group();
    lowerArm.name = `${side}LowerArm`;
    lowerArm.position.y = -0.61;
    upperArm.add(lowerArm);
    const lowerSegment = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.42, 4, 12), armMaterial);
    lowerSegment.position.y = -0.27;
    lowerArm.add(lowerSegment);
    sphere(lowerArm, `${side}-hand`, 0xefbd9d, [0, -0.56, 0.015], [0.14, 0.16, 0.14]);
  };
  createArm('left', -1);
  createArm('right', 1);

  return group;
}
