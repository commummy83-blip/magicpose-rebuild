import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChromePicker } from 'react-color'
import { isMobile } from 'react-device-detect'
import {
  bodyPoses,
  characterModels,
  geometry,
  hairStyles,
  handPoses,
  translations,
} from './catalogs'
import { renderer } from './renderer'
import './App.css'

const selectedPart = {
  Nothing: 0,
  Prop: 1,
  Control: 2,
  Light: 3,
  Finger: 4,
  Character: 5,
  Hand: 6,
  Head: 7,
  Hair: 8,
}

function browserSupportsRenderer() {
  let wasm = false
  let webgl = false
  try {
    wasm = typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function'
    webgl = Boolean(document.createElement('canvas').getContext('webgl2'))
  } catch {
    return false
  }
  return wasm && webgl
}

function localeFromBrowser() {
  const shortLocale = (navigator.language || 'en').toLowerCase().split('-')[0]
  return translations[shortLocale] ? shortLocale : 'en'
}

function readRgb(channels) {
  return { r: channels[0], g: channels[1], b: channels[2], a: 1 }
}

function ItemCard({ item, onClick, index }) {
  return (
    <button className="catalog-card" onClick={onClick} type="button" title={item.label || `Pose ${index + 1}`}>
      <img src={item.image} alt="" loading="lazy" />
      {item.label && <span>{item.label}</span>}
    </button>
  )
}

function RangeControl({ label, min, max, step = 0.01, value, onChange, onCommit }) {
  return (
    <label className="range-control">
      <span>{label}</span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : min}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
      <output>{Number(value || 0).toFixed(2)}</output>
    </label>
  )
}

function BodyMorphControl({ label, value, disabled, onChange }) {
  return (
    <label className="body-morph-control">
      <span>{label}</span>
      <input
        aria-label={`${label} size`}
        type="range"
        min="-100"
        max="100"
        step="1"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <input
        aria-label={`${label} size amount`}
        className="morph-number"
        type="number"
        min="-100"
        max="100"
        step="1"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Math.max(-100, Math.min(100, Number(event.target.value) || 0)))}
      />
    </label>
  )
}

const bodyPartTypes = [
  { id: 'chest', labelKey: 'chest' },
  { id: 'breasts', labelKey: 'breasts' },
  { id: 'shoulders', labelKey: 'shoulders' },
  { id: 'waist', labelKey: 'waist' },
  { id: 'hips', labelKey: 'hips' },
  { id: 'buttocks', labelKey: 'buttocks' },
  { id: 'thighs', labelKey: 'thighs' },
  { id: 'upperArms', labelKey: 'upperArms' },
  { id: 'calves', labelKey: 'calves' },
]

function App() {
  const [locale, setLocale] = useState(localeFromBrowser)
  const [ready, setReady] = useState(() => renderer.ready())
  const [supported] = useState(browserSupportsRenderer)
  const [showMobilePrompt, setShowMobilePrompt] = useState(() => isMobile && browserSupportsRenderer())
  const [preview, setPreview] = useState(false)
  const [panel, setPanel] = useState(null)
  const [category, setCategory] = useState('characters')
  const [selection, setSelection] = useState(selectedPart.Nothing)
  const [handLeft, setHandLeft] = useState(true)
  const [materialTarget, setMaterialTarget] = useState('body')
  const [color, setColor] = useState(() => readRgb([190, 160, 145]))
  const [brightness, setBrightness] = useState(1)
  const [giStrength, setGiStrength] = useState(1)
  const [fov, setFov] = useState(30)
  const [bodyParts, setBodyParts] = useState(Object.fromEntries(bodyPartTypes.map(({ id }) => [id, 0])))
  const [bodyMorphTarget, setBodyMorphTarget] = useState(null)
  const [activeBodyMorphModelId, setActiveBodyMorphModelId] = useState(null)
  const [transform, setTransform] = useState({
    position: [0, 0, 0], positionAnchor: [0, 0, 0],
    scale: 1, scaleAnchor: 1, propScale: [1, 1, 1], propAnchor: [1, 1, 1],
  })

  const t = useMemo(() => (key) => translations[locale]?.[key] || translations.en[key] || key, [locale])

  const refreshSelection = useCallback(() => {
    if (renderer.ready()) setSelection(renderer.get('GetSelectedPart', selectedPart.Nothing))
  }, [])

  const refreshTransform = useCallback(() => {
    if (!renderer.ready()) return
    const position = renderer.vector('GetObjectPos')
    const propScale = renderer.vector('GetPropScale')
    const scale = renderer.get('GetScale', 1)
    setTransform({
      position,
      positionAnchor: position,
      scale,
      scaleAnchor: scale,
      propScale,
      propAnchor: propScale,
    })
  }, [])

  const onCanvasClick = useCallback(() => {
    if (!renderer.ready()) return
    if (preview) {
      renderer.call('SetPreviewMode', 0)
      setPreview(false)
    }
    setPanel(null)
    const nextSelection = renderer.get('GetSelectedPart', selectedPart.Nothing)
    setSelection(nextSelection)
    if (nextSelection === selectedPart.Character && !activeBodyMorphModelId) {
      const defaultModel = characterModels.find(({ id }) => id === 'man')
      renderer.setBodyMorphProfile('man')
      renderer.lockBodyMorphToSelected('man')
      setBodyMorphTarget(defaultModel?.label || 'Man')
      setActiveBodyMorphModelId('man')
    }
  }, [activeBodyMorphModelId, preview])

  useEffect(() => {
    window.poserCanvasOnClick = onCanvasClick
    const onLocked = ({ detail }) => {
      const model = characterModels.find(({ id }) => id === renderer.modelForProfile(detail))
      if (model) {
        setActiveBodyMorphModelId(model.id)
        setBodyMorphTarget(model.label)
      }
    }
    window.addEventListener('poser-morph-locked', onLocked)
    const onReady = () => setReady(true)
    window.addEventListener('poser-ready', onReady)
    const readyCheck = window.setTimeout(() => {
      if (renderer.ready()) setReady(true)
    }, 0)
    return () => {
      window.clearTimeout(readyCheck)
      window.removeEventListener('poser-ready', onReady)
      window.removeEventListener('poser-morph-locked', onLocked)
      if (window.poserCanvasOnClick === onCanvasClick) delete window.poserCanvasOnClick
    }
  }, [onCanvasClick])

  function setPanelMode(nextPanel) {
    const opening = panel !== nextPanel
    if (panel === 'hand' && (!opening || nextPanel !== 'hand')) renderer.call('ToggleHandMode', 0)
    if (!opening) {
      setPanel(null)
      return
    }
    if (nextPanel === 'hand') renderer.call('ToggleHandMode', 1)
    if (nextPanel === 'transform') refreshTransform()
    if (nextPanel === 'perspective') setFov(renderer.get('GetPerspective', 30))
    if (nextPanel === 'brightness') {
      setBrightness(renderer.get('GetBrightness', 1))
      setGiStrength(renderer.get('GetGIStrength', 1))
    }
    if (nextPanel === 'bodyMorphs' && renderer.supportsBodyMorphs()) {
      setBodyParts(Object.fromEntries(bodyPartTypes.map(({ id }) => [id, renderer.getBodyPartMorph(id)])))
    }
    if (nextPanel === 'material') {
      const currentTarget = selection === selectedPart.Head ? 'hair' : materialTarget
      setMaterialTarget(currentTarget)
      setColor(readRgb(renderer.color(currentTarget === 'hair' ? 'GetHairMaterialColor' : 'GetMaterialColor')))
    }
    setPanel(nextPanel)
  }

  function chooseItem(action, item) {
    const modelAction = action === 'AddModel' || action === 'ChangeModel'
    if (modelAction) renderer.setBodyMorphProfile(item.id)
    renderer.call(action, item.id)
    if (modelAction) {
      if (action === 'AddModel') {
        const zeroes = Object.fromEntries(bodyPartTypes.map(({ id }) => [id, 0]))
        setBodyParts(zeroes)
        window.setBodyPartMorphValues?.(Array(bodyPartTypes.length).fill(0))
      }
      renderer.lockBodyMorphToSelected(item.id)
      setBodyMorphTarget(item.label)
      setActiveBodyMorphModelId(item.id)
    }
    refreshSelection()
  }

  function toggleSetting(getter, setter) {
    const current = renderer.get(getter, 0)
    renderer.call(setter, current === 0 ? 1 : 0)
  }

  function changePosition(axis, value) {
    const next = [...transform.position]
    next[axis] = value
    setTransform((old) => ({ ...old, position: next }))
    renderer.call('SetObjectPos', ...next)
    if (selection === selectedPart.Character && activeBodyMorphModelId) lockMorphTarget()
  }

  function changeModelScale(value) {
    setTransform((old) => ({ ...old, scale: value }))
    renderer.call('SetScale', value)
  }

  function changeBodyPart(type, amount) {
    if (!renderer.setBodyPartMorph(type, amount)) return
    setBodyParts((current) => ({ ...current, [type]: amount }))
  }

  function lockMorphTarget() {
    if (!bodyMorphTarget || !activeBodyMorphModelId) return
    renderer.lockBodyMorphToSelected(activeBodyMorphModelId)
  }

  function changePropScale(axis, value) {
    const next = [...transform.propScale]
    next[axis] = value
    setTransform((old) => ({ ...old, propScale: next }))
    renderer.call('SetPropScale', ...next)
  }

  function commitTransform() {
    setTransform((old) => ({
      ...old,
      positionAnchor: old.position,
      scaleAnchor: old.scale,
      propAnchor: old.propScale,
    }))
  }

  function applyColor(nextColor) {
    setColor(nextColor.rgb)
    const method = selection === selectedPart.Head || materialTarget === 'hair'
      ? 'SetHairMaterialColor'
      : 'SetMaterialColor'
    renderer.call(method, nextColor.rgb.r / 255, nextColor.rgb.g / 255, nextColor.rgb.b / 255)
  }

  function openPreview() {
    renderer.call('SetPreviewMode', 1)
    setPanel(null)
    setPreview(true)
  }

  function selectTool(tool) {
    if (tool === 'rotate') {
      const current = renderer.get('GetManipulatorMode', 0)
      renderer.call('SetManipulatorMode', current === 1 ? 0 : 1)
      return
    }
    setPanelMode(tool)
  }

  function chooseMaterialTarget(target) {
    setMaterialTarget(target)
    setColor(readRgb(renderer.color(target === 'hair' ? 'GetHairMaterialColor' : 'GetMaterialColor')))
  }

  const selectedTools = selection === selectedPart.Prop
    ? ['material', 'lock', 'transform', 'rotate', 'duplicate', 'remove']
    : selection === selectedPart.Light
      ? ['brightness', 'rotate']
      : [selectedPart.Control, selectedPart.Finger, selectedPart.Hand].includes(selection)
        ? ['rotate']
        : selection === selectedPart.Character
          ? ['material', 'hair', 'lock', 'transform', 'rotate', 'bodyMorphs', 'pose', 'hand', 'replace', 'duplicate', 'remove']
          : [selectedPart.Head, selectedPart.Hair].includes(selection)
            ? ['material', 'hair', 'rotate']
            : []

  const toolLabels = {
    material: t('material'), hair: t('hair'), lock: t('lock'), transform: t('transform'),
    bodyMorphs: t('bodyMorphs'),
    rotate: t('rotate'), pose: t('posePresets'), hand: t('handPose'), replace: t('replaceModel'),
    duplicate: t('duplicate'), remove: t('remove'), brightness: t('light'),
  }
  const toolGlyphs = {
    add: '+', preview: '◉', undo: '↶', redo: '↷', settings: '☷', view: '◈',
    material: '◉', bodyMorphs: '◒', hair: '⌁', lock: '▣', transform: '↔', rotate: '⟳', pose: '♟', hand: '✋',
    replace: '⇄', duplicate: '▢', remove: '×', brightness: '☼',
  }

  const renderCards = (items, action) => (
    <div className="catalog-grid">
      {items.map((item, index) => (
        <ItemCard
          key={item.id ?? item.image}
          item={item}
          index={index}
          onClick={() => chooseItem(action, item)}
        />
      ))}
    </div>
  )

  function renderPanel() {
    if (!panel) return null
    const panelTitleKey = { pose: 'posePresets', replace: 'replaceModel' }[panel] || panel
    const title = panel === 'add' ? t(category) : t(panelTitleKey)

    return (
      <aside className="side-panel" aria-label={title}>
        <div className="panel-heading">
          <div>
            <span className="eyebrow">MAGIC POSER</span>
            <h2>{title}</h2>
          </div>
          <button className="icon-button close-button" onClick={() => setPanelMode(panel)} type="button" aria-label="Close panel">×</button>
        </div>

        {panel === 'add' && (
          <>
            <div className="segmented-control">
              <button className={category === 'characters' ? 'active' : ''} onClick={() => setCategory('characters')} type="button">{t('characters')}</button>
              <button className={category === 'geometry' ? 'active' : ''} onClick={() => setCategory('geometry')} type="button">{t('geometry')}</button>
            </div>
            {category === 'characters' ? renderCards(characterModels, 'AddModel') : renderCards(geometry, 'AddProp')}
          </>
        )}

        {panel === 'replace' && renderCards(characterModels, 'ChangeModel')}

        {panel === 'pose' && renderCards(bodyPoses.map((item) => ({ ...item, label: '' })), 'ApplyBodyPose')}

        {panel === 'hand' && (
          <>
            <div className="segmented-control">
              <button className={handLeft ? 'active' : ''} onClick={() => setHandLeft(true)} type="button">{t('left')}</button>
              <button className={!handLeft ? 'active' : ''} onClick={() => setHandLeft(false)} type="button">{t('right')}</button>
            </div>
            <div className="catalog-grid">
              {handPoses.map((item, index) => (
                <ItemCard key={item.id} item={{ ...item, label: '' }} index={index} onClick={() => renderer.call(handLeft ? 'ApplyLeftHandPose' : 'ApplyRightHandPose', item.id)} />
              ))}
            </div>
          </>
        )}

        {panel === 'bodyMorphs' && (
          <div className="control-stack body-morphs-panel">
            <p className={`feature-note ${renderer.supportsBodyMorphs() ? 'is-available' : ''}`} role="status">
              {t(renderer.supportsBodyMorphs() ? 'bodyMorphHelp' : 'bodyMorphUnavailable')}
            </p>
            <div className="morph-target-row">
              <span>{bodyMorphTarget ? `${t('lockedTo')} ${bodyMorphTarget}` : t('noMorphTarget')}</span>
              <button type="button" disabled={!activeBodyMorphModelId} onClick={lockMorphTarget}>{t('lockSelected')}</button>
            </div>
            {bodyPartTypes.map(({ id, labelKey }) => (
              <BodyMorphControl
                key={id}
                label={t(labelKey)}
                value={bodyParts[id]}
                disabled={!renderer.supportsBodyMorphs() || !bodyMorphTarget}
                onChange={(amount) => changeBodyPart(id, amount)}
              />
            ))}
            <button
              className="morph-reset"
              type="button"
              disabled={!renderer.supportsBodyMorphs() || !bodyMorphTarget}
              onClick={() => bodyPartTypes.forEach(({ id }) => changeBodyPart(id, 0))}
            >
              {t('resetBodyParts')}
            </button>
          </div>
        )}

        {panel === 'hair' && (
          <div className="catalog-grid">
            <ItemCard item={{ id: 'none', label: t('removeHair'), image: '/catalog/hair/Naked.PNG' }} onClick={() => renderer.call('RemoveHair')} />
            {hairStyles.map((item) => <ItemCard key={item.id} item={{ ...item, label: item.id.replaceAll('_', ' ') }} onClick={() => renderer.call('AddHair', item.id)} />)}
          </div>
        )}

        {panel === 'transform' && (
          <div className="control-stack">
            <h3>{t('move')}</h3>
            {['X', 'Y', 'Z'].map((axis, index) => (
              <RangeControl key={axis} label={axis} min={transform.positionAnchor[index] - 5} max={transform.positionAnchor[index] + 5} value={transform.position[index]} onChange={(value) => changePosition(index, value)} onCommit={commitTransform} />
            ))}
            <h3>{t('scale')}</h3>
            {selection === selectedPart.Character ? (
              <RangeControl label="S" min={Math.max(0, transform.scaleAnchor - 0.9)} max={transform.scaleAnchor + 0.9} value={transform.scale} onChange={changeModelScale} onCommit={commitTransform} />
            ) : ['X', 'Y', 'Z'].map((axis, index) => (
              <RangeControl key={`scale-${axis}`} label={axis} min={Math.max(0, transform.propAnchor[index] - 0.9)} max={transform.propAnchor[index] + 0.9} value={transform.propScale[index]} onChange={(value) => changePropScale(index, value)} onCommit={commitTransform} />
            ))}
          </div>
        )}

        {panel === 'material' && (
          <div className="control-stack color-controls">
            {selection === selectedPart.Character && (
              <div className="segmented-control">
                <button className={materialTarget === 'body' ? 'active' : ''} onClick={() => chooseMaterialTarget('body')} type="button">{t('bodyColor')}</button>
                <button className={materialTarget === 'hair' ? 'active' : ''} onClick={() => chooseMaterialTarget('hair')} type="button">{t('hairColor')}</button>
              </div>
            )}
            <ChromePicker color={color} disableAlpha onChange={applyColor} />
          </div>
        )}

        {panel === 'brightness' && (
          <div className="control-stack">
            <RangeControl label={t('brightness')} min={0} max={1} value={brightness} onChange={(value) => { setBrightness(value); renderer.call('SetBrightness', value) }} />
            <RangeControl label={t('giStrength')} min={0} max={1} value={giStrength} onChange={(value) => { setGiStrength(value); renderer.call('SetGIStrength', value) }} />
          </div>
        )}

        {panel === 'perspective' && (
          <div className="control-stack">
            <RangeControl label={t('fov')} min={30} max={90} step={1} value={fov} onChange={(value) => { setFov(value); renderer.call('SetPerspective', value) }} />
          </div>
        )}

        {panel === 'view' && (
          <div className="view-grid">
            <button type="button" onClick={() => renderer.call('FrameSelected')}>◎ <span>{t('center')}</span></button>
            <button type="button" onClick={() => setPanelMode('perspective')}>◉ <span>{t('perspective')}</span></button>
            {['Left', 'Right', 'Bottom', 'Top', 'Front', 'Back'].map((name, index) => <button key={name} type="button" onClick={() => renderer.call('SetView', index)}>{['←', '→', '↓', '↑', '●', '○'][index]} <span>{name}</span></button>)}
          </div>
        )}

        {panel === 'settings' && (
          <div className="settings-list">
            <button type="button" onClick={() => toggleSetting('GetGridLines', 'SetGridLines')}><span>{t('grid')}</span><b>↗</b></button>
            <button type="button" onClick={() => toggleSetting('GetSky', 'SetSky')}><span>{t('sky')}</span><b>↗</b></button>
            <button type="button" onClick={() => toggleSetting('GetUnderwear', 'SetUnderwear')}><span>{t('sportswear')}</span><b>↗</b></button>
            <label className="locale-select">Language
              <select value={locale} onChange={(event) => setLocale(event.target.value)}>
                <option value="en">English</option><option value="zh">中文</option><option value="ja">日本語</option>
              </select>
            </label>
          </div>
        )}
      </aside>
    )
  }

  const actionButton = (key, label, onClick, active = false) => (
    <button className={`toolbar-button ${active ? 'active' : ''}`} key={key} type="button" onClick={onClick} disabled={!ready}>
      <span aria-hidden="true" className="tool-glyph">{toolGlyphs[key] || '•'}</span>
      <span>{label}</span>
    </button>
  )

  if (!supported) {
    return <div className="modal-backdrop"><section className="notice-card"><span className="notice-mark">!</span><h2>{t('unsupportedTitle')}</h2><p>{t('unsupported')}</p></section></div>
  }

  return (
    <div className={`app-overlay ${preview ? 'preview-mode' : ''}`}>
      {!preview && (
        <>
          <header className="topbar">
            <a className="brand" href="https://magicposer.com" target="_blank" rel="noreferrer" aria-label={t('openFull')}>
              <span className="brand-mark">M</span><span>MAGIC<span className="brand-light">POSER</span></span>
            </a>
            <div className="primary-tools">
              {actionButton('add', t('add'), () => setPanelMode('add'), panel === 'add')}
              {actionButton('preview', t('preview'), openPreview)}
              <span className="toolbar-separator" />
              {actionButton('undo', t('undo'), () => renderer.call('Undo'))}
              {actionButton('redo', t('redo'), () => renderer.call('Redo'))}
              <span className="toolbar-separator" />
              {actionButton('settings', t('settings'), () => setPanelMode('settings'), panel === 'settings')}
              {actionButton('view', t('view'), () => setPanelMode('view'), panel === 'view')}
            </div>
            <div className={`ready-indicator ${ready ? 'is-ready' : ''}`} aria-label={ready ? t('ready') : t('loading')} aria-live="polite">
              <i />
              <span>{ready ? t('ready') : t('loading')}</span>
            </div>
          </header>

          {selectedTools.length > 0 && (
            <nav className="context-toolbar" aria-label="Selection tools">
              {selectedTools.map((tool) => actionButton(tool, toolLabels[tool], () => {
                if (tool === 'duplicate') renderer.call('Duplicate')
                else if (tool === 'remove') { renderer.call('Remove'); setSelection(selectedPart.Nothing); setPanel(null) }
                else if (tool === 'lock') renderer.call('Lock', renderer.get('GetLocked', 0) === 0 ? 1 : 0)
                else selectTool(tool)
              }, panel === tool))}
            </nav>
          )}

          {renderPanel()}
          <a className="full-version-link" href="https://magicposer.com" target="_blank" rel="noreferrer">{t('openFull')} ↗</a>
        </>
      )}

      {showMobilePrompt && (
        <div className="modal-backdrop">
          <section className="notice-card">
            <button className="notice-close" type="button" aria-label="Close" onClick={() => setShowMobilePrompt(false)}>×</button>
            <span className="notice-mark">M</span><h2>{t('mobileTitle')}</h2><p>{t('mobileText')}</p>
            <a className="notice-primary" href="https://magicposer.com" target="_blank" rel="noreferrer">{t('download')}</a>
            <button className="notice-secondary" type="button" onClick={() => setShowMobilePrompt(false)}>{t('continue')}</button>
          </section>
        </div>
      )}
    </div>
  )
}

export default App
