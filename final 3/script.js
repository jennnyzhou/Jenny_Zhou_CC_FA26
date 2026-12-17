import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const CONFIG = {
  orcaModel: 'orca.obj',
  turnTime: 0.9,

  sounds: [
    { id: 'clicks', pos: 'tl', file: 'audio/clicks.mp3',
      title: 'clicks | echolocation',
      body: "sound projected through the forehead's melon.\norcas read the returning echoes to map obstacles, judge\ndistance, and locate prey." },

    { id: 'whistles', pos: 'tr', file: 'audio/whistle.mp3',
      title: 'whistles',
      body: 'tonal sounds used mostly during close-range socializing\nand group interactions.' },

    { id: 'pulsed', pos: 'bl', file: 'audio/call.mp3', volume: 0.3, pause: 1.5,
      title: 'pulsed calls',
      body: 'loud, piercing calls often described as squeals,\nscreams, or creaky-hinge sounds made of rapid sound\npulses. they carry long distances underwater and help\nfamily members stay in touch and coordinate.' },
  ],

  gesture: {
    windowMs: 600,
    minDist: 0.2,
    minSpeed: 0.4,
    dominance: 1.4,
    cooldownMs: 700,
    warmupMs: 120,
    gapMs: 400,
    directions: ['left', 'up'],
  },

  videos: ['videos/one.mp4', 'videos/two.MOV'],
};


const TYPES = ['clicks', 'whistles', 'pulsed'];
const TAU = Math.PI * 2;

function random(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, x) {
  let t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function formatTime(seconds) {
  let minutes = Math.floor(seconds / 60);
  let rest = seconds - minutes * 60;
  return String(minutes).padStart(2, '0') + ':' + rest.toFixed(1).padStart(4, '0');
}

function soundTitle(type) {
  let sound = CONFIG.sounds.find((s) => s.id === type);
  return sound ? sound.title : type;
}

function toggleVideo(video) {
  if (video.paused) video.play();
  else video.pause();
}


class SwipeDetector {
  constructor(options) {
    this.options = options;
    this.lastSwipeTime = -100000;
    this.reset();
  }

  reset() {
    this.points = [];
    this.startTime = 0;
  }

  push(x, y, time) {
    let o = this.options;
    let last = this.points[this.points.length - 1];

    if (last && time - last.t > o.gapMs) this.reset();
    if (this.points.length === 0) this.startTime = time;

    this.points.push({ x: x, y: y, t: time });
    this.points = this.points.filter((p) => time - p.t <= o.windowMs);

    if (time - this.lastSwipeTime < o.cooldownMs) return null;
    if (time - this.startTime < o.warmupMs) return null;
    if (this.points.length < 3) return null;

    for (let p of this.points) {
      let dx = x - p.x;
      let dy = y - p.y;
      let dist = Math.hypot(dx, dy);
      let seconds = Math.max(0.06, (time - p.t) / 1000);
      if (dist < o.minDist || dist / seconds < o.minSpeed) continue;

      let direction = null;
      if (Math.abs(dx) > Math.abs(dy) * o.dominance) {
        direction = dx < 0 ? 'left' : 'right';
      } else if (Math.abs(dy) > Math.abs(dx) * o.dominance) {
        direction = dy < 0 ? 'up' : 'down';
      }

      if (direction && o.directions.includes(direction)) {
        this.lastSwipeTime = time;
        this.reset();
        return direction;
      }
    }
    return null;
  }
}


const Sound = {
  ctx: null,
  master: null,
  buffers: {},
  current: null,

  async init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);

    for (let sound of CONFIG.sounds) {
      try {
        let response = await fetch(sound.file);
        let data = await response.arrayBuffer();
        let buffer = await this.ctx.decodeAudioData(data);
        if (sound.pause) buffer = this.addSilence(buffer, sound.pause);
        this.buffers[sound.id] = buffer;
      } catch (e) {
        console.warn('could not load ' + sound.file);
      }
    }
  },

  addSilence(buffer, seconds) {
    let extra = Math.round(seconds * buffer.sampleRate);
    let longer = this.ctx.createBuffer(buffer.numberOfChannels, buffer.length + extra, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      longer.getChannelData(c).set(buffer.getChannelData(c));
    }
    return longer;
  },

  play(id) {
    if (!this.ctx || !this.buffers[id]) return;
    this.stop(0.6);
    let now = this.ctx.currentTime;
    let source = this.ctx.createBufferSource();
    source.buffer = this.buffers[id];
    source.loop = true;
    let gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    let sound = CONFIG.sounds.find((s) => s.id === id);
    let volume = sound.volume || 1;
    gain.gain.linearRampToValueAtTime(volume, now + 0.45);
    source.connect(gain);
    gain.connect(this.master);
    source.start();
    this.current = { id: id, source: source, gain: gain };
  },

  stop(fade) {
    if (!this.current) return;
    let now = this.ctx.currentTime;
    let gain = this.current.gain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + fade);
    this.current.source.stop(now + fade + 0.05);
    this.current = null;
  },
};


const FRAGMENT_SHADER = `
  varying vec3 vN;
  varying vec3 vCol;
  varying vec3 vP;
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(cameraPosition - vP);
    vec3 L1 = normalize(vec3(-0.45, 0.85, 0.75));
    vec3 L2 = normalize(vec3(0.75, 0.15, -0.65));
    float d1 = max(dot(n, L1), 0.0);
    float d2 = max(dot(n, L2), 0.0);
    float hemi = 0.5 + 0.5 * n.y;
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 base = vCol;
    vec3 col = base * (0.20 + 0.30 * hemi + 0.95 * d1) + vec3(0.25, 0.40, 0.95) * 0.30 * d2 * (0.25 + base.r * 2.0);
    col += vec3(0.28, 0.44, 1.0) * fres * 0.50;
    vec3 h = normalize(L1 + v);
    col += vec3(0.8, 0.9, 1.0) * pow(max(dot(n, h), 0.0), 40.0) * 0.28 * (0.2 + base.r * 3.0);
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }`;

const VERTEX_SHADER = `
  attribute vec3 aCol;
  varying vec3 vN;
  varying vec3 vCol;
  varying vec3 vP;
  void main() {
    vN = mat3(modelMatrix) * normal;
    vCol = aCol;
    vP = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const Orca = {
  canvas: null,
  renderer: null,
  scene: null,
  camera: null,
  mesh: null,
  angle: 0,
  targetAngle: 0,
  speed: 0,
  clock: 0,
  fov: 28,
  dark: [0.012, 0.014, 0.020],
  white: [0.93, 0.95, 0.98],

  init() {
    this.canvas = document.getElementById('orca');
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    } catch (e) {
      return;
    }
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.fov, 1, 0.1, 100);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  },

  resize() {
    if (!this.renderer) return;
    let rect = this.canvas.getBoundingClientRect();
    let width = Math.max(1, rect.width);
    let height = Math.max(1, rect.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    let fov = THREE.MathUtils.degToRad(this.fov);
    this.camera.position.set(0, 0, (2.2 / 0.54) / (2 * Math.tan(fov / 2) * this.camera.aspect));
  },

  async load() {
    if (!this.renderer) return;
    let obj = await new OBJLoader().loadAsync(CONFIG.orcaModel);
    let geometries = [];
    obj.traverse((child) => {
      if (child.isMesh) {
        let g = child.geometry.clone();
        for (let name of Object.keys(g.attributes)) {
          if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
        }
        geometries.push(g);
      }
    });
    let geo = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
    if (!geo.attributes.normal) {
      geo = mergeVertices(geo);
      geo.computeVertexNormals();
    }

    geo.computeBoundingBox();
    let size = geo.boundingBox.getSize(new THREE.Vector3());
    if (size.y > size.x && size.y >= size.z) geo.rotateZ(-Math.PI / 2);
    else if (size.z > size.x && size.z > size.y) geo.rotateY(Math.PI / 2);

    geo.center();
    geo.computeBoundingBox();
    size = geo.boundingBox.getSize(new THREE.Vector3());
    let s = 2.2 / (Math.max(size.x, size.y, size.z) || 1);
    geo.scale(s, s, s);

    let P = geo.attributes.position.array;
    let N = geo.attributes.normal.array;

    let facing = 0;
    for (let i = 0; i < P.length; i++) facing += N[i] * P[i];
    if (facing < 0) {
      for (let i = 0; i < N.length; i++) N[i] = -N[i];
      geo.attributes.normal.needsUpdate = true;
    }

    let colors = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      let w = P[i + 1] < 0 ? smoothstep(-0.2, -0.6, N[i + 1]) : 0;
      for (let k = 0; k < 3; k++) {
        colors[i + k] = this.dark[k] + (this.white[k] - this.dark[k]) * w;
      }
    }
    geo.setAttribute('aCol', new THREE.BufferAttribute(colors, 3));

    let material = new THREE.ShaderMaterial({ vertexShader: VERTEX_SHADER, fragmentShader: FRAGMENT_SHADER });
    this.mesh = new THREE.Mesh(geo, material);
    this.scene.add(this.mesh);
  },

  quarterTurn() {
    this.targetAngle -= Math.PI / 2;
  },

  render(dt) {
    if (!this.mesh) return;

    this.clock += dt;
    this.speed += ((this.targetAngle - this.angle) * 38 - this.speed * 9.5) * dt;
    this.angle += this.speed * dt;

    this.mesh.rotation.x = 0.06 + 0.035 * Math.sin(this.clock * 0.45);
    this.mesh.rotation.y = this.angle + 0.045 * Math.sin(this.clock * 0.6);
    this.mesh.position.y = 0.025 * Math.sin(this.clock * 0.8);

    this.renderer.render(this.scene, this.camera);
  },
};


const HandTracker = {
  status: 'idle',
  message: '',
  video: null,
  model: null,
  started: false,
  palm: null,
  points: null,
  trail: [],
  lastSwipe: -100000,
  swipe: new SwipeDetector(CONFIG.gesture),
  onSwipe: null,

  setStatus(status, message) {
    this.status = status;
    this.message = message;
  },

  async start() {
    this.setStatus('loading', 'starting camera…');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    } catch (e) {
      this.setStatus('error', 'no camera — use the arrow keys: ← next sound · ↑ dive');
      return;
    }

    let video = document.createElement('video');
    this.video = video;
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    video.style.cssText = 'position:fixed;left:0;top:0;width:4px;height:3px;opacity:0.01;pointer-events:none;z-index:-1';
    document.body.appendChild(video);
    video.play();

    let setSize = () => {
      if (video.videoWidth) {
        video.width = video.videoWidth;
        video.height = video.videoHeight;
      }
    };
    setSize();
    video.addEventListener('loadedmetadata', setSize);
    video.addEventListener('resize', setSize);

    if (!window.ml5) {
      this.setStatus('error', 'hand tracking library not loaded — use the arrow keys: ← next sound · ↑ dive');
      return;
    }

    this.setStatus('loading', 'loading hand tracking…');
    let begin = () => {
      if (this.started) return;
      this.started = true;
      this.model.detectStart(video, (hands) => this.gotHands(hands));
      this.setStatus('ready', 'hand tracking ready');
    };
    this.model = ml5.handPose({ maxHands: 1, flipped: false }, begin);
    if (this.model.ready && this.model.ready.then) this.model.ready.then(begin);
  },

  gotHands(hands) {
    let hand = hands[0];
    let now = performance.now();
    if (!hand || hand.keypoints.length < 21 || (hand.confidence !== undefined && hand.confidence < 0.55)) {
      this.palm = null;
      this.points = null;
      return;
    }

    let w = this.video.videoWidth || 640;
    let h = this.video.videoHeight || 480;
    this.points = hand.keypoints.map((k) => ({ x: 1 - k.x / w, y: k.y / h }));

    let palmPoints = [0, 5, 9, 13, 17].map((i) => this.points[i]);
    let px = palmPoints.reduce((sum, p) => sum + p.x, 0) / palmPoints.length;
    let py = palmPoints.reduce((sum, p) => sum + p.y, 0) / palmPoints.length;
    this.palm = { x: px, y: py };

    this.trail.push({ x: px, y: py, t: now });
    this.trail = this.trail.filter((p) => now - p.t <= 700);

    let direction = this.swipe.push(px, py, now);
    if (direction) {
      this.lastSwipe = now;
      if (this.onSwipe) this.onSwipe(direction);
    }
  },
};


const PX_PER_KHZ = 34;
const SCROLL_SPEED = 95;
const TAIL = 3.2;
const LABEL_FONT = '11px "JetBrains Mono", ui-monospace, Menlo, monospace';
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17], [0, 17, 18, 19, 20]];

class Trace {
  constructor(type, x, y) {
    this.type = type;
    this.x = x;
    this.y = y;
    this.age = 0;
    this.points = [];
    this.endAge = null;
    this.startPitch = null;
    this.smoothPitch = 0;
    this.harmonics = 1;
    this.fundamental = 0;
    this.pitch = 0;
  }

  push(pitch, harmonics = 1, spacing = 0, type) {
    if (type) this.type = type;

    let fund = pitch;
    if (this.type === 'pulsed' && spacing > 300) fund = spacing;

    if (this.startPitch === null) {
      this.startPitch = fund;
      this.smoothPitch = fund;
    } else if (Math.abs(fund / this.smoothPitch - 1) > 0.35) {
      fund = this.smoothPitch;
    } else {
      this.smoothPitch += (fund - this.smoothPitch) * 0.18;
      fund = this.smoothPitch;
    }

    if (this.type === 'pulsed') {
      let wanted = clamp(harmonics || 3, 2, 6);
      let from = this.harmonics > 1 ? this.harmonics : wanted;
      this.harmonics = Math.round(from + (wanted - from) * 0.1);
      this.pitch = pitch;
    } else {
      this.harmonics = 1;
      this.pitch = fund;
    }
    this.fundamental = fund;
    this.points.push({ t: this.age, fund: fund });
  }

  finish() {
    if (this.endAge === null) this.endAge = this.age;
  }
}

const FX = {
  canvas: null,
  g: null,
  width: 0,
  height: 0,
  dpr: 1,
  glow: null,
  blueGlow: null,
  traces: [],
  rings: [],
  tags: [],

  init() {
    this.canvas = document.getElementById('fx');
    this.g = this.canvas.getContext('2d');
    this.glow = this.makeGlow('235,245,255');
    this.blueGlow = this.makeGlow('70,100,255');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  },

  makeGlow(rgb) {
    let size = 64;
    let c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    let ctx = c.getContext('2d');
    let gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(' + rgb + ',1)');
    gradient.addColorStop(0.22, 'rgba(' + rgb + ',0.42)');
    gradient.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return c;
  },

  drawGlow(img, x, y, size, alpha) {
    this.g.globalAlpha = alpha;
    this.g.drawImage(img, x - size / 2, y - size / 2, size, size);
  },

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  },

  addTrace(type, x, y) {
    let trace = new Trace(type, x, y);
    this.traces.push(trace);
    if (this.traces.length > 10) this.traces.shift();
    return trace;
  },

  addRing(x, y) {
    this.rings.push({ x: x, y: y, age: 0, life: 0.75 });
    if (this.rings.length > 80) this.rings.shift();
  },

  addTag(x, y, label) {
    let tag = { x: x, y: y, label: label, age: 0, until: 1.6 };
    this.tags.push(tag);
    if (this.tags.length > 6) this.tags.shift();
    return tag;
  },

  drawTraces(dt) {
    let g = this.g;
    for (let i = this.traces.length - 1; i >= 0; i--) {
      let tr = this.traces[i];
      tr.age += dt;
      tr.points = tr.points.filter((p) => tr.age - p.t <= TAIL);

      let fade = tr.endAge === null ? 1 : 1 - clamp((tr.age - tr.endAge) / 1.4, 0, 1);
      if (fade <= 0 || (tr.points.length === 0 && tr.age > 1)) {
        this.traces.splice(i, 1);
        continue;
      }
      if (tr.points.length < 2) continue;

      let pulsed = tr.type === 'pulsed';
      let getX = (p) => tr.x - (tr.age - p.t) * SCROLL_SPEED;
      let getY = (f) => tr.y - (f - tr.startPitch) / 1000 * PX_PER_KHZ;
      let last = tr.points[tr.points.length - 1];
      let tailX = getX(tr.points[0]);
      let headX = getX(last);

      for (let k = 1; k <= tr.harmonics; k++) {
        let multiple = pulsed ? k : 1;
        let strength = (pulsed ? 0.95 / Math.sqrt(k) : 1) * fade;

        let gradient = g.createLinearGradient(tailX, 0, headX, 0);
        gradient.addColorStop(0, 'rgba(234,243,255,0)');
        gradient.addColorStop(1, 'rgba(234,243,255,1)');
        g.strokeStyle = gradient;

        g.beginPath();
        tr.points.forEach((p, j) => {
          if (j === 0) g.moveTo(getX(p), getY(multiple * p.fund));
          else g.lineTo(getX(p), getY(multiple * p.fund));
        });

        if (pulsed) {
          g.setLineDash([0.1, 5]);
          g.lineWidth = 2.2;
          g.globalAlpha = strength;
          g.stroke();
          g.setLineDash([]);
        } else {
          g.lineWidth = 5;
          g.globalAlpha = 0.12 * strength;
          g.stroke();
          g.lineWidth = 1.2;
          g.globalAlpha = strength;
          g.stroke();
        }

        let img = pulsed && k > 1 ? this.blueGlow : this.glow;
        this.drawGlow(img, headX, getY(multiple * last.fund), pulsed ? 16 : 26, 0.85 * strength);
      }

      g.globalAlpha = 0.5 * fade;
      g.strokeStyle = '#eaf3ff';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(tr.x - 5, tr.y + 8);
      g.lineTo(tr.x + 5, tr.y + 8);
      g.stroke();

      let top = getY((pulsed ? tr.harmonics : 1) * last.fund);
      let label = pulsed
        ? 'pulsed call  ×' + tr.harmonics + '  ' + Math.round(tr.fundamental) + ' Hz apart'
        : 'whistle  ' + (tr.pitch / 1000).toFixed(1) + ' kHz';
      let newest = tr === this.traces[this.traces.length - 1];
      g.globalAlpha = (newest ? 0.85 : 0.3) * fade;
      g.fillText(label, headX + 14, top - 10);
    }
  },

  drawRings(dt) {
    let g = this.g;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      let ring = this.rings[i];
      ring.age += dt;
      if (ring.age > ring.life) {
        this.rings.splice(i, 1);
        continue;
      }

      let k = ring.age / ring.life;
      g.globalAlpha = 0.55 * Math.pow(1 - k, 1.6);
      g.strokeStyle = '#dbe9ff';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(ring.x, ring.y, Math.max(1, 150 * (1 - Math.pow(1 - k, 3))), 0, TAU);
      g.stroke();
    }
  },

  drawTags(dt) {
    let g = this.g;
    for (let i = this.tags.length - 1; i >= 0; i--) {
      let tag = this.tags[i];
      tag.age += dt;
      if (tag.age > tag.until + 0.6) {
        this.tags.splice(i, 1);
        continue;
      }

      let alpha = smoothstep(0, 0.15, tag.age) * (1 - smoothstep(tag.until, tag.until + 0.6, tag.age));
      let size = 18 + 6 * (1 - smoothstep(0, 0.25, tag.age));
      let corner = 7;
      g.globalAlpha = 0.85 * alpha;
      g.strokeStyle = '#f4faff';
      g.fillStyle = '#f4faff';
      g.lineWidth = 1;

      g.beginPath();
      for (let [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        let px = tag.x + sx * size;
        let py = tag.y + sy * size;
        g.moveTo(px - sx * corner, py);
        g.lineTo(px, py);
        g.lineTo(px, py - sy * corner);
      }
      g.stroke();
      g.fillText(tag.label, tag.x + size + 8, tag.y - size + 4);
    }
  },

  drawMeter(x, y, dx, dy, amount) {
    let g = this.g;
    let len = CONFIG.gesture.minDist * (dx !== 0 ? this.width : this.height);

    g.globalAlpha = 0.22;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx * len, y + dy * len);
    g.stroke();

    g.globalAlpha = 0.5 + 0.5 * amount;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx * len * amount, y + dy * len * amount);
    g.stroke();
    g.lineWidth = 1;
  },

  drawHand(now) {
    let hand = HandTracker;
    if (!hand.points) return;
    let g = this.g;
    let W = this.width;
    let H = this.height;
    let P = hand.points;
    let flash = clamp(1 - (now - hand.lastSwipe) / 500, 0, 1);

    g.lineWidth = 1;
    g.strokeStyle = '#cfe6ff';
    g.fillStyle = '#eaf3ff';
    g.globalAlpha = 0.32;
    g.beginPath();
    for (let bone of BONES) {
      bone.forEach((k, i) => {
        if (i === 0) g.moveTo(P[k].x * W, P[k].y * H);
        else g.lineTo(P[k].x * W, P[k].y * H);
      });
    }
    g.stroke();

    g.globalAlpha = 0.7;
    for (let k of [4, 8, 12, 16, 20]) {
      g.fillRect(P[k].x * W - 1.5, P[k].y * H - 1.5, 3, 3);
    }

    let trail = hand.trail;
    for (let i = 1; i < trail.length; i++) {
      let a = 1 - (now - trail[i].t) / 600;
      if (a <= 0) continue;
      g.globalAlpha = a * 0.5;
      g.beginPath();
      g.moveTo(trail[i - 1].x * W, trail[i - 1].y * H);
      g.lineTo(trail[i].x * W, trail[i].y * H);
      g.stroke();
    }

    if (!hand.palm) return;
    let x = hand.palm.x * W;
    let y = hand.palm.y * H;
    g.globalAlpha = 0.55 + 0.45 * flash;
    g.strokeStyle = '#eaf3ff';
    g.beginPath();
    g.arc(x, y, 16 + 22 * flash, 0, TAU);
    g.stroke();
    this.drawGlow(this.glow, x, y, 46 + 60 * flash, 0.3 + 0.5 * flash);

    let recent = trail.filter((p) => now - p.t < CONFIG.gesture.windowMs);
    let maxX = Math.max(hand.palm.x, ...recent.map((p) => p.x));
    let maxY = Math.max(hand.palm.y, ...recent.map((p) => p.y));
    let minDist = CONFIG.gesture.minDist;
    this.drawMeter(x - 26, y + 34, -1, 0, clamp((maxX - hand.palm.x) / minDist, 0, 1));
    if (App.mode === 'landing' && App.diveReady) {
      this.drawMeter(x + 34, y - 26, 0, -1, clamp((maxY - hand.palm.y) / minDist, 0, 1));
    }
  },

  frame(dt, now) {
    let g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    g.globalCompositeOperation = 'lighter';
    g.font = LABEL_FONT;
    g.textBaseline = 'middle';
    g.lineCap = 'round';
    this.drawTraces(dt);
    this.drawRings(dt);
    this.drawTags(dt);
    g.globalAlpha = 1;
    this.drawHand(now);
    g.globalAlpha = 1;
  },
};


function makeMarks(getRect, xRange) {
  let marks = {
    place(d) {
      if (d.pos) return d.pos;
      let nx = random(xRange[0], xRange[1]);
      let ny = 0.45;
      if (d.type === 'whistles' || d.type === 'pulsed') {
        ny = 0.64 - clamp(((d.f || 2000) - 400) / 6000, 0, 1) * 0.4;
      }
      let rect = getRect();
      d.pos = { x: rect.x + nx * rect.w, y: rect.y + ny * rect.h };
      return d.pos;
    },

    start(d) {
      d.pos = null;
      let p = marks.place(d);

      if (d.type === 'whistles' || d.type === 'pulsed') {
        if (d.trace) d.trace.finish();
        d.trace = FX.addTrace(d.type, p.x, p.y);
        d.trace.push(d.f, d.harmonics, d.spacing, d.type);
      } else {
        let when = d.t !== undefined ? '  ' + formatTime(d.t) : '';
        d.tag = FX.addTag(p.x, p.y, 'clicks' + when);
        d.lastRing = 0;
        marks.tick(d);
      }
    },

    tick(d) {
      let now = performance.now();
      if (now - (d.lastRing || 0) < 60) return;
      d.lastRing = now;
      let p = marks.place(d);
      FX.addRing(p.x, p.y);
      if (d.tag) d.tag.until = d.tag.age + 0.9;
    },
  };
  return marks;
}


class OrcaDetector {
  constructor(sampleRate, fftSize) {
    this.binHz = sampleRate / fftSize;
    this.reset();
  }

  reset() {
    this.floor = null;
    this.prev = null;
    this.excess = null;
    this.db = null;
    this.run = null;
    this.ticks = [];
    this.clickEvent = null;
    this.lastTime = null;
    this.startTime = null;
    this.buzz = 0;
    this.active = null;
    this.tickNow = false;
  }

  bin(hz) {
    return clamp(Math.round(hz / this.binHz), 1, this.floor.length - 2);
  }

  process(input, t) {
    let n = input.length;
    let found = [];

    if (this.lastTime !== null && (t < this.lastTime || t - this.lastTime > 0.5)) this.reset();
    let dt = this.lastTime === null ? 1 / 60 : Math.max(0.001, t - this.lastTime);
    this.lastTime = t;
    if (this.startTime === null) this.startTime = t;

    let level = (k) => (isFinite(input[k]) ? Math.max(-160, input[k]) : -160);

    if (!this.floor) {
      this.db = Float32Array.from(input, (v, k) => level(k));
      this.floor = Float32Array.from(this.db);
      this.prev = Float32Array.from(this.db);
      this.excess = new Float32Array(n);
      return found;
    }

    let { db, floor, excess, prev } = this;

    let smooth = 1 - Math.exp(-dt / 0.025);
    let up = 1 - Math.exp(-dt / 3);
    let down = 1 - Math.exp(-dt / 0.6);
    for (let k = 0; k < n; k++) {
      db[k] += (level(k) - db[k]) * smooth;
      excess[k] = db[k] - floor[k];
      floor[k] += (db[k] - floor[k]) * (db[k] < floor[k] ? down : up);
    }

    let a = this.bin(2000);
    let b = this.bin(Math.min(10000, this.binHz * n * 0.95));
    let jumps = 0;
    let loud = 0;
    for (let k = a; k <= b; k++) {
      if (excess[k] > 12 && db[k] > -95) {
        loud++;
        if (db[k] - prev[k] > 6) jumps++;
      }
    }
    let jumpFraction = jumps / (b - a + 1);
    let loudFraction = loud / (b - a + 1);

    prev.set(db);

    this.tickNow = false;
    if (t - this.startTime < 0.4) return found;

    this.buzz = loudFraction > 0.35 ? this.buzz + dt : 0;

    let addClick = (start) => {
      let ev = this.clickEvent;
      if (ev && start - (ev.t + ev.dur) < 0.6) {
        ev.dur = Math.max(ev.dur, t - ev.t);
      } else {
        this.clickEvent = { type: 'clicks', t: start, dur: t - start };
        found.push(this.clickEvent);
      }
    };

    if (this.buzz >= 0.12) {
      addClick(t - this.buzz);
      this.tickNow = true;
    } else if (jumpFraction > 0.22) {
      this.tickNow = true;
      this.ticks.push(t);
      this.ticks = this.ticks.filter((tick) => t - tick <= 0.5);
      if (this.ticks.length >= 3) addClick(this.ticks[0]);
    }

    let lo = this.bin(400);
    let hi = this.bin(Math.min(9000, this.binHz * n * 0.95));
    let peaks = [];
    for (let k = lo; k <= hi; k++) {
      if (excess[k] < 12 || db[k] < -90 || db[k] < db[k - 1] || db[k] < db[k + 1]) continue;
      let lowest = Infinity;
      for (let j = k - 5; j <= k + 5; j++) {
        if (j !== k && j >= 0 && j < n) lowest = Math.min(lowest, db[j]);
      }
      if (db[k] - lowest < 8) continue;

      let peak = { k: k, db: db[k], f: k * this.binHz };
      let lastPeak = peaks[peaks.length - 1];
      if (!lastPeak || k - lastPeak.k >= 3) peaks.push(peak);
      else if (db[k] > lastPeak.db) peaks[peaks.length - 1] = peak;
    }

    let spacing = 0;
    if (peaks.length >= 2) {
      let gaps = peaks.slice(1).map((p, i) => p.f - peaks[i].f).sort((x, y) => x - y);
      spacing = gaps[Math.floor(gaps.length / 2)];
    }
    let voiceLike = peaks.length >= 3 && spacing < 350;
    let tonal = peaks.length >= 1 && peaks.length <= 12 && !voiceLike;

    if (tonal) {
      let strongest = peaks.reduce((best, p) => (p.db > best.db ? p : best));
      let run = this.run;
      if (run && t - run.last <= 0.08 + dt) {
        run.last = t;
        run.frames++;
        run.f = strongest.f;
        run.fMin = Math.min(run.fMin, strongest.f);
        run.fMax = Math.max(run.fMax, strongest.f);
        run.maxPeaks = Math.max(run.maxPeaks, peaks.length);
        if (peaks.length >= 3) {
          run.harmFrames++;
          run.spacing = spacing;
        }
      } else {
        this.run = {
          start: t, last: t, frames: 1,
          f: strongest.f, fMin: strongest.f, fMax: strongest.f,
          maxPeaks: peaks.length,
          harmFrames: peaks.length >= 3 ? 1 : 0,
          spacing: spacing,
          reported: null,
        };
      }
    }

    let run = this.run;
    if (run) {
      let dur = run.last - run.start;
      if (t - run.last > 0.08 + dt) {
        this.run = null;
      } else if (dur >= 0.15) {
        let type = run.harmFrames >= Math.max(3, run.frames * 0.3) ? 'pulsed' : 'whistles';
        if (!run.reported) {
          run.reported = { type: type, t: run.start, dur: dur, f: run.f, harmonics: run.maxPeaks, spacing: run.spacing };
          found.push(run.reported);
        } else {
          Object.assign(run.reported, {
            type: type, dur: dur, f: run.f, harmonics: run.maxPeaks,
            spacing: run.spacing, fMin: run.fMin, fMax: run.fMax,
          });
        }
      }
    }

    this.active = this.run && this.run.reported ? this.run.reported : null;
    return found;
  }
}


const Dive = {
  video: null,
  index: 0,
  // cues: [],
  active: false,
  lastTime: 0,
  activeCue: null,
  activeUntil: 0,
  analyser: null,
  detectAnalyser: null,
  bytes: null,
  floats: null,
  detector: null,
  found: {},
  liveShown: null,
  liveUntil: 0,
  detectClock: 0,
  currentTonal: null,
  dpr: 1,
  els: {},

  init() {
    let els = this.els;
    for (let id of ['vid', 'novid', 'caption', 'spectro', 'timeline', 'playhead', 'picker', 'livetag']) {
      els[id] = document.getElementById(id);
    }
    els.spectroCtx = els.spectro.getContext('2d');
    els.timelineCtx = els.timeline.getContext('2d');
    this.video = els.vid;

    this.video.addEventListener('loadedmetadata', () => {
      els.novid.classList.remove('on');
      this.drawTimeline();
    });
    this.video.addEventListener('error', () => {
      els.novid.querySelector('code').textContent = CONFIG.videos[this.index];
      els.novid.classList.add('on');
    });
    this.video.addEventListener('click', () => toggleVideo(this.video));

    els.picker.innerHTML = CONFIG.videos.map((file, i) => '<button data-i="' + i + '">[ ' + (i + 1) + ' ]</button>').join('');
    els.picker.addEventListener('click', (e) => {
      let button = e.target.closest('button');
      if (!button) return;
      this.load(+button.dataset.i);
      if (this.active) this.video.play();
    });

    els.timeline.addEventListener('click', (e) => {
      let rect = els.timeline.getBoundingClientRect();
      let duration = this.video.duration;
      if (duration) this.video.currentTime = clamp((e.clientX - rect.left) / rect.width, 0, 1) * duration;
    });

    window.addEventListener('resize', () => this.resizeCanvases());
    this.marks = makeMarks(() => this.rect(), [0.3, 0.62]);
    this.resizeCanvases();
    this.load(0);
    this.updateTag();
  },

  load(i) {
    this.index = i;
    let file = CONFIG.videos[i];
    // this.cues = CUES[file] || [];
    if (!this.found[file]) this.found[file] = [];

    this.video.src = file;
    this.video.load();
    this.lastTime = 0;
    this.activeCue = null;
    this.liveShown = null;
    if (this.detector) this.detector.reset();

    this.els.caption.classList.remove('on');
    [...this.els.picker.children].forEach((button, k) => button.classList.toggle('on', k === i));
    this.els.spectroCtx.clearRect(0, 0, this.els.spectro.width, this.els.spectro.height);
    this.drawTimeline();
  },

  next() {
    this.load((this.index + 1) % CONFIG.videos.length);
    if (this.active) this.video.play();
  },

  connectAudio() {
    if (this.analyser || !Sound.ctx) return;
    let ctx = Sound.ctx;
    let source = ctx.createMediaElementSource(this.video);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.2;
    this.analyser.minDecibels = -100;
    this.analyser.maxDecibels = -25;

    this.detectAnalyser = ctx.createAnalyser();
    this.detectAnalyser.fftSize = 2048;
    this.detectAnalyser.smoothingTimeConstant = 0;

    source.connect(this.analyser);
    source.connect(this.detectAnalyser);
    this.analyser.connect(ctx.destination);

    this.bytes = new Uint8Array(this.analyser.frequencyBinCount);
    this.floats = new Float32Array(this.detectAnalyser.frequencyBinCount);
    this.detector = new OrcaDetector(ctx.sampleRate, this.detectAnalyser.fftSize);
  },

  enter() {
    this.active = true;
    if (Sound.ctx && Sound.ctx.state === 'suspended') Sound.ctx.resume();
    this.connectAudio();
    this.video.play();
  },

  leave() {
    this.active = false;
    this.video.pause();
  },

  rect() {
    let r = this.video.parentElement.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  },

  showCaption(title, time, text) {
    this.els.caption.innerHTML = '<h2>[ ' + title + ' ] <span>' + formatTime(time) + '</span></h2><p>' + text + '</p>';
    this.els.caption.classList.add('on');
  },

  update(dt) {
    if (!this.active) return;
    let video = this.video;
    let t = video.currentTime;

    // if (Math.abs(t - this.lastTime) > 0.8) this.lastTime = t - 0.0001;
    // if (!video.paused) {
    //   for (let cue of this.cues) {
    //     if (this.lastTime < cue.t && t >= cue.t) {
    //       this.activeCue = cue;
    //       this.activeUntil = cue.t + Math.max(cue.dur, 1.8) + 1.2;
    //       this.showCaption(soundTitle(cue.type), cue.t, cue.note);
    //     }
    //   }
    // }
    this.lastTime = t;

    if (this.activeCue && t > this.activeUntil) {
      this.activeCue = null;
      if (!this.liveShown) this.els.caption.classList.remove('on');
    }

    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.bytes);
      if (!video.paused) this.drawSpectrogramColumn();
      if (!video.paused && !video.seeking) this.detect(dt, t);
    }

    if (this.liveShown && !this.activeCue && (t > this.liveUntil || t < this.liveShown.t - 0.5)) {
      this.liveShown = null;
      this.els.caption.classList.remove('on');
      this.updateTag();
    }
    this.drawPlayhead();
  },

  detect(dt, t) {
    if (Math.abs(t - this.detectClock) > 0.3) this.detectClock = t;
    else this.detectClock += dt * (this.video.playbackRate || 1);

    this.detectAnalyser.getFloatFrequencyData(this.floats);
    let detections = this.detector.process(this.floats, this.detectClock);
    let list = this.found[CONFIG.videos[this.index]];

    for (let d of detections) {
      if (!list.some((q) => q.type === d.type && Math.abs(q.t - d.t) < 0.4)) list.push(d);
      this.marks.start(d);
      this.showLive(d);
    }

    let tonal = this.detector.active;
    if (this.currentTonal && this.currentTonal !== tonal && this.currentTonal.trace) {
      this.currentTonal.trace.finish();
    }
    this.currentTonal = tonal;
    if (tonal) {
      if (!tonal.trace) this.marks.start(tonal);
      tonal.trace.push(tonal.f, tonal.harmonics, tonal.spacing, tonal.type);
      if (this.liveShown === tonal) this.showLive(tonal);
    }

    let click = this.detector.clickEvent;
    if (click && this.detectClock - (click.t + click.dur) < 0.05) {
      if (this.detector.tickNow) this.marks.tick(click);
      if (this.liveShown === click) this.liveUntil = Math.max(this.liveUntil, click.t + click.dur + 2);
    }

    if (detections.length > 0) this.drawTimeline();
  },

  describe(d) {
    let kHz = (f) => (f / 1000).toFixed(1) + ' kHz';
    let length = (d.dur || 0).toFixed(1) + ' s';

    if (d.type === 'whistles') {
      let text = 'a narrow tonal line at ' + kHz(d.f);
      if (d.fMax && d.fMax - d.fMin > 300) text += ', sweeping ' + kHz(d.fMin) + '–' + kHz(d.fMax);
      return text + ' · ' + length;
    }
    if (d.type === 'pulsed') {
      let text = d.harmonics + ' stacked harmonics';
      if (d.spacing) text += ' ~' + Math.round(d.spacing) + ' Hz apart';
      return text + ' · strongest at ' + kHz(d.f) + ' · ' + length;
    }
    return 'broadband ticks across 2–10 kHz · ' + length;
  },

  showLive(d) {
    this.liveShown = d;
    this.liveUntil = d.t + (d.dur || 0) + 2;
    this.updateTag(d);
    if (!this.activeCue) this.showCaption('detected: ' + soundTitle(d.type), d.t, this.describe(d));
  },

  updateTag(d) {
    let count = (this.found[CONFIG.videos[this.index]] || []).length;
    let text = 'live detection: ' + (d ? soundTitle(d.type) + ' @ ' + formatTime(d.t) : 'listening');
    if (d || count > 0) text += '  ·  ' + count + ' found';
    if (location.protocol === 'file:') text = 'no sound to analyse — open the page with Live Server instead of double-clicking it';
    this.els.livetag.textContent = text;
  },

  resizeCanvases() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let c of [this.els.spectro, this.els.timeline]) {
      let rect = c.getBoundingClientRect();
      c.width = Math.max(1, Math.round(rect.width * this.dpr));
      c.height = Math.max(1, Math.round(rect.height * this.dpr));
    }
    this.drawTimeline();
  },

  drawSpectrogramColumn() {
    let c = this.els.spectro;
    let ctx = this.els.spectroCtx;
    let h = c.height;
    let step = Math.max(1, Math.round(this.dpr * 1.5));
    let binHz = Sound.ctx.sampleRate / this.analyser.fftSize;

    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(c, -step, 0);
    ctx.globalCompositeOperation = 'source-over';

    let column = ctx.createImageData(step, h);
    for (let y = 0; y < h; y++) {
      let freq = (1 - y / h) * 16000;
      let v = this.bytes[Math.min(this.bytes.length - 1, Math.floor(freq / binHz))] / 255;
      let pixel = [90 + 165 * Math.pow(v, 2.2), 120 + 135 * Math.pow(v, 1.6), 255, 255 * Math.pow(smoothstep(0.18, 0.85, v), 0.9)];
      for (let x = 0; x < step; x++) column.data.set(pixel, (y * step + x) * 4);
    }
    ctx.putImageData(column, c.width - step, 0);
  },

  drawTimeline() {
    let c = this.els.timeline;
    let ctx = this.els.timelineCtx;
    let w = c.width;
    let h = c.height;
    let dpr = this.dpr;
    let duration = this.video.duration;
    let lane = h / TYPES.length;
    let colors = { clicks: '#cfe6ff', whistles: '#8db4ff', pulsed: '#ffffff' };

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let i = 0; i < TYPES.length; i++) {
      ctx.fillRect(0, i * lane + lane / 2 - dpr * 0.5, w, dpr);
    }
    if (!duration || !isFinite(duration)) return;

    // for (let cue of this.cues) {
    //   ctx.fillStyle = colors[cue.type];
    //   ctx.fillRect(cue.t / duration * w, TYPES.indexOf(cue.type) * lane + lane * 0.2, Math.max(dpr * 3, cue.dur / duration * w), lane * 0.6);
    // }

    ctx.lineWidth = dpr;
    ctx.globalAlpha = 0.8;
    for (let d of this.found[CONFIG.videos[this.index]]) {
      ctx.strokeStyle = colors[d.type];
      ctx.strokeRect(d.t / duration * w + 0.5, TYPES.indexOf(d.type) * lane + lane * 0.3 + 0.5, Math.max(dpr * 2, (d.dur || 0) / duration * w), lane * 0.4);
    }
    ctx.globalAlpha = 1;
  },

  drawPlayhead() {
    let duration = this.video.duration;
    if (!duration || !isFinite(duration)) return;
    this.els.playhead.style.left = (this.video.currentTime / duration * 100) + '%';
  },
};


const Landing = {
  detector: null,
  analyser: null,
  floats: null,
  current: null,
  clickEvent: null,
  marks: makeMarks(() => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }), [0.34, 0.64]),

  attach() {
    if (this.analyser || !Sound.ctx) return;
    this.analyser = Sound.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;
    Sound.master.connect(this.analyser);
    this.floats = new Float32Array(this.analyser.frequencyBinCount);
    this.detector = new OrcaDetector(Sound.ctx.sampleRate, this.analyser.fftSize);
  },

  endTrace() {
    if (this.current && this.current.trace) this.current.trace.finish();
    this.current = null;
  },

  update() {
    if (!this.detector || App.mode !== 'landing' || !Sound.current) {
      this.endTrace();
      return;
    }

    let id = Sound.current.id;
    this.analyser.getFloatFrequencyData(this.floats);
    this.detector.process(this.floats, performance.now() / 1000);

    if (id === 'whistles' || id === 'pulsed') {
      let tonal = this.detector.active;
      if (tonal !== this.current) this.endTrace();
      if (tonal) {
        tonal.type = id;
        if (!tonal.trace) {
          this.marks.start(tonal);
          this.current = tonal;
        }
        tonal.trace.push(tonal.f, tonal.harmonics, tonal.spacing, id);
      }
    } else if (id === 'clicks' && this.detector.tickNow) {
      let now = performance.now();
      if (!this.clickEvent || now - this.clickEvent.seenAt > 700) {
        this.clickEvent = { type: 'clicks' };
        this.marks.start(this.clickEvent);
      }
      this.clickEvent.seenAt = now;
      this.marks.tick(this.clickEvent);
    }
  },
};


const App = {
  started: false,
  mode: 'landing',
  step: 0,
  diveReady: false,
  busyUntil: 0,
  lastStatus: 0,
  els: {},

  init() {
    let els = this.els;
    for (let id of ['gate', 'enterBtn', 'hint', 'diveWrap', 'diveBtn', 'progress', 'status', 'surface', 'landing', 'dive']) {
      els[id] = document.getElementById(id);
    }

    els.blocks = CONFIG.sounds.map((sound) => {
      let block = document.createElement('div');
      block.className = 'info pos-' + sound.pos;
      block.innerHTML = '<h2>[ ' + sound.title + ' ]</h2><p></p>';
      els.landing.appendChild(block);
      return block;
    });

    document.documentElement.classList.add('locked');
    FX.init();
    Orca.init();
    Orca.load();
    Dive.init();
    this.updateProgress();

    els.enterBtn.addEventListener('click', () => this.start());
    els.diveBtn.addEventListener('click', () => this.toDive());
    els.surface.addEventListener('click', () => this.toSurface());
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('scroll', () => this.onScroll());
    HandTracker.onSwipe = (direction) => this.swipe(direction);

    let last = performance.now();
    let loop = (now) => {
      let dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.mode === 'landing') Orca.render(dt);
      Landing.update();
      FX.frame(dt, now);
      Dive.update(dt);
      if (this.started && now - this.lastStatus > 300) {
        this.lastStatus = now;
        this.setStatus();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },

  async start() {
    if (this.started) return;
    this.started = true;
    this.els.gate.classList.add('off');
    this.els.hint.classList.add('on');
    HandTracker.start();
    await Sound.init();
    Landing.attach();
  },

  setStatus() {
    let hand = HandTracker;
    let text = hand.message;
    if (hand.status === 'ready') {
      if (!hand.palm) text = 'hand: not seen — hold one open hand up to the camera';
      else if (this.mode === 'dive') text = 'hand: tracking — wave right → left for the other video';
      else text = 'hand: tracking — wave right → left';
    }
    this.els.status.textContent = text;
  },

  swipe(direction) {
    if (!this.started) return;
    if (this.mode === 'landing') {
      if (direction === 'left') this.advance();
      if (direction === 'up') this.toDive();
    } else if (direction === 'left') {
      Dive.next();
    }
  },

  key(e) {
    if (e.key === 'ArrowLeft') {
      this.swipe('left');
    } else if (e.key === 'ArrowUp' || (e.key === 'Enter' && this.started)) {
      this.swipe('up');
    } else if (e.key === 'Escape') {
      this.toSurface();
    } else if ((e.key === 'f' || e.key === 'F') && this.started) {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    } else if (e.key === ' ' && this.mode === 'dive') {
      e.preventDefault();
      toggleVideo(Dive.video);
    }
  },

  advance() {
    let now = performance.now();
    if (this.mode !== 'landing' || this.step >= CONFIG.sounds.length || now < this.busyUntil) return;
    this.busyUntil = now + CONFIG.turnTime * 1000;

    let sound = CONFIG.sounds[this.step];
    this.step++;
    Orca.quarterTurn();
    this.reveal(this.step - 1);
    Sound.play(sound.id);
    this.updateProgress();
    this.els.hint.classList.remove('on');
    if (this.step === CONFIG.sounds.length) {
      setTimeout(() => this.showDive(), 1800);
    }
  },

  reveal(i) {
    this.els.blocks.slice(0, i).forEach((block) => block.classList.add('dim'));

    let block = this.els.blocks[i];
    let p = block.querySelector('p');
    let text = CONFIG.sounds[i].body;
    block.classList.remove('dim');
    block.classList.add('on');

    let startTime = performance.now();
    let type = () => {
      let count = Math.min(text.length, Math.floor((performance.now() - startTime) / 1000 * 110));
      p.innerHTML = text.slice(0, count) + '<span class="rest">' + text.slice(count) + '</span>';
      if (count < text.length) requestAnimationFrame(type);
    };
    type();
  },

  updateProgress() {
    let dots = CONFIG.sounds.map((sound, i) => (i < this.step ? '●' : '○'));
    this.els.progress.textContent = '[ ' + dots.join(' ') + ' ]';
  },

  showDive() {
    this.diveReady = true;
    this.els.diveWrap.classList.add('on');
    document.documentElement.classList.remove('locked');
  },

  toDive() {
    if (!this.diveReady || this.mode !== 'landing') return;
    Sound.stop(1.2);
    this.els.dive.scrollIntoView({ behavior: 'smooth' });
  },

  toSurface() {
    if (this.mode !== 'dive') return;
    this.els.landing.scrollIntoView({ behavior: 'smooth' });
  },

  onScroll() {
    let mode = window.scrollY > window.innerHeight * 0.55 ? 'dive' : 'landing';
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'dive') {
      Dive.enter();
    } else {
      Dive.leave();
      if (this.step > 0) Sound.play(CONFIG.sounds[this.step - 1].id);
    }
  },
};

window.addEventListener('DOMContentLoaded', () => App.init());