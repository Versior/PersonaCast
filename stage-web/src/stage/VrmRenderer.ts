import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { mediaUrl } from '@/lib/api';
import type { Emotion } from '@/types/contract';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';
import { createProceduralAvatar } from './ProceduralAvatar';

type Notice = (message: string) => void;

export class VrmRenderer implements AvatarRenderer {
  private fallback: THREE.Group | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private readonly lookAtTarget = new THREE.Object3D();
  private vrm: VRM | null = null;
  private loadToken = 0;
  private readonly clock = new THREE.Clock();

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
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(canvas.width, canvas.height, false);
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.fallback = createProceduralAvatar();
      this.scene.add(this.fallback);
      this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
      this.camera.position.set(0, 1.25, 4.6);
      this.camera.add(this.lookAtTarget);
      this.scene.add(new THREE.HemisphereLight(0xffeadf, 0x182038, 2.2));
      const key = new THREE.DirectionalLight(0xfff3db, 2.3);
      key.position.set(1.5, 2.5, 3);
      this.scene.add(key);
      if (!modelUrl) return;
      const loader = new GLTFLoader();
      loader.crossOrigin = 'anonymous';
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const token = ++this.loadToken;
      loader.load(mediaUrl(modelUrl), (gltf) => {
        if (token !== this.loadToken || !this.scene) return;
        const loaded = gltf.userData.vrm as VRM | undefined;
        if (!loaded) {
          notice('VRM 文件未包含有效形象，已启用程序化形象。');
          return;
        }
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.combineSkeletons(gltf.scene);
        VRMUtils.combineMorphs(loaded);
        loaded.scene.traverse((object) => {
          object.frustumCulled = false;
        });
        VRMUtils.rotateVRM0(loaded);
        if (this.fallback) {
          this.scene.remove(this.fallback);
          this.disposeGroup(this.fallback);
          this.fallback = null;
        }
        this.vrm = loaded;
        this.scene.add(loaded.scene);
      }, undefined, () => notice('VRM 资产加载失败，已启用程序化形象。'));
    } catch {
      notice('VRM WebGL 初始化失败，已启用程序化形象。');
      this.renderer = null;
    }
  }

  draw(frame: AvatarFrame) {
    if (!this.renderer || !this.scene || !this.camera) {
      return;
    }
    if (!this.vrm) {
      if (this.fallback) {
        const head = this.fallback.getObjectByName('head');
        const torso = this.fallback.getObjectByName('torso');
        const eyes = this.fallback.getObjectByName('eyes');
        if (head) {
          head.rotation.set(frame.pitch, frame.yaw, frame.tilt);
        }
        if (torso) {
          torso.scale.y = 1.08 + frame.breath * 0.008;
        }
        if (eyes) {
          eyes.scale.y = 1 - frame.blink * 0.85;
          eyes.position.set(frame.gazeX * 0.04, -frame.gazeY * 0.025, 0);
        }
        const mouth = this.fallback.getObjectByName('mouth');
        if (mouth) {
          mouth.scale.set(
            0.45 + frame.round * 0.5 + frame.spread * 0.2,
            0.15 + frame.mouth * 1.4,
            0.35,
          );
        }
        const raisedArm = this.fallback.getObjectByName('raised-arm');
        if (raisedArm) {
          raisedArm.rotation.z =
            frame.motion === 'wave'
              ? -1.15 * frame.gesture
              : frame.motion === 'cheer'
                ? -0.9 * frame.gesture
                : frame.motion === 'point_card'
                  ? -0.36
                  : -0.7;
        }
      }
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.lookAtTarget.position.set(frame.gazeX * 4.2, -frame.gazeY * 2.8, -0.5);
    if (this.vrm.lookAt) this.vrm.lookAt.target = this.lookAtTarget;
    const delta = this.clock.getDelta();
    const humanoid = this.vrm.humanoid;
    const neck = humanoid?.getNormalizedBoneNode('neck');
    if (neck) {
      neck.rotation.x = frame.pitch;
      neck.rotation.y = frame.yaw;
      neck.rotation.z = frame.tilt;
    }
    const arm = humanoid?.getNormalizedBoneNode(
      frame.motion === 'wave' || frame.motion === 'cheer'
        ? 'rightUpperArm'
        : 'leftUpperArm',
    );
    if (arm) {
      arm.rotation.z =
        frame.motion === 'point_card'
          ? -0.9
          : frame.motion === 'wave'
            ? -1.1
            : 0.04 * frame.breath;
    }
    const expressions = this.vrm.expressionManager;
    expressions?.setValue('blink', frame.blink);
    expressions?.setValue(this.expressionFor(frame.emotion), frame.emotion === 'neutral' ? 0 : 0.65);
    expressions?.setValue('aa', frame.mouth);
    expressions?.setValue('oh', frame.round);
    expressions?.setValue('ee', frame.spread);
    this.vrm.update(delta);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.loadToken += 1;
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

  private expressionFor(emotion: Emotion) {
    if (emotion === 'happy' || emotion === 'excited') return 'happy';
    if (emotion === 'sad') return 'sad';
    if (emotion === 'angry') return 'angry';
    if (emotion === 'surprised') return 'surprised';
    return 'relaxed';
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
