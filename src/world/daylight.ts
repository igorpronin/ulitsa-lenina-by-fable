import * as THREE from 'three'

/**
 * Time-of-day palette. Everything the hour touches lives here: sky colors,
 * hemisphere/sun light, fog, window-lit fraction. Values are keyframed and
 * lerped, tuned for an overcast provincial mood — even "day" is grey; dawn
 * and dusk are cold, night is deep blue-grey (never black: lifted floor).
 */

export interface DaylightState {
  skyZenith: THREE.Color
  skyHorizon: THREE.Color
  skyHaze: THREE.Color
  fog: THREE.Color
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  sunColor: THREE.Color
  sunIntensity: number
  /** solar elevation stays low — this town lives at a high latitude */
  sunAzimuth: number
  sunElevation: number
  litFraction: number
  /** how bright the hidden sun smudge in the clouds is */
  sunGlow: number
}

interface Key {
  t: number
  skyZenith: string
  skyHorizon: string
  skyHaze: string
  fog: string
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  sunColor: string
  sunIntensity: number
  litFraction: number
  sunGlow: number
}

const KEYS: Key[] = [
  // deep night
  { t: 0, skyZenith: '#1c2027', skyHorizon: '#2c3038', skyHaze: '#262a30', fog: '#23262c', hemiSky: '#3a3f48', hemiGround: '#23252a', hemiIntensity: 0.55, sunColor: '#4a5568', sunIntensity: 0.08, litFraction: 0.4, sunGlow: 0 },
  { t: 4, skyZenith: '#20242c', skyHorizon: '#34363c', skyHaze: '#2a2d33', fog: '#282b31', hemiSky: '#424750', hemiGround: '#26282d', hemiIntensity: 0.6, sunColor: '#55606f', sunIntensity: 0.1, litFraction: 0.35, sunGlow: 0 },
  // cold dawn
  { t: 6.5, skyZenith: '#5a626b', skyHorizon: '#8f8579', skyHaze: '#6f6d66', fog: '#6c6a64', hemiSky: '#8a8e8e', hemiGround: '#4a4842', hemiIntensity: 1.2, sunColor: '#a8907a', sunIntensity: 0.35, litFraction: 0.3, sunGlow: 0.35 },
  // grey morning
  { t: 9, skyZenith: '#8e979d', skyHorizon: '#bdb9ab', skyHaze: '#98968a', fog: '#a9a598', hemiSky: '#bcc0ba', hemiGround: '#66625a', hemiIntensity: 1.9, sunColor: '#c4bba8', sunIntensity: 0.5, litFraction: 0.12, sunGlow: 0.5 },
  // the default grey afternoon
  { t: 15.5, skyZenith: '#9aa0a3', skyHorizon: '#c8c2b3', skyHaze: '#a29d90', fog: '#b7b1a2', hemiSky: '#c5c8c1', hemiGround: '#6e6a61', hemiIntensity: 2.1, sunColor: '#cfc4ae', sunIntensity: 0.6, litFraction: 0.065, sunGlow: 0.55 },
  // late warmish overcast
  { t: 18, skyZenith: '#8d8f92', skyHorizon: '#c0ac92', skyHaze: '#94897b', fog: '#a89d8c', hemiSky: '#b8b4a8', hemiGround: '#5f5a52', hemiIntensity: 1.7, sunColor: '#c9a983', sunIntensity: 0.55, litFraction: 0.2, sunGlow: 0.7 },
  // dusk
  { t: 20, skyZenith: '#4e5259', skyHorizon: '#7d6f66', skyHaze: '#5c584f', fog: '#5e5a54', hemiSky: '#6f707a', hemiGround: '#3a3a3c', hemiIntensity: 1.0, sunColor: '#8a7568', sunIntensity: 0.25, litFraction: 0.45, sunGlow: 0.25 },
  // night again
  { t: 22.5, skyZenith: '#232830', skyHorizon: '#343841', skyHaze: '#2b2f36', fog: '#2a2d33', hemiSky: '#41464f', hemiGround: '#26282c', hemiIntensity: 0.6, sunColor: '#4a5568', sunIntensity: 0.08, litFraction: 0.55, sunGlow: 0 },
  { t: 24, skyZenith: '#1c2027', skyHorizon: '#2c3038', skyHaze: '#262a30', fog: '#23262c', hemiSky: '#3a3f48', hemiGround: '#23252a', hemiIntensity: 0.55, sunColor: '#4a5568', sunIntensity: 0.08, litFraction: 0.4, sunGlow: 0 },
]

export function daylightAt(hour: number): DaylightState {
  const t = ((hour % 24) + 24) % 24
  let a = KEYS[0] as Key
  let b = KEYS[KEYS.length - 1] as Key
  for (let i = 0; i < KEYS.length - 1; i++) {
    const k0 = KEYS[i] as Key
    const k1 = KEYS[i + 1] as Key
    if (t >= k0.t && t <= k1.t) {
      a = k0
      b = k1
      break
    }
  }
  const span = b.t - a.t || 1
  const f = THREE.MathUtils.smoothstep((t - a.t) / span, 0, 1)

  const col = (ka: string, kb: string): THREE.Color => new THREE.Color(ka).lerp(new THREE.Color(kb), f)
  const num = (na: number, nb: number): number => na + (nb - na) * f

  // sun path: rises ~5h, sets ~21h, elevation peaks low (~28°)
  const dayT = THREE.MathUtils.clamp((t - 5) / 16, 0, 1)
  const sunAzimuth = Math.PI * (0.15 + 0.7 * dayT)
  const sunElevation = Math.max(0.06, Math.sin(dayT * Math.PI) * 0.5)

  return {
    skyZenith: col(a.skyZenith, b.skyZenith),
    skyHorizon: col(a.skyHorizon, b.skyHorizon),
    skyHaze: col(a.skyHaze, b.skyHaze),
    fog: col(a.fog, b.fog),
    hemiSky: col(a.hemiSky, b.hemiSky),
    hemiGround: col(a.hemiGround, b.hemiGround),
    hemiIntensity: num(a.hemiIntensity, b.hemiIntensity),
    sunColor: col(a.sunColor, b.sunColor),
    sunIntensity: num(a.sunIntensity, b.sunIntensity),
    sunAzimuth,
    sunElevation,
    litFraction: num(a.litFraction, b.litFraction),
    sunGlow: num(a.sunGlow, b.sunGlow),
  }
}
