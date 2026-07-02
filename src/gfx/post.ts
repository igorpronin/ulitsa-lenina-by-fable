import * as THREE from 'three'

/**
 * The filmic grade — where the "faded photograph" look happens.
 * Scene renders into a multisampled target, then one fullscreen pass:
 *   lifted blacks, gentle S-curve, warm-cool split toning, slight
 *   desaturation, vignette, animated grain.
 */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform float uTime;
  uniform vec2 uResolution;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  // linear → sRGB (the offscreen target stays linear; encode here)
  vec3 toSrgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  void main() {
    vec3 c = toSrgb(texture2D(tScene, vUv).rgb);

    // gentle S-curve with a lifted toe: shadows never reach black
    vec3 lifted = c * c * (3.0 - 2.0 * c);              // smooth contrast
    c = mix(c, lifted, 0.45);
    c = c * 0.94 + vec3(0.042, 0.040, 0.038);           // lift the floor

    // warm-cool split toning: cool shadows, warm lights (16mm feel)
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 cool = vec3(-0.012, 0.002, 0.018);
    vec3 warm = vec3(0.020, 0.008, -0.016);
    c += mix(cool, warm, smoothstep(0.2, 0.75, lum));

    // fade: slight desaturation
    c = mix(c, vec3(lum), 0.10);

    // vignette
    vec2 q = vUv - 0.5;
    float vig = 1.0 - dot(q, q) * 0.55;
    c *= vig;

    // grain: animated, stronger in the shadows
    float g = hash(vUv * uResolution + vec2(mod(uTime, 64.0) * 37.0));
    c += (g - 0.5) * 0.028 * (1.0 - lum * 0.6);

    // guard rails: never crush, never blow
    c = clamp(c, vec3(0.03), vec3(0.985));

    gl_FragColor = vec4(c, 1.0);
  }
`

export class GradePass {
  private target: THREE.WebGLRenderTarget
  private readonly quadScene: THREE.Scene
  private readonly quadCamera: THREE.OrthographicCamera
  private readonly uniforms: Record<string, THREE.IUniform>

  constructor(renderer: THREE.WebGLRenderer) {
    const size = renderer.getSize(new THREE.Vector2())
    const pr = renderer.getPixelRatio()
    this.target = this.makeTarget(size.x * pr, size.y * pr)

    this.uniforms = {
      tScene: { value: this.target.texture },
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(size.x * pr, size.y * pr) },
    }

    this.quadScene = new THREE.Scene()
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const geo = new THREE.PlaneGeometry(2, 2)
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    })
    this.quadScene.add(new THREE.Mesh(geo, mat))
  }

  private makeTarget(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)), {
      // 2× MSAA: visually enough with the film grain on top, and the
      // offscreen target is already DPR-scaled — keep the iGPU budget safe
      samples: 2,
    })
  }

  resize(renderer: THREE.WebGLRenderer): void {
    const size = renderer.getSize(new THREE.Vector2())
    const pr = renderer.getPixelRatio()
    this.target.dispose()
    this.target = this.makeTarget(size.x * pr, size.y * pr)
    this.uniforms['tScene'] = { value: this.target.texture }
    ;(this.uniforms['uResolution'] as THREE.IUniform<THREE.Vector2>).value.set(size.x * pr, size.y * pr)
    // material uniform object identity: refresh reference
    const mesh = this.quadScene.children[0] as THREE.Mesh
    const mat = mesh.material as THREE.ShaderMaterial
    mat.uniforms['tScene'] = this.uniforms['tScene'] as THREE.IUniform
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    ;(this.uniforms['uTime'] as THREE.IUniform<number>).value = time
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(this.quadScene, this.quadCamera)
  }
}
