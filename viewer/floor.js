import * as THREE from 'three';

export function makeGrid() {
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShaderMaterial({
    allowOverride: false,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      void main() {
        vec2 p = coord / 0.25;
        vec2 width = max(fwidth(p), vec2(0.0001));
        vec2 grid = abs(fract(p - 0.5) - 0.5) / width;
        float alpha = 1.0 - smoothstep(0.0, 1.0, min(grid.x, grid.y));
        alpha *= 1.0 - smoothstep(0.25, 3.65, length(coord));
        alpha *= 1.0 - smoothstep(0.1, 0.8, max(width.x, width.y));
        gl_FragColor = vec4(0.34, 0.43, 0.58, alpha * 0.125);
      }`
  }));
  grid.rotation.x = -Math.PI / 2;
  return grid;
}

// Bake a soft contact shadow once, using the height of the lowest surface at
// each point on the floor. No extra render passes are needed while orbiting.
export function makeShadow(renderer, root, ground) {
  const size = 512;
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0, 1.55);
  camera.position.set(0, ground - 0.002, 0);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 1, 0);
  const target = new THREE.WebGLRenderTarget(size, size);
  const pixels = new Uint8Array(size * size * 4);
  const scene = new THREE.Scene();
  scene.add(root);
  scene.overrideMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
    scene.overrideMaterial.dispose();
    scene.remove(root);
  }

  const mask = document.createElement('canvas');
  mask.width = mask.height = size;
  const context = mask.getContext('2d');
  const height = context.createImageData(size, size);
  for (let i = 0; i < pixels.length; i += 4) {
    height.data[i + 3] = 255 * (pixels[i] / 255) ** 3;
  }
  context.putImageData(height, 0, 0);
  const canvas = mask.cloneNode();
  const blur = canvas.getContext('2d');
  for (const [radius, opacity] of [[35, 0.28], [9, 0.16], [2, 0.12]]) {
    blur.filter = 'blur(' + radius + 'px)';
    blur.globalAlpha = opacity;
    blur.drawImage(mask, 0, 0);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false,
    allowOverride: false, side: THREE.BackSide
  }));
  plane.rotation.x = Math.PI / 2;
  plane.position.y = ground - 0.001;
  plane.renderOrder = 1;
  return plane;
}
