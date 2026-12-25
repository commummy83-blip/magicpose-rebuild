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

const morphFunctions = `uniform vec4 bodyPartMorphs0;
uniform vec4 bodyPartMorphs1;
uniform vec4 bodyPartMorphs2;
uniform float bodyMorphEnabled;
uniform float bodyMorphProfile;

// Rest mesh coordinates, before skinning. X spans both arms, Y is up, +Z faces forward.
float band(float x, float center, float radius) {
  return 1.0 - smoothstep(0.0, radius, abs(x - center));
}

vec3 morphOffset(vec3 p) {
  if (bodyMorphEnabled < 0.5 || p.y <= 1.65 || abs(p.x) >= 4.25) return vec3(0.0);
  // Measured landmarks: chest, waist, pelvis, knee. Arm height/depth,
  // then calf and thigh center lines in the XZ plane for each rig.
  vec4 levels = vec4(12.85, 11.0, 9.25, 4.95);
  vec2 arm = vec2(13.80, -0.18);
  vec4 leg = vec4(1.33, 0.0, 0.95, 0.12);
  float cap = 1.90;
  if (bodyMorphProfile > 4.5) {
    levels = vec4(12.72, 11.35, 9.10, 4.85);
    arm = vec2(13.88, -0.21);
    leg = vec4(0.52, -0.60, 0.78, -0.05);
    cap = 1.60;
  } else if (bodyMorphProfile > 3.5) {
    levels = vec4(13.12, 11.85, 9.65, 5.45);
    arm = vec2(13.92, -0.09);
    leg = vec4(0.97, -0.43, 0.94, -0.22);
    cap = 1.46;
  } else if (bodyMorphProfile > 2.5) {
    levels = vec4(13.20, 11.88, 9.85, 5.40);
    arm = vec2(14.21, -0.58);
    leg = vec4(0.79, -0.87, 0.90, -0.23);
    cap = 1.60;
  } else if (bodyMorphProfile > 1.5) {
    levels = vec4(11.86, 10.50, 8.82, 4.68);
    arm = vec2(12.82, -0.66);
    leg = vec4(0.96, -0.56, 0.86, -0.15);
    cap = 1.42;
  } else if (bodyMorphProfile > 0.5) {
    levels = vec4(12.13, 10.58, 8.95, 4.67);
    arm = vec2(13.17, -0.56);
    leg = vec4(0.89, -0.57, 0.74, -0.16);
    cap = 1.68;
  }

  // Fade above the shoulder line before the jaw of the shorter rigs.
  float belowNeck = 1.0 - smoothstep(arm.x + 0.42, arm.x + 0.66, p.y);
  float x = abs(p.x);
  float y = p.y;
  float front = p.z;
  vec3 delta = vec3(0.0);
  float torso = 1.0 - smoothstep(cap - 0.36, cap + 0.30, x);
  float chest = band(y, levels.x, 1.12) * torso;
  float waist = band(y, levels.y, 1.42);
  delta.xz += p.xz * (0.18 * chest * bodyPartMorphs0.x + 0.24 * waist * bodyPartMorphs0.w);

  float lobe = band(x, 0.47 * cap, 0.52 * cap) * band(y, levels.x, 0.86);
  delta.z += 0.42 * bodyPartMorphs0.y * lobe * smoothstep(0.18, 0.78, front);
  float shoulder = band(x, cap, 0.94) * band(y, arm.x + 0.12, 0.99)
    * (1.0 - smoothstep(0.48, 1.14, front - arm.y));
  delta += bodyPartMorphs0.z * shoulder * vec3(0.21 * sign(p.x), 0.12, 0.20 * (front - arm.y));

  float hip = band(y, levels.z, 1.72) * smoothstep(0.44, 1.45, x);
  delta.x += sign(p.x) * 0.32 * hip * bodyPartMorphs1.x;
  float rear = band(y, levels.z - 0.12, 1.42) * smoothstep(0.12, 0.96, -front);
  delta.z -= 0.43 * bodyPartMorphs1.y * rear * (0.55 + 0.45 * band(x, 0.71, 0.88));

  // Expand across each limb, preserving its length and tapering before joints.
  float upper = band(x, cap + 1.12, 1.13) * band(y, arm.x, 1.56);
  delta.yz += (p.yz - arm) * upper * bodyPartMorphs1.w * 0.49;
  float thigh = band(y, mix(levels.w, levels.z, 0.53), (levels.z - levels.w) * 0.53);
  float calf = band(y, mix(1.65, levels.w, 0.55), (levels.w - 1.65) * 0.45);
  vec2 axis = mix(leg.xy, leg.zw, smoothstep(levels.w - 1.1, levels.w + 1.8, y));
  vec2 radial = p.xz - vec2(sign(p.x) * axis.x, axis.y);
  radial.x *= smoothstep(0.0, 0.42, x);
  delta.xz += radial * (0.34 * thigh * bodyPartMorphs1.z + 0.42 * calf * bodyPartMorphs2.x);
  return delta * belowNeck;
}
`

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
    )
    if (positionStart < 0) throw new Error(`Skinned shader morph block missing: ${filename}`)
    positionVariable = morphedMatch[1]
    positionEnd = morphedMatch.index + morphedMatch[0].length
  } else {
    throw new Error(`Skinned shader position anchor missing: ${filename}`)
  }

  const hasNormal = patched.includes('in vec3 inNormal;')
  const normalCode = hasNormal ? `
  vec3 morphNormal = inNormal;
  if (bodyMorphEnabled > 0.5 && dot(offset, offset) > 0.0) {
    vec3 tangent = normalize(cross(inNormal, abs(inNormal.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
    vec3 bitangent = cross(inNormal, tangent);
    vec3 u = tangent * 0.005;
    vec3 v = bitangent * 0.005;
    morphNormal = normalize(cross(u + morphOffset(inPosition + u) - offset,
                                  v + morphOffset(inPosition + v) - offset));
  }` : ''
  const morphPositionCode = `vec3 offset = morphOffset(inPosition);
  vec3 morphPosition = inPosition + offset;${normalCode}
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
