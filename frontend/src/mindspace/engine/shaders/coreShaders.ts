import { SIMPLEX_NOISE_3D_GLSL } from './commonNoise.glsl';

export const CORE_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uPulseRate;
uniform float uStateEnergy;
uniform float uSpeakWave;
uniform float uCreateBurst;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vDisplacement;
varying vec3 vLocalPos;

${SIMPLEX_NOISE_3D_GLSL}

void main() {
  vLocalPos = position;

  float t = uTime * (0.55 + uPulseRate * 0.45);
  float n1 = snoise(position * 1.45 + vec3(0.0, t * 0.7, t * 0.4));
  float n2 = snoise(position * 3.1 - vec3(t * 0.9, 0.0, t * 0.6)) * 0.45;
  float harmonic = sin(position.y * 5.0 + uTime * 7.5) * uSpeakWave * 0.14;

  float amp = 0.08 + uStateEnergy * 0.16 + uCreateBurst * 0.24;
  float disp = (n1 + n2) * amp + harmonic;
  vDisplacement = disp;

  vec3 displaced = position + normal * disp;
  vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const CORE_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uPrimaryColor;
uniform vec3 uSecondaryColor;
uniform vec3 uAccentColor;
uniform float uStateEnergy;
uniform float uHoverBoost;
uniform float uCreateBurst;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vDisplacement;
varying vec3 vLocalPos;

void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndv = clamp(dot(viewDir, normalize(vWorldNormal)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 2.35);

  float band = 0.5 + 0.5 * sin(vLocalPos.y * 6.0 - uTime * 2.8 + vDisplacement * 9.0);
  float crest = smoothstep(0.02, 0.22, abs(vDisplacement));

  vec3 baseMix = mix(uSecondaryColor * 0.42, uPrimaryColor, band * 0.75 + 0.25);
  vec3 energyColor = mix(baseMix, uAccentColor, crest * 0.65 + fresnel * 0.8);

  float hdrBoost = 1.05 + fresnel * (1.25 + uStateEnergy * 0.75 + uHoverBoost * 0.6) + uCreateBurst * 1.4;
  vec3 finalColor = energyColor * hdrBoost;

  gl_FragColor = vec4(finalColor, 1.0);
}
`;
