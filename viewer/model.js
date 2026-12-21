import { Box3, Group, LoadingManager, Matrix4, Vector3 } from 'three';
import { USDLoader } from 'three/addons/loaders/USDLoader.js';

export const MAX_BYTES = 1024 ** 3;

export function checkFile(name, size) {
  if (!/\.usdz$/i.test(name)) throw new Error('Choose a file with the .usdz extension.');
  if (!size) throw new Error('This file is empty.');
  if (size > MAX_BYTES) throw new Error('Choose a USDZ file smaller than 1 GB.');
}

// USDZ stores its entries uncompressed. Check the directory before the ZIP
// reader allocates arrays using lengths supplied by the archive.
function checkArchive(buffer) {
  const data = new DataView(buffer);
  const invalid = new Error('This is not a complete USDZ package. Try exporting the file again.');
  if (data.byteLength < 30 || data.getUint32(0, true) !== 0x04034b50) throw invalid;
  const min = Math.max(0, data.byteLength - 65557);
  let end = data.byteLength - 22;
  while (end >= min && data.getUint32(end, true) !== 0x06054b50) end--;
  if (end < min) throw invalid;
  const count = data.getUint16(end + 10, true);
  let offset = data.getUint32(end + 16, true);
  if (count === 0) throw invalid;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || data.getUint32(offset, true) !== 0x02014b50) throw invalid;
    if (data.getUint16(offset + 10, true) !== 0 || (data.getUint16(offset + 8, true) & 1)) {
      throw new Error('USDZ requires an uncompressed, unencrypted package. Try a USDZ export from the original app.');
    }
    offset += 46 + data.getUint16(offset + 28, true)
      + data.getUint16(offset + 30, true) + data.getUint16(offset + 32, true);
  }
  if (offset > end) throw invalid;
}

export async function readModel(bytes) {
  checkArchive(bytes);
  const manager = new LoadingManager();
  // All textures must be packaged in the file. Never follow external references.
  manager.setURLModifier(url => url.startsWith('blob:') ? url : 'data:,');
  const loader = new USDLoader(manager);
  let model;
  try {
    model = await new Promise((resolve, reject) => loader.parse(bytes, '', resolve, reject));
  } catch {
    throw new Error('The USD scene could not be read. The file may be damaged or use unsupported features.');
  }

  const bounds = new Box3();
  let triangles = 0;
  model.updateMatrixWorld(true);
  model.traverseVisible(object => {
    // Use a consistent studio even when a file has authored lighting.
    if (object.isLight) object.visible = false;
    if (!object.isMesh) return;
    object.castShadow = object.receiveShadow = true;
    const geometry = object.geometry;
    const count = geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
    if (!count) return;
    triangles += count / 3 * (object.isInstancedMesh ? object.count : 1);
    const source = object.isSkinnedMesh || object.isInstancedMesh ? object : geometry;
    if (!source.boundingBox) source.computeBoundingBox();
    bounds.union(source.boundingBox.clone().applyMatrix4(object.matrixWorld));
  });

  const size = bounds.getSize(new Vector3());
  const extent = Math.max(size.x, size.y, size.z);
  if (!triangles || !Number.isFinite(extent) || extent <= 0) {
    disposeModel(model);
    throw new Error('No visible 3D surfaces were found. Choose a USDZ file containing a mesh.');
  }

  // Keep original transforms and animation tracks intact inside the wrapper.
  const root = new Group();
  root.scale.setScalar(2 / extent);
  bounds.getCenter(root.position).multiplyScalar(-2 / extent);
  root.add(model);
  return {
    root, model, triangles: Math.floor(triangles),
    halfSize: size.divideScalar(extent),
    clip: model.animations.find(clip => clip.duration > 0)
  };
}

export function disposeModel(root) {
  const resources = new Set();
  root.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.skeleton) resources.add(object.skeleton);
    if (!object.material) return;
    for (const material of [object.material].flat()) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) resource.dispose();
}

// In camera space a point is visible horizontally when
// |x - target.x| <= slopeX * (distance - z). Intersect those constraints
// over the actual surfaces to centre irregular models and keep margins.
export function fitModel(root, direction, slopeX, slopeY) {
  const right = new Vector3(direction.z, 0, -direction.x).normalize();
  if (!right.lengthSq()) right.x = 1;
  const up = new Vector3().crossVectors(direction, right);
  const basis = new Matrix4().makeBasis(right, up, direction).transpose();
  const transform = new Matrix4();
  const point = new Vector3();
  let xMax = -Infinity, yMax = -Infinity, xMin = Infinity, yMin = Infinity;
  function include({ x, y, z }) {
    xMax = Math.max(xMax, x + z * slopeX);
    xMin = Math.min(xMin, x - z * slopeX);
    yMax = Math.max(yMax, y + z * slopeY);
    yMin = Math.min(yMin, y - z * slopeY);
  }
  root.updateMatrixWorld(true);
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    transform.multiplyMatrices(basis, mesh.matrixWorld);
    if (mesh.isInstancedMesh) {
      const { min, max } = mesh.boundingBox;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) include(point.set(x, y, z).applyMatrix4(transform));
      }
      return;
    }
    const count = mesh.geometry.attributes.position?.count ?? 0;
    for (let i = 0; i < count; i++) {
      include(mesh.getVertexPosition(i, point).applyMatrix4(transform));
    }
  });
  return {
    target: right.multiplyScalar((xMax + xMin) / 2).addScaledVector(up, (yMax + yMin) / 2),
    width: (xMax - xMin) / 2,
    height: (yMax - yMin) / 2
  };
}
