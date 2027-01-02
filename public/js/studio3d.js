// Anyone Play — 3D Kinetic Neon Studio Engine (Portfolio 3D Pattern)
// Runs standalone without a build step via Three.js ESM CDN, with graceful 2D fallback.

const QUALITY_KEY = 'anyone_play_3d_quality';
const QUALITY_ORDER = ['high', 'eco', 'off'];
const QUALITY_LABELS = { high: '3D: Ultra', eco: '3D: Eco', off: '3D: Off' };

const reducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const isMobile =
  typeof window !== 'undefined' &&
  (window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches);

function loadQuality() {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    if (QUALITY_ORDER.includes(saved)) return saved;
  } catch {}
  if (reducedMotion) return 'eco';
  return isMobile ? 'eco' : 'high';
}

let quality = loadQuality();

const state3d = {
  scrollProgress: 0,
  scrollVelocity: 0,
  pointerX: 0,
  pointerY: 0,
  burst: 0,
  shockwave: 1.0,
  warp: 0,
};

function syncQualityButtons() {
  const label = QUALITY_LABELS[quality] || '3D';
  for (const id of ['btn-toggle-3d', 'btn-toggle-3d-gate']) {
    const btn = document.getElementById(id);
    if (btn) {
      btn.textContent = label;
      btn.setAttribute('aria-label', `Toggle 3D Graphics (${label})`);
    }
  }
  document.body.classList.toggle('studio-3d-off', quality === 'off');
}

function triggerPulse(withShockwave = true) {
  state3d.burst = 1.0;
  if (withShockwave) state3d.shockwave = 0.001;
}

function triggerWarp() {
  state3d.warp = 1.0;
  state3d.burst = Math.max(state3d.burst, 0.65);
}

// Desktop kinetic cursor halo
function initCursorHalo() {
  const halo = document.getElementById('studio-cursor-halo');
  if (!halo || reducedMotion || !window.matchMedia?.('(pointer: fine)').matches) return;

  let x = -100;
  let y = -100;
  let hx = -100;
  let hy = -100;
  let shown = false;
  let raf = 0;

  const tick = () => {
    raf = 0;
    hx += (x - hx) * 0.18;
    hy += (y - hy) * 0.18;
    halo.style.transform = `translate3d(${hx - 18}px, ${hy - 18}px, 0)`;
    if (Math.abs(x - hx) > 0.3 || Math.abs(y - hy) > 0.3) {
      raf = requestAnimationFrame(tick);
    }
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      x = e.clientX;
      y = e.clientY;
      state3d.pointerX = (x / Math.max(1, window.innerWidth)) * 2 - 1;
      state3d.pointerY = -(y / Math.max(1, window.innerHeight)) * 2 + 1;
      if (!shown) {
        shown = true;
        hx = x;
        hy = y;
        halo.style.opacity = '1';
      }
      if (!raf) raf = requestAnimationFrame(tick);
    },
    { passive: true },
  );
}

// Wire scroll velocity & interactive pulses from game UI
function bindDomInteractions() {
  let lastScroll = 0;
  let velDecayRaf = 0;

  const decayCssVel = () => {
    velDecayRaf = 0;
    const clamped = Math.max(-1, Math.min(1, state3d.scrollVelocity * 0.6));
    document.documentElement.style.setProperty('--scroll-vel', clamped.toFixed(3));
    if (Math.abs(clamped) > 0.01) {
      velDecayRaf = requestAnimationFrame(decayCssVel);
    }
  };

  const onAnyScroll = (el) => {
    const top = el ? el.scrollTop : window.scrollY;
    const max = el
      ? Math.max(1, el.scrollHeight - el.clientHeight)
      : Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    state3d.scrollProgress = Math.min(1, Math.max(0, top / max));
    state3d.scrollVelocity = (top - lastScroll) * 0.035;
    lastScroll = top;
    if (!velDecayRaf) velDecayRaf = requestAnimationFrame(decayCssVel);
  };

  window.addEventListener('scroll', () => onAnyScroll(null), { passive: true });
  const mainContent = document.querySelector('.main-content');
  if (mainContent) {
    mainContent.addEventListener('scroll', () => onAnyScroll(mainContent), { passive: true });
  }
  const roomChat = document.getElementById('room-chat');
  if (roomChat) {
    roomChat.addEventListener('scroll', () => onAnyScroll(roomChat), { passive: true });
  }

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.game-card, .btn.primary, .btn.accent, #gate-submit')) {
      triggerPulse(true);
    } else if (target.closest('.nav-btn, .login-tab')) {
      triggerWarp();
    }
  });
}

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

let activeEngine = null;

async function startThree() {
  const wrap = document.getElementById('studio-3d-wrap');
  if (!wrap || quality === 'off') return;

  try {
    const testCanvas = document.createElement('canvas');
    if (!(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'))) return;
  } catch {
    return;
  }

  let THREE;
  try {
    THREE = await import('https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js');
  } catch {
    // Offline or CDN blocked — 2D glass UI remains crisp
    return;
  }

  if (quality === 'off') return;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#03040a');
  scene.fog = new THREE.Fog('#03040a', 16, 68);

  const baseFov = isMobile ? 54 : 46;
  const camera = new THREE.PerspectiveCamera(
    baseFov,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    150,
  );
  camera.position.set(0, 1.1, 8.5);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isMobile && quality === 'high',
    powerPreference: 'high-performance',
    alpha: false,
  });
  const maxDpr = quality === 'high' ? (isMobile ? 1.5 : 2) : 1.15;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  wrap.innerHTML = '';
  wrap.appendChild(renderer.domElement);

  // Studio 3D lighting + cursor-tracking neon spotlight
  scene.add(new THREE.AmbientLight('#c7d8ff', 0.48));
  const dirLight = new THREE.DirectionalLight('#ffffff', 1.6);
  dirLight.position.set(6, 12, 9);
  scene.add(dirLight);

  const blueLight = new THREE.PointLight('#0099ff', 3.4, 34);
  blueLight.position.set(-6, 4, 4);
  scene.add(blueLight);

  const redLight = new THREE.PointLight('#ff0a37', 3.4, 34);
  redLight.position.set(6, 3, -4);
  scene.add(redLight);

  const cursorLight = new THREE.PointLight('#0099ff', 4.6, 24, 1.5);
  cursorLight.position.set(0, 1.8, 2);
  scene.add(cursorLight);

  // 1. Real-time beveled neon floor grid shader
  const gridUniforms = {
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uBurst: { value: 0 },
    uCamPos: { value: camera.position.clone() },
  };
  const gridFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140, 1, 1),
    new THREE.ShaderMaterial({
      uniforms: gridUniforms,
      transparent: true,
      depthWrite: false,
      extensions: { derivatives: true },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uScroll;
        uniform float uBurst;
        uniform vec3 uCamPos;
        varying vec3 vWorldPos;
        void main() {
          vec2 coord = vWorldPos.xz * 0.42;
          vec2 cellUv = fract(coord) - 0.5;
          vec2 fw = fwidth(coord);
          float edgeDist = min(abs(0.5 - abs(cellUv.x)), abs(0.5 - abs(cellUv.y)));
          float seam = 1.0 - smoothstep(0.0, max(fw.x, fw.y) * 2.2 + 0.018, edgeDist);
          float bevel = smoothstep(0.49, 0.41, max(abs(cellUv.x), abs(cellUv.y)));

          vec2 bevelDir = sign(cellUv) * smoothstep(0.36, 0.49, abs(cellUv));
          vec3 tileN = normalize(vec3(-bevelDir.x * 0.65, 1.0, -bevelDir.y * 0.65));
          vec3 viewDir = normalize(uCamPos - vWorldPos);
          vec3 lightDir = normalize(vec3(0.45, 0.85, 0.35));
          float spec = pow(max(dot(tileN, normalize(lightDir + viewDir)), 0.0), 26.0);

          float wave = sin(vWorldPos.z * 0.24 + uTime * 1.6 - uScroll * 18.0) * 0.5 + 0.5;
          float pulse = pow(wave, 4.0);
          vec3 neonRed = vec3(1.0, 0.04, 0.22);
          vec3 neonBlue = vec3(0.0, 0.62, 1.0);
          vec3 neonCol = mix(neonBlue, neonRed, sin(vWorldPos.x * 0.14 + uTime * 0.45) * 0.5 + 0.5);

          vec3 tileBody = vec3(0.025, 0.032, 0.065) * bevel + mix(neonBlue, vec3(1.0), 0.45) * spec * 0.26;
          vec3 seamCol = neonCol * (0.7 + 0.95 * pulse + uBurst * 0.65);
          vec3 col = mix(tileBody, seamCol, seam);
          float fade = smoothstep(62.0, 5.0, length(vWorldPos.xz - vec2(0.0, uCamPos.z - 8.0)));
          gl_FragColor = vec4(col, (0.55 * bevel + seam * 0.95) * fade);
        }
      `,
    }),
  );
  gridFloor.rotation.x = -Math.PI / 2;
  gridFloor.position.set(0, -2.85, -14);
  scene.add(gridFloor);

  // 2. Real 3D undulating floor cubes (InstancedMesh)
  const cols = isMobile ? 10 : 14;
  const rows = isMobile ? 10 : 14;
  const tileStep = 2.5;
  const floorCubes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshPhysicalMaterial({
      color: '#070b18',
      metalness: 0.9,
      roughness: 0.16,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    cols * rows,
  );
  floorCubes.frustumCulled = false;
  scene.add(floorCubes);

  // 3. Floor shockwave ring shader
  const shockUniforms = { uProgress: { value: 1.0 } };
  const shockMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(32, 32),
    new THREE.ShaderMaterial({
      uniforms: shockUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          if (uProgress <= 0.0 || uProgress >= 1.0) discard;
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float targetR = mix(0.06, 0.95, uProgress);
          float ring = exp(-abs(r - targetR) * 34.0);
          float fade = (1.0 - uProgress) * (1.0 - smoothstep(0.85, 1.0, r));
          vec3 col = mix(vec3(0.0, 0.62, 1.0), vec3(1.0, 0.04, 0.22), 0.5 + 0.5 * sin(atan(p.y, p.x) * 3.0 + uProgress * 8.0));
          gl_FragColor = vec4(col * 1.8, ring * fade);
        }
      `,
    }),
  );
  shockMesh.rotation.x = -Math.PI / 2;
  shockMesh.position.set(0, -2.74, -4);
  scene.add(shockMesh);

  // 4. Real bright white astronomical stars with 4-point diffraction spikes
  const starCount = quality === 'high' ? (isMobile ? 750 : 1650) : 500;
  const sPos = new Float32Array(starCount * 3);
  const sScale = new Float32Array(starCount);
  const sPhase = new Float32Array(starCount);
  const sTemp = new Float32Array(starCount);
  const randStar = seeded(77);
  for (let i = 0; i < starCount; i++) {
    sPos[i * 3] = (randStar() - 0.5) * 46;
    sPos[i * 3 + 1] = -1.5 + randStar() * 18;
    sPos[i * 3 + 2] = 16 - randStar() * 120;
    sScale[i] = 0.75 + Math.pow(randStar(), 2.8) * 3.8;
    sPhase[i] = randStar() * Math.PI * 2;
    sTemp[i] = randStar();
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aScale', new THREE.BufferAttribute(sScale, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  starGeo.setAttribute('aTemp', new THREE.BufferAttribute(sTemp, 1));

  const starUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uScrollVel: { value: 0 },
    uWarp: { value: 0 },
  };
  const stars = new THREE.Points(
    starGeo,
    new THREE.ShaderMaterial({
      uniforms: starUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aScale; attribute float aPhase; attribute float aTemp;
        uniform float uTime; uniform float uPixelRatio; uniform float uScrollVel; uniform float uWarp;
        varying float vTemp; varying float vAlpha; varying float vSize; varying float vSpeed;
        void main() {
          vTemp = aTemp;
          float speed = clamp(abs(uScrollVel) * 2.5 + uWarp * 1.6, 0.0, 2.2);
          vSpeed = speed;
          vec3 pos = position;
          pos.y += sin(uTime * 0.4 + aPhase) * 0.22;
          pos.x += cos(uTime * 0.28 + aPhase * 1.3) * 0.16;
          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPos;
          float depth = max(1.2, -mvPos.z);
          float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + aPhase * 3.0);
          float size = aScale * uPixelRatio * (68.0 / depth) * (1.0 + speed * 0.75) * twinkle;
          vSize = size;
          gl_PointSize = clamp(size, 1.2, 52.0);
          vAlpha = smoothstep(80.0, 6.0, depth) * (0.65 + 0.35 * twinkle + speed * 0.3);
        }
      `,
      fragmentShader: `
        varying float vTemp; varying float vAlpha; varying float vSize; varying float vSpeed;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          vec2 stretched = vec2(p.x, p.y / (1.0 + vSpeed * 0.75));
          float d = length(stretched);
          if (d > 0.5) discard;
          float boxFade = smoothstep(0.5, 0.38, max(abs(p.x), abs(p.y)));
          float core = exp(-d * 19.0);
          float halo = exp(-d * 6.2) * 0.42;
          float spikeH = exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 6.5);
          float spikeV = exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 5.0);
          float spikes = (spikeH + spikeV) * (0.4 + vSpeed * 0.55) * smoothstep(4.5, 13.0, vSize + vSpeed * 7.0);
          float intensity = clamp(core + halo + spikes, 0.0, 1.0) * boxFade;
          vec3 starCol = vTemp < 0.5
            ? mix(vec3(0.88, 0.95, 1.0), vec3(1.0), vTemp * 2.0)
            : mix(vec3(1.0), vec3(1.0, 0.96, 0.9), (vTemp - 0.5) * 2.0);
          gl_FragColor = vec4(starCol * (1.28 + core * 1.2 + vSpeed * 0.6), intensity * vAlpha);
        }
      `,
    }),
  );
  stars.frustumCulled = false;
  scene.add(stars);

  // 5. Real 3D floating background shapes (Cubes, Chrome Spheres, Neon Torus Rings, Octahedron Crystals)
  function makeList(count, seed, minS, maxS) {
    const r = seeded(seed);
    const list = [];
    for (let i = 0; i < count; i++) {
      const side = r() > 0.5 ? 1 : -1;
      const lane = r();
      const x = lane < 0.72 ? side * (4.4 + r() * 11.5) : (r() - 0.5) * 14.0;
      const y = lane < 0.72 ? -1.4 + r() * 8.2 : 3.4 + r() * 5.2;
      const z = 4 - r() * 90;
      list.push({
        x,
        y,
        z,
        scale: minS + r() * (maxS - minS),
        phase: r() * Math.PI * 2,
        rx: (r() - 0.5) * 1.4,
        ry: (r() - 0.5) * 1.4,
        rz: (r() - 0.5) * 1.2,
        orbitR: 0.28 + r() * 0.65,
      });
    }
    return list;
  }

  const shapeCounts = isMobile
    ? { cubes: 18, spheres: 16, rings: 14, crystals: 14 }
    : { cubes: 38, spheres: 32, rings: 26, crystals: 28 };

  const cubeList = makeList(shapeCounts.cubes, 101, 0.26, 0.72);
  const sphereList = makeList(shapeCounts.spheres, 202, 0.22, 0.58);
  const ringList = makeList(shapeCounts.rings, 303, 0.34, 0.92);
  const crystalList = makeList(shapeCounts.crystals, 404, 0.24, 0.62);

  const cubesMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshPhysicalMaterial({ color: '#0f172e', emissive: '#0066cc', emissiveIntensity: 0.48, metalness: 0.9, roughness: 0.14, clearcoat: 1 }),
    shapeCounts.cubes,
  );
  const spheresMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.62, 18, 18),
    new THREE.MeshPhysicalMaterial({ color: '#162244', emissive: '#0099ff', emissiveIntensity: 0.58, metalness: 0.95, roughness: 0.08, clearcoat: 1 }),
    shapeCounts.spheres,
  );
  const ringsMesh = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.72, 0.14, 14, 34),
    new THREE.MeshPhysicalMaterial({ color: '#240814', emissive: '#ff0a37', emissiveIntensity: 0.9, metalness: 0.85, roughness: 0.16, clearcoat: 1 }),
    shapeCounts.rings,
  );
  const crystalsMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.75, 0),
    new THREE.MeshPhysicalMaterial({ color: '#1b0d1f', emissive: '#ff244d', emissiveIntensity: 0.72, metalness: 0.88, roughness: 0.12, clearcoat: 1 }),
    shapeCounts.crystals,
  );
  [cubesMesh, spheresMesh, ringsMesh, crystalsMesh].forEach((m) => {
    m.frustumCulled = false;
    scene.add(m);
  });

  // 6. Central 3D Party Gyroscope Portal behind the app shell
  const portalGroup = new THREE.Group();
  portalGroup.position.set(0, 0.8, -10.5);
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.2, 0.06, 16, 96),
    new THREE.MeshStandardMaterial({ color: '#0099ff', emissive: '#0099ff', emissiveIntensity: 1.4 }),
  );
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.2, 0.048, 16, 96),
    new THREE.MeshStandardMaterial({ color: '#ff0a37', emissive: '#ff0a37', emissiveIntensity: 1.5 }),
  );
  const portalCore = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.1, 1),
    new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#0099ff', emissiveIntensity: 0.9, wireframe: true }),
  );
  portalGroup.add(outerRing, innerRing, portalCore);
  scene.add(portalGroup);

  const dummy = new THREE.Object3D();
  const cBlue = new THREE.Color('#0099ff');
  const cRed = new THREE.Color('#ff0a37');
  const cTmp = new THREE.Color();
  const cursorTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3(0, 0.4, -8);

  let rafId = 0;
  let lastTs = performance.now();
  let elapsed = 0;
  let spinAccum = 0;
  let stopped = false;

  const onResize = () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize, { passive: true });

  const renderFrame = (now) => {
    if (stopped) return;
    rafId = requestAnimationFrame(renderFrame);
    if (document.hidden) {
      lastTs = now;
      return;
    }

    const dt = reducedMotion ? 0 : Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    elapsed += dt;

    state3d.burst = Math.max(0, state3d.burst - dt * 1.4);
    state3d.warp = Math.max(0, state3d.warp - dt * 1.6);
    state3d.scrollVelocity *= Math.exp(-5.5 * Math.max(0.008, dt));
    if (state3d.shockwave < 1.0) {
      state3d.shockwave = Math.min(1.0, state3d.shockwave + dt * 1.15);
    }

    const camZ = 8.5 - state3d.scrollProgress * 22.0;
    const camX = state3d.pointerX * (isMobile ? 0.25 : 0.75);
    const camY = 1.1 + state3d.pointerY * (isMobile ? 0.15 : 0.45);
    camera.position.x += (camX - camera.position.x) * 0.08;
    camera.position.y += (camY - camera.position.y) * 0.08;
    camera.position.z += (camZ - camera.position.z) * 0.08;
    lookTarget.set(0, 0.35, camera.position.z - 15);
    camera.lookAt(lookTarget);

    if (!reducedMotion) {
      const speedWarp = Math.min(1.1, Math.abs(state3d.scrollVelocity) * 0.8);
      const totalWarp = Math.max(state3d.warp, speedWarp);
      const targetFov = baseFov + totalWarp * 18;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * 0.16;
        camera.updateProjectionMatrix();
      }
      camera.rotation.z += Math.max(-0.05, Math.min(0.05, -state3d.pointerX * 0.025 + state3d.scrollVelocity * 0.012));
    }

    // Update shaders
    gridUniforms.uTime.value = elapsed;
    gridUniforms.uScroll.value = state3d.scrollProgress;
    gridUniforms.uBurst.value = state3d.burst;
    gridUniforms.uCamPos.value.copy(camera.position);
    gridFloor.position.z = camera.position.z - 14;

    shockUniforms.uProgress.value = state3d.shockwave;
    shockMesh.position.z = camera.position.z - 10;

    starUniforms.uTime.value = elapsed;
    starUniforms.uScrollVel.value += (state3d.scrollVelocity - starUniforms.uScrollVel.value) * 0.2;
    starUniforms.uWarp.value = state3d.warp;

    // Cursor light sweep
    cursorTarget.set(state3d.pointerX * 7, 1.8 + state3d.pointerY * 2.8, camera.position.z - 6);
    cursorLight.position.lerp(cursorTarget, 0.14);
    cTmp.copy(cBlue).lerp(cRed, Math.min(1, Math.max(0, state3d.pointerX * 0.5 + 0.5)));
    cursorLight.color.copy(cTmp);

    // Portal rotation
    portalGroup.position.z = camera.position.z - 19;
    const pBoost = 1 + state3d.burst * 3.0 + Math.abs(state3d.scrollVelocity) * 1.4;
    outerRing.rotation.z += dt * 0.32 * pBoost;
    outerRing.rotation.x += dt * 0.16 * pBoost;
    innerRing.rotation.z -= dt * 0.52 * pBoost;
    innerRing.rotation.y += dt * 0.28 * pBoost;
    portalCore.rotation.y += dt * 0.55 * pBoost;

    // Undulating 3D floor cubes
    const snapZ = Math.round((camera.position.z - 14) / tileStep) * tileStep;
    const scrollWave = state3d.scrollProgress * 24.0;
    const velBoost = Math.min(1.5, Math.abs(state3d.scrollVelocity) * 0.85);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      const wz = snapZ + (r - rows / 2) * tileStep;
      for (let c = 0; c < cols; c++) {
        const wx = (c - (cols - 1) / 2) * tileStep;
        const edgeMask = Math.min(1, Math.max(0.18, (Math.abs(wx) - 1.8) * 0.16));
        const w1 = Math.sin(wx * 0.42 + wz * 0.35 + elapsed * 1.4 - scrollWave);
        const w2 = Math.cos(wz * 0.25 - elapsed * 0.9 + scrollWave * 0.7);
        const h = (0.28 + (0.5 + 0.5 * w1 * w2) * (0.9 + velBoost + state3d.burst * 0.8)) * edgeMask;
        dummy.position.set(wx, -2.95 + h * 0.5, wz);
        dummy.scale.set(tileStep * 0.84, Math.max(0.14, h), tileStep * 0.84);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        floorCubes.setMatrixAt(idx++, dummy.matrix);
      }
    }
    floorCubes.instanceMatrix.needsUpdate = true;

    // Floating 3D background shapes
    const scrollBoost = Math.min(4.2, Math.abs(state3d.scrollVelocity) * 2.2);
    spinAccum += dt * (0.55 + scrollBoost * 2.2);
    const surge = state3d.scrollProgress * 12.0 + spinAccum;

    const updateShapes = (mesh, list, mul) => {
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const w = Math.sin(elapsed * 0.9 + it.phase + state3d.scrollProgress * 10);
        const w2 = Math.cos(elapsed * 0.7 + it.phase * 1.4 + state3d.scrollProgress * 8);
        dummy.position.set(
          it.x + w2 * it.orbitR,
          it.y + w * (it.orbitR + scrollBoost * 0.12),
          it.z + Math.sin(state3d.scrollProgress * Math.PI * 4 + it.phase) * 1.4,
        );
        dummy.rotation.set(
          it.rx * surge * mul + it.phase,
          it.ry * surge * mul + it.phase * 0.7,
          it.rz * surge * mul,
        );
        const pulse = 1 + 0.15 * Math.sin(elapsed * 1.8 + it.phase) + scrollBoost * 0.06 + state3d.burst * 0.14;
        dummy.scale.setScalar(it.scale * pulse);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    updateShapes(cubesMesh, cubeList, 1.0);
    updateShapes(spheresMesh, sphereList, 1.0);
    updateShapes(ringsMesh, ringList, 0.75);
    updateShapes(crystalsMesh, crystalList, 1.1);

    renderer.render(scene, camera);
  };

  rafId = requestAnimationFrame(renderFrame);

  activeEngine = () => {
    stopped = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    renderer.dispose();
    wrap.innerHTML = '';
  };
}

function cycleQuality() {
  const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(quality) + 1) % QUALITY_ORDER.length];
  quality = next;
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {}
  syncQualityButtons();
  if (activeEngine) {
    activeEngine();
    activeEngine = null;
  }
  if (quality !== 'off') startThree();
}

function init() {
  syncQualityButtons();
  initCursorHalo();
  bindDomInteractions();

  for (const id of ['btn-toggle-3d', 'btn-toggle-3d-gate']) {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', cycleQuality);
  }

  startThree();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
