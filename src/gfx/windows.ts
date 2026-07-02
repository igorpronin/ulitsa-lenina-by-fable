import * as THREE from 'three'

/**
 * All windows in town render as ONE merged quad mesh with a custom shader.
 * The shader draws frame, glass, curtains and the lit/dark state per window
 * from vertex attributes — full per-window variation in a single draw call.
 */

export type Facing = '+x' | '-x' | '+z' | '-z'

export interface WindowSpot {
  /** center of the window pane */
  x: number
  y: number
  z: number
  w: number
  h: number
  facing: Facing
  /** 0 = dark, 1 = lit (values between dim it) */
  lit: number
  /** stable per-window random, drives curtain/tone variation */
  seed: number
  /** frame paint tone 0 (grimy) … 1 (freshly painted) */
  frameTone: number
}

const VERT = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec3 aData; // lit, seed, frameTone
  varying vec2 vUv;
  varying vec3 vData;
  void main() {
    vUv = uv;
    vData = aData;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const FRAG = /* glsl */ `
  #include <fog_pars_fragment>
  varying vec2 vUv;
  varying vec3 vData;
  uniform vec3 uSkyReflect;
  uniform vec3 uGlassDark;
  uniform vec3 uLitWarm;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    float lit = vData.x;
    float seed = vData.y;
    float frameTone = vData.z;

    // frame border + a center cross bar (double casement)
    float bw = 0.085;
    bool frame =
      vUv.x < bw || vUv.x > 1.0 - bw || vUv.y < bw || vUv.y > 1.0 - bw ||
      abs(vUv.x - 0.5) < bw * 0.45;

    vec3 col;
    if (frame) {
      // faded painted wood, grimier at the bottom
      vec3 paint = mix(vec3(0.52, 0.50, 0.45), vec3(0.80, 0.78, 0.72), frameTone);
      paint *= 0.85 + 0.15 * vUv.y;
      // constants are display-space; output is linear (graded later)
      col = paint * paint * 0.42;
    } else {
      // glass: vertical reflection gradient of the overcast sky
      float g = smoothstep(0.0, 1.0, vUv.y);
      vec3 glass = mix(uGlassDark, uSkyReflect, 0.22 + 0.4 * g);
      // per-window tone scatter
      glass *= 0.5 + 0.32 * hash(vec2(seed, 1.7));

      // curtains: some windows have a lighter cloth band behind the glass
      float curtainKind = hash(vec2(seed, 3.1));
      if (curtainKind > 0.62) {
        float fold = 0.85 + 0.15 * sin(vUv.x * 40.0 + seed * 20.0);
        vec3 cloth = mix(vec3(0.62, 0.58, 0.50), vec3(0.55, 0.58, 0.52), hash(vec2(seed, 4.9)));
        float cover = smoothstep(0.35, 0.9, vUv.y) * 0.8;
        glass = mix(glass, cloth * fold, cover);
      }

      // lit interior: warm glow, brighter towards the middle
      vec3 warm = uLitWarm * (0.85 + 0.3 * hash(vec2(seed, 9.3)));
      float core = 1.0 - length((vUv - vec2(0.5, 0.45)) * vec2(1.4, 1.8));
      col = mix(glass, warm * (0.75 + 0.45 * max(core, 0.0)), lit);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`

export interface WindowMood {
  skyReflect?: THREE.Color
}

export function buildWindowsMesh(spots: readonly WindowSpot[], mood: WindowMood = {}): THREE.Mesh {
  const n = spots.length
  const positions = new Float32Array(n * 4 * 3)
  const uvs = new Float32Array(n * 4 * 2)
  const data = new Float32Array(n * 4 * 3)
  const indices = new Uint32Array(n * 6)

  spots.forEach((s, i) => {
    const hw = s.w / 2
    const hh = s.h / 2
    // corner order: bottom-left, bottom-right, top-right, top-left (from outside)
    let corners: Array<[number, number, number]>
    switch (s.facing) {
      case '+x':
        corners = [
          [s.x, s.y - hh, s.z + hw],
          [s.x, s.y - hh, s.z - hw],
          [s.x, s.y + hh, s.z - hw],
          [s.x, s.y + hh, s.z + hw],
        ]
        break
      case '-x':
        corners = [
          [s.x, s.y - hh, s.z - hw],
          [s.x, s.y - hh, s.z + hw],
          [s.x, s.y + hh, s.z + hw],
          [s.x, s.y + hh, s.z - hw],
        ]
        break
      case '+z':
        corners = [
          [s.x - hw, s.y - hh, s.z],
          [s.x + hw, s.y - hh, s.z],
          [s.x + hw, s.y + hh, s.z],
          [s.x - hw, s.y + hh, s.z],
        ]
        break
      case '-z':
        corners = [
          [s.x + hw, s.y - hh, s.z],
          [s.x - hw, s.y - hh, s.z],
          [s.x - hw, s.y + hh, s.z],
          [s.x + hw, s.y + hh, s.z],
        ]
        break
    }
    const uvCorners: Array<[number, number]> = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    for (let c = 0; c < 4; c++) {
      const corner = corners[c] as [number, number, number]
      const vi = (i * 4 + c) * 3
      positions[vi] = corner[0]
      positions[vi + 1] = corner[1]
      positions[vi + 2] = corner[2]
      const ui = (i * 4 + c) * 2
      const uvC = uvCorners[c] as [number, number]
      uvs[ui] = uvC[0]
      uvs[ui + 1] = uvC[1]
      data[vi] = s.lit
      data[vi + 1] = s.seed
      data[vi + 2] = s.frameTone
    }
    const base = i * 4
    const ii = i * 6
    indices[ii] = base
    indices[ii + 1] = base + 1
    indices[ii + 2] = base + 2
    indices[ii + 3] = base
    indices[ii + 4] = base + 2
    indices[ii + 5] = base + 3
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setAttribute('aData', new THREE.BufferAttribute(data, 3))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSkyReflect: { value: (mood.skyReflect ?? new THREE.Color('#a8a89e')).clone() },
        uGlassDark: { value: new THREE.Color('#31353a') },
        uLitWarm: { value: new THREE.Color('#c39a63') },
      },
    ]),
    fog: true,
  })

  return new THREE.Mesh(geo, mat)
}
