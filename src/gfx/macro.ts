import * as THREE from 'three'

/**
 * Injects a world-space value-noise brightness modulation into any built-in
 * material. Breaks up texture tiling at street scale and adds large, soft
 * wear variation — the difference between "tiled floor" and "old ground".
 */
export function addMacroWear(
  mat: THREE.Material,
  opts: { scale?: number; amount?: number } = {},
): void {
  const scale = opts.scale ?? 0.035
  const amount = opts.amount ?? 0.3

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vMacroWorldPos;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vMacroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vMacroWorldPos;
         float macroHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float macroNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(macroHash(i), macroHash(i + vec2(1.0, 0.0)), u.x),
             mix(macroHash(i + vec2(0.0, 1.0)), macroHash(i + vec2(1.0, 1.0)), u.x),
             u.y);
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           vec2 mp = vMacroWorldPos.xz * ${scale.toFixed(5)};
           float mn = macroNoise(mp) * 0.65 + macroNoise(mp * 3.7) * 0.35;
           diffuseColor.rgb *= 1.0 - ${amount.toFixed(3)} * 0.5 + ${amount.toFixed(3)} * mn;
         }`,
      )
  }
}
