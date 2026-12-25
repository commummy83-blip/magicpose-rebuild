import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const rendererCopies = [
  { index: path.join(root, 'index.js'), data: path.join(root, 'index.data') },
  {
    index: path.join(root, 'magicposer-rebuild/public/renderer/index.js'),
    data: path.join(root, 'magicposer-rebuild/public/renderer/index.data'),
  },
]

const morphFunctions = fs.readFileSync(new URL('./bodyMorph.glsl', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

function patchShader(bytes, filename) {
  const source = bytes.toString('utf8')
  let patched = source
  const morphMarker = source.includes('uniform vec4 bodyPartMorphs0;')
    ? 'uniform vec4 bodyPartMorphs0;'
    : 'uniform vec3 bodyMorphs;'
  if (source.includes(morphMarker)) {
    const functionStart = source.indexOf(morphMarker)
    const functionEnd = source.indexOf('void main ()', functionStart)
    if (functionStart < 0 || functionEnd < 0) throw new Error('Existing morph function block is malformed')
    patched = source.slice(0, functionStart) + morphFunctions + '\n' + source.slice(functionEnd)
  } else {
    const uniformAnchor = 'uniform vec4 boneTransforms2[110];'
    if (!source.includes(uniformAnchor)) throw new Error('Skinned shader uniform anchor missing')
    patched = source.replace(uniformAnchor, `${uniformAnchor}\n${morphFunctions}`)
  }

  const originalPosition = /\b(tmpvar_\d+) = \(worldScale \* inPosition\);/
  const morphedPosition = /\b(tmpvar_\d+) = \(worldScale \* morphPosition\);/
  const originalMatch = patched.match(originalPosition)
  const morphedMatch = patched.match(morphedPosition)
  let positionStart
  let positionVariable
  let positionEnd
  if (originalMatch) {
    positionStart = originalMatch.index
    positionVariable = originalMatch[1]
    positionEnd = positionStart + originalMatch[0].length
  } else if (morphedMatch) {
    positionStart = Math.max(
      patched.lastIndexOf('vec3 bodyScale = bodyMorphScale(', morphedMatch.index),
      patched.lastIndexOf('vec3 offset = morphOffset(', morphedMatch.index),
      patched.lastIndexOf('vec3 morphPosition = inPosition;', morphedMatch.index),
    )
    if (positionStart < 0) throw new Error(`Skinned shader morph block missing: ${filename}`)
    positionVariable = morphedMatch[1]
    positionEnd = morphedMatch.index + morphedMatch[0].length
  } else {
    throw new Error(`Skinned shader position anchor missing: ${filename}`)
  }

  const rotation = patched.match(/vec4 (blendDQ0_\d+);/)?.[1]
  const dual = patched.match(/vec4 (blendDQ1_\d+);/)?.[1]
  if (!rotation || !dual) throw new Error(`Missing blended bone transform: ${filename}`)
  const hasNormal = patched.includes('in vec3 inNormal;')
  const normalCode = hasNormal ? `
    if (dot(inNormal, inNormal) > 0.0) {
      // The offset can vanish while its slope remains nonzero.
      vec3 tangent = normalize(cross(inNormal, abs(inNormal.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
      vec3 u = tangent * 0.005;
      vec3 v = cross(inNormal, tangent) * 0.005;
      vec3 du = 2.0 * u + morphOffset(inPosition + u, rig, gap.w + dot(u, gap.xyz))
                        - morphOffset(inPosition - u, rig, gap.w - dot(u, gap.xyz));
      vec3 dv = 2.0 * v + morphOffset(inPosition + v, rig, gap.w + dot(v, gap.xyz))
                        - morphOffset(inPosition - v, rig, gap.w - dot(v, gap.xyz));
      vec3 normal = cross(du, dv);
      if (dot(normal, normal) > 1e-14) morphNormal = normalize(normal);
    }` : ''
  const morphPositionCode = `vec3 morphPosition = inPosition;${hasNormal ? '\n  vec3 morphNormal = inNormal;' : ''}
  if (bodyMorphEnabled > 0.5 && inPosition.y > 1.65 && inPosition.y < 15.0 && abs(inPosition.x) < 4.25) {
    MorphRig rig = morphRig();
    vec4 gap = contactGap(rig, inPosition, ${rotation}, ${dual});
    morphPosition += morphOffset(inPosition, rig, gap.w);${normalCode}
  }
  if (dot(jointTurn.xyz, jointTurn.xyz) > 0.0) {
    vec4 inverseBone = vec4(${rotation}.x, -${rotation}.yzw);
    vec3 offset = rotatePoint(morphPosition - inPosition, ${rotation});
    morphPosition = inPosition + rotatePoint(rotatePoint(offset, jointTurn.wxyz), inverseBone);${hasNormal ? `
    vec3 posedNormal = rotatePoint(morphNormal, ${rotation});
    morphNormal = rotatePoint(rotatePoint(posedNormal, jointTurn.wxyz), inverseBone);` : ''}
  }
  // The CPU solved in posed space. Undo the blended rotation before
  // the bundled shader skins this position, in every pass.
  morphPosition += rotatePoint(poseCorrection, vec4(${rotation}.x, -${rotation}.yzw));
  ${positionVariable} = (worldScale * morphPosition);`
  patched = patched.slice(0, positionStart) + morphPositionCode + patched.slice(positionEnd)

  if (hasNormal) {
    const positionCodeEnd = positionStart + morphPositionCode.length
    patched = patched.slice(0, positionCodeEnd) + patched.slice(positionCodeEnd).replaceAll('inNormal', 'morphNormal')
  }
  if (!patched.includes('worldScale * morphPosition')) throw new Error(`Skinned shader morph position missing: ${filename}`)
  return Buffer.from(patched)
}

function parseRecords(source) {
  const tableStart = source.indexOf('files: [')
  const sizeStart = source.indexOf('remote_package_size:', tableStart)
  const uuidStart = source.indexOf('package_uuid:', sizeStart)
  if (tableStart < 0 || sizeStart < 0 || uuidStart < 0) throw new Error('Renderer package table missing')
  const table = source.slice(tableStart, sizeStart)
  const records = [...table.matchAll(/\{\s*start:\s*(\d+(?:e\d+)?),\s*audio:\s*(\d+),\s*end:\s*(\d+(?:e\d+)?),\s*filename:\s*"([^"]+)"\s*,?\s*\}/gis)]
    .map((match) => ({
      start: Number(match[1]),
      audio: Number(match[2]),
      end: Number(match[3]),
      filename: match[4],
    }))
  if (!records.length) throw new Error('Renderer package table has no files')
  return { records, tableStart, uuidStart }
}

function renderTable(records, size) {
  const lines = records.map(({ start, audio, end, filename }) =>
    `      { start: ${start}, audio: ${audio}, end: ${end}, filename: ${JSON.stringify(filename)} },`)
  return `files: [\n${lines.join('\n')}\n    ],\n    remote_package_size: ${size},\n    `
}

for (const files of rendererCopies) {
  const indexSource = fs.readFileSync(files.index, 'utf8')
  const oldData = fs.readFileSync(files.data)
  const { records, tableStart, uuidStart } = parseRecords(indexSource)
  const replacements = new Map([
    ...[
      '/shaders_es3/vertex_ps.vsh',
      '/shaders_es3/vertex_ps_depth.vsh',
      '/shaders_es3/vertex_psn.vsh',
      '/shaders_es3/vertex_psn_contour.vsh',
      '/shaders_es3/vertex_psn_shadow.vsh',
      '/shaders_es3/vertex_psnt.vsh',
      '/shaders_es3/vertex_psnt_shadow.vsh',
    ].map((filename) => [filename, (chunk) => patchShader(chunk, filename)]),
  ])
  let sourceCursor = 0
  let cursor = 0
  const chunks = []
  const updatedRecords = []

  for (const record of records) {
    if (record.start !== sourceCursor || record.end < record.start || record.end > oldData.length) {
      throw new Error(`Invalid package range for ${record.filename}: start ${record.start}, expected ${sourceCursor}, end ${record.end}`)
    }
    const original = oldData.subarray(record.start, record.end)
    sourceCursor = record.end
    const replace = replacements.get(record.filename)
    const chunk = replace ? replace(original) : original
    if (replace) {
      const repeatedChunk = replace(chunk)
      if (!repeatedChunk.equals(chunk)) {
        let firstDifference = 0
        while (firstDifference < Math.min(chunk.length, repeatedChunk.length) && chunk[firstDifference] === repeatedChunk[firstDifference]) firstDifference += 1
        throw new Error(`Shader patch is not idempotent: ${record.filename} (${chunk.length} -> ${repeatedChunk.length}, offset ${firstDifference}: ${JSON.stringify(chunk.toString('utf8', firstDifference - 16, firstDifference + 24))} -> ${JSON.stringify(repeatedChunk.toString('utf8', firstDifference - 16, firstDifference + 24))})`)
      }
    }
    const start = cursor
    cursor += chunk.length
    chunks.push(chunk)
    updatedRecords.push({ ...record, start, end: cursor })
  }
  if (sourceCursor !== oldData.length) throw new Error(`Package table ended at ${sourceCursor}, expected ${oldData.length}`)
  if (updatedRecords.filter((record) => replacements.has(record.filename)).length !== replacements.size) {
    throw new Error('A skinned renderer shader was not found in the package')
  }

  const newData = Buffer.concat(chunks)
  const newTable = renderTable(updatedRecords, newData.length)
  const updatedIndex = indexSource.slice(0, tableStart) + newTable + indexSource.slice(uuidStart)
  fs.writeFileSync(files.data, newData)
  fs.writeFileSync(files.index, updatedIndex)
  console.log(`Patched ${path.relative(root, files.data)} (${oldData.length} -> ${newData.length} bytes)`)
}
