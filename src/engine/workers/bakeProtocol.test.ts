import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectUniqueTransferables,
  packWeightMapsToCsr,
  unpackWeightMapsFromCsr,
} from './bakeProtocol';

test('packWeightMapsToCsr and unpackWeightMapsFromCsr round-trip sparse bone weights accurately', () => {
  const input: Array<Map<number, number>> = [
    new Map([
      [0, 0.75],
      [3, 0.25],
    ]),
    new Map(),
    new Map([
      [12, 0.5],
      [14, 0.3],
      [21, 0.2],
    ]),
  ];

  const csr = packWeightMapsToCsr(input);
  assert.deepEqual(Array.from(csr.offsets), [0, 2, 2, 5]);
  assert.equal(csr.boneIndices.length, 5);
  assert.equal(csr.weights.length, 5);

  const restored = unpackWeightMapsFromCsr(csr);
  assert.equal(restored.length, 3);
  assert.equal(restored[0].get(0), 0.75);
  assert.equal(restored[0].get(3), 0.25);
  assert.equal(restored[1].size, 0);
  assert.ok(Math.abs((restored[2].get(12) ?? 0) - 0.5) < 1e-6);
  assert.ok(Math.abs((restored[2].get(14) ?? 0) - 0.3) < 1e-6);
  assert.ok(Math.abs((restored[2].get(21) ?? 0) - 0.2) < 1e-6);
});

test('collectUniqueTransferables deduplicates shared ArrayBuffers and skips empty/null views', () => {
  const sharedBuffer = new ArrayBuffer(16);
  const viewA = new Float32Array(sharedBuffer, 0, 2);
  const viewB = new Float32Array(sharedBuffer, 8, 2);
  const uniqueView = new Int32Array(4);
  const emptyView = new Uint8Array(0);

  const transferables = collectUniqueTransferables([
    viewA,
    viewB,
    null,
    undefined,
    emptyView,
    uniqueView,
  ]);

  assert.equal(transferables.length, 2);
  assert.equal(transferables[0], sharedBuffer);
  assert.equal(transferables[1], uniqueView.buffer);
});
