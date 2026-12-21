import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { disposeModel, fitModel } from './model.js';
import { makeGrid, makeShadow } from './floor.js';

const home = new THREE.Vector3(-0.48, 0.41, 1).normalize();

export class Viewport {
  constructor(canvas, axis) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const scene = this.scene = new THREE.Scene();
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.48;
    pmrem.dispose();
    room.dispose();

    const key = new THREE.DirectionalLight(0xfff9f2, 1.68);
    key.position.set(-4, 6, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 3, far: 11 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.003;
    key.shadow.bias = -0.00015;
    key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0xf2f7ff, 0.95);
    rim.position.set(2, 3, -4);
    this.grid = makeGrid();
    scene.add(key, rim, this.grid);
    this.modes = {
      material: null,
      clay: new THREE.MeshStandardMaterial({ color: 0xaab2c1, roughness: 0.82, side: THREE.DoubleSide }),
      wireframe: new THREE.MeshBasicMaterial({ color: 0x344f73, wireframe: true, toneMapped: false })
    };

    this.camera = new THREE.PerspectiveCamera(28, 1, 0.003, 200);
    this.camera.position.copy(home).multiplyScalar(5);
    const controls = this.controls = new OrbitControls(this.camera, canvas);
    controls.minDistance = 0.025;
    controls.maxDistance = 100;
    controls.autoRotateSpeed = 1.3;
    controls.zoomSpeed = 1.15;
    controls.enableDamping = true;
    controls.dampingFactor = 0.15;
    controls.addEventListener('change', () => this.invalidate());
    this.axes = new Axes(axis, direction => this.fit(direction));
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  show(asset) {
    const ground = -asset.halfSize.y;
    const shadow = makeShadow(this.renderer, asset.root, ground);
    this.playing = false;
    this.controls.autoRotate = false;
    if (this.asset) {
      this.mixer?.stopAllAction();
      this.scene.remove(this.asset.root, this.shadow);
      disposeModel(this.asset.root);
      disposeModel(this.shadow);
    }
    this.asset = asset;
    this.shadow = shadow;
    this.shadow.visible = this.scene.overrideMaterial !== this.modes.wireframe;
    asset.model.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const material of [mesh.material].flat()) {
        if (material.map) material.map.anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
      }
    });
    this.grid.position.y = ground - 0.002;
    this.scene.add(asset.root, shadow);
    this.mixer = asset.clip ? new THREE.AnimationMixer(asset.model) : null;
    if (this.mixer) this.mixer.clipAction(asset.clip).play();
    this.renderer.shadowMap.needsUpdate = true;
    this.fit();
  }

  changeMode(name) {
    this.scene.overrideMaterial = this.modes[name];
    if (this.shadow) this.shadow.visible = name !== 'wireframe' && !this.mixer?.time;
    this.invalidate();
  }

  getSlopes() {
    const slope = Math.tan(this.camera.fov * Math.PI / 360);
    const y = Math.max(0.4, Math.min(0.61, 1 - 184 / innerHeight));
    const x = Math.max(0.58, Math.min(0.77, 1 - 80 / innerWidth));
    return [x * slope * this.camera.aspect, y * slope];
  }

  getDistance() {
    const [x, y] = this.getSlopes();
    return Math.max(1.7, this.frame.width / x, this.frame.height / y);
  }

  fit(direction = home) {
    if (!this.asset) return;
    // Flush any inertial movement left over from the last drag.
    this.controls.enableDamping = false;
    this.controls.update(0);
    this.controls.enableDamping = true;
    this.frame = fitModel(this.asset.root, direction, ...this.getSlopes());
    this.controls.target.copy(this.frame.target);
    this.baseDistance = this.getDistance();
    this.camera.position.copy(direction).multiplyScalar(this.baseDistance).add(this.frame.target);
    this.controls.update(0);
    this.invalidate();
  }

  resize() {
    if (!innerWidth || !innerHeight) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    if (this.asset) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      const distance = this.getDistance();
      offset.multiplyScalar(distance / this.baseDistance);
      this.camera.position.copy(this.controls.target).add(offset);
      this.baseDistance = distance;
      this.controls.update(0);
    }
    this.invalidate();
  }

  invalidate() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(time => {
      this.pending = null;
      const delta = Math.min((time - (this.lastTime ?? time)) / 1000, 0.05);
      this.lastTime = time;
      this.controls.update(delta);
      if (this.playing) {
        this.mixer.update(delta);
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderer.render(this.scene, this.camera);
      this.axes.update(this.camera.quaternion);
      if (this.playing || this.controls.autoRotate) this.invalidate();
    });
  }
}

// Small, clickable axis handles share the orbit camera's orientation.
class Axes {
  constructor(element, onPick) {
    this.ends = [];
    for (const [index, name] of ['X', 'Y', 'Z'].entries()) {
      for (const sign of [-1, 1]) {
        const direction = new THREE.Vector3().setComponent(index, sign);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'axis axis-' + name + (sign < 0 ? ' negative' : '');
        button.title = 'View from ' + (sign < 0 ? '−' : '+') + name;
        button.setAttribute('aria-label', button.title);
        if (sign > 0) button.textContent = name;
        button.onclick = () => onPick(direction);
        element.append(button);
        this.ends.push({ button, direction, line: sign > 0 ? element.querySelector('.axis-' + name) : null });
      }
    }
  }

  update(rotation) {
    const inverse = rotation.clone().invert();
    for (const { button, direction, line } of this.ends) {
      const { x, y, z } = direction.clone().applyQuaternion(inverse);
      const left = 52 + 37 * x;
      const top = 52 - 37 * y;
      button.style.left = left + 'px';
      button.style.top = top + 'px';
      button.style.zIndex = String(Math.round(z * 10) + 12);
      if (line) {
        line.setAttribute('x2', left);
        line.setAttribute('y2', top);
      }
    }
  }
}
