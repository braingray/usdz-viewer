import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { checkFile, disposeModel, fitModel, MAX_BYTES, readModel } from '../viewer/model.js';

const pyramid = Uint8Array.from(readFileSync(new URL('./Pyramid.usdz', import.meta.url))).buffer;

test('validates file names and lengths before decoding', () => {
  assert.doesNotThrow(() => checkFile('Model with spaces.USDZ', 200));
  assert.throws(() => checkFile('model.usdz.zip', 501), /extension/);
  assert.throws(() => checkFile('model.usdz', 0), /empty/);
  assert.throws(() => checkFile('model.usdz', MAX_BYTES + 1), /smaller/);
});

test('rejects truncated, non-USDZ and compressed files', async () => {
  await assert.rejects(readModel(pyramid.slice(0, -5)), /complete USDZ/);
  await assert.rejects(readModel(new ArrayBuffer(100)), /complete USDZ/);
  const compressed = pyramid.slice(0);
  const view = new DataView(compressed);
  const directory = view.getUint32(compressed.byteLength - 6, true);
  view.setUint16(directory + 10, 8, true);
  await assert.rejects(readModel(compressed), /uncompressed/);
});

test('triangulates and centres a translated Z-up model without losing its colour', async () => {
  const { root, model, triangles } = await readModel(pyramid);
  const bounds = new Box3().setFromObject(root);
  assert.equal(triangles, 6);
  assert.ok(bounds.getCenter(new Vector3()).length() < 1e-5);
  assert.ok(bounds.getSize(new Vector3()).distanceTo(new Vector3(2,2,2)) < 1e-5);
  const mesh = model.getObjectByProperty('isMesh', true);
  assert.ok(mesh.material.color.b > mesh.material.color.r);
  assert.equal(model.parent, root);
  let disposed = false;
  mesh.geometry.addEventListener('dispose', () => { disposed = true; });
  disposeModel(root);
  assert.equal(disposed, true);
});

test('frames every vertex in landscape, portrait and axis views', async () => {
  const { root, model } = await readModel(pyramid);
  const mesh = model.getObjectByProperty('isMesh', true);
  for (const position of [[-0.48, 0.41, 1], [0, 1, 0], [0, 0, -1], [1, 0, 0]]) {
    const direction = new Vector3(...position).normalize();
    const right = new Vector3(direction.z, 0, -direction.x).normalize();
    if (right.lengthSq() === 0) right.x = 1;
    const up = new Vector3().crossVectors(direction, right);
    for (const x of [0.065, 0.19, 0.4]) {
      const y = 0.16;
      const frame = fitModel(root, direction, x, y);
      const distance = Math.max(frame.width / x, frame.height / y);
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        const point = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).sub(frame.target);
        const depth = distance - point.dot(direction);
        assert.ok(Math.abs(point.dot(right)) <= depth * x + 1e-6);
        assert.ok(Math.abs(point.dot(up)) <= depth * y + 1e-6);
      }
    }
  }
  disposeModel(root);
});
