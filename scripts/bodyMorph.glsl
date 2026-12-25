uniform vec4 bodyPartMorphs0;
uniform vec4 bodyPartMorphs1;
uniform vec4 bodyPartMorphs2;
uniform float bodyMorphEnabled;
uniform float bodyMorphProfile;
layout(location = 5) in vec4 jointTurn;
layout(location = 6) in vec3 poseCorrection;
layout(location = 7) in vec4 morphContact;

// Bind-space measurements from each bundled mesh. Coordinates are in
// renderer units with +X along the arms, +Y up, and +Z facing forward.
struct MorphRig {
  vec4 levels;   // chest, waist, pelvis, knee
  vec2 arm;      // arm axis YZ
  vec4 leg;      // calf and thigh axes XZ
  float cap;     // shoulder center
  float ribs;    // chest wall depth
  ivec2 arms;    // upper arm bones (+X, -X)
  ivec2 thighs;  // thigh bones (+X, -X)
  int spine;
  int palmOffset;
  vec4 finger;   // rest XYZ and bone offset relative to the palm
  vec4 thumb;
};

MorphRig morphRig() {
  if (bodyMorphProfile > 4.5) {
    return MorphRig(vec4(12.72, 11.35, 9.10, 4.85), vec2(13.88, -0.21),
      vec4(0.52, -0.60, 0.78, -0.05), 1.60, 0.92, ivec2(13,44), ivec2(82,77), 6, 3,
      vec4(7.93, 13.61, 0.06, 6), vec4(7.19, 13.39, 0.69, 25));
  }
  if (bodyMorphProfile > 3.5) {
    return MorphRig(vec4(13.12, 11.85, 9.65, 5.45), vec2(13.92, -0.09),
      vec4(0.97, -0.43, 0.94, -0.22), 1.46, 0.78, ivec2(9,35), ivec2(60,65), 4, 3,
      vec4(7.73, 13.65, 0.35, 12), vec4(6.92, 13.31, 0.94, 8));
  }
  if (bodyMorphProfile > 2.5) {
    return MorphRig(vec4(13.20, 11.88, 9.85, 5.40), vec2(14.21, -0.58),
      vec4(0.79, -0.87, 0.90, -0.23), 1.60, 0.86, ivec2(13,39), ivec2(68,74), 4, 4,
      vec4(7.99, 14.10, 0.08, 7), vec4(7.11, 13.83, 0.71, 3));
  }
  if (bodyMorphProfile > 1.5) {
    return MorphRig(vec4(11.86, 10.50, 8.82, 4.68), vec2(12.82, -0.66),
      vec4(0.96, -0.56, 0.86, -0.15), 1.42, 0.64, ivec2(11,37), ivec2(68,87), 4, 4,
      vec4(7.24, 12.77, 0.11, 7), vec4(6.38, 12.51, 0.68, 3));
  }
  if (bodyMorphProfile > 0.5) {
    return MorphRig(vec4(12.13, 10.58, 8.95, 4.67), vec2(13.17, -0.56),
      vec4(0.89, -0.57, 0.74, -0.16), 1.68, 0.54, ivec2(11,37), ivec2(66,85), 4, 4,
      vec4(7.45, 13.03, 0.10, 7), vec4(6.56, 12.75, 0.64, 3));
  }
  return MorphRig(vec4(12.85, 11.0, 9.25, 4.95), vec2(13.80, -0.18),
    vec4(1.33, 0.0, 0.95, 0.12), 1.90, 0.96, ivec2(13,44), ivec2(82,77), 6, 3,
    vec4(8.12, 13.81, 1.23, 6), vec4(7.16, 13.58, 1.45, 25));
}

float band(float x, float center, float radius) {
  return 1.0 - smoothstep(0.0, radius, abs(x - center));
}

// Follow the renderer's dual quaternion skinning in unscaled scene units.
vec3 rotatePoint(vec3 p, vec4 q) {
  return p + 2.0 * cross(q.yzw, cross(q.yzw, p) + q.x * p);
}

vec3 posedPoint(vec3 p, vec4 q, vec4 d) {
  vec3 translation = q.x * d.yzw - d.x * q.yzw + cross(q.yzw, d.yzw);
  return rotatePoint(p, q) + 2.0 * translation / max(worldScale, 0.001);
}

vec3 bonePoint(vec3 p, int bone) {
  return posedPoint(p, boneTransforms1[bone], boneTransforms2[bone]);
}

// Signed gap to a tapered capsule. The gradient lets the normal calculation
// follow changes in clearance without repeating the bone lookups.
vec4 capsule(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
  vec3 v = p - mix(a, b, t);
  float d = length(v);
  return vec4(v / max(d, 0.0001), d - mix(ra, rb, t));
}

vec4 nearer(vec4 a, vec4 b) {
  // Smooth minimum and its matching gradient across adjacent segments.
  float t = clamp(0.5 + (a.w - b.w) / 0.32, 0.0, 1.0);
  vec4 gap = mix(a, b, t);
  gap.w -= 0.16 * t * (1.0 - t);
  return gap;
}

vec4 armGap(MorphRig rig, vec3 p, int bone, float side, float onArm, float restX) {
  int hand = bone + rig.palmOffset;
  float wristX = bodyMorphProfile < 0.5 ? 6.30 : 5.95;
  float wristZ = bodyMorphProfile < 0.5 ? 0.55 : 0.05;
  vec3 elbow = bonePoint(vec3(side * 4.10, rig.arm), bone);
  vec3 wrist = bonePoint(vec3(side * wristX, rig.arm.x, wristZ), hand);
  vec3 finger = bonePoint(vec3(side * rig.finger.x, rig.finger.yz), hand + int(rig.finger.w));
  vec3 thumb = bonePoint(vec3(side * rig.thumb.x, rig.thumb.yz), hand + int(rig.thumb.w));
  vec4 palm = nearer(capsule(p, wrist, finger, 0.62, 0.55),
                     capsule(p, wrist, thumb, 0.38, 0.36));
  vec4 gap = nearer(palm, capsule(p, elbow, wrist, 0.46, 0.36));
  vec3 start = vec3(side * (rig.cap + 0.85), rig.arm);
  vec4 upper = capsule(p, bonePoint(start, bone), elbow, 0.58, 0.44);
  // Exclude the arm's own surface and the connected shoulder joint.
  upper.w += onArm * smoothstep(0.0, rig.cap, side * restX);
  return nearer(upper, gap);
}

vec4 contactGap(MorphRig rig, vec3 rest, vec4 rotation, vec4 dual) {
  vec3 p = posedPoint(rest, rotation, dual);
  float x = abs(rest.x);
  float y = rest.y;
  float onArm = smoothstep(rig.cap - 0.55, rig.cap + 0.55, x)
    * smoothstep(rig.arm.x - 1.55, rig.arm.x - 0.30, y);
  vec4 gap = nearer(armGap(rig, p, rig.arms.x, 1.0, onArm * 1.4, rest.x),
                    armGap(rig, p, rig.arms.y, -1.0, onArm * 1.4, rest.x));
  if (onArm > 0.0) {
    vec3 chest = vec3(0.42, rig.levels.x, rig.ribs - 0.88);
    vec3 a = bonePoint(chest, rig.spine);
    vec3 b = bonePoint(vec3(-chest.x, chest.yz), rig.spine);
    vec4 torso = capsule(p, a, b, 1.06, 1.06);
    torso.w += 2.2 * (1.0 - onArm);
    gap = nearer(gap, torso);
  }
  if (y < rig.levels.x) {
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec3 spineAxis = rotatePoint(up, boneTransforms1[rig.spine]);
    float kneeY = rig.levels.w;
    // At a folded knee the back of the thigh can meet its own calf.
    // On the other side both segments can approach a crossed leg.
    for (int i = 0; i < 2; ++i) {
      float side = i == 0 ? 1.0 : -1.0;
      int bone = rig.thighs[i];
      vec3 hip = bonePoint(vec3(side * rig.leg.z, rig.levels.z - 0.65, rig.leg.w), bone);
      vec3 knee = bonePoint(vec3(side * (rig.leg.x + rig.leg.z) * 0.5,
                                 rig.levels.w, rig.leg.w), bone);
      vec3 ankle = bonePoint(vec3(side * rig.leg.x, 1.60, rig.leg.y), bone + 1);
      vec4 thigh = capsule(p, hip, knee, 0.92, 0.56);
      vec4 calf = capsule(p, knee, ankle, 0.63, 0.47);
      float own = smoothstep(-0.20, 0.20, side * rest.x);
      thigh.w += 1.8 * own * smoothstep(kneeY - 0.86, kneeY + 0.15, y);
      calf.w += 1.8 * own * (1.0 - smoothstep(kneeY - 0.15, kneeY + 0.86, y));
      vec4 leg = nearer(thigh, calf);
      leg.w += 1.55 * smoothstep(rig.levels.z - 1.14, rig.levels.z, y);
      gap = nearer(gap, leg);

      // As the knee lifts, preserve the crease between abdomen and thigh.
      vec3 thighAxis = rotatePoint(up, boneTransforms1[bone]);
      vec3 shinAxis = rotatePoint(up, boneTransforms1[bone + 1]);
      float kneeBend = smoothstep(-0.45, 0.25, -dot(thighAxis, shinAxis));
      if (kneeBend > 0.0 && side * rest.x > 0.0) {
        // Preserve the skin behind a deeply bent knee. Keep the kneecap free.
        vec3 back = vec3(0.0, y - kneeY, max(0.0, rest.z - rig.leg.w + 0.48));
        vec3 slope = rotatePoint(back / max(length(back), 0.001), rotation);
        gap = nearer(gap, vec4(slope, length(back) - 0.96 + 1.85 * (1.0 - kneeBend)));
      }
      float fold = smoothstep(-0.46, 0.62, -dot(spineAxis, thighAxis));
      if (fold > 0.0) {
        vec3 waist = bonePoint(vec3(side * 0.42, rig.levels.y - 0.45, 0.0), rig.spine);
        vec4 lap = capsule(p, mix(hip, knee, 0.22), knee, 1.02, 0.63);
        lap.w += 1.8 * (1.0 - smoothstep(rig.levels.z - 1.16, rig.levels.z, y));
        vec4 belly = capsule(p, waist, waist + spineAxis, 1.14, 1.04);
        belly.w += 1.8 * smoothstep(rig.levels.z - 1.3, rig.levels.z, y);
        vec4 crease = nearer(lap, belly);
        // Keep the inside of a deep hip bend close to the source mesh
        // while allowing the outside of the hip to keep its silhouette.
        vec3 hinge = vec3(1.38 * (rest.x - 0.42 * side), y - rig.levels.z + 0.55, 0.0);
        vec3 slope = hinge * vec3(1.38, 1.0, 0.0) / max(length(hinge), 0.001);
        crease = nearer(crease, vec4(rotatePoint(slope, rotation), length(hinge) - 1.06));
        crease.w += 1.8 * (1.0 - fold);
        gap = nearer(gap, crease);
      }
    }
  }
  gap.xyz = rotatePoint(gap.xyz, vec4(rotation.x, -rotation.yzw));
  // Bind-space distance and gradient from the posed surface samples.
  // Leave the interior of a contact patch unchanged, including its rim.
  if (morphContact.x > 0.0) {
    gap = nearer(gap, vec4(morphContact.yzw, 1.0 - morphContact.x));
  }
  return gap;
}

vec3 morphOffset(vec3 p, MorphRig rig, float gap) {
  // Keep the original contact patch, releasing reductions sooner so
  // negative values can still open up the space around the joint.
  float room = smoothstep(0.09, 0.84, gap);
  float reduction = smoothstep(0.03, 0.66, gap);
  vec4 upperBody = min(reduction * bodyPartMorphs0, room * bodyPartMorphs0);
  vec4 lowerBody = min(reduction * bodyPartMorphs1, room * bodyPartMorphs1);
  float calfAmount = min(reduction * bodyPartMorphs2.x, room * bodyPartMorphs2.x);
  vec4 levels = rig.levels;
  vec2 arm = rig.arm;
  vec4 leg = rig.leg;
  float cap = rig.cap;
  float ribs = rig.ribs;
  float x = abs(p.x);
  float y = p.y;
  float side = sign(p.x);
  vec3 delta = vec3(0.0);

  // Adjacent sections share the same ramp. Between landmarks their
  // weights add to one, so two large values never double the expansion.
  float toWaist = smoothstep(levels.z, levels.y, y);
  float toChest = smoothstep(levels.y, levels.x, y);
  float toShoulder = smoothstep(levels.x, arm.x + 0.53, y);
  float trunk = 1.0 - smoothstep(cap - 0.29, cap + 0.87, x);
  float chest = toChest * (1.0 - toShoulder) * trunk;
  float waist = toWaist * (1.0 - toChest);
  float width = 0.17 * chest * upperBody.x + 0.23 * waist * upperBody.w;
  delta.xz += p.xz * vec2(width, width * 0.78);

  // Grow a rounded volume out from the ribs. During reduction compress
  // the existing projection instead of pushing skin through the rib cage.
  float bust = upperBody.y;
  vec2 local = vec2(x - 0.46 * cap, y - levels.x);
  vec2 uv = local / vec2(0.59 * cap, 1.03);
  float lens = max(0.0, 1.0 - dot(uv, uv));
  float projection = max(0.0, p.z - ribs + 0.12);
  float shrink = 0.63 * projection * projection / (projection + 0.14);
  float swell = 0.36 * smoothstep(ribs - 0.56, ribs + 0.18, p.z);
  float volume = lens * lens * (max(bust, 0.0) * swell + min(bust, 0.0) * shrink);
  delta += volume * vec3(0.52 * side * local.x * smoothstep(0.0, 0.35, x),
                         0.44 * local.y - 0.11, 1.0);

  // Share the deltoid with the upper arm. Only the shoulder may change
  // span. Arm fullness acts in the cross section, tapering to the elbow.
  float toArm = smoothstep(cap - 0.20, cap + 1.00, x);
  float shoulder = smoothstep(cap * 0.42, cap, x) * (1.0 - toArm)
    * band(y, arm.x + 0.10, 1.18) * (1.0 - smoothstep(0.40, 1.24, p.z - arm.y));
  delta += upperBody.z * shoulder * vec3(0.22 * side, 0.13, 0.22 * (p.z - arm.y));
  float upper = toArm * (1.0 - smoothstep(cap + 1.20, 4.25, x))
    * (1.0 - smoothstep(0.55, 1.28, abs(y - arm.x)));
  delta.yz += (p.yz - arm) * upper * lowerBody.w * 0.42;

  // Hips affect the flanks only. Keep the rear broad at the pelvis and
  // fade into both the lower back and the tops of the thighs.
  float toHip = smoothstep(mix(levels.w, levels.z, 0.49), levels.z, y);
  float hip = toHip * (1.0 - toWaist) * smoothstep(0.24, 1.56, x);
  delta.x += side * 0.34 * hip * lowerBody.x;
  float rear = smoothstep(mix(levels.w, levels.z, 0.35), levels.z - 0.13, y)
    * (1.0 - smoothstep(levels.z - 0.13, levels.y + 0.25, y))
    * (0.72 + 0.28 * band(x, 0.72, 0.99));
  delta.z -= 0.39 * lowerBody.y * rear * smoothstep(0.05, 1.13, -p.z);

  // Taper both muscle bellies across the knee. Retain clearance between
  // the inner surfaces even when both legs are at maximum thickness.
  float calfPeak = mix(1.65, levels.w, 0.57);
  float thighPeak = mix(levels.w, levels.z, 0.51);
  float calf = smoothstep(1.65, calfPeak, y)
    * (1.0 - smoothstep(calfPeak, levels.w + 0.54, y));
  float thigh = smoothstep(levels.w - 0.62, thighPeak, y) * (1.0 - toHip);
  vec2 axis = mix(leg.xy, leg.zw, smoothstep(levels.w - 1.36, levels.w + 1.58, y));
  vec2 radial = vec2(x, p.z) - axis;
  radial.x *= side * x / max(0.01, x + 0.80 * max(-radial.x, 0.0));
  delta.xz += radial * (0.34 * thigh * lowerBody.z + 0.38 * calf * calfAmount);

  // Soft saturation bounds overlapping displacements independently on
  // each axis. A lateral edit must never reduce front or rear depth.
  float belowNeck = 1.0 - smoothstep(arm.x + 0.38, arm.x + 0.68, y);
  float awayFromHead = smoothstep(1.14, 1.61, x);
  return delta * inversesqrt(1.0 + delta * delta * vec3(2.6, 2.4, 2.0))
    * mix(belowNeck, 1.0, awayFromHead);
}
