import * as THREE from 'three'
import './style.css'

/* ============================================================
   CRIME & CROWN: AFTER DARK — standalone Android/web edition
   Ported from the Roblox place CRIME_AND_CROWN_AFTER_DARK.rbxl
   Systems ported: Config (Crown Metropolis), WantedSystem
   (5-star ladder), VehicleSystem, CombatSystem, NPCSystem,
   DayNightSystem, WeatherSystem, StorySystem ("Ashes of
   Crown City" missions), HUD, Minimap, Phone, AlertController,
   PlayerData (localStorage save).
   ============================================================ */

// ---------- helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const rand = (a, b) => a + Math.random() * (b - a)
const randi = (a, b) => Math.floor(rand(a, b + 1))
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const TAU = Math.PI * 2
function angleLerp(a, b, t) {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return a + d * clamp(t, 0, 1)
}
const fmtMoney = (n) => '$' + Math.round(n).toLocaleString('en-US')
const $ = (id) => document.getElementById(id)

// ---------- world layout (Config: Crown Metropolis district) ----------
const ROAD_COORDS = [-160, -80, 0, 80, 160]
const WORLD_BOUND = 205
const SPECIALS = {
  safehouse: new THREE.Vector3(-92, 0, 92),
  paynspray: new THREE.Vector3(92, 0, -92),
  mart: new THREE.Vector3(16, 0, 92),
  gunstore: new THREE.Vector3(92, 0, 16),
  hospital: new THREE.Vector3(-92, 0, -16),
  policeStation: new THREE.Vector3(-16, 0, -92),
  start: new THREE.Vector3(7, 0, 9),
}
// Road-side storefront points in front of each special building.
// (Zone centers must be reachable on foot / in a car — the buildings
// themselves occupy SPECIALS.* above.)
const FRONT = {
  mart: new THREE.Vector3(16, 0, 82),
  gunstore: new THREE.Vector3(81, 0, 16),
  paynspray: new THREE.Vector3(79, 0, -92),
  safehouse: new THREE.Vector3(-92, 0, 82),
}

// ---------- game state (PlayerData port) ----------
const SAVE_KEY = 'crimeCrownAfterDarkSaveV1'
const G = {
  mode: 'menu', // menu | playing | paused | ended
  cash: 500,
  health: 100,
  armor: 0,
  heat: 0, // 0..100 wanted heat -> stars
  stars: 0,
  hasCarbine: false,
  ammo: 0,
  timeHours: 17.8, // start at dusk, like the title says
  weather: 'clear', // clear | fog | rain
  missionIndex: 0,
  reached3Stars: false,
  race: null,
  rob: null,
  lastCrimeAt: -99,
  lastDamageAt: -99,
  elapsed: 0,
  muted: false,
}
function starsFromHeat(h) {
  if (h >= 85) return 5
  if (h >= 62) return 4
  if (h >= 40) return 3
  if (h >= 18) return 2
  if (h > 0.5) return 1
  return 0
}
function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      cash: Math.round(G.cash), missionIndex: G.missionIndex, hasCarbine: G.hasCarbine,
      ammo: G.ammo, timeHours: G.timeHours, weather: G.weather,
      px: player.pos.x, pz: player.pos.z,
    }))
  } catch (_) {}
}
function loadGame() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null')
    if (!s) return false
    G.cash = s.cash ?? 500; G.missionIndex = s.missionIndex ?? 0
    G.hasCarbine = !!s.hasCarbine; G.ammo = s.ammo ?? (G.hasCarbine ? 120 : 0)
    G.timeHours = s.timeHours ?? 17.8; G.weather = s.weather ?? 'clear'
    if (typeof s.px === 'number') player.pos.set(s.px, 0, s.pz)
    return true
  } catch (_) { return false }
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY) } catch (_) {} }

// ---------- audio (synthesized, no assets) ----------
const SFX = {
  ctx: null, master: null, engineOsc: null, engineGain: null, sirenOsc: null, sirenGain: null, sirenTimer: 0,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return }
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      this.ctx = new AC()
      this.master = this.ctx.createGain(); this.master.gain.value = G.muted ? 0 : 0.55
      this.master.connect(this.ctx.destination)
      // engine hum
      this.engineOsc = this.ctx.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55
      this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420
      this.engineOsc.connect(lp); lp.connect(this.engineGain); this.engineGain.connect(this.master); this.engineOsc.start()
      // distant siren
      this.sirenOsc = this.ctx.createOscillator(); this.sirenOsc.type = 'triangle'; this.sirenOsc.frequency.value = 800
      this.sirenGain = this.ctx.createGain(); this.sirenGain.gain.value = 0
      this.sirenOsc.connect(this.sirenGain); this.sirenGain.connect(this.master); this.sirenOsc.start()
    } catch (_) {}
  },
  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.55 },
  tone(freq, dur, type = 'sine', vol = 0.25, slideTo = null, delay = 0) {
    if (!this.ctx) return
    const t0 = this.ctx.currentTime + delay
    const o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t0)
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur)
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.02)
  },
  noise(dur, vol = 0.4, freq = 1800) {
    if (!this.ctx) return
    const t0 = this.ctx.currentTime
    const len = Math.floor(this.ctx.sampleRate * dur)
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = this.ctx.createBufferSource(); src.buffer = buf
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq
    const g = this.ctx.createGain(); g.gain.value = vol
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t0)
  },
  gun() { this.noise(0.14, 0.6, 900); this.tone(140, 0.1, 'square', 0.3, 50) },
  cash() { this.tone(980, 0.09, 'sine', 0.22); this.tone(1318, 0.16, 'sine', 0.22, null, 0.08) },
  hit() { this.noise(0.08, 0.35, 500); this.tone(110, 0.1, 'triangle', 0.3, 60) },
  thud() { this.noise(0.12, 0.45, 300) },
  explosion() { this.noise(0.7, 0.8, 220); this.tone(70, 0.6, 'sine', 0.6, 30) },
  mission() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.25, null, i * 0.11)) },
  alarm() { for (let i = 0; i < 4; i++) this.tone(880, 0.14, 'square', 0.16, 660, i * 0.22) },
  honk() { this.tone(370, 0.18, 'square', 0.2); this.tone(440, 0.18, 'square', 0.14) },
  jump() { this.tone(300, 0.12, 'sine', 0.12, 520) },
  hurt() { this.tone(200, 0.15, 'sawtooth', 0.2, 90) },
  update(dt, speed, policeNear) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    if (this.engineGain) {
      const driving = !!player.vehicle && G.mode === 'playing'
      this.engineGain.gain.setTargetAtTime(driving ? 0.05 + Math.abs(speed) * 0.0016 : 0, t, 0.1)
      if (this.engineOsc) this.engineOsc.frequency.setTargetAtTime(50 + Math.abs(speed) * 3.2, t, 0.1)
    }
    if (this.sirenGain) {
      const vol = policeNear && G.mode === 'playing' ? clamp(0.12 - policeDistToPlayer() * 0.0012, 0.015, 0.12) : 0
      this.sirenGain.gain.setTargetAtTime(vol, t, 0.2)
      this.sirenTimer += dt
      if (this.sirenOsc && this.sirenTimer > 0.45) {
        this.sirenTimer = 0
        this.sirenOsc.frequency.setTargetAtTime(this.sirenOsc.frequency.value > 950 ? 720 : 1050, t, 0.05)
      }
    }
  },
}
function policeDistToPlayer() {
  let m = 999
  for (const p of police) { const d = dist2D(p.mesh.position, player.pos); if (d < m) m = d }
  return m
}

// ---------- three setup ----------
const holder = $('game-holder')
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
holder.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x1a2340)
scene.fog = new THREE.Fog(0x1a2340, 60, 260)
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 900)

const hemi = new THREE.HemisphereLight(0xbdd0ff, 0x33402e, 0.55)
scene.add(hemi)
const sun = new THREE.DirectionalLight(0xffdfae, 2.2)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.camera.left = -70; sun.shadow.camera.right = 70
sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70
sun.shadow.camera.near = 1; sun.shadow.camera.far = 320
sun.shadow.bias = -0.0004
scene.add(sun); scene.add(sun.target)
const muzzleLight = new THREE.PointLight(0xffb36b, 0, 22, 1.8)
scene.add(muzzleLight)
const boomLight = new THREE.PointLight(0xff7a33, 0, 40, 1.6)
scene.add(boomLight)

// ---------- textures ----------
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
const facadeTex = canvasTexture(128, 256, (g, w, h) => {
  g.fillStyle = '#8b8f98'; g.fillRect(0, 0, w, h)
  for (let y = 8; y < h - 12; y += 18) for (let x = 8; x < w - 10; x += 18) {
    g.fillStyle = Math.random() < 0.5 ? '#2b3548' : '#46536e'
    g.fillRect(x, y, 12, 12)
  }
})
const facadeGlowTex = canvasTexture(128, 256, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h)
  for (let y = 8; y < h - 12; y += 18) for (let x = 8; x < w - 10; x += 18) {
    if (Math.random() < 0.42) { g.fillStyle = Math.random() < 0.8 ? '#ffca7a' : '#bfe0ff'; g.fillRect(x, y, 12, 12) }
  }
})
const roadTex = canvasTexture(64, 128, (g, w, h) => {
  g.fillStyle = '#20222a'; g.fillRect(0, 0, w, h)
  g.fillStyle = 'rgba(255,255,255,0.05)'
  for (let i = 0; i < 260; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2)
  g.fillStyle = '#e8c85a'; g.fillRect(w / 2 - 2, 0, 4, 34)
})
roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping
function signTexture(text, bg, fg) {
  return canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h)
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16)
    g.fillStyle = fg; g.font = '900 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(text, w / 2, h / 2 + 2)
  })
}

// ---------- world building ----------
const colliders = [] // {minX,maxX,minZ,maxZ}
const buildingMats = []
const lampMats = []
const solidProps = [] // {mesh, kind:'crate'|'barrel', hp, pos}

function addCollider(x, z, w, d) {
  colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 })
}
function resolveCollisions(pos, radius) {
  for (const c of colliders) {
    const nx = clamp(pos.x, c.minX, c.maxX), nz = clamp(pos.z, c.minZ, c.maxZ)
    const dx = pos.x - nx, dz = pos.z - nz
    const d2 = dx * dx + dz * dz
    if (d2 < radius * radius) {
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2)
        pos.x = nx + (dx / d) * radius; pos.z = nz + (dz / d) * radius
      } else {
        // inside: push out along smallest penetration
        const pl = pos.x - c.minX, pr = c.maxX - pos.x, pt = pos.z - c.minZ, pb = c.maxZ - pos.z
        const m = Math.min(pl, pr, pt, pb)
        if (m === pl) pos.x = c.minX - radius; else if (m === pr) pos.x = c.maxX + radius
        else if (m === pt) pos.z = c.minZ - radius; else pos.z = c.maxZ + radius
      }
    }
  }
  pos.x = clamp(pos.x, -WORLD_BOUND, WORLD_BOUND)
  pos.z = clamp(pos.z, -WORLD_BOUND, WORLD_BOUND)
}

function buildWorld() {
  // outer ground + city slab
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ color: 0x17251c, roughness: 1 }))
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; outer.receiveShadow = true; scene.add(outer)
  const slab = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), new THREE.MeshStandardMaterial({ color: 0x4b4f57, roughness: 0.95 }))
  slab.rotation.x = -Math.PI / 2; slab.position.y = 0; slab.receiveShadow = true; scene.add(slab)

  // roads (sidewalk slab + asphalt strip with dashes)
  const roadGeoV = new THREE.PlaneGeometry(13, 480); roadGeoV.rotateX(-Math.PI / 2)
  const walkGeoV = new THREE.PlaneGeometry(17.5, 480); walkGeoV.rotateX(-Math.PI / 2)
  for (const rc of ROAD_COORDS) {
    for (const horiz of [false, true]) {
      const walk = new THREE.Mesh(walkGeoV, new THREE.MeshStandardMaterial({ color: 0x62676f, roughness: 1 }))
      walk.position.y = 0.015; walk.receiveShadow = true
      const roadMat = new THREE.MeshStandardMaterial({ map: roadTex.clone(), roughness: 0.9 })
      roadMat.map.repeat.set(1, 46); roadMat.map.needsUpdate = true
      const road = new THREE.Mesh(roadGeoV, roadMat)
      road.position.y = 0.03; road.receiveShadow = true
      if (horiz) { walk.rotation.y = Math.PI / 2; road.rotation.y = Math.PI / 2; walk.position.x = 0; walk.position.z = rc; road.position.x = 0; road.position.z = rc }
      else { walk.position.x = rc; walk.position.z = 0; road.position.x = rc; road.position.z = 0 }
      scene.add(walk, road)
    }
  }

  // buildings in blocks between roads
  const blockCenters = [-120, -40, 40, 120]
  const specialsPts = Object.values(SPECIALS)
  const palette = [0x9aa0ad, 0xb8a88f, 0x87a0b8, 0xa88f8f, 0x8fa89b, 0xc0b49a, 0x7e8aa0]
  for (const bx of blockCenters) for (const bz of blockCenters) {
    for (const ox of [-17, 17]) for (const oz of [-17, 17]) {
      const x = bx + ox + rand(-2, 2), z = bz + oz + rand(-2, 2)
      if (specialsPts.some(s => Math.hypot(s.x - x, s.z - z) < 27)) continue
      if (Math.random() < 0.12) continue // empty lot / parking
      const w = rand(15, 23), d = rand(15, 23), h = rand(9, 44) * (Math.abs(bx) < 50 && Math.abs(bz) < 50 ? 1.25 : 1)
      const mat = new THREE.MeshStandardMaterial({
        map: facadeTex, emissiveMap: facadeGlowTex, emissive: 0xffb45e, emissiveIntensity: 0.04,
        color: pick(palette), roughness: 0.9,
      })
      const uv = facadeTex.clone(); uv.repeat.set(Math.max(1, Math.round(w / 14)), Math.max(1, Math.round(h / 22))); mat.map = uv; mat.emissiveMap = uv
      buildingMats.push(mat)
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      b.position.set(x, h / 2, z); b.castShadow = true; b.receiveShadow = true
      scene.add(b)
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6), new THREE.MeshStandardMaterial({ color: 0x2c2f36 }))
      roof.position.set(x, h + 0.25, z); scene.add(roof)
      addCollider(x, z, w, d)
    }
  }

  // street lights
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 5.2, 6)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.6, metalness: 0.5 })
  const lampGeo = new THREE.SphereGeometry(0.32, 8, 6)
  for (const rc of ROAD_COORDS) {
    for (let along = -200; along <= 200; along += 40) {
      for (const side of [-1, 1]) {
        if ((along / 40 + (side > 0 ? 1 : 0)) % 2 === 0) continue
        const x = rc + side * 8.2, z = along + (side > 0 ? 4 : -4)
        const pole = new THREE.Mesh(poleGeo, poleMat)
        pole.position.set(x, 2.6, z); pole.castShadow = true; scene.add(pole)
        const lm = new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffd98a, emissiveIntensity: 0.15 })
        lampMats.push(lm)
        const lamp = new THREE.Mesh(lampGeo, lm)
        lamp.position.set(x, 5.3, z); scene.add(lamp)
      }
    }
  }

  // trees
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4230 })
  const leafMats = [0x2e5d33, 0x3a7038, 0x27502e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }))
  for (let i = 0; i < 46; i++) {
    const x = rand(-215, 215), z = rand(-215, 215)
    if (ROAD_COORDS.some(r => Math.abs(x - r) < 10 || Math.abs(z - r) < 10)) continue
    if (specialsPts.some(s => Math.hypot(s.x - x, s.z - z) < 8)) continue
    const g = new THREE.Group()
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 6), trunkMat); trunk.position.y = 1.1; trunk.castShadow = true
    const c1 = new THREE.Mesh(new THREE.SphereGeometry(rand(1.5, 2.3), 8, 6), pick(leafMats)); c1.position.y = 3.2; c1.castShadow = true
    const c2 = new THREE.Mesh(new THREE.SphereGeometry(rand(1, 1.6), 8, 6), pick(leafMats)); c2.position.set(0.8, 4.1, 0.3); c2.castShadow = true
    g.add(trunk, c1, c2); g.position.set(x, 0, z); scene.add(g)
    addCollider(x, z, 0.7, 0.7)
  }

  // special buildings with neon signs
  const defs = [
    { key: 'mart', text: '24H MART', bg: '#123d16', fg: '#7dff9a', w: 18, h: 6, d: 12, color: 0xb9c4a8, face: 'north' },
    { key: 'gunstore', text: 'GUN STORE', bg: '#3d1212', fg: '#ff8a7a', w: 18, h: 7, d: 12, color: 0xa89a9a, face: 'west' },
    { key: 'paynspray', text: "PAY'N SPRAY", bg: '#0d2b45', fg: '#7ad0ff', w: 20, h: 7, d: 14, color: 0x9ab4c4, face: 'west' },
    { key: 'safehouse', text: 'SAFEHOUSE', bg: '#2c1450', fg: '#e0aaff', w: 16, h: 8, d: 12, color: 0x9a8fc0, face: 'north' },
    { key: 'hospital', text: 'HOSPITAL', bg: '#40121c', fg: '#ff9db0', w: 20, h: 10, d: 14, color: 0xc4b0b4, face: 'east' },
    { key: 'policeStation', text: 'POLICE', bg: '#101d3d', fg: '#9db8ff', w: 20, h: 9, d: 14, color: 0x93a3c4, face: 'north' },
  ]
  for (const def of defs) {
    const p = SPECIALS[def.key]
    const mat = new THREE.MeshStandardMaterial({ map: facadeTex, color: def.color, roughness: 0.85, emissiveMap: facadeGlowTex, emissive: 0xffb45e, emissiveIntensity: 0.05 })
    buildingMats.push(mat)
    const b = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d), mat)
    b.position.set(p.x, def.h / 2, p.z); b.castShadow = true; b.receiveShadow = true; scene.add(b)
    addCollider(p.x, p.z, def.w, def.d)
    const signTex = signTexture(def.text, def.bg, def.fg)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(def.w * 0.95, def.h * 0.32),
      new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.45 }))
    if (def.face === 'north') { sign.position.set(p.x, def.h * 0.78, p.z - def.d / 2 - 0.06); sign.rotation.y = Math.PI }
    else if (def.face === 'west') { sign.position.set(p.x - def.w / 2 - 0.06, def.h * 0.78, p.z); sign.rotation.y = -Math.PI / 2 }
    else if (def.face === 'east') { sign.position.set(p.x + def.w / 2 + 0.06, def.h * 0.78, p.z); sign.rotation.y = Math.PI / 2 }
    else sign.position.set(p.x, def.h * 0.78, p.z + def.d / 2 + 0.06)
    scene.add(sign)
  }

  // destructible crates + explosive barrels (CombatSystem / DestructionSystem)
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x9a6b3a, roughness: 0.9 })
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xb03024, roughness: 0.6, metalness: 0.3 })
  for (let i = 0; i < 22; i++) {
    const x = rand(-190, 190), z = rand(-190, 190)
    if (ROAD_COORDS.some(r => Math.abs(x - r) < 9)) continue
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), crateMat)
    crate.position.set(x, 0.55, z); crate.rotation.y = rand(0, TAU); crate.castShadow = true; scene.add(crate)
    solidProps.push({ mesh: crate, kind: 'crate', hp: 30, alive: true })
    addCollider(x, z, 1.1, 1.1)
  }
  for (let i = 0; i < 9; i++) {
    const x = rand(-180, 180), z = rand(-180, 180)
    if (ROAD_COORDS.some(r => Math.abs(x - r) < 9 || Math.abs(z - r) < 9)) continue
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 10), barrelMat)
    barrel.position.set(x, 0.65, z); barrel.castShadow = true; scene.add(barrel)
    solidProps.push({ mesh: barrel, kind: 'barrel', hp: 20, alive: true })
    addCollider(x, z, 1.2, 1.2)
  }

  // zone rings
  makeZoneRing(FRONT.mart, 5, 0x51ff7a)
  makeZoneRing(FRONT.gunstore, 5, 0xff6b57)
  makeZoneRing(FRONT.paynspray, 6.5, 0x57c8ff)
  makeZoneRing(FRONT.safehouse, 6, 0xc77dff)
}
const zoneRings = []
function makeZoneRing(pos, r, color) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.5, r, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide }))
  ring.rotation.x = -Math.PI / 2; ring.position.set(pos.x, 0.06, pos.z)
  scene.add(ring); zoneRings.push(ring)
  return ring
}
// mission beacon pillar
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 60, 16, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }))
beacon.position.y = 30; scene.add(beacon)

// ---------- characters ----------
function makePerson({ shirt = 0x7b2ff7, pants = 0x22242e, skin = 0xe8b48c, hair = 0x2a1a12, cap = null, badge = false } = {}) {
  const g = new THREE.Group()
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })
  const legL = new THREE.Group(), legR = new THREE.Group()
  for (const [grp, dx] of [[legL, -0.16], [legR, 0.16]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.82, 0.28), mat(pants))
    leg.position.set(dx, -0.41, 0); leg.castShadow = true; grp.add(leg)
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.4), mat(0x181818))
    shoe.position.set(dx, -0.82, 0.06); grp.add(shoe)
    grp.position.set(dx, 0.9, 0); g.add(grp)
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.34), mat(shirt))
  torso.position.y = 1.28; torso.castShadow = true; g.add(torso)
  if (badge) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.03), new THREE.MeshStandardMaterial({ color: 0xf5c542, metalness: 0.8, roughness: 0.3, emissive: 0x664400, emissiveIntensity: 0.4 }))
    b.position.set(0.16, 1.5, 0.19); g.add(b)
  }
  const armL = new THREE.Group(), armR = new THREE.Group()
  for (const [grp, dx] of [[armL, -0.42], [armR, 0.42]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.72, 0.22), mat(shirt))
    arm.position.set(dx, -0.3, 0); arm.castShadow = true; grp.add(arm)
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.22), mat(skin))
    hand.position.set(dx, -0.7, 0); grp.add(hand)
    grp.position.set(dx, 1.62, 0); g.add(grp)
  }
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.38), mat(skin))
  head.position.y = 1.95; head.castShadow = true; g.add(head)
  const hairMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.42), mat(hair))
  hairMesh.position.set(0, 2.18, -0.02); g.add(hairMesh)
  if (cap) {
    const capMesh = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.44), mat(cap))
    capMesh.position.y = 2.2; g.add(capMesh)
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.3), mat(cap))
    brim.position.set(0, 2.14, 0.32); g.add(brim)
  }
  g.userData.parts = { legL, legR, armL, armR, torso, head }
  return g
}
function animatePerson(parts, phase, speedAmt, punchT = 0, aimGun = false) {
  const s = Math.sin(phase) * 0.75 * speedAmt
  parts.legL.rotation.x = s; parts.legR.rotation.x = -s
  parts.armL.rotation.x = -s * 0.85
  parts.armR.rotation.x = punchT > 0 ? -1.5 * Math.sin((1 - punchT) * Math.PI) : (aimGun ? -1.35 : s * 0.85)
  if (aimGun) parts.armR.rotation.x = -1.4
}

// ---------- player ----------
const player = {
  mesh: makePerson({ shirt: 0x5a1fa8, pants: 0x1c1e28, skin: 0xd99e70, hair: 0x14100c, cap: 0xf5c542 }),
  pos: SPECIALS.start.clone(),
  heading: Math.PI,
  velY: 0, grounded: true,
  speedNow: 0, phase: 0,
  vehicle: null,
  punchCd: 0, punchT: 0, shootCd: 0, walkBob: 0,
}
player.mesh.position.copy(player.pos)
scene.add(player.mesh)
// little crown on the player's cap (Crime & Crown!)
{
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.14, 6),
    new THREE.MeshStandardMaterial({ color: 0xf5c542, metalness: 0.9, roughness: 0.25, emissive: 0x553a00, emissiveIntensity: 0.5 }))
  crown.position.set(0, 2.36, 0); player.mesh.add(crown)
}

// ---------- vehicles (VehicleSystem port) ----------
const VEHICLE_TYPES = {
  sedan: { topSpeed: 38, accel: 11, label: 'Sedan' },
  sport: { topSpeed: 56, accel: 17, label: 'Sport' },
  rally: { topSpeed: 50, accel: 15, label: 'Rally' },
  taxi: { topSpeed: 36, accel: 10, label: 'Crown Cab' },
  truck: { topSpeed: 27, accel: 7, label: 'Cargo Truck' },
  bike: { topSpeed: 52, accel: 19, label: 'Motorcycle' },
  police: { topSpeed: 47, accel: 14, label: 'Police Cruiser' },
}
function makeVehicleMesh(kind, color) {
  const g = new THREE.Group()
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.55 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.7 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x8fd4ff, roughness: 0.15, metalness: 0.4, emissive: 0x1a3a4d, emissiveIntensity: 0.5 })
  const wheels = [], steerPivots = []
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12); wheelGeo.rotateZ(Math.PI / 2)
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.9 })
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.3, metalness: 0.8 })
  function addWheel(x, y, z, r = 0.34, steerable = false) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z)
    const w = new THREE.Mesh(wheelGeo, wheelMat)
    w.scale.setScalar(r / 0.34); w.castShadow = true
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 8), hubMat); hub.rotation.z = Math.PI / 2
    pivot.add(w, hub); g.add(pivot)
    wheels.push(w)
    if (steerable) steerPivots.push(pivot)
    return pivot
  }
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6cc, emissive: 0xffedb0, emissiveIntensity: 1.6 })
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xaa1122, emissive: 0xff2233, emissiveIntensity: 0.7 })
  let brakeMat = tailMat
  let lightBar = null
  if (kind === 'bike') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 2.1), paint); body.position.y = 0.55; body.castShadow = true; g.add(body)
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.8), paint); tank.position.set(0, 0.82, 0.25); tank.castShadow = true; g.add(tank)
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.9), dark); seat.position.set(0, 0.82, -0.45); g.add(seat)
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.08), glass); shield.position.set(0, 1.05, 0.78); shield.rotation.x = -0.35; g.add(shield)
    addWheel(0, 0.34, 0.92, 0.34, true); addWheel(0, 0.34, -0.92)
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.08), headMat); hl.position.set(0, 0.78, 1.06); g.add(hl)
  } else {
    const big = kind === 'truck'
    const L = big ? 6.4 : 4.5, W = big ? 2.2 : 1.9
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, big ? 1.15 : 0.62, L), paint)
    body.position.y = big ? 1.0 : 0.58; body.castShadow = true; g.add(body)
    if (big) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(W, 0.85, 1.5), paint); cab.position.set(0, 0.95, L / 2 - 0.72); cab.castShadow = true; g.add(cab)
      const box = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 2.0, L - 1.9), new THREE.MeshStandardMaterial({ color: 0xd8dbe0, roughness: 0.6 }))
      box.position.set(0, 1.65, -0.75); box.castShadow = true; g.add(box)
    } else {
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.55, L * 0.46), glass)
      cabin.position.set(0, 1.12, kind === 'sport' ? -0.15 : -0.1); cabin.castShadow = true; g.add(cabin)
      const roof = new THREE.Mesh(new THREE.BoxGeometry(W - 0.42, 0.1, L * 0.4), paint)
      roof.position.set(0, 1.43, kind === 'sport' ? -0.15 : -0.1); g.add(roof)
      if (kind === 'sport' || kind === 'rally') {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.08, 0.42), dark)
        wing.position.set(0, 1.05, -L / 2 + 0.25); g.add(wing)
      }
    }
    const wr = big ? 0.46 : 0.34
    addWheel(-W / 2 + 0.05, wr, L / 2 - (big ? 1.05 : 1.05), wr, true)
    addWheel(W / 2 - 0.05, wr, L / 2 - (big ? 1.05 : 1.05), wr, true)
    addWheel(-W / 2 + 0.05, wr, -L / 2 + (big ? 1.3 : 1.05), wr)
    addWheel(W / 2 - 0.05, wr, -L / 2 + (big ? 1.3 : 1.05), wr)
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.08), headMat); hl.position.set(sx * (W / 2 - 0.35), big ? 0.95 : 0.62, L / 2 + 0.03); g.add(hl)
    }
    brakeMat = new THREE.MeshStandardMaterial({ color: 0xaa1122, emissive: 0xff2233, emissiveIntensity: 0.7 })
    for (const sx of [-1, 1]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.08), brakeMat); tl.position.set(sx * (W / 2 - 0.35), big ? 0.95 : 0.62, -L / 2 - 0.03); g.add(tl)
    }
    if (kind === 'police') {
      const red = new THREE.MeshStandardMaterial({ color: 0xff2233, emissive: 0xff2233, emissiveIntensity: 2 })
      const blue = new THREE.MeshStandardMaterial({ color: 0x2266ff, emissive: 0x2266ff, emissiveIntensity: 2 })
      const lbL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.3), red); lbL.position.set(-0.28, 1.56, -0.1)
      const lbR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.3), blue); lbR.position.set(0.28, 1.56, -0.1)
      g.add(lbL, lbR); lightBar = { red: lbL.material, blue: lbR.material }
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.22, L * 0.98), new THREE.MeshStandardMaterial({ color: 0x14306e, roughness: 0.5 }))
      stripe.position.y = 0.52; g.add(stripe)
    }
    if (kind === 'taxi') {
      const signMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffedb0, emissiveIntensity: 0.9 })
      const ts = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.3), signMat); ts.position.set(0, 1.6, -0.1); g.add(ts)
    }
  }
  g.userData = { wheels, steerPivots, brakeMat, lightBar, paint }
  return g
}
function makeVehicle(kind, name, color, pos, heading = 0) {
  const mesh = makeVehicleMesh(kind, color)
  mesh.position.copy(pos); mesh.rotation.y = heading
  scene.add(mesh)
  const v = {
    kind, name, color, mesh, heading, speed: 0, steered: 0,
    hp: 100, stolen: false, ai: null, smokeT: 0, sirenPhase: Math.random() * 10,
  }
  return v
}
const vehicles = []
const parkedSpots = [
  ['rally', 'Timberline Rally Car', 0xd0342c], ['sedan', 'Dawn Sedan', 0x8a93a5],
  ['sport', 'Crotch Rocket 1000', 0x2266ff], ['taxi', 'Crown Cab', 0xf2c318],
  ['bike', 'Street Bike', 0x22c55e], ['truck', 'Redrock Cargo Truck', 0x3b6ea5],
  ['sedan', 'Unmarked Detective Car', 0x15161c], ['sport', 'Midnight Comet', 0x7b2ff7],
  ['rally', 'Timberline Rally Car', 0x2a9d8f], ['bike', 'Redrock Cruiser', 0xb03024],
  ['sedan', 'Family Estate', 0xd8cfc0], ['taxi', 'Crown Cab', 0xf2c318],
]
function roadSidePoint() {
  const rc = pick(ROAD_COORDS)
  const along = rand(-190, 190)
  const side = pick([-1, 1]) * 4.6
  return Math.random() < 0.5
    ? new THREE.Vector3(rc + side, 0, along)
    : new THREE.Vector3(along, 0, rc + side)
}
function headingOnRoad(pos, horiz) {
  // parked parallel to traffic direction
  return horiz ? (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2) : (Math.random() < 0.5 ? 0 : Math.PI)
}
let rallyCar = null
function spawnParkedCars() {
  for (const [kind, name, color] of parkedSpots) {
    let p = roadSidePoint()
    // keep the rally car findable near spawn for Mission 1
    if (!rallyCar && name === 'Timberline Rally Car') p = new THREE.Vector3(10, 0, -34)
    const horiz = Math.abs(p.x) > 90 && ROAD_COORDS.includes(Math.round(p.z / 10) * 10) ? false : ROAD_COORDS.some(r => Math.abs(p.z - r) < 8)
    const v = makeVehicle(kind, name, color, p, rallyCar ? rand(0, TAU) : headingOnRoad(p, horiz))
    v.parkedHeading = v.heading
    vehicles.push(v)
    if (!rallyCar && name === 'Timberline Rally Car') { rallyCar = v; v.missionCar = true }
  }
}
// traffic AI: loop around a random city block
function trafficLoop() {
  const x1 = pick(ROAD_COORDS), x2 = pick(ROAD_COORDS.filter(c => c !== x1))
  const z1 = pick(ROAD_COORDS), z2 = pick(ROAD_COORDS.filter(c => c !== z1))
  const lane = 3.2
  return [
    new THREE.Vector3(Math.min(x1, x2) + lane, 0, Math.min(z1, z2) + lane),
    new THREE.Vector3(Math.max(x1, x2) - lane, 0, Math.min(z1, z2) + lane),
    new THREE.Vector3(Math.max(x1, x2) - lane, 0, Math.max(z1, z2) - lane),
    new THREE.Vector3(Math.min(x1, x2) + lane, 0, Math.max(z1, z2) - lane),
  ]
}
function spawnTraffic() {
  const kinds = ['sedan', 'sedan', 'taxi', 'truck', 'sport']
  for (let i = 0; i < 9; i++) {
    const kind = pick(kinds)
    const color = pick([0xc0c4cc, 0x8a2f2f, 0x2f4a8a, 0x3f7d4a, 0xd8d8d8, 0x222831, 0xe8b13c])
    const loop = trafficLoop()
    const start = loop[randi(0, 3)]
    const v = makeVehicle(kind, VEHICLE_TYPES[kind].label, color, start.clone(), 0)
    v.ai = { mode: 'traffic', loop, wp: 0, cruise: rand(8, 13) }
    v.heading = Math.atan2(loop[(v.ai.wp + 1) % 4].x - start.x, loop[(v.ai.wp + 1) % 4].z - start.z)
    v.mesh.rotation.y = v.heading
    vehicles.push(v)
  }
}
function steerToward(v, target, dt, cruiseSpeed, arriveDist = 3) {
  const p = v.mesh.position
  const dx = target.x - p.x, dz = target.z - p.z
  const dist = Math.hypot(dx, dz)
  const desired = Math.atan2(dx, dz)
  v.heading = angleLerp(v.heading, desired, clamp(dt * 3.2, 0, 1))
  let diff = Math.abs(((desired - v.heading) % TAU + TAU * 1.5) % TAU - Math.PI)
  const targetSpeed = diff > 1.2 ? cruiseSpeed * 0.25 : cruiseSpeed * clamp(dist / 18 + 0.35, 0.35, 1)
  v.speed = lerp(v.speed, targetSpeed, clamp(dt * (targetSpeed > v.speed ? 0.7 : 2.2), 0, 1))
  return dist
}
function moveVehicle(v, dt) {
  const p = v.mesh.position
  p.x += Math.sin(v.heading) * v.speed * dt
  p.z += Math.cos(v.heading) * v.speed * dt
  p.x = clamp(p.x, -240, 240); p.z = clamp(p.z, -240, 240)
  v.mesh.rotation.y = v.heading
  const spin = (v.speed * dt) / 0.34
  for (const w of v.mesh.userData.wheels) w.rotation.x += spin
  for (const piv of v.mesh.userData.steerPivots) piv.rotation.y = v.steered * 0.45
  v.mesh.userData.brakeMat.emissiveIntensity = v.braking ? 2.6 : 0.7
  if (v.kind === 'bike') v.mesh.rotation.z = -v.steered * clamp(Math.abs(v.speed) / 30, 0, 1) * 0.4
  // police light bar strobe
  const lb = v.mesh.userData.lightBar
  if (lb) {
    const ph = Math.sin(G.elapsed * 10 + v.sirenPhase) > 0
    lb.red.emissiveIntensity = ph ? 3 : 0.25
    lb.blue.emissiveIntensity = ph ? 0.25 : 3
  }
  // damage smoke
  if (v.hp < 45 && v.hp > 0) {
    v.smokeT -= dt
    if (v.smokeT <= 0) {
      v.smokeT = 0.12
      spawnPuff(p.x + Math.sin(v.heading) * 1.6, 1.4, p.z + Math.cos(v.heading) * 1.6, 0x555555, 0.55)
    }
  }
}
function damageVehicle(v, dmg, atPos) {
  if (v.hp <= 0) return
  v.hp -= dmg
  if (v.hp <= 0) {
    v.hp = 0
    explodeAt(v.mesh.position.x, 1, v.mesh.position.z, 7)
    v.speed = 0
    v.ai = null
    v.mesh.rotation.z = rand(-0.12, 0.12)
    v.mesh.userData.paint.color.setHex(0x181818)
    if (player.vehicle === v) { exitVehicle(true); hurtPlayer(25) }
    addHeat(8, 'Vehicle destroyed!')
  }
}

// ---------- NPCs (NPCSystem port) ----------
const npcs = []
const pedStyles = [
  { shirt: 0xd94f30, pants: 0x2b3a55 }, { shirt: 0x3f7d4a, pants: 0x333333 },
  { shirt: 0xe8e0cc, pants: 0x7a4a2b }, { shirt: 0x2f6fb8, pants: 0x222831 },
  { shirt: 0xc9a227, pants: 0x4a2b4a }, { shirt: 0x8a8f98, pants: 0x1c1e28 },
  { shirt: 0xd160a0, pants: 0x2b2b3d }, { shirt: 0x4a3b2a, pants: 0x5d6b7a },
]
function makeNPC(pos) {
  const style = pick(pedStyles)
  const mesh = makePerson({ ...style, skin: pick([0xf0c8a0, 0xd99e70, 0x8a5a38, 0xe8b48c, 0x6b4423]), hair: pick([0x14100c, 0x3a2412, 0x777777, 0xc9a227, 0x1c1c1c]) })
  mesh.position.copy(pos); mesh.rotation.y = rand(0, TAU)
  scene.add(mesh)
  const npc = { mesh, parts: mesh.userData.parts, target: sidewalkPoint(pos), speed: rand(1.5, 2.4), phase: rand(0, 9), state: 'walk', timer: 0, hp: 60, fleeFrom: null }
  npcs.push(npc)
  return npc
}
function sidewalkPoint(from = null) {
  const rc = pick(ROAD_COORDS)
  const along = rand(-195, 195)
  const off = pick([-1, 1]) * rand(8.5, 10.5)
  const p = Math.random() < 0.5 ? new THREE.Vector3(rc + off, 0, along) : new THREE.Vector3(along, 0, rc + off)
  if (from && dist2D(p, from) < 25) p.x *= -1
  return p
}
function spawnNPCs() {
  for (let i = 0; i < 26; i++) makeNPC(sidewalkPoint())
}
function knockDownNPC(npc, byPlayer = true) {
  if (npc.state === 'down') return
  npc.state = 'down'; npc.timer = rand(14, 22); npc.hp = 0
  npc.mesh.rotation.x = -Math.PI / 2; npc.mesh.position.y = 0.25
  if (Math.random() < 0.75) spawnPickup(npc.mesh.position.x + rand(-1, 1), npc.mesh.position.z + rand(-1, 1), 'cash', randi(15, 60))
  if (byPlayer) { SFX.hit(); addHeat(9, 'Assault reported!') }
}
function reviveNPC(npc) {
  npc.state = 'walk'; npc.hp = 60
  npc.mesh.rotation.x = 0; npc.mesh.position.y = 0
  const p = sidewalkPoint(npc.mesh.position)
  npc.mesh.position.set(p.x, 0, p.z); npc.target = sidewalkPoint(p)
}

// ---------- police (WantedSystem port) ----------
const police = [] // {mesh, parts, vehicle|null, kind:'foot'|'car', shootCd, phase,...}
function spawnPoliceFoot() {
  const a = rand(0, TAU), d = rand(38, 55)
  const p = new THREE.Vector3(clamp(player.pos.x + Math.sin(a) * d, -200, 200), 0, clamp(player.pos.z + Math.cos(a) * d, -200, 200))
  const mesh = makePerson({ shirt: 0x1d2c52, pants: 0x141824, skin: pick([0xf0c8a0, 0xd99e70, 0x8a5a38]), cap: 0x1d2c52, badge: true })
  mesh.position.copy(p); mesh.rotation.y = Math.atan2(player.pos.x - p.x, player.pos.z - p.z)
  scene.add(mesh)
  police.push({ mesh, parts: mesh.userData.parts, vehicle: null, kind: 'foot', phase: rand(0, 9), shootCd: rand(1, 3), downT: 0, stuckT: 0, lastPos: p.clone() })
}
function spawnPoliceCar() {
  const a = rand(0, TAU), d = rand(55, 80)
  let x = clamp(player.pos.x + Math.sin(a) * d, -200, 200)
  let z = clamp(player.pos.z + Math.cos(a) * d, -200, 200)
  // snap to nearest road
  const snap = (v) => ROAD_COORDS.reduce((best, r) => Math.abs(r - v) < Math.abs(best - v) ? r : best, v)
  if (Math.random() < 0.5) x = snap(x) + pick([-1, 1]) * 3.5; else z = snap(z) + pick([-1, 1]) * 3.5
  const v = makeVehicle('police', 'Police Cruiser', 0xe8eaf0, new THREE.Vector3(x, 0, z), rand(0, TAU))
  v.ai = { mode: 'police', cruise: 30 }
  v.hp = 160
  vehicles.push(v)
  police.push({ mesh: v.mesh, parts: null, vehicle: v, kind: 'car', phase: 0, shootCd: rand(2, 4), downT: 0, stuckT: 0, lastPos: new THREE.Vector3(x, 0, z) })
}
// helicopter (4+ stars)
const heli = { mesh: null, rotor: null, active: false }
function buildHeli() {
  const g = new THREE.Group()
  const black = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.5, metalness: 0.4 })
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.0, 5.2), black); body.castShadow = true; g.add(body)
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.2, 1.6), new THREE.MeshStandardMaterial({ color: 0x8fd4ff, roughness: 0.15, emissive: 0x24455c, emissiveIntensity: 0.7 }))
  cockpit.position.set(0, 0.25, 2.2); g.add(cockpit)
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 3.4), black); tail.position.set(0, 0.35, -4.0); g.add(tail)
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 0.8), black); fin.position.set(0, 0.9, -5.4); g.add(fin)
  const rotor = new THREE.Group()
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(11, 0.08, 0.42), black); rotor.add(b1)
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 11), black); rotor.add(b2)
  rotor.position.y = 1.35; g.add(rotor)
  const skidMat = new THREE.MeshStandardMaterial({ color: 0x777d88, metalness: 0.7, roughness: 0.35 })
  for (const sx of [-1, 1]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 4.4), skidMat); skid.position.set(sx * 1.15, -1.55, 0); g.add(skid)
  }
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.5, 5.26), new THREE.MeshStandardMaterial({ color: 0x2450b8, roughness: 0.5 }))
  stripe.position.y = -0.4; g.add(stripe)
  const spot = new THREE.Mesh(new THREE.ConeGeometry(4.5, 26, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }))
  spot.position.y = -13; g.add(spot)
  g.visible = false
  scene.add(g)
  heli.mesh = g; heli.rotor = rotor
}
let bustMeter = 0

// ---------- pickups & effects ----------
const pickups = []
function spawnPickup(x, z, type, value) {
  let mesh
  if (type === 'cash') {
    mesh = new THREE.Group()
    const bundle = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.4), new THREE.MeshStandardMaterial({ color: 0x2fae4e, emissive: 0x0d5c24, emissiveIntensity: 0.7 }))
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.24, 0.14), new THREE.MeshStandardMaterial({ color: 0xf5e6a8 }))
    mesh.add(bundle, band)
  } else if (type === 'health') {
    mesh = new THREE.Group()
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, emissive: 0x662222, emissiveIntensity: 0.5 }))
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.58), new THREE.MeshStandardMaterial({ color: 0xe01e37, emissive: 0x7a0a18, emissiveIntensity: 0.8 }))
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.58), c1.material)
    mesh.add(box, c1, c2)
  } else { // armor
    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.65, 0.3), new THREE.MeshStandardMaterial({ color: 0x2e7bff, emissive: 0x12448a, emissiveIntensity: 0.9, metalness: 0.5, roughness: 0.35 }))
  }
  mesh.position.set(x, 0.9, z)
  scene.add(mesh)
  pickups.push({ mesh, type, value, t: rand(0, 9), x, z })
}
const effects = []
function spawnPuff(x, y, z, color, size = 0.7) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(size, 7, 6),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }))
  m.position.set(x, y, z); scene.add(m)
  effects.push({ mesh: m, life: 0, maxLife: rand(0.7, 1.3), grow: 1.6, vy: 1.4 })
}
function explodeAt(x, y, z, radius) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xff8a33, transparent: true, opacity: 0.85, depthWrite: false }))
  m.position.set(x, y, z); scene.add(m)
  effects.push({ mesh: m, life: 0, maxLife: 0.55, grow: radius * 2.4, vy: 0 })
  const m2 = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9),
    new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false }))
  m2.position.set(x, y, z); scene.add(m2)
  effects.push({ mesh: m2, life: 0, maxLife: 0.35, grow: radius * 1.4, vy: 0 })
  boomLight.position.set(x, y + 1.5, z); boomLight.intensity = 60
  SFX.explosion()
  for (let i = 0; i < 14; i++) spawnPuff(x + rand(-1.5, 1.5), y + rand(0, 2), z + rand(-1.5, 1.5), pick([0xff7a33, 0x444444, 0x222222]), rand(0.5, 1.1))
  // damage radius
  const c = new THREE.Vector3(x, 0, z)
  if (dist2D(player.pos, c) < radius) hurtPlayer(38)
  for (const n of npcs) if (n.state !== 'down' && dist2D(n.mesh.position, c) < radius) knockDownNPC(n, true)
  for (const v of vehicles) if (v.hp > 0 && dist2D(v.mesh.position, c) < radius + 1.5) damageVehicle(v, 55)
  for (const p of police) if (p.kind === 'foot' && p.downT <= 0 && dist2D(p.mesh.position, c) < radius) downPolice(p)
  shake(0.5)
}
// tracer line
const tracerGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
const tracer = new THREE.Line(tracerGeo, new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0 }))
scene.add(tracer)
let tracerT = 0
function fireTracer(from, to, color = 0xffd98a) {
  const posAttr = tracerGeo.attributes.position
  posAttr.setXYZ(0, from.x, from.y, from.z); posAttr.setXYZ(1, to.x, to.y, to.z)
  posAttr.needsUpdate = true
  tracer.material.color.setHex(color); tracer.material.opacity = 0.95; tracerT = 0.09
}

// ---------- wanted / crime (WantedSystem port) ----------
function addHeat(amount, reason) {
  if (G.mode !== 'playing') return
  const prev = G.stars
  G.heat = clamp(G.heat + amount, 0, 100)
  G.stars = starsFromHeat(G.heat)
  G.lastCrimeAt = G.elapsed
  if (G.stars > prev) {
    toast(`★ ${G.stars} WANTED — ${reason || 'Police are after you!'}`, 'red')
    SFX.alarm()
    if (G.stars >= 3) G.reached3Stars = true
    onStarsChanged()
  } else if (reason && amount >= 14) toast(reason, '')
}
function setHeat(h) {
  G.heat = clamp(h, 0, 100)
  const s = starsFromHeat(G.heat)
  if (s !== G.stars) { G.stars = s; onStarsChanged() }
}
function onStarsChanged() {
  if (G.stars === 0) { bustMeter = 0; G.reached3Stars = checkMissionFlag3Done() ? G.reached3Stars : G.reached3Stars }
}
function policeCanSeePlayer() {
  const pd = policeDistToPlayer()
  const range = player.vehicle ? 55 : 40
  return pd < range
}
function updateWanted(dt) {
  const seen = policeCanSeePlayer() || G.elapsed - G.lastCrimeAt < 3.5
  if (!seen && G.stars > 0) {
    let rate = 2.4
    if (playerInZone('safehouse', 7)) rate = 9
    if (player.vehicle && playerInZone('paynspray', 8)) rate = 6
    setHeat(G.heat - rate * dt * (1 + G.stars * 0.12))
    if (G.stars === 0) toast('You lost the cops. ⭐', 'green')
  }
  // maintain police presence by wanted level
  const foot = police.filter(p => p.kind === 'foot' && p.downT <= 0).length
  const cars = police.filter(p => p.kind === 'car').length
  const wantFoot = G.stars === 0 ? 0 : Math.min(1 + G.stars, 5)
  const wantCars = G.stars < 2 ? 0 : Math.min(G.stars - 1, 4)
  if (foot < wantFoot && Math.random() < dt * 0.5) spawnPoliceFoot()
  if (cars < wantCars && Math.random() < dt * 0.35) spawnPoliceCar()
  heli.active = G.stars >= 4
  if (heli.mesh) heli.mesh.visible = heli.active
}
function downPolice(p) {
  if (p.kind === 'foot') {
    if (p.downT > 0) return
    p.downT = 18
    p.mesh.rotation.x = -Math.PI / 2; p.mesh.position.y = 0.25
    spawnPickup(p.mesh.position.x, p.mesh.position.z, 'cash', randi(20, 70))
    addHeat(12, 'Officer down!')
  } else if (p.vehicle) {
    damageVehicle(p.vehicle, 70)
  }
}
function removePolice(p) {
  scene.remove(p.mesh)
  if (p.vehicle) {
    const i = vehicles.indexOf(p.vehicle); if (i >= 0) vehicles.splice(i, 1)
  }
  const i = police.indexOf(p); if (i >= 0) police.splice(i, 1)
}

// ---------- player damage / death ----------
function hurtPlayer(dmg) {
  if (G.mode !== 'playing' || dmg <= 0) return
  let left = dmg
  if (G.armor > 0) { const absorbed = Math.min(G.armor, left * 0.6); G.armor -= absorbed; left -= absorbed }
  G.health -= left
  G.lastDamageAt = G.elapsed
  const f = $('damage-flash'); f.style.opacity = '1'
  setTimeout(() => { f.style.opacity = '0' }, 140)
  SFX.hurt(); shake(0.18)
  if (G.health <= 0) { G.health = 0; endGame(false) }
}
function endGame(busted) {
  if (G.mode === 'ended') return
  G.mode = 'ended'
  if (player.vehicle) exitVehicle(true)
  const fine = busted ? Math.floor(G.cash * 0.2) : Math.min(500, Math.floor(G.cash * 0.1))
  G.cash = Math.max(0, G.cash - fine)
  bustMeter = 0
  const title = $('end-title'), text = $('end-text')
  if (busted) {
    title.textContent = 'BUSTED'; title.className = 'busted'
    text.textContent = `The Crown City Police caught you. You paid $${fine.toLocaleString()} in fines and were released.`
    $('busted-flash').style.opacity = '1'; setTimeout(() => $('busted-flash').style.opacity = '0', 600)
  } else {
    title.textContent = 'WASTED'; title.className = ''
    text.textContent = `You woke up at Crown Hospital. Medical bill: $${fine.toLocaleString()}. The streets won't forget.`
  }
  $('end-screen').classList.remove('hidden')
  setHeat(0)
  for (const p of [...police]) removePolice(p)
  saveGame()
}
function respawnAt(pos) {
  if (player.vehicle) exitVehicle(true)
  player.pos.set(pos.x, 0, pos.z)
  player.mesh.position.copy(player.pos)
  player.velY = 0
  G.health = 100; G.armor = Math.max(G.armor, 0)
  setHeat(0); bustMeter = 0; G.rob = null
  G.mode = 'playing'
  $('end-screen').classList.add('hidden')
  saveGame()
}

// ---------- camera shake ----------
let shakeAmp = 0
function shake(a) { shakeAmp = Math.max(shakeAmp, a) }

// ---------- input ----------
const keys = new Set()
const joy = { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0 }
const btn = { gas: false, brake: false, jump: false, sprint: false }
let sprintToggle = false
const isTouch = ('ontouchstart' in window) || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
if (isTouch) document.body.classList.add('touch')

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') e.preventDefault()
  keys.add(e.code)
  if (e.repeat) return
  if (G.mode === 'playing') {
    if (e.code === 'KeyE') doAction()
    if (e.code === 'KeyF') tryShoot()
    if (e.code === 'KeyQ') tryPunch()
    if (e.code === 'KeyP') togglePhone()
    if (e.code === 'KeyM') toggleMute()
    if (e.code === 'Escape') pauseGame()
  } else if (G.mode === 'paused' && e.code === 'Escape') resumeGame()
})
window.addEventListener('keyup', (e) => keys.delete(e.code))

// camera drag look
let camDrag = null
let camYaw = Math.PI, camPitch = 0.34, camDist = 7.5
let lastCamInteract = -99
renderer.domElement.addEventListener('pointerdown', (e) => {
  camDrag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  renderer.domElement.setPointerCapture(e.pointerId)
})
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!camDrag || e.pointerId !== camDrag.id) return
  const dx = e.clientX - camDrag.x, dy = e.clientY - camDrag.y
  camDrag.x = e.clientX; camDrag.y = e.clientY
  camYaw -= dx * 0.0052
  camPitch = clamp(camPitch + dy * 0.0035, 0.06, 1.15)
  lastCamInteract = G.elapsed
})
const endDrag = (e) => { if (camDrag && e.pointerId === camDrag.id) camDrag = null }
renderer.domElement.addEventListener('pointerup', endDrag)
renderer.domElement.addEventListener('pointercancel', endDrag)
renderer.domElement.addEventListener('wheel', (e) => {
  camDist = clamp(camDist + Math.sign(e.deltaY) * 0.9, 4, 15)
}, { passive: true })

// dynamic joystick (left half of screen, touch/pen/mouse)
const joyEl = $('joystick'), joyBase = $('joystick-base'), joyKnob = $('joystick-knob')
holder.addEventListener('pointerdown', (e) => {
  if (G.mode !== 'playing') return
  if (e.target.closest('button') || e.target.closest('.overlay')) return
  if (e.clientX > window.innerWidth * 0.45) return // right side = camera
  if (joy.active) return
  joy.active = true; joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = 0; joy.y = 0
  joyEl.classList.remove('hidden')
  joyBase.style.position = 'fixed'
  joyBase.style.left = (e.clientX - 59) + 'px'; joyBase.style.top = (e.clientY - 59) + 'px'
  try { holder.setPointerCapture(e.pointerId) } catch (_) {}
})
holder.addEventListener('pointermove', (e) => {
  if (!joy.active || e.pointerId !== joy.id) return
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy
  const len = Math.hypot(dx, dy), max = 52
  if (len > max) { dx = dx / len * max; dy = dy / len * max }
  joy.x = dx / max; joy.y = dy / max
  joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`
  lastCamInteract = G.elapsed
})
function joyEnd(e) {
  if (!joy.active || (e && e.pointerId !== joy.id)) return
  joy.active = false; joy.id = null; joy.x = 0; joy.y = 0
  joyKnob.style.transform = 'translate(-50%,-50%)'
  joyEl.classList.add('hidden')
}
holder.addEventListener('pointerup', joyEnd)
holder.addEventListener('pointercancel', joyEnd)

function bindHold(id, on, off) {
  const el = $(id); if (!el) return
  const start = (e) => { e.preventDefault(); el.classList.add('pressed'); on() }
  const end = (e) => { e.preventDefault(); el.classList.remove('pressed'); off && off() }
  el.addEventListener('pointerdown', start)
  el.addEventListener('pointerup', end)
  el.addEventListener('pointerleave', end)
  el.addEventListener('pointercancel', end)
  el.addEventListener('contextmenu', (e) => e.preventDefault())
}
bindHold('btn-gas', () => { btn.gas = true }, () => { btn.gas = false })
bindHold('btn-brake', () => { btn.brake = true }, () => { btn.brake = false })
bindHold('btn-jump', () => { btn.jump = true }, () => { btn.jump = false })
bindHold('btn-sprint', () => { sprintToggle = !sprintToggle; $('btn-sprint').classList.toggle('pressed', sprintToggle) }, null)
bindHold('btn-attack', () => doAttackButton(), null)
bindHold('btn-action', () => doAction(), null)

// ---------- ui helpers ----------
function toast(msg, cls = '', dur = 3200) {
  const wrap = $('toasts')
  const el = document.createElement('div')
  el.className = 'toast ' + cls; el.textContent = msg
  wrap.appendChild(el)
  while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild)
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450) }, dur)
}
function togglePhone(force) {
  const p = $('phone')
  const show = force !== undefined ? force : p.classList.contains('hidden')
  if (show) { updatePhonePanel(); p.classList.remove('hidden') } else p.classList.add('hidden')
}
function toggleMute() {
  G.muted = !G.muted
  SFX.setMuted(G.muted)
  $('btn-mute').textContent = G.muted ? '🔇' : '🔊'
  toast(G.muted ? 'Sound off' : 'Sound on')
}
function updatePhonePanel() {
  $('phone-cash').textContent = fmtMoney(G.cash)
  $('phone-clock').textContent = clockString()
  $('phone-wanted').textContent = '★'.repeat(G.stars) + '☆'.repeat(5 - G.stars)
  $('phone-weather').textContent = G.weather[0].toUpperCase() + G.weather.slice(1)
  $('phone-mission').textContent = currentMission().title
}
function clockString() {
  const h = Math.floor(G.timeHours) % 24, m = Math.floor((G.timeHours % 1) * 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}
function pauseGame() {
  if (G.mode !== 'playing') return
  G.mode = 'paused'; $('pause').classList.remove('hidden')
}
function resumeGame() {
  if (G.mode !== 'paused') return
  G.mode = 'playing'; $('pause').classList.add('hidden')
}
document.querySelectorAll('[data-close]').forEach(b => {
  b.addEventListener('click', () => $(b.dataset.close).classList.add('hidden'))
})
$('btn-phone').addEventListener('click', () => togglePhone())
$('btn-mute').addEventListener('click', () => toggleMute())
$('btn-help').addEventListener('click', () => $('help').classList.remove('hidden'))
$('btn-resume').addEventListener('click', resumeGame)
$('btn-quit').addEventListener('click', () => {
  saveGame(); resumeGame(); G.mode = 'menu'
  $('start-menu').classList.remove('hidden')
  $('touch-controls').classList.add('hidden'); joyEnd()
  if (isTouch) $('joystick').classList.add('hidden')
})
$('btn-respawn').addEventListener('click', () => {
  const busted = $('end-title').textContent === 'BUSTED'
  respawnAt(busted ? offsetFrom(SPECIALS.policeStation, 0, 13) : offsetFrom(SPECIALS.hospital, 0, 13))
})
$('phone-weather-btn').addEventListener('click', () => {
  G.weather = G.weather === 'clear' ? 'fog' : G.weather === 'fog' ? 'rain' : 'clear'
  toast('Weather: ' + G.weather); updatePhonePanel(); saveGame()
})
$('phone-outfit-btn').addEventListener('click', () => {
  if (G.stars > 0) { setHeat(Math.max(0, G.heat - 34)); toast('👕 New outfit — heat reduced!', 'green') }
  else toast('Nobody is looking for you right now.')
  updatePhonePanel()
})
$('phone-reset-btn').addEventListener('click', () => { clearSave(); location.reload() })

function offsetFrom(pos, dx, dz) { return new THREE.Vector3(pos.x + dx, 0, pos.z + dz) }

// ---------- zones (robberies / Pay'n Spray / safehouse) ----------
const robZones = [
  { key: 'mart', name: '24H MART', pos: FRONT.mart, radius: 5.5, reward: 800, cooldownUntil: 0, label: 'ROB MART' },
  { key: 'gunstore', name: 'GUN STORE', pos: FRONT.gunstore, radius: 5.5, reward: 0, cooldownUntil: 0, label: 'ROB GUN STORE' },
]
function playerInZone(key, extra = 0) {
  const p = FRONT[key] || SPECIALS[key]
  const base = key === 'paynspray' ? 6.5 : key === 'safehouse' ? 6 : 5
  return dist2D(player.pos, p) < base + extra
}
function nearestVehicle(maxDist = 3.4) {
  let best = null, bd = maxDist
  for (const v of vehicles) {
    if (v.hp <= 0) continue
    const d = dist2D(v.mesh.position, player.pos)
    if (d < bd) { bd = d; best = v }
  }
  return best
}

// ---------- actions ----------
function enterVehicle(v) {
  player.vehicle = v
  player.mesh.visible = false
  camDist = v.kind === 'bike' ? 8 : 10.5
  if (!v.stolen && v.ai?.mode !== 'police') {
    v.stolen = true
    if (v.ai?.mode === 'traffic') { v.ai = null }
    SFX.honk()
    addHeat(16, `You stole a ${v.name}!`)
  }
  if (v.missionCar) onMissionEvent('enterRallyCar', v)
  $('pedals').classList.toggle('hidden', false)
  $('btn-action').textContent = 'EXIT'
  updateAttackButton()
  saveGame()
}
function exitVehicle(forced = false) {
  const v = player.vehicle
  if (!v) return
  player.vehicle = null
  player.mesh.visible = true
  if (!forced) {
    const side = new THREE.Vector3(Math.cos(v.heading), 0, -Math.sin(v.heading))
    player.pos.copy(v.mesh.position).addScaledVector(side, v.kind === 'bike' ? 1.2 : 2.0)
    player.heading = v.heading
  }
  v.speed = 0; v.braking = false
  $('pedals').classList.add('hidden')
  $('btn-action').textContent = 'USE'
  updateAttackButton()
  saveGame()
}
function doAction() {
  if (G.mode !== 'playing') return
  if (player.vehicle) { exitVehicle(); return }
  // robbery in progress handled by standing still; pressing again does nothing
  // pay'n spray needs vehicle, handled below contextually
  const zone = robZones.find(z => dist2D(player.pos, z.pos) < z.radius && G.elapsed >= z.cooldownUntil)
  if (zone && !G.rob) {
    G.rob = { zone, t: 3.0 }
    toast(`Robbing ${zone.name}… stay here!`, 'gold')
    SFX.alarm()
    return
  }
  const v = nearestVehicle()
  if (v) { enterVehicle(v); return }
}
function tryPayNSpray() {
  if (!player.vehicle) return
  if (dist2D(player.pos, FRONT.paynspray) > 7.5) return
  if (G.cash < 250) { toast('Pay ’n Spray costs $250!', 'red'); return }
  G.cash -= 250
  const colors = [0xff2ea6, 0x2266ff, 0x22c55e, 0xf5c542, 0x7b2ff7, 0xff6b1a, 0x12141c]
  player.vehicle.mesh.userData.paint.color.setHex(pick(colors))
  setHeat(G.heat - 38)
  toast("🎨 Pay ’n Spray — fresh paint, heat down!", 'green')
  SFX.cash()
}
function doAttackButton() {
  if (G.mode !== 'playing' || player.vehicle) return
  if (G.hasCarbine) tryShoot(); else tryPunch()
}
function updateAttackButton() {
  const b = $('btn-attack')
  if (G.hasCarbine && !player.vehicle) { b.textContent = '🔫'; b.classList.add('shoot') }
  else { b.textContent = '👊'; b.classList.remove('shoot') }
}
function tryPunch() {
  if (player.vehicle || player.punchCd > 0) return
  player.punchCd = 0.38; player.punchT = 1
  SFX.noise(0.06, 0.15, 700)
  const f = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading))
  let hitSomething = false
  for (const n of npcs) {
    if (n.state === 'down') continue
    const tp = n.mesh.position
    const to = new THREE.Vector3(tp.x - player.pos.x, 0, tp.z - player.pos.z)
    if (to.length() < 2.3 && to.normalize().dot(f) > 0.25) { knockDownNPC(n); hitSomething = true; break }
  }
  if (!hitSomething) {
    for (const p of police) {
      if (p.kind !== 'foot' || p.downT > 0) continue
      const tp = p.mesh.position
      const to = new THREE.Vector3(tp.x - player.pos.x, 0, tp.z - player.pos.z)
      if (to.length() < 2.4 && to.normalize().dot(f) > 0.2) {
        downPolice(p); toast('You shoved the officer off!', 'gold'); hitSomething = true; break
      }
    }
  }
  if (!hitSomething) {
    for (const s of solidProps) {
      if (!s.alive) continue
      if (dist2D(s.mesh.position, player.pos) < 2.1) { damageProp(s, 34); hitSomething = true; break }
    }
  }
  if (!hitSomething) {
    for (const v of vehicles) {
      if (v.hp > 0 && dist2D(v.mesh.position, player.pos) < 3) { damageVehicle(v, 6); SFX.thud(); break }
    }
  }
}
function tryShoot() {
  if (player.vehicle || !G.hasCarbine || G.ammo <= 0 || player.shootCd > 0) {
    if (G.hasCarbine && G.ammo <= 0 && player.shootCd <= 0) toast('Out of ammo! Rob the Gun Store for more.', 'red')
    return
  }
  player.shootCd = 0.19; G.ammo--
  SFX.gun(); shake(0.06)
  player.heading = camYaw
  const from = new THREE.Vector3(player.pos.x, 1.45, player.pos.z)
  const dir = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw))
  const to = from.clone().addScaledVector(dir, 70); to.y = 1.35
  muzzleLight.position.copy(from); muzzleLight.intensity = 26
  let bestT = 70, hitPoint = to.clone()
  const consider = (center, radius, onHit) => {
    const rel = new THREE.Vector3(center.x - from.x, 0, center.z - from.z)
    const t = rel.dot(dir)
    if (t < 0.5 || t > bestT) return
    const perp = rel.addScaledVector(dir, -t)
    if (perp.length() < radius + 0.4) { bestT = t; hitPoint = from.clone().addScaledVector(dir, t); hitPoint.y = center.y ?? 1.2; onHit(t) }
  }
  let hitAction = null
  for (const n of npcs) if (n.state !== 'down') consider(n.mesh.position, 0.75, () => { hitAction = () => { n.hp -= 60; knockDownNPC(n) } })
  for (const p of police) if (p.kind === 'foot' && p.downT <= 0) consider(p.mesh.position, 0.75, () => { hitAction = () => downPolice(p) })
  for (const v of vehicles) if (v.hp > 0) consider(v.mesh.position, v.kind === 'bike' ? 0.9 : 1.9, () => { hitAction = () => damageVehicle(v, 22) })
  for (const s of solidProps) if (s.alive) consider(s.mesh.position, 0.8, () => { hitAction = () => damageProp(s, 30) })
  fireTracer(from, hitPoint)
  if (hitAction) {
    hitAction()
    addHeat(10, 'Shots fired!')
  } else {
    addHeat(3, '')
  }
  if (G.ammo === 0) toast('🔫 Out of ammo!', 'red')
  updateAttackButton()
}
function damageProp(s, dmg) {
  if (!s.alive) return
  s.hp -= dmg
  SFX.thud()
  if (s.hp <= 0) {
    s.alive = false
    scene.remove(s.mesh)
    const idx = colliders.findIndex(c => Math.abs((c.minX + c.maxX) / 2 - s.mesh.position.x) < 0.1 && Math.abs((c.minZ + c.maxZ) / 2 - s.mesh.position.z) < 0.1)
    if (idx >= 0) colliders.splice(idx, 1)
    if (s.kind === 'barrel') explodeAt(s.mesh.position.x, 0.8, s.mesh.position.z, 7)
    else {
      for (let i = 0; i < 6; i++) spawnPuff(s.mesh.position.x + rand(-.5, .5), 1, s.mesh.position.z + rand(-.5, .5), 0x9a6b3a, 0.5)
      const r = Math.random()
      if (r < 0.45) spawnPickup(s.mesh.position.x, s.mesh.position.z, 'cash', randi(20, 90))
      else if (r < 0.62) spawnPickup(s.mesh.position.x, s.mesh.position.z, 'health', 35)
      else if (r < 0.72) spawnPickup(s.mesh.position.x, s.mesh.position.z, 'armor', 50)
      toast('💰 Smashed open!', 'green')
    }
  }
}

// ---------- missions (StorySystem port) ----------
const raceCheckpoints = [
  new THREE.Vector3(84, 0, -152), new THREE.Vector3(152, 0, -84), new THREE.Vector3(84, 0, 84),
  new THREE.Vector3(-84, 0, 152), new THREE.Vector3(-152, 0, 16),
]
const MISSIONS = [
  {
    title: 'First Wheels', text: 'Get in the red Timberline Rally Car at the gold marker.',
    target: () => rallyCar ? rallyCar.mesh.position : new THREE.Vector3(10, 0, -34),
    done: (ev) => ev === 'enterRallyCar', reward: 200,
  },
  {
    title: 'Hot Delivery', text: 'Drive the car to the 24H MART drop-off (green ring, south-east).',
    target: () => FRONT.mart, vehicle: true,
    done: (ev, ctx) => ctx.inZone(FRONT.mart, 6) && !!ctx.vehicle, reward: 650,
  },
  {
    title: 'Robbery Run', text: 'On foot, rob the 24H MART — stand in the green ring and tap USE.',
    target: () => FRONT.mart,
    done: (ev) => ev === 'robMart', reward: 900,
  },
  {
    title: 'Five-Star Run', text: 'Get caught committing crimes until you hit ★★★, then lose every star.',
    target: () => null,
    done: (ev) => ev === 'lostAllStarsAfter3',
    reward: 2500,
  },
  {
    title: 'Crown Street Race', text: 'Reach the race start (gold marker) in a vehicle, then hit every checkpoint against the clock!',
    target: () => (G.race ? raceCheckpoints[G.race.stage] : new THREE.Vector3(-84, 0, -84)),
    vehicle: true,
    done: (ev, ctx) => ctx.raceFinished === true, reward: 3000,
  },
  {
    title: 'Home Sweet Safehouse', text: 'Go to the purple SAFEHOUSE in the south-west and step inside the ring.',
    target: () => FRONT.safehouse, vehicle: false,
    done: (ev, ctx) => ctx.inZone(FRONT.safehouse, 5.5), reward: 500,
  },
]
const freeRoamPoints = [
  new THREE.Vector3(84, 0, 84), new THREE.Vector3(-84, 0, -84), new THREE.Vector3(152, 0, 16),
  new THREE.Vector3(-152, 0, -16), new THREE.Vector3(16, 0, -152), new THREE.Vector3(-16, 0, 152),
]
function currentMission() {
  if (G.missionIndex < MISSIONS.length) return MISSIONS[G.missionIndex]
  return {
    title: 'Free Roam — Crown Hustle',
    text: 'Reach the gold marker anywhere in Crown Metropolis to earn cash. The city is yours.',
    target: () => freeRoamPoints[G.missionIndex % freeRoamPoints.length],
    done: (ev, ctx) => ctx.atTarget, reward: 400 + (G.missionIndex - MISSIONS.length) * 100,
  }
}
function checkMissionFlag3Done() { return G.missionIndex > 3 }
function missionCtx() {
  const m = currentMission()
  const t = m.target()
  return {
    vehicle: player.vehicle,
    atTarget: t ? dist2D(player.pos, t) < 6 : false,
    inZone: (p, r) => dist2D(player.pos, p) < r,
    raceFinished: false,
  }
}
function completeMission() {
  const m = currentMission()
  if (m.reward) { G.cash += m.reward; toast(`✅ ${m.title} complete! +${fmtMoney(m.reward)}`, 'gold') }
  SFX.mission()
  const wasRace = G.missionIndex === 4
  G.missionIndex++
  G.race = null
  if (G.missionIndex === 3) G.reached3Stars = false // Five-Star Run starts fresh
  if (wasRace) toast('🏁 Race finished!', 'green')
  if (G.missionIndex === MISSIONS.length) toast('👑 Story complete: “Ashes of Crown City” — free roam unlocked!', 'gold', 5000)
  saveGame()
}
function onMissionEvent(ev, arg) {
  const m = currentMission()
  if (m.done && m.done(ev, missionCtx(), arg)) completeMission()
}
function updateMission(dt) {
  if (G.mode !== 'playing') return
  const m = currentMission()
  const t = m.target()
  if (t) { beacon.position.set(t.x, 30, t.z); beacon.visible = true }
  else beacon.visible = G.missionIndex === 3 // hide during five-star run
  // race start / checkpoints
  if (G.missionIndex === 4) {
    if (!G.race) {
      if (player.vehicle && dist2D(player.pos, new THREE.Vector3(-84, 0, -84)) < 6) {
        G.race = { stage: 0, timeLeft: 75 }
        toast('🏁 GO! Hit every checkpoint!', 'gold'); SFX.mission()
      }
    } else {
      G.race.timeLeft -= dt
      const cp = raceCheckpoints[G.race.stage]
      beacon.position.set(cp.x, 30, cp.z)
      if (dist2D(player.pos, cp) < 7 && player.vehicle) {
        G.race.stage++
        toast(`Checkpoint ${G.race.stage}/${raceCheckpoints.length}`, 'green'); SFX.cash()
        if (G.race.stage >= raceCheckpoints.length) {
          G.race = null
          const ctx = missionCtx(); ctx.raceFinished = true
          if (m.done('raceFinished', ctx)) completeMission()
        }
      } else if (G.race.timeLeft <= 0) {
        G.race = null; toast('⏱️ Out of time — return to the race start.', 'red')
      } else {
        $('objective-dist').textContent = `⏱ ${Math.ceil(G.race.timeLeft)}s · Checkpoint ${G.race.stage + 1}/${raceCheckpoints.length}`
      }
    }
  }
  // position-based completion
  if (G.missionIndex !== 4 && m.done) {
    const ctx = missionCtx()
    // only auto-complete positional missions (2, 6, free-roam) here; event missions handled by events
    if ([1, 5].includes(G.missionIndex) || G.missionIndex >= MISSIONS.length) {
      if (m.done('tick', ctx)) { completeMission(); return }
    }
  }
}

// ---------- day/night + weather (DayNightSystem / WeatherSystem ports) ----------
const skyDay = new THREE.Color(0x87b5e8), skyNight = new THREE.Color(0x0a1024)
const skyDusk = new THREE.Color(0xe88a5a), tmpColor = new THREE.Color()
let rainPoints = null, rainVel = null
function buildRain() {
  const N = 700
  const pos = new Float32Array(N * 3); rainVel = new Float32Array(N)
  for (let i = 0; i < N; i++) { pos[i * 3] = rand(-60, 60); pos[i * 3 + 1] = rand(0, 45); pos[i * 3 + 2] = rand(-60, 60); rainVel[i] = rand(22, 34) }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  rainPoints = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x9fc4ff, size: 0.14, transparent: true, opacity: 0.75 }))
  rainPoints.visible = false
  scene.add(rainPoints)
}
function updateSky(dt) {
  G.timeHours = (G.timeHours + dt * (24 / 300)) % 24 // one full day ≈ 5 minutes
  const h = G.timeHours
  const sunElev = Math.sin(((h - 6) / 12) * Math.PI) // -1..1
  const azimuth = ((h - 6) / 12) * Math.PI
  sun.position.set(Math.cos(azimuth) * 180, Math.max(sunElev, -0.25) * 160 + 12, 90)
  sun.target.position.copy(player.pos)
  sun.position.add(player.pos)
  const dayAmt = clamp(sunElev * 1.6 + 0.25, 0, 1)
  const duskAmt = clamp(1 - Math.abs(sunElev) * 2.6, 0, 1) * (h > 4 && h < 21 ? 1 : 0.3)
  tmpColor.copy(skyNight).lerp(skyDay, dayAmt).lerp(skyDusk, duskAmt * 0.55)
  scene.background.copy(tmpColor)
  scene.fog.color.copy(tmpColor)
  const weatherDim = G.weather === 'rain' ? 0.45 : G.weather === 'fog' ? 0.65 : 1
  sun.intensity = clamp(sunElev, 0, 1) * 2.4 * weatherDim + 0.02
  sun.color.setHSL(0.1, 0.55, lerp(0.62, 0.78, dayAmt))
  hemi.intensity = lerp(0.16, 0.6, dayAmt) * (G.weather === 'clear' ? 1 : 0.8)
  const night = 1 - dayAmt
  for (const m of buildingMats) m.emissiveIntensity = 0.04 + night * 0.85
  for (const m of lampMats) m.emissiveIntensity = 0.12 + night * 2.2
  if (G.weather === 'fog') { scene.fog.near = 25; scene.fog.far = 130 }
  else if (G.weather === 'rain') { scene.fog.near = 45; scene.fog.far = 210 }
  else { scene.fog.near = 70; scene.fog.far = 300 }
  // rain particles around camera
  if (rainPoints) {
    rainPoints.visible = G.weather === 'rain'
    if (rainPoints.visible) {
      const attr = rainPoints.geometry.attributes.position
      const cx = camera.position.x, cz = camera.position.z
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) - rainVel[i] * dt
        if (y < 0) y = rand(35, 48)
        attr.setY(i, y)
        // wrap around camera
        let x = attr.getX(i), z = attr.getZ(i)
        if (x < cx - 60) x += 120; if (x > cx + 60) x -= 120
        if (z < cz - 60) z += 120; if (z > cz + 60) z -= 120
        attr.setX(i, x); attr.setZ(i, z)
      }
      attr.needsUpdate = true
    }
  }
}
let weatherTimer = 50
function updateWeatherTimer(dt) {
  weatherTimer -= dt
  if (weatherTimer <= 0) {
    weatherTimer = rand(70, 140)
    const r = Math.random()
    const next = r < 0.55 ? 'clear' : r < 0.78 ? 'fog' : 'rain'
    if (next !== G.weather) {
      G.weather = next
      toast(next === 'rain' ? '🌧 Rain over Crown Metropolis' : next === 'fog' ? '🌫 Fog rolls in…' : '☀ Weather cleared')
    }
  }
}

// ---------- minimap (Minimap port) ----------
const mmCanvas = $('minimap'), mm = mmCanvas.getContext('2d')
function drawMinimap() {
  const S = mmCanvas.width, C = S / 2, range = 95, scale = C / range
  const f = { x: Math.sin(camYaw), z: Math.cos(camYaw) }
  const r = { x: -Math.cos(camYaw), z: Math.sin(camYaw) }
  const toMap = (wx, wz) => {
    const dx = wx - player.pos.x, dz = wz - player.pos.z
    return [C + (dx * r.x + dz * r.z) * scale, C - (dx * f.x + dz * f.z) * scale]
  }
  mm.clearRect(0, 0, S, S)
  mm.save()
  mm.beginPath(); mm.arc(C, C, C - 2, 0, TAU); mm.clip()
  mm.fillStyle = '#232a36'; mm.fillRect(0, 0, S, S)
  // city blocks tint
  mm.fillStyle = '#2c3442'
  for (const bx of [-120, -40, 40, 120]) for (const bz of [-120, -40, 40, 120]) {
    const [x1, y1] = toMap(bx - 32, bz - 32), [x2, y2] = toMap(bx + 32, bz + 32)
    mm.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
  }
  // roads
  mm.strokeStyle = '#4d5566'; mm.lineWidth = 13 * scale + 4
  for (const rc of ROAD_COORDS) {
    let [x1, y1] = toMap(rc, -230), [x2, y2] = toMap(rc, 230)
    mm.beginPath(); mm.moveTo(x1, y1); mm.lineTo(x2, y2); mm.stroke()
    ;[x1, y1] = toMap(-230, rc); [x2, y2] = toMap(230, rc)
    mm.beginPath(); mm.moveTo(x1, y1); mm.lineTo(x2, y2); mm.stroke()
  }
  const blip = (wx, wz, color, size, label) => {
    const [x, y] = toMap(wx, wz)
    if (x < -10 || y < -10 || x > S + 10 || y > S + 10) return
    mm.fillStyle = color
    mm.beginPath(); mm.arc(x, y, size, 0, TAU); mm.fill()
    mm.strokeStyle = 'rgba(0,0,0,.6)'; mm.lineWidth = 1.5; mm.stroke()
    if (label) { mm.fillStyle = '#fff'; mm.font = 'bold 11px Arial'; mm.textAlign = 'center'; mm.fillText(label, x, y - size - 3) }
  }
  // stores / places
  blip(FRONT.mart.x, FRONT.mart.z, '#51ff7a', 7, '$')
  blip(FRONT.gunstore.x, FRONT.gunstore.z, '#ff6b57', 7, '🔫')
  blip(FRONT.paynspray.x, FRONT.paynspray.z, '#57c8ff', 7)
  blip(FRONT.safehouse.x, FRONT.safehouse.z, '#c77dff', 7, '🏠')
  blip(SPECIALS.hospital.x, SPECIALS.hospital.z, '#ff9db0', 7, '+')
  // mission
  const mt = currentMission().target()
  if (mt) {
    const pulse = 7 + Math.sin(G.elapsed * 5) * 2
    blip(mt.x, mt.z, '#f5c542', pulse)
    mm.strokeStyle = '#f5c542'; mm.lineWidth = 2
    const [mx, my] = toMap(mt.x, mt.z)
    mm.beginPath(); mm.arc(clamp(mx, 8, S - 8), clamp(my, 8, S - 8), 10, 0, TAU); mm.stroke()
  }
  // traffic + parked
  for (const v of vehicles) {
    if (v === player.vehicle) continue
    const isCop = v.kind === 'police'
    blip(v.mesh.position.x, v.mesh.position.z, isCop ? (Math.sin(G.elapsed * 9) > 0 ? '#ff4444' : '#4488ff') : 'rgba(200,205,215,.65)', isCop ? 6 : 3.2)
  }
  for (const p of police) if (p.kind === 'foot' && p.downT <= 0) blip(p.mesh.position.x, p.mesh.position.z, '#4488ff', 4.5)
  // player arrow (always pointing up = camera forward)
  mm.fillStyle = '#ffffff'
  mm.beginPath(); mm.moveTo(C, C - 11); mm.lineTo(C - 7, C + 8); mm.lineTo(C + 7, C + 8); mm.closePath(); mm.fill()
  mm.strokeStyle = '#111'; mm.lineWidth = 1.5; mm.stroke()
  mm.restore()
  // N indicator
  const northA = Math.atan2(-(-1) * f.x - 0 * f.z, 0) // placeholder replaced below
  const relN = { x: 0 - player.pos.x, z: -200 - player.pos.z }
  const nx = (relN.x * r.x + relN.z * r.z), ny = -(relN.x * f.x + relN.z * f.z)
  const ang = Math.atan2(ny, nx)
  mm.fillStyle = '#f5c542'; mm.font = '900 15px Arial'; mm.textAlign = 'center'
  mm.fillText('N', C + Math.cos(ang) * (C - 16), C + Math.sin(ang) * (C - 16) + 5)
  void northA
}

// ---------- gameplay updates ----------
function updatePlayerFoot(dt) {
  const p = player(0)
  return p
}
function updatePlayer(dt) {
  player.punchCd -= dt; player.shootCd -= dt
  if (player.punchT > 0) player.punchT = Math.max(0, player.punchT - dt * 3.2)
  if (player.vehicle) { updateDriving(dt); return }

  // input vector (camera relative)
  let ix = 0, iz = 0
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1
  if (joy.active) { ix += joy.x; iz += -joy.y }
  const mag = Math.hypot(ix, iz)
  if (mag > 1) { ix /= mag; iz /= mag }
  const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight') || sprintToggle
  const speed = sprinting ? 9.2 : 5.2
  const f = { x: Math.sin(camYaw), z: Math.cos(camYaw) }
  const r = { x: -Math.cos(camYaw), z: Math.sin(camYaw) }
  const mx = f.x * iz + r.x * ix, mz = f.z * iz + r.z * ix
  const moving = mag > 0.12
  if (moving) {
    player.pos.x += mx * speed * dt * Math.min(mag, 1)
    player.pos.z += mz * speed * dt * Math.min(mag, 1)
    const targetHeading = G.hasCarbine && keys.has('KeyF') ? camYaw : Math.atan2(mx, mz)
    player.heading = angleLerp(player.heading, targetHeading, clamp(dt * 14, 0, 1))
    player.phase += dt * (sprinting ? 11 : 8)
    player.speedNow = speed * Math.min(mag, 1)
  } else player.speedNow = 0

  // jump / gravity
  if ((keys.has('Space') || btn.jump) && player.grounded) {
    player.velY = 6.4; player.grounded = false; SFX.jump()
  }
  if (!player.grounded) {
    player.velY -= 17 * dt
    player.pos.y += player.velY * dt
    if (player.pos.y <= 0) { player.pos.y = 0; player.velY = 0; player.grounded = true }
  } else player.pos.y = 0

  resolveCollisions(player.pos, 0.55)
  player.mesh.position.copy(player.pos)
  player.mesh.rotation.y = player.heading
  const speedAmt = clamp(player.speedNow / 6, 0, 1.2)
  animatePerson(player.mesh.userData.parts, player.phase, moving ? speedAmt : 0, player.punchT > 0 ? 1 - player.punchT : 0, G.hasCarbine)
  if (!moving) {
    const t = G.elapsed
    player.mesh.userData.parts.armL.rotation.x = Math.sin(t * 1.6) * 0.06
    player.mesh.userData.parts.armR.rotation.x = G.hasCarbine ? -1.35 : Math.sin(t * 1.6) * 0.06
  }

  // rob progress
  if (G.rob) {
    const z = G.rob.zone
    if (dist2D(player.pos, z.pos) > z.radius + 1) { G.rob = null; toast('Robbery interrupted!', 'red') }
    else {
      G.rob.t -= dt
      $('interact-prompt').innerHTML = `💰 Robbing ${z.name}… <b>${Math.max(0, G.rob.t).toFixed(1)}s</b>`
      if (G.rob.t <= 0) finishRobbery(z)
    }
  }
  // pickups
  checkPickups()
}
function finishRobbery(zone) {
  G.rob = null
  zone.cooldownUntil = G.elapsed + 90
  if (zone.key === 'mart') {
    G.cash += zone.reward
    toast(`💰 Robbed the 24H MART! +${fmtMoney(zone.reward)}`, 'green')
    addHeat(26, 'Mart robbery!')
    onMissionEvent('robMart')
  } else {
    if (!G.hasCarbine) { G.hasCarbine = true; G.ammo += 120; toast('🔫 You grabbed the CARBINE RIFLE! Tap SHOOT / press F', 'gold') }
    else { G.ammo += 120; G.cash += 300; toast('🔫 +120 ammo, +$300 cash', 'green') }
    addHeat(30, 'Gun store robbery!')
    updateAttackButton()
  }
  SFX.cash(); saveGame()
}
function checkPickups() {
  if (player.vehicle) return
  for (let i = pickups.length - 1; i >= 0; i--) {
    const pk = pickups[i]
    if (dist2D(player.pos, pk) < 1.5) {
      scene.remove(pk.mesh); pickups.splice(i, 1)
      if (pk.type === 'cash') { G.cash += pk.value; toast(`+$${pk.value}`, 'green'); SFX.cash() }
      else if (pk.type === 'health') { G.health = clamp(G.health + pk.value, 0, 100); toast('❤️ +' + pk.value + ' health', 'green') }
      else { G.armor = clamp(G.armor + pk.value, 0, 100); toast('🛡️ +' + pk.value + ' armor', 'green') }
    }
  }
}
function updateDriving(dt) {
  const v = player.vehicle
  const spec = VEHICLE_TYPES[v.kind]
  let throttle = 0, steer = 0
  if (keys.has('KeyW') || keys.has('ArrowUp')) throttle += 1
  if (keys.has('KeyS') || keys.has('ArrowDown')) throttle -= 1
  if (keys.has('KeyA') || keys.has('ArrowLeft')) steer += 1
  if (keys.has('KeyD') || keys.has('ArrowRight')) steer -= 1
  if (btn.gas) throttle += 1
  if (btn.brake) throttle -= 1
  if (joy.active) steer += -joy.x
  steer = clamp(steer, -1, 1)
  v.steered = lerp(v.steered, steer, clamp(dt * 8, 0, 1))
  v.braking = throttle < 0 && v.speed > 0.5

  if (throttle > 0) v.speed += spec.accel * dt * (1 - Math.max(0, v.speed) / (spec.topSpeed * 1.15))
  else if (throttle < 0) {
    if (v.speed > 0.5) v.speed -= 26 * dt // brake
    else v.speed -= spec.accel * 0.55 * dt // reverse
  }
  v.speed -= v.speed * (v.kind === 'truck' ? 0.35 : 0.55) * dt // drag
  if (throttle === 0 && Math.abs(v.speed) < 0.4) v.speed = 0
  v.speed = clamp(v.speed, -spec.topSpeed * 0.38, spec.topSpeed)

  const speedFactor = clamp(Math.abs(v.speed) / 9, 0, 1)
  v.heading -= v.steered * speedFactor * (v.speed < 0 ? -1 : 1) * dt * 1.65
  const prevX = v.mesh.position.x, prevZ = v.mesh.position.z
  moveVehicle(v, dt)
  resolveCollisions(v.mesh.position, v.kind === 'bike' ? 0.9 : 1.7)
  // impact damage
  const moved = Math.hypot(v.mesh.position.x - prevX, v.mesh.position.z - prevZ)
  const expected = Math.abs(v.speed) * dt
  if (expected > 0.6 && moved < expected * 0.35 && Math.abs(v.speed) > 7) {
    damageVehicle(v, clamp(Math.abs(v.speed) * 0.55, 4, 26))
    SFX.thud(); shake(0.25)
    v.speed *= -0.25
    if (Math.abs(v.speed) > 16) hurtPlayer(6)
  }
  player.pos.copy(v.mesh.position)
  player.heading = v.heading
  // run over peds / smash props at speed
  if (Math.abs(v.speed) > 3.5) {
    for (const n of npcs) {
      if (n.state !== 'down' && dist2D(n.mesh.position, v.mesh.position) < (v.kind === 'bike' ? 1.1 : 1.9)) {
        knockDownNPC(n); v.speed *= 0.72; addHeat(7, ''); toast('💥 You hit a pedestrian!', 'red'); break
      }
    }
    for (const s of solidProps) {
      if (s.alive && dist2D(s.mesh.position, v.mesh.position) < 2) { damageProp(s, 100); v.speed *= 0.85 }
    }
  }
  // crash into other vehicles
  for (const o of vehicles) {
    if (o === v || o.hp <= 0) continue
    const d = dist2D(o.mesh.position, v.mesh.position)
    const minD = (v.kind === 'truck' || o.kind === 'truck') ? 4.4 : 3.3
    if (d < minD && d > 0.01) {
      const push = (minD - d) * 0.5
      const dx = (o.mesh.position.x - v.mesh.position.x) / d, dz = (o.mesh.position.z - v.mesh.position.z) / d
      o.mesh.position.x += dx * push; o.mesh.position.z += dz * push
      v.mesh.position.x -= dx * push * 0.4; v.mesh.position.z -= dz * push * 0.4
      if (Math.abs(v.speed) > 5) {
        damageVehicle(v, clamp(Math.abs(v.speed) * 0.4, 3, 20)); damageVehicle(o, clamp(Math.abs(v.speed) * 0.35, 3, 18))
        SFX.thud(); shake(0.2); v.speed *= 0.45; o.speed *= 0.5
        if (o.ai?.mode === 'traffic') { o.ai = null; }
      }
    }
  }
  // traffic cars flee/stop handled in their update; pay'n'spray prompt via context
  if (dist2D(player.pos, FRONT.paynspray) < 7.5 && G.elapsed - (v.lastSprayAt || -99) > 0) updateContextPrompt()
  checkPickupsInCar(v)
}
function checkPickupsInCar(v) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const pk = pickups[i]
    if (dist2D(v.mesh.position, pk) < 2.2 && pk.type === 'cash') {
      scene.remove(pk.mesh); pickups.splice(i, 1)
      G.cash += pk.value; toast(`+$${pk.value}`, 'green'); SFX.cash()
    }
  }
}

function updateNPCs(dt) {
  const threat = player.vehicle && Math.abs(player.vehicle.speed) > 6 ? player.pos : null
  for (const n of npcs) {
    if (n.state === 'down') {
      n.timer -= dt
      if (n.timer <= 0) reviveNPC(n)
      continue
    }
    const p = n.mesh.position
    // flee from speeding player car or nearby gunfire handled by fear timer
    let target = n.target, speed = n.speed
    if (threat && dist2D(p, threat) < 14) {
      n.fleeFrom = threat; n.timer = 2.5; n.state = 'flee'
    }
    if (n.state === 'flee') {
      const away = new THREE.Vector3(p.x - (n.fleeFrom?.x ?? player.pos.x), 0, p.z - (n.fleeFrom?.z ?? player.pos.z))
      if (away.lengthSq() < 0.01) away.set(rand(-1, 1), 0, rand(-1, 1))
      away.normalize()
      target = p.clone().addScaledVector(away, 10); speed = 5.2
      n.timer -= dt
      if (n.timer <= 0) { n.state = 'walk'; n.target = sidewalkPoint(p) }
    }
    const to = new THREE.Vector3(target.x - p.x, 0, target.z - p.z)
    const d = to.length()
    if (d < 1.6) { n.target = sidewalkPoint(p); continue }
    to.normalize()
    p.x += to.x * speed * dt; p.z += to.z * speed * dt
    resolveCollisions(p, 0.5)
    n.mesh.rotation.y = angleLerp(n.mesh.rotation.y, Math.atan2(to.x, to.z), clamp(dt * 8, 0, 1))
    n.phase += dt * speed * 2.6
    const fleeAmt = n.state === 'flee' ? 1.3 : 0.8
    animatePerson(n.parts, n.phase, fleeAmt, 0)
    if (n.state === 'flee') n.mesh.position.y = Math.abs(Math.sin(n.phase)) * 0.06
    else n.mesh.position.y = 0
  }
}
function updateVehiclesAI(dt) {
  const now = G.elapsed
  for (const v of vehicles) {
    if (v === player.vehicle || v.hp <= 0) { if (v.hp > 0 && v !== player.vehicle) moveVehicle(v, dt); continue }
    if (!v.ai) { v.speed = lerp(v.speed, 0, clamp(dt * 3, 0, 1)); if (Math.abs(v.speed) > 0.05) moveVehicle(v, dt); continue }
    const p = v.mesh.position
    if (v.ai.mode === 'traffic') {
      // stop if player or another car is right ahead
      let blocked = false
      const ahead = new THREE.Vector3(p.x + Math.sin(v.heading) * 6, 0, p.z + Math.cos(v.heading) * 6)
      if (dist2D(ahead, player.pos) < 4) blocked = true
      const wp = v.ai.loop[v.ai.wp]
      const d = steerToward(v, wp, dt, blocked ? 0 : v.ai.cruise)
      if (d < 4) v.ai.wp = (v.ai.wp + 1) % 4
      v.steered = lerp(v.steered, clamp(((Math.atan2(wp.x - p.x, wp.z - p.z) - v.heading + Math.PI * 3) % TAU) - Math.PI, -1, 1), clamp(dt * 4, 0, 1))
    } else if (v.ai.mode === 'police') {
      const target = player.pos.clone()
      const d = steerToward(v, target, dt, clamp(24 + G.stars * 2.5, 24, 38))
      v.steered = lerp(v.steered, clamp(((Math.atan2(target.x - p.x, target.z - p.z) - v.heading + Math.PI * 3) % TAU) - Math.PI, -1, 1), clamp(dt * 4, 0, 1))
      // ram damage to player car
      if (player.vehicle && d < 4.2 && Math.abs(v.speed) > 10) {
        damageVehicle(player.vehicle, 7)
        player.vehicle.speed *= 0.82
        shake(0.18); SFX.thud()
      }
    }
    const px = p.x, pz = p.z
    moveVehicle(v, dt)
    resolveCollisions(p, v.kind === 'bike' ? 0.9 : 1.7)
    // stuck detection: if barely moved while trying to go fast, nudge heading
    if (Math.abs(v.speed) > 5 && Math.hypot(p.x - px, p.z - pz) < v.speed * dt * 0.25) {
      v.heading += (Math.random() < 0.5 ? -1 : 1) * dt * 2.2
      v.speed *= 0.6
    }
    void now
  }
  // remove far-away police cars beyond cap to keep counts honest (respawn closer)
  for (let i = police.length - 1; i >= 0; i--) {
    const p = police[i]
    if (p.kind === 'car' && p.vehicle && dist2D(p.vehicle.mesh.position, player.pos) > 170) removePolice(p)
  }
}
function updatePolice(dt) {
  for (let i = police.length - 1; i >= 0; i--) {
    const p = police[i]
    if (p.kind === 'foot') {
      if (p.downT > 0) {
        p.downT -= dt
        if (p.downT <= 0) removePolice(p) // officer gets up off-screen / leaves
        continue
      }
      const pos = p.mesh.position
      const to = new THREE.Vector3(player.pos.x - pos.x, 0, player.pos.z - pos.z)
      const d = to.length()
      if (d > 1.7) {
        to.normalize()
        const sp = clamp(5.4 + G.stars * 0.55, 5.4, 8.4)
        pos.x += to.x * sp * dt; pos.z += to.z * sp * dt
        resolveCollisions(pos, 0.55)
        p.mesh.rotation.y = angleLerp(p.mesh.rotation.y, Math.atan2(to.x, to.z), clamp(dt * 10, 0, 1))
        p.phase += dt * sp * 1.9
        animatePerson(p.parts, p.phase, 1.05, 0)
        p.mesh.position.y = Math.abs(Math.sin(p.phase)) * 0.05
      } else {
        p.mesh.rotation.y = angleLerp(p.mesh.rotation.y, Math.atan2(to.x, to.z), clamp(dt * 10, 0, 1))
        animatePerson(p.parts, p.phase, 0, 0)
        p.mesh.position.y = 0
      }
      // stuck teleport assist (cops path poorly around buildings)
      p.stuckT += dt
      if (p.stuckT > 2.5) {
        p.stuckT = 0
        if (dist2D(pos, p.lastPos) < 1.2 && d > 6) {
          const a = rand(0, TAU)
          pos.set(clamp(player.pos.x + Math.sin(a) * rand(22, 34), -200, 200), 0, clamp(player.pos.z + Math.cos(a) * rand(22, 34), -200, 200))
          resolveCollisions(pos, 0.55)
        }
        p.lastPos.copy(pos)
      }
      // shooting at 2+ stars when close & player on foot / slow
      p.shootCd -= dt
      const playerExposed = !player.vehicle || Math.abs(player.vehicle.speed) < 4
      if (G.stars >= 2 && d < 20 && d > 3 && playerExposed && p.shootCd <= 0) {
        p.shootCd = rand(1.4, 2.6)
        const from = new THREE.Vector3(pos.x, 1.4, pos.z)
        const hit = Math.random() < clamp(0.55 - d * 0.012, 0.15, 0.55)
        const toP = hit
          ? new THREE.Vector3(player.pos.x, 1.3, player.pos.z)
          : new THREE.Vector3(player.pos.x + rand(-2.4, 2.4), 1.3, player.pos.z + rand(-2.4, 2.4))
        fireTracer(from, toP, 0x7aa2ff)
        SFX.gun()
        for (const n of npcs) if (n.state !== 'down' && dist2D(n.mesh.position, pos) < 16) { n.state = 'flee'; n.fleeFrom = pos; n.timer = 2 }
        if (hit) hurtPlayer(rand(4, 9))
      }
      // arrest!
      if (!player.vehicle && d < 1.9 && G.health > 0) {
        bustMeter += dt / 2.6
        $('busted-flash').style.opacity = String(clamp(bustMeter, 0, 0.85))
        if (bustMeter >= 1) { endGame(true); $('busted-flash').style.opacity = '0' }
      }
    }
  }
  if (!player.vehicle || Math.abs(player.vehicle.speed) > 6) bustMeter = Math.max(0, bustMeter - dt * 1.4)
  else if (policeDistToPlayer() > 3) bustMeter = Math.max(0, bustMeter - dt * 0.8)
  // helicopter follows at high wanted
  if (heli.active && heli.mesh) {
    const hp = heli.mesh.position
    const tx = player.pos.x + Math.sin(G.elapsed * 0.35) * 16
    const tz = player.pos.z + Math.cos(G.elapsed * 0.35) * 16
    hp.x = lerp(hp.x, tx, clamp(dt * 1.4, 0, 1))
    hp.z = lerp(hp.z, tz, clamp(dt * 1.4, 0, 1))
    hp.y = lerp(hp.y, 26, clamp(dt * 1.2, 0, 1))
    heli.mesh.rotation.y = angleLerp(heli.mesh.rotation.y, Math.atan2(player.pos.x - hp.x, player.pos.z - hp.z), clamp(dt * 2, 0, 1))
    heli.rotor.rotation.y += dt * 28
  }
}
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i]
    e.life += dt
    const t = e.life / e.maxLife
    if (t >= 1) { scene.remove(e.mesh); e.mesh.geometry.dispose(); effects.splice(i, 1); continue }
    const s = 0.3 + e.grow * t
    e.mesh.scale.setScalar(s)
    e.mesh.position.y += e.vy * dt
    e.mesh.material.opacity = (e.mesh.material.color.getHex() === 0x555555 || e.vy > 0 ? 0.5 : 0.85) * (1 - t)
  }
  if (tracerT > 0) { tracerT -= dt; if (tracerT <= 0) tracer.material.opacity = 0 }
  muzzleLight.intensity *= Math.pow(0.001, dt * 6)
  boomLight.intensity *= Math.pow(0.002, dt * 2.4)
  // pickup spin/bob
  for (const pk of pickups) {
    pk.t += dt
    pk.mesh.rotation.y += dt * 2.4
    pk.mesh.position.y = 0.9 + Math.sin(pk.t * 3) * 0.14
  }
}
function updateContextPrompt() {
  const prompt = $('interact-prompt')
  let html = '', btnLabel = 'USE'
  if (G.mode !== 'playing') { prompt.classList.add('hidden'); return }
  if (player.vehicle) {
    if (dist2D(player.pos, FRONT.paynspray) < 7.5) {
      html = `<b>PAY ’N SPRAY</b> — repaint & lose heat ($250) · tap EXIT-area action`
      // action button exits car; spraying via prompt button is confusing on mobile,
      // so spraying happens automatically on entering the zone with a car:
      const v = player.vehicle
      if (G.elapsed - (v.lastSprayAt || -99) > 12 && G.stars > 0) {
        v.lastSprayAt = G.elapsed
        tryPayNSpray()
      }
      btnLabel = 'EXIT'
    } else { html = `<b>${player.vehicle.name}</b> — tap EXIT to get out`; btnLabel = 'EXIT' }
  } else if (G.rob) {
    html = '' // handled in rob update
    prompt.classList.remove('hidden')
    return
  } else {
    const zone = robZones.find(z => dist2D(player.pos, z.pos) < z.radius)
    const v = nearestVehicle()
    if (zone && G.elapsed >= zone.cooldownUntil) { html = `<b>${zone.label}</b> — tap USE`; btnLabel = 'ROB' }
    else if (v) { html = `<b>🚗 ${v.name}</b> — tap ENTER`; btnLabel = 'ENTER' }
    else if (playerInZone('safehouse', 1)) html = `🏠 <b>SAFEHOUSE</b> — hidden, heat decays fast`
    else if (playerInZone('paynspray', 1)) html = `🎨 <b>PAY ’N SPRAY</b> — drive a car in to repaint`
  }
  if (html) { prompt.innerHTML = html; prompt.classList.remove('hidden') }
  else prompt.classList.add('hidden')
  const ab = $('btn-action')
  if (!player.vehicle && btnLabel !== 'USE') ab.textContent = btnLabel
  else if (!player.vehicle) ab.textContent = 'USE'
  else ab.textContent = 'EXIT'
}

// ---------- camera ----------
const camTarget = new THREE.Vector3()
function updateCamera(dt) {
  const focus = player.vehicle ? player.vehicle.mesh.position : player.pos
  // auto-align behind car while driving fast and no recent manual look
  if (player.vehicle && G.mode === 'playing' && G.elapsed - lastCamInteract > 1.6 && Math.abs(player.vehicle.speed) > 4) {
    camYaw = angleLerp(camYaw, player.vehicle.heading, clamp(dt * 1.6, 0, 1))
    camPitch = lerp(camPitch, 0.3, clamp(dt * 2, 0, 1))
  }
  camTarget.set(focus.x, (player.vehicle ? 2.2 : 1.7) + (player.vehicle ? 0 : player.pos.y), focus.z)
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw)
  const cx = camTarget.x - fx * Math.cos(camPitch) * camDist
  const cz = camTarget.z - fz * Math.cos(camPitch) * camDist
  const cy = Math.max(0.7, camTarget.y + Math.sin(camPitch) * camDist)
  const k = clamp(dt * 7.5, 0, 1)
  camera.position.x = lerp(camera.position.x, cx, k)
  camera.position.z = lerp(camera.position.z, cz, k)
  camera.position.y = lerp(camera.position.y, cy, k)
  if (shakeAmp > 0.001) {
    camera.position.x += rand(-1, 1) * shakeAmp * 0.35
    camera.position.y += rand(-1, 1) * shakeAmp * 0.3
    shakeAmp *= Math.pow(0.001, dt * 2.2)
  }
  camera.lookAt(camTarget)
  // shadow follows focus
  sun.target.position.set(focus.x, 0, focus.z)
}

// ---------- HUD ----------
function updateHUD() {
  $('cash').textContent = fmtMoney(G.cash)
  $('clock').textContent = clockString()
  const starsEl = $('wanted-stars')
  const s = '★★★★★'.slice(0, G.stars), o = '☆☆☆☆☆'.slice(0, 5 - G.stars)
  const key = s + '|' + o
  if (starsEl.dataset.key !== key) {
    starsEl.dataset.key = key
    starsEl.innerHTML = s.split('').join('') + `<span class="off">${o}</span>`
  }
  $('health-fill').style.width = clamp(G.health, 0, 100) + '%'
  $('armor-fill').style.width = clamp(G.armor, 0, 100) + '%'
  const speedo = $('speedo')
  if (player.vehicle) {
    speedo.classList.remove('hidden')
    $('speed-val').textContent = Math.round(Math.abs(player.vehicle.speed) * 3.6)
    $('vehicle-name').textContent = player.vehicle.name + (player.vehicle.hp < 100 ? ` · 🚗 ${Math.ceil(player.vehicle.hp)}%` : '')
  } else speedo.classList.add('hidden')
  const bw = $('bust-wrap')
  if (bustMeter > 0.02 && G.mode === 'playing') { bw.classList.remove('hidden'); $('bust-fill').style.width = (bustMeter * 100) + '%' }
  else bw.classList.add('hidden')
  $('crosshair').classList.toggle('hidden', !(G.hasCarbine && !player.vehicle && G.mode === 'playing'))
  // objective
  const m = currentMission()
  $('objective-title').textContent = G.missionIndex < MISSIONS.length ? `MISSION ${G.missionIndex + 1}/${MISSIONS.length}` : 'FREE ROAM'
  $('objective-text').textContent = m.text
  if (!(G.missionIndex === 4 && G.race)) {
    const t = m.target()
    if (t) {
      const d = Math.round(dist2D(player.pos, t))
      $('objective-dist').textContent = d < 8 ? '📍 You are here!' : `🧭 ${d} m`
    } else $('objective-dist').textContent = G.stars > 0 ? `★ ${G.stars} — lose the cops!` : '★★★ needed — go commit some crime…'
  }
  // action button label when near vehicle but prompt logic also manages it
  if (!player.vehicle && !G.rob) {
    const v = nearestVehicle()
    const zone = robZones.find(z => dist2D(player.pos, z.pos) < z.radius && G.elapsed >= z.cooldownUntil)
    $('btn-action').textContent = zone ? 'ROB' : v ? 'ENTER' : 'USE'
  }
}

// ---------- main loop ----------
const clock = new THREE.Clock()
let saveTimer = 0, hudTimer = 0
function animate() {
  requestAnimationFrame(animate)
  const dt = Math.min(clock.getDelta(), 0.05)
  G.elapsed += dt

  if (G.mode === 'menu') {
    // slow cinematic orbit around the city centre while in menu
    const t = G.elapsed * 0.07
    camera.position.set(Math.sin(t) * 65, 26, Math.cos(t) * 65)
    camera.lookAt(0, 4, 0)
    sun.target.position.set(0, 0, 0)
    updateNPCs(dt); updateVehiclesAI(dt); updateEffects(dt); updateSky(dt)
    beacon.visible = false
    renderer.render(scene, camera)
    return
  }

  if (G.mode === 'playing') {
    updatePlayer(dt)
    updateNPCs(dt)
    updateVehiclesAI(dt)
    updatePolice(dt)
    updateWanted(dt)
    if (G.stars === 0 && G.reached3Stars && G.missionIndex === 3) {
      G.reached3Stars = false
      onMissionEvent('lostAllStarsAfter3')
    }
    updateMission(dt)
    updateContextPrompt()
    updateWeatherTimer(dt)
    // slow health regen when calm (GTA-style, stops halfway during wanted)
    if (G.elapsed - G.lastDamageAt > 6 && G.health > 0) {
      G.health = clamp(G.health + dt * (G.stars === 0 ? 2.2 : 0.7), 0, 100)
    }
    // safehouse heal
    if (playerInZone('safehouse', 2)) G.health = clamp(G.health + dt * 4, 0, 100)
    // fall damage
    updateCamera(dt)
    SFX.update(dt, player.vehicle ? player.vehicle.speed : 0, G.stars > 0)
    hudTimer -= dt
    if (hudTimer <= 0) { hudTimer = 0.08; updateHUD() }
    saveTimer -= dt
    if (saveTimer <= 0) { saveTimer = 6; saveGame() }
    if (!$('phone').classList.contains('hidden') && Math.floor(G.elapsed * 2) !== Math.floor((G.elapsed - dt) * 2)) updatePhonePanel()
  } else if (G.mode === 'paused') {
    // frozen world, still render
  } else if (G.mode === 'ended') {
    updateCamera(dt * 0.4)
    updateEffects(dt)
    SFX.update(dt, 0, false)
  }

  updateSky(dt)
  updateEffects(dt)
  beacon.material.opacity = 0.22 + Math.sin(G.elapsed * 3) * 0.07
  for (const r of zoneRings) r.material.opacity = 0.55 + Math.sin(G.elapsed * 2.5) * 0.2
  if (G.mode === 'playing') drawMinimap()
  renderer.render(scene, camera)
}

// ---------- boot ----------
buildWorld()
buildRain()
buildHeli()
spawnParkedCars()
spawnTraffic()
spawnNPCs()
// a few starter pickups
spawnPickup(FRONT.mart.x + 3, FRONT.mart.z, 'cash', 60)
spawnPickup(SPECIALS.hospital.x, SPECIALS.hospital.z + 10, 'health', 50)
spawnPickup(-8, -8, 'armor', 50)
const hadSave = loadGame()
player.mesh.position.copy(player.pos)
camYaw = Math.PI
camera.position.set(player.pos.x, 8, player.pos.z + 12)
updateAttackButton()
if (isTouch) {
  $('touch-controls').classList.remove('hidden')
  $('btn-new-game').classList.toggle('hidden', !hadSave)
}
$('btn-play').addEventListener('click', () => {
  SFX.init()
  $('start-menu').classList.add('hidden')
  G.mode = 'playing'
  if (isTouch) $('touch-controls').classList.remove('hidden')
  toast('👑 Welcome to Crown Metropolis', 'gold')
  toast(currentMission().text)
  updateHUD()
})
$('btn-new-game').addEventListener('click', () => { clearSave(); location.reload() })

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})
document.addEventListener('contextmenu', (e) => { if (e.target === renderer.domElement) e.preventDefault() })
document.addEventListener('gesturestart', (e) => e.preventDefault())

animate()
imate()
