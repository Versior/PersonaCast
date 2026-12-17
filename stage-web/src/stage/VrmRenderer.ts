import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { mediaUrl } from '@/lib/api';
import type { Emotion } from '@/types/contract';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';
import { createProceduralAvatar } from './ProceduralAvatar';

type Notice = (message: string) => void;
type Rotation = { x: number; y: number; z: number };
type BoneName =
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'rightShoulder'
  | 'leftUpperArm'
  | 'rightUpperArm'
  | 'leftLowerArm'
  | 'rightLowerArm';
type EmotionExpression = 'happy' | 'sad' | 'angry' | 'surprised' | 'relaxed';

const DEFAULT_VRM_URL = '/demo/seed-san.vrm';
const BONE_NAMES: BoneName[] = [
  'spine',
  'chest',
  'neck',
  'head',
  'leftShoulder',
  'rightShoulder',
  'leftUpperArm',
  'rightUpperArm',
  'leftLowerArm',
  'rightLowerArm',
];
const EMOTION_EXPRESSIONS: EmotionExpression[] = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];
const VISEME_EXPRESSIONS = ['aa', 'ih', 'ou', 'ee', 'oh'] as const;

function rotation(x = 0, y = 0, z = 0): Rotation {
  return { x, y, z };
}

function emptyPose(): Record<BoneName, Rotation> {
  return {
    spine: rotation(),
    chest: rotation(),
    neck: rotation(),
    head: rotation(),
    leftShoulder: rotation(),
    rightShoulder: rotation(),
    leftUpperArm: rotation(),
    rightUpperArm: rotation(),
    leftLowerArm: rotation(),
    rightLowerArm: rotation(),
  };
}

function initializeVrmPose(model: VRM) {
  const pose = emptyPose();
  pose.leftUpperArm = rotation(0.08, 0, 0.82);
  pose.rightUpperArm = rotation(0.08, 0, -0.82);
  pose.leftLowerArm = rotation(0, 0, 0.22);
  pose.rightLowerArm = rotation(0, 0, -0.22);
  for (const name of BONE_NAMES) {
    const bone = model.humanoid?.getNormalizedBoneNode(name);
    if (bone) bone.rotation.set(pose[name].x, pose[name].y, pose[name].z);
  }
  model.update(0);
}

function dampRotation(
  object: THREE.Object3D,
  target: Rotation,
  delta: number,
  lambda = 9,
) {
  object.rotation.x = THREE.MathUtils.damp(object.rotation.x, target.x, lambda, delta);
  object.rotation.y = THREE.MathUtils.damp(object.rotation.y, target.y, lambda, delta);
  object.rotation.z = THREE.MathUtils.damp(object.rotation.z, target.z, lambda, delta);
}

function emotionExpression(emotion: Emotion): EmotionExpression {
  if (emotion === 'happy' || emotion === 'excited') return 'happy';
  if (emotion === 'sad') return 'sad';
  if (emotion === 'angry') return 'angry';
  if (emotion === 'surprised') return 'surprised';
  return 'relaxed';
}

function performancePose(frame: AvatarFrame): Record<BoneName, Rotation> {
  const pose = emptyPose();
  const waveCycle = Math.sin(frame.time * 7.5);
  const cheerCycle = Math.sin(frame.time * 2.8);
  const nodCycle = Math.sin(frame.motionElapsed * 7.2);
  const sway = Math.sin(frame.time * 1.2);
  const breathing = frame.breath;
  const speechAmplitude = frame.speaking ? Math.min(1, frame.mouth * 1.1 + 0.18) : 0;
  const shock = frame.motion === 'shocked' ? Math.exp(-frame.motionElapsed * 3.5) : 0;
  const alternating = Math.sin(frame.time * 3.3);
  const gesture = frame.gesture;

  pose.spine = rotation(
    0.018 * breathing + (frame.motion === 'listen' ? 0.075 : 0) - 0.17 * shock,
    0.025 * sway + (frame.motion === 'point_card' ? 0.12 : 0),
    0.018 * sway + (frame.motion === 'cheer' ? 0.04 * cheerCycle : 0),
  );
  pose.chest = rotation(
    0.024 * breathing + (frame.motion === 'listen' ? 0.035 : 0) - 0.08 * shock,
    0.018 * sway + (frame.motion === 'point_card' ? 0.14 : 0),
    0.025 * breathing + (frame.motion === 'wave' ? 0.035 * waveCycle : 0),
  );
  pose.neck = rotation(
    frame.pitch + (frame.motion === 'nod' ? 0.11 * nodCycle : 0) + (frame.motion === 'listen' ? 0.035 : 0),
    frame.yaw + (frame.motion === 'point_card' ? 0.08 : 0),
    frame.tilt + (frame.motion === 'listen' ? 0.11 : 0) + (frame.motion === 'wave' ? -0.025 * waveCycle : 0),
  );
  pose.head = rotation(
    (frame.speaking ? Math.sin(frame.time * 6.1) * frame.mouth * 0.045 : 0) +
      (frame.motion === 'nod' ? 0.15 * nodCycle : 0) +
      0.012 * Math.sin(frame.time * 1.7),
    frame.yaw * 0.42 + (frame.motion === 'point_card' ? 0.04 : 0),
    frame.tilt * 0.55 + (frame.motion === 'wave' ? 0.035 * waveCycle : 0) +
      (frame.motion === 'cheer' ? 0.025 * cheerCycle : 0),
  );

  pose.leftShoulder = rotation(
    0.035 * breathing + (frame.motion === 'listen' ? 0.06 : 0) + 0.09 * shock,
    0,
    0.035 * breathing + (frame.motion === 'cheer' ? 0.06 : 0),
  );
  pose.rightShoulder = rotation(
    0.035 * breathing + (frame.motion === 'listen' ? 0.06 : 0) + 0.09 * shock,
    0,
    -0.035 * breathing - (frame.motion === 'cheer' ? 0.06 : 0),
  );

  pose.leftUpperArm = rotation(0.08, 0, 0.82);
  pose.rightUpperArm = rotation(0.08, 0, -0.82);
  pose.leftLowerArm = rotation(0, 0, 0.22);
  pose.rightLowerArm = rotation(0, 0, -0.22);

  if (frame.motion === 'wave') {
    pose.rightUpperArm = rotation(-0.08 + 0.08 * waveCycle, 0, -1.48 + 0.08 * waveCycle * gesture);
    pose.rightLowerArm = rotation(-0.12 + 0.2 * waveCycle, 0, -0.64 + 0.22 * waveCycle * gesture);
    pose.spine.z += 0.028 * waveCycle;
  } else if (frame.motion === 'cheer') {
    pose.leftUpperArm = rotation(-0.16, 0, 1.62 + 0.08 * cheerCycle * gesture);
    pose.rightUpperArm = rotation(-0.16, 0, -1.62 - 0.08 * cheerCycle * gesture);
    pose.leftLowerArm = rotation(-0.12, 0, 0.45 + 0.08 * cheerCycle);
    pose.rightLowerArm = rotation(-0.12, 0, -0.45 - 0.08 * cheerCycle);
  } else if (frame.motion === 'point_card') {
    pose.rightUpperArm = rotation(-0.18, -0.24, -0.42);
    pose.rightLowerArm = rotation(-0.06, 0.12, -0.86);
  } else if (frame.motion === 'shocked') {
    pose.leftShoulder.x += 0.14 * shock;
    pose.rightShoulder.x += 0.14 * shock;
    pose.leftUpperArm = rotation(-0.08, 0.12, 0.36 - 0.36 * shock);
    pose.rightUpperArm = rotation(-0.08, -0.12, -0.36 + 0.36 * shock);
    pose.leftLowerArm = rotation(-0.08, 0, 0.12);
    pose.rightLowerArm = rotation(-0.08, 0, -0.12);
  } else if (frame.motion === 'talk' || frame.speaking) {
    const emphasis = 0.34 * speechAmplitude;
    pose.leftUpperArm.z += Math.max(0, -alternating) * emphasis;
    pose.rightUpperArm.z -= Math.max(0, alternating) * emphasis;
    pose.leftLowerArm.z += Math.max(0, -alternating) * 0.28 * speechAmplitude;
    pose.rightLowerArm.z -= Math.max(0, alternating) * 0.28 * speechAmplitude;
    pose.leftUpperArm.x = -0.12 * speechAmplitude;
    pose.rightUpperArm.x = -0.12 * speechAmplitude;
  }

  if (frame.motion === 'listen') {
    pose.leftUpperArm.x = -0.08;
    pose.rightUpperArm.x = -0.08;
  }
  return pose;
}

function fallbackPose(frame: AvatarFrame): Record<BoneName, Rotation> {
  const target = performancePose(frame);
  const waveCycle = Math.sin(frame.time * 7.5);
  const cheerCycle = Math.sin(frame.time * 2.8);
  const shock = frame.motion === 'shocked' ? Math.exp(-frame.motionElapsed * 3.5) : 0;
  const alternating = Math.sin(frame.time * 3.3);
  const speechAmplitude = frame.speaking ? Math.min(1, frame.mouth * 1.1 + 0.18) : 0;
  target.leftUpperArm.z = -0.2;
  target.rightUpperArm.z = 0.2;
  target.leftLowerArm.z = -0.18;
  target.rightLowerArm.z = 0.18;

  if (frame.motion === 'wave') {
    target.rightUpperArm.z = 1.72 + 0.08 * waveCycle;
    target.rightLowerArm.z = 0.55 + 0.18 * waveCycle;
  } else if (frame.motion === 'cheer') {
    target.leftUpperArm.z = -1.72 - 0.08 * cheerCycle;
    target.rightUpperArm.z = 1.72 + 0.08 * cheerCycle;
    target.leftLowerArm.z = -0.48;
    target.rightLowerArm.z = 0.48;
  } else if (frame.motion === 'point_card') {
    target.rightUpperArm.z = 0.92;
    target.rightLowerArm.z = 0.68;
  } else if (frame.motion === 'shocked') {
    target.leftUpperArm.z = -0.55 + 0.3 * shock;
    target.rightUpperArm.z = 0.55 - 0.3 * shock;
    target.leftShoulder.x += 0.14 * shock;
    target.rightShoulder.x += 0.14 * shock;
  } else if (frame.motion === 'talk' || frame.speaking) {
    target.leftUpperArm.z -= Math.max(0, -alternating) * 0.3 * speechAmplitude;
    target.rightUpperArm.z += Math.max(0, alternating) * 0.3 * speechAmplitude;
    target.leftLowerArm.z -= Math.max(0, -alternating) * 0.2 * speechAmplitude;
    target.rightLowerArm.z += Math.max(0, alternating) * 0.2 * speechAmplitude;
  }
  return target;
}

export class VrmRenderer implements AvatarRenderer {
  private fallback: THREE.Group | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private contextLost = false;
  private lastRenderedWidth = -1;
  private lastRenderedHeight = -1;
  private lastRequestedWidth = -1;
  private lastRequestedHeight = -1;
  private readonly lookAtTarget = new THREE.Object3D();
  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    this.notice('WebGL 图形上下文已丢失，正在等待恢复。');
  };
  private readonly onContextRestored = () => {
    this.contextLost = false;
    this.notice('');
    this.syncViewport(true);
  };
  private vrm: VRM | null = null;
  private loadToken = 0;
  private readonly emotionWeights: Record<EmotionExpression, number> = {
    happy: 0,
    sad: 0,
    angry: 0,
    surprised: 0,
    relaxed: 0,
  };
  private readonly visemeWeights = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    modelUrl: string | null,
    private readonly notice: Notice,
  ) {
    if (!canvas.getContext('webgl2')) {
      notice('当前浏览器不支持 WebGL 2，已启用程序化 3D 形象。');
      return;
    }
    try {
      const initialWidth = canvas.width;
      const initialHeight = canvas.height;
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.lastRequestedWidth = initialWidth;
      this.lastRequestedHeight = initialHeight;
      this.lastRenderedWidth = canvas.width;
      this.lastRenderedHeight = canvas.height;
      this.canvas.addEventListener('webglcontextlost', this.onContextLost);
      this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
      this.camera.position.set(0, 1.25, 4.6);
      this.camera.add(this.lookAtTarget);
      this.scene.add(this.camera);
      this.syncViewport(true);
      this.scene.add(new THREE.HemisphereLight(0xcbdcff, 0x192033, 0.85));

      const key = new THREE.DirectionalLight(0xffe4c5, 1.65);
      key.position.set(-2.2, 3.4, 4);
      this.scene.add(key);

      const fill = new THREE.DirectionalLight(0xd8e8ff, 0.65);
      fill.position.set(3.2, 1.4, 2.6);
      this.scene.add(fill);

      const rim = new THREE.DirectionalLight(0x9fc9ff, 0.7);
      rim.position.set(0.8, 2.8, -3.2);
      this.scene.add(rim);

      const loader = new GLTFLoader();
      loader.crossOrigin = 'anonymous';
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const token = ++this.loadToken;
      loader.load(mediaUrl(modelUrl || DEFAULT_VRM_URL), (gltf) => {
        if (token !== this.loadToken || !this.scene) {
          VRMUtils.deepDispose(gltf.scene);
          return;
        }
        let loaded: VRM | undefined;
        try {
          loaded = gltf.userData.vrm as VRM | undefined;
          if (!loaded) {
            VRMUtils.deepDispose(gltf.scene);
            this.enableFallback('VRM 文件未包含有效形象，已启用程序化形象。');
            return;
          }
          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          VRMUtils.combineSkeletons(gltf.scene);
          VRMUtils.combineMorphs(loaded);
          initializeVrmPose(loaded);
          loaded.scene.traverse((object) => {
            object.frustumCulled = false;
          });
          if (loaded.meta.metaVersion === '0') VRMUtils.rotateVRM0(loaded);
          this.vrm = loaded;
          this.scene.add(loaded.scene);
          this.frameModel(loaded);
        } catch {
          if (loaded) {
            this.scene?.remove(loaded.scene);
            VRMUtils.deepDispose(loaded.scene);
            this.vrm = null;
          } else {
            VRMUtils.deepDispose(gltf.scene);
          }
          this.enableFallback('VRM 资产无法初始化，已启用程序化形象。');
        }
      }, undefined, () => {
        if (token === this.loadToken) this.enableFallback('VRM 资产加载失败，已启用程序化形象。');
      });
    } catch {
      this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
      notice('VRM WebGL 初始化失败。');
      this.renderer?.dispose();
      this.renderer = null;
      this.scene = null;
      this.camera = null;
    }
  }

  draw(frame: AvatarFrame) {
    if (!this.renderer || !this.scene || !this.camera) return;
    this.syncViewport();
    if (this.contextLost) return;
    if (!this.vrm) {
      if (this.fallback) this.drawFallback(frame);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.lookAtTarget.position.set(frame.gazeX * 4.2, -frame.gazeY * 2.8, -0.5);
    if (this.vrm.lookAt) this.vrm.lookAt.target = this.lookAtTarget;
    const delta = frame.delta;
    const humanoid = this.vrm.humanoid;
    const targets = performancePose(frame);
    for (const name of BONE_NAMES) {
      const bone = humanoid?.getNormalizedBoneNode(name);
      if (bone) dampRotation(bone, targets[name], delta, name === 'head' ? 11 : 8);
    }

    this.updateExpressions(frame, delta);
    this.vrm.update(delta);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.loadToken += 1;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    if (this.vrm && this.scene) {
      this.scene.remove(this.vrm.scene);
      VRMUtils.deepDispose(this.vrm.scene);
    }
    this.vrm = null;
    this.renderer?.dispose();
    this.renderer = null;
    if (this.fallback) {
      this.scene?.remove(this.fallback);
      this.disposeGroup(this.fallback);
    }
    this.fallback = null;
    this.scene = null;
  }

  private syncViewport(force = false) {
    if (!this.renderer || !this.camera) return;
    if (
      this.canvas.clientWidth === 0 ||
      this.canvas.clientHeight === 0 ||
      this.canvas.width === 0 ||
      this.canvas.height === 0
    ) return;
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (!force && width === this.lastRenderedWidth && height === this.lastRenderedHeight) {
      return;
    }

    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    const canvasMatchesLastRender =
      width === this.lastRenderedWidth && height === this.lastRenderedHeight;
    const requestedWidth =
      force && canvasMatchesLastRender ? this.lastRequestedWidth : width;
    const requestedHeight =
      force && canvasMatchesLastRender ? this.lastRequestedHeight : height;
    this.renderer.setSize(requestedWidth, requestedHeight, false);
    this.lastRequestedWidth = requestedWidth;
    this.lastRequestedHeight = requestedHeight;
    this.lastRenderedWidth = this.canvas.width;
    this.lastRenderedHeight = this.canvas.height;
    if (this.vrm) this.frameModel(this.vrm);
  }

  private enableFallback(message: string) {
    if (!this.scene || this.fallback) return;
    this.fallback = createProceduralAvatar();
    this.scene.add(this.fallback);
    this.notice(message);
  }

  private frameModel(model: VRM) {
    const camera = this.camera;
    if (!camera) return;

    model.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model.scene);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const head = model.humanoid?.getNormalizedBoneNode('head');
    const chest =
      model.humanoid?.getNormalizedBoneNode('chest') ??
      model.humanoid?.getNormalizedBoneNode('neck');
    const hips = model.humanoid?.getNormalizedBoneNode('hips');
    const headPosition = head?.getWorldPosition(new THREE.Vector3());
    const chestPosition = chest?.getWorldPosition(new THREE.Vector3());
    const hipsPosition = hips?.getWorldPosition(new THREE.Vector3());
    const modelHeight = Math.max(size.y, 0.1);
    const headY = headPosition?.y ?? bounds.max.y - modelHeight * 0.12;
    const chestY = chestPosition?.y ?? headY - modelHeight * 0.42;
    const hipsY = hipsPosition?.y ?? chestY - modelHeight * 0.42;
    const frameTop = headY + modelHeight * 0.11;
    const frameBottom = hipsY + (chestY - hipsY) * 0.32;
    const frameHeight = Math.max(frameTop - frameBottom, modelHeight * 0.38) * 1.08;
    const targetY = frameBottom + frameHeight / 2;
    const verticalFov = THREE.MathUtils.degToRad(camera.fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
    const verticalDistance = frameHeight / (2 * Math.tan(verticalFov / 2));
    const upperBodyWidth = Math.max(modelHeight * 0.34, Math.min(size.x, modelHeight * 0.62));
    const horizontalDistance = upperBodyWidth / (2 * Math.tan(horizontalFov / 2));
    const distance = Math.max(verticalDistance, horizontalDistance) * 1.08;

    camera.position.set(center.x, targetY, center.z + distance);
    camera.near = Math.max(0.01, distance / 100);
    camera.far = Math.max(20, distance * 10);
    camera.lookAt(center.x, targetY, center.z);
    camera.updateProjectionMatrix();
    this.scene?.updateMatrixWorld(true);
  }

  private drawFallback(frame: AvatarFrame) {
    const fallback = this.fallback;
    if (!fallback) return;
    const targets = fallbackPose(frame);
    for (const name of BONE_NAMES) {
      const bone = fallback.getObjectByName(name);
      if (bone) dampRotation(bone, targets[name], frame.delta, name === 'head' ? 11 : 8);
    }

    const eyes = fallback.getObjectByName('eyes');
    if (eyes) {
      eyes.scale.y = THREE.MathUtils.damp(eyes.scale.y, 1 - frame.blink * 0.85, 14, frame.delta);
      eyes.position.set(frame.gazeX * 0.04, -frame.gazeY * 0.025, 0);
    }
    const torso = fallback.getObjectByName('torso');
    if (torso) {
      torso.scale.y = THREE.MathUtils.damp(torso.scale.y, 1.08 + frame.breath * 0.008, 5, frame.delta);
    }
    const mouth = fallback.getObjectByName('mouth');
    if (mouth) {
      mouth.scale.x = THREE.MathUtils.damp(mouth.scale.x, 0.45 + frame.round * 0.5 + frame.spread * 0.2, 14, frame.delta);
      mouth.scale.y = THREE.MathUtils.damp(mouth.scale.y, 0.15 + frame.mouth * 1.4, 14, frame.delta);
      mouth.scale.z = THREE.MathUtils.damp(mouth.scale.z, 0.35, 14, frame.delta);
    }
  }

  private updateExpressions(frame: AvatarFrame, delta: number) {
    const expressions = this.vrm?.expressionManager;
    if (!expressions) return;
    const activeExpression = emotionExpression(frame.emotion);
    for (const expression of EMOTION_EXPRESSIONS) {
      const target = expression === activeExpression ? (expression === 'relaxed' ? 0.3 : 0.65) : 0;
      this.emotionWeights[expression] = THREE.MathUtils.damp(
        this.emotionWeights[expression],
        target,
        7,
        delta,
      );
      expressions.setValue(expression, this.emotionWeights[expression]);
    }

    expressions.setValue('blink', frame.blink);
    for (const viseme of VISEME_EXPRESSIONS) {
      const weight = THREE.MathUtils.damp(
        this.visemeWeights[viseme],
        frame.visemes[viseme],
        16,
        delta,
      );
      this.visemeWeights[viseme] = weight;
      expressions.setValue(viseme, weight);
    }
  }

  private disposeGroup(group: THREE.Group) {
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material.dispose());
    });
  }
}
