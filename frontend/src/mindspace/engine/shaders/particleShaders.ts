import { SIMPLEX_NOISE_3D_GLSL } from './commonNoise.glsl';

export const PARTICLE_VERTEX_SHADER = /* glsl */ `
attribute vec3 aSeed;
attribute float aRadius;
attribute float aSpeedScale;
attribute float aSize;

uniform float uTime;
uniform float uPixelRatio;
uniform float uFlowSpeed;
uniform float uTurbulence;
uniform float uThinkingFactor;
uniform float uCreationPulse;

varying float vBand;
varying float vEnergy;

${SIMPLEX_NOISE_3D_GLSL}

void main() {
  float angularVelocity = (uFlowSpeed * aSpeedScale * (1.0 + uThinkingFactor * 1.65)) / (0.65 + 0.14 * aRadius);
  float angle = aSeed.x + uTime * angularVelocity;

  // Slightly tighten spiral radius during deep 'thinking' state
  float radius = mix(aRadius, aRadius * 0.78 + 1.2, uThinkingFactor * 0.6);

  // Outward shockwave ripple when creating new memory nodes
  float waveFront = uCreationPulse * 30.0;
  float shockMask = exp(-pow((aRadius - waveFront) * 0.45, 2.0)) * sin(uCreationPulse * 3.14159);
  radius += shockMask * 1.8;

  float verticalWave = sin(angle * 2.0 + aSeed.z * 6.2831 + uTime * 0.7) * (0.8 + aSeed.y * 2.2);
  vec3 basePos = vec3(
    cos(angle) * radius,
    2.6 + aSeed.y * 5.8 + verticalWave * 0.45,
    sin(angle) * radius
  );

  // GPU curl-like 3D simplex turbulence
  vec3 noiseCoord = basePos * 0.14 + vec3(uTime * 0.18, -uTime * 0.12, uTime * 0.15);
  vec3 drift = vec3(
    snoise(noiseCoord),
    snoise(noiseCoord + vec3(31.4, 17.2, 5.8)),
    snoise(noiseCoord + vec3(11.1, 47.7, 23.3))
  ) * (uTurbulence * (0.55 + uThinkingFactor * 0.85));

  vec3 worldPos = basePos + drift;
  vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);

  vBand = fract(aSeed.z + angle * 0.15915);
  vEnergy = clamp(0.45 + shockMask * 1.5 + uThinkingFactor * 0.55, 0.0, 2.0);

  float pointSize = aSize * uPixelRatio * (1.0 + shockMask * 1.15) * (95.0 / max(1.0, -mvPosition.z));
  gl_PointSize = clamp(pointSize, 1.2, 22.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

export const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uPrimaryColor;
uniform vec3 uSecondaryColor;
uniform vec3 uAccentColor;

varying float vBand;
varying float vEnergy;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float dist2 = dot(centered, centered);
  if (dist2 > 0.25) discard;

  float coreGlow = exp(-dist2 * 14.0);
  vec3 tint = mix(uSecondaryColor, uPrimaryColor, smoothstep(0.15, 0.85, vBand));
  tint = mix(tint, uAccentColor, smoothstep(0.65, 1.5, vEnergy) * 0.75);

  float alpha = coreGlow * (0.48 + vEnergy * 0.22);
  gl_FragColor = vec4(tint * (0.85 + vEnergy * 0.55), alpha);
}
`;
