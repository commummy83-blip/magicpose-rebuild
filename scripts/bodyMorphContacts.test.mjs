import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const renderer = new URL('../public/renderer/initWasmFunctions.js', import.meta.url)
const bridge = { window: {} }
runInNewContext(readFileSync(renderer, 'utf8'), bridge)

// A long thigh triangle, two vertices beyond it and a hand outside
// the editable area. The hand moves next to just one thigh vertex.
function fixture(hand = 6) {
  const x = [0, 1.1, 1.2, 2.1, 3.2, hand]
  const vertices = new Float32Array(x.length * 13)
  const bytes = new Uint8Array(vertices.buffer)
  x.forEach((value, i) => {
    vertices.set([value, 7, i === 1 ? 0.2 : 0], i * 13)
    bytes[i * 52 + 12] = i === 5 ? 1 : 0
    vertices[i * 13 + 4] = 1
  })
  const buffers = [bytes, Uint32Array.of(0, 1, 2, 1, 2, 3)]
  return bridge.readMorphMesh({
    ARRAY_BUFFER: 0,
    ELEMENT_ARRAY_BUFFER: 1,
    getBufferParameter: target => buffers[target].byteLength,
    getBufferSubData: (target, offset, dest) => dest.set(buffers[target]),
    createBuffer: () => ({}),
  })
}

function pose(mesh, translation, scale = 1) {
  const rotations = [1, 0, 0, 0, 1, 0, 0, 0]
  const duals = [0, 0, 0, 0, 0, translation * scale / 2, 0, 0]
  bridge.skinMorphVertices(mesh, rotations, duals, scale)
  bridge.updateMorphContacts(mesh)
  return Array.from(mesh.contacts.filter((_, i) => i % 4 === 0))
}

test('protects the full triangle at a fold and releases it after unfolding', () => {
  const mesh = fixture()
  const clear = [0, 0, 0, 0, 0, 0]
  assert.deepEqual(pose(mesh, 0), clear)
  const folded = pose(mesh, -6.1)
  assert.ok(folded[0] >= 1)
  assert.equal(folded[1], folded[0])
  assert.equal(folded[2], folded[0])
  assert.ok(folded[3] > 0 && folded[3] < 1)
  assert.equal(folded[4], 0)
  assert.equal(folded[5], 0)
  assert.deepEqual(pose(mesh, -6.1, 2), folded)
  assert.deepEqual(pose(mesh, 0), clear)
})

test('detects local compression without pinning ordinary close neighbors', () => {
  const mesh = fixture(0.4)
  assert.equal(pose(mesh, 0)[0], 0)
  assert.ok(pose(mesh, -0.3)[0] >= 1)
})

test('resolves an unmorphed crossing, preserves seams and releases a clear pose', () => {
  const rest = new Float32Array(7 * 13)
  for (let i = 0; i < 7; i++) rest.set([i < 3 ? i : i === 6 ? 0 : i + 3, 7, 0], i * 13)
  const indices = Uint32Array.of(0, 1, 2, 3, 4, 5)
  const posed = Float32Array.of(
    -0.2, 7, -0.2, 0.2, 7, -0.2, 0, 7, 0.2,
    0, 6.96, 0, 0, 7.3, -0.1, 0, 7.3, 0.1,
    -0.2, 7, -0.2,
  )
  const mesh = { ...bridge.buildPoseSurface(rest, indices), indices, posed }
  for (let i = 0; i < 3; i++) mesh.normals[i * 3 + 1] = 1
  assert.ok(bridge.markPoseCrossings(mesh, posed) > 0)
  bridge.resolvePose(mesh)
  const result = posed.map((value, i) => value + mesh.correction[i])
  assert.equal(bridge.markPoseCrossings(mesh, result), 0)
  assert.deepEqual(result.slice(9, 18), posed.slice(9, 18))
  assert.deepEqual(result.slice(0, 3), result.slice(18))
  mesh.posed = result
  bridge.resolvePose(mesh)
  assert.ok(mesh.correction.every(value => value === 0))
})

test('protects the face on shorter rigs while keeping the shoulder editable', () => {
  const rest = new Float32Array(2 * 13)
  rest.set([0.63, 14.61, 0.64])
  rest.set([1.5, 13, 0.1], 13)
  const { editable } = bridge.buildPoseSurface(rest, new Uint32Array(), 2)
  assert.deepEqual(Array.from(editable), [0, 1])
})

test('clears a folded limb by rotating around its joint without shortening any rigid edge', () => {
  const posed = Float32Array.of(
    2, 0, -1, 4, 0, -1, 3, 0, 1,
    3, -0.05, 0, 3, 0.1, -0.15, 3, 0.1, 0.15,
    0, 0, 0,
  )
  const rest = new Float32Array(7 * 13)
  for (let i = 0; i < 7; i++) rest.set([i, 7, 0], 13 * i)
  const indices = Uint32Array.of(0, 1, 2, 3, 4, 5)
  const mesh = { ...bridge.buildPoseSurface(rest, indices), indices, posed, turns: new Float32Array(28) }
  mesh.surface.set(posed)
  for (let i = 0; i < 7; i++) {
    mesh.turns[i * 4 + 3] = 1
    mesh.normals[i * 3 + 1] = 1
  }
  const weights = Float32Array.of(0, 0, 0, 1, 1, 1, 0.5)
  assert.equal(bridge.markPoseCrossings(mesh, posed), 1)
  bridge.clearJointFold(mesh, { weights, members: [3, 4, 5, 6], step: 0.07 })
  const corrected = posed.map((x, i) => x + mesh.correction[i])
  assert.equal(bridge.markPoseCrossings(mesh, corrected), 0)
  assert.deepEqual(corrected.slice(0, 9), posed.slice(0, 9))
  for (let a = 9; a < 18; a += 3) {
    for (let b = a + 3; b <= 18; b += 3) {
      const length = p => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
      assert.ok(Math.abs(length(posed) - length(corrected)) < 1e-6)
    }
  }
  assert.notEqual(mesh.turns[14], 0)
  assert.deepEqual(mesh.turns.slice(12, 16), mesh.turns.slice(20, 24))
})

test('clears two perpendicular obstacles with one diagonal rigid turn', () => {
  const posed = Float32Array.of(
    1, 0, -3, 5, 0, -3, 3, 0, 3,
    1, -3, 0, 5, -3, 0, 3, 3, 0,
    3, -0.06, -0.06, 3, 0.07, -0.01, 3, -0.01, 0.07,
    0, 0, 0,
  )
  const rest = new Float32Array(10 * 13)
  for (let i = 0; i < 10; i++) rest.set([i, 7, 0], 13 * i)
  const indices = Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8)
  const mesh = { ...bridge.buildPoseSurface(rest, indices), indices, posed, turns: new Float32Array(40) }
  mesh.surface.set(posed)
  for (let i = 0; i < 10; i++) {
    mesh.turns[i * 4 + 3] = 1
    mesh.normals[i * 3 + 1] = 1
  }
  const weights = Float32Array.of(0, 0, 0, 0, 0, 0, 1, 1, 1, 0.5)
  const crossings = points => bridge.markPoseCrossings(mesh, points, false, { weights, limit: Infinity })
  assert.equal(crossings(posed), 2)
  bridge.clearJointFold(mesh, { weights, members: [6, 7, 8, 9], step: 0.07 })
  const corrected = posed.map((x, i) => x + mesh.correction[i])
  assert.equal(crossings(corrected), 0)
  assert.deepEqual(corrected.slice(0, 18), posed.slice(0, 18))
  for (let k = 18; k < 27; k += 3) {
    const radius = p => Math.hypot(p[k], p[k + 1], p[k + 2])
    assert.ok(Math.abs(radius(posed) - radius(corrected)) < 1e-6)
  }
})

test('permits sliding within the original patch but rejects a distant contact', () => {
  const mesh = fixture()
  const original = Float32Array.of(0, 1, 0, 0, 0, 0)
  assert.equal(bridge.nearContact(mesh, original, 2), true)
  assert.equal(bridge.nearContact(mesh, original, 4), false)
})

test('rejects a candidate that stretches the joint', () => {
  const edges = [{ i: 0, j: 1, length: 1 }]
  assert.equal(bridge.preservesJoint(edges, [0, 0, 0, 1.5, 0, 0]), false)
  assert.equal(bridge.preservesJoint(edges, [0, 0, 0, 0.5, 0, 0]), false)
})
