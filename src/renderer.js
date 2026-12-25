const getApi = () => (window.wasmReady && window.wasm ? window.wasm : null)
const bodyPartMorphIds = {
  chest: 0,
  breasts: 1,
  shoulders: 2,
  waist: 3,
  hips: 4,
  buttocks: 5,
  thighs: 6,
  upperArms: 7,
  calves: 8,
}
const bodyMorphProfileIds = {
  man: 0,
  female_new: 5,
  anime_kyo_male: 1,
  anime_kyo_female: 2,
  female_1_7: 3,
  anime_girl: 4,
}

export const renderer = {
  ready: () => Boolean(getApi()),
  modelForProfile(profile) {
    return Object.keys(bodyMorphProfileIds).find((id) => bodyMorphProfileIds[id] === profile)
  },
  supportsBodyMorphs() {
    return typeof window.setBodyPartMorphValues === 'function'
  },
  setBodyMorphProfile(modelId) {
    if (typeof window.setBodyMorphProfile !== 'function') return false
    window.setBodyMorphProfile(bodyMorphProfileIds[modelId] ?? 0)
    return true
  },
  lockBodyMorphToSelected(modelId) {
    if (typeof window.lockBodyMorphToSelected !== 'function') return false
    window.lockBodyMorphToSelected(bodyMorphProfileIds[modelId] ?? 0)
    return true
  },
  bodyMorphTargetStatus() {
    return typeof window.getBodyMorphTargetStatus === 'function' ? window.getBodyMorphTargetStatus() : 'unlocked'
  },
  setBodyPartMorph(type, amount) {
    const id = bodyPartMorphIds[type]
    const normalized = Math.max(-100, Math.min(100, Number(amount)))
    if (id === undefined || !Number.isFinite(normalized)) return false
    if (typeof window.setBodyPartMorphValues !== 'function') return false
    const values = window.getBodyPartMorphValues?.() || Array(9).fill(0)
    values[id] = normalized / 100
    window.setBodyPartMorphValues(values)
    return true
  },
  getBodyPartMorph(type, fallback = 0) {
    const id = bodyPartMorphIds[type]
    if (id === undefined) return fallback
    return typeof window.getBodyPartMorphValues === 'function'
      ? Math.round(window.getBodyPartMorphValues()[id] * 100)
      : fallback
  },
  call(name, ...args) {
    const api = getApi()
    if (!api || typeof api[name] !== 'function') return false
    const placement = name === 'AddModel' ? window.freeCharacterX?.() : 0
    // A transform or preset changes the root signature used by the lock.
    const followTarget = ['ApplyBodyPose', 'SetObjectPos', 'SetScale'].includes(name)
      && window.isSelectedMorphTarget?.() && api.GetSelectedPart() === 5
    api[name](...args)
    if (placement) {
      const [x, y, z] = this.vector('GetObjectPos')
      api.SetObjectPos(x + placement, y, z)
      api.FrameSelected()
    }
    if (followTarget) window.lockBodyMorphToSelected()
    return true
  },
  get(name, fallback = 0) {
    const api = getApi()
    return api && typeof api[name] === 'function' ? api[name]() : fallback
  },
  vector(name) {
    const api = getApi()
    if (!api || typeof api[name] !== 'function') return [0, 0, 0]
    const pointer = api[name]()
    return [0, 4, 8].map((offset) => api.getValue(pointer + offset, 'float'))
  },
  color(name) {
    return this.vector(name).map((channel) => Math.round(channel * 255))
  },
}
