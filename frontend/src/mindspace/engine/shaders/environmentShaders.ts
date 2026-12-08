export const SKYDOME_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const SKYDOME_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uPrimaryColor;
uniform vec3 uSecondaryColor;

varying vec3 vWorldDir;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float elevation = dir.y * 0.5 + 0.5;

  vec3 zenith = vec3(0.010, 0.015, 0.036);
  vec3 horizon = mix(vec3(0.025, 0.038, 0.080), uSecondaryColor * 0.16 + uPrimaryColor * 0.08, 0.6);
  vec3 nadir = vec3(0.008, 0.010, 0.024);

  vec3 sky = dir.y >= 0.0
    ? mix(horizon, zenith, pow(clamp(dir.y, 0.0, 1.0), 0.65))
    : mix(horizon, nadir, pow(clamp(-dir.y, 0.0, 1.0), 0.75));

  // Subtle flowing aurora/nebula ribbon
  float band = sin(dir.x * 3.5 + dir.z * 2.5 + uTime * 0.08) * cos(dir.y * 4.0 - uTime * 0.06);
  float nebula = smoothstep(0.25, 0.95, band * 0.5 + 0.5) * (1.0 - abs(dir.y) * 0.7);
  sky += mix(uSecondaryColor, uPrimaryColor, elevation) * nebula * 0.08;

  // Crisp circular procedural star dust in the upper dome
  if (dir.y > -0.05) {
    vec3 grid = dir * 145.0;
    vec3 cell = floor(grid);
    vec3 local = fract(grid) - 0.5;
    float rnd = hash31(cell);
    if (rnd > 0.986) {
      float starDist = length(local);
      float starCore = 1.0 - smoothstep(0.05, 0.36, starDist);
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + rnd * 120.0);
      float horizonFade = smoothstep(-0.05, 0.18, dir.y);
      sky += mix(vec3(0.75, 0.88, 1.0), uPrimaryColor, 0.35) * starCore * twinkle * horizonFade * 0.8;
    }
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

export const FLOOR_GRID_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FLOOR_GRID_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uRippleAge;
uniform vec3 uPrimaryColor;
uniform vec3 uAccentColor;

varying vec3 vWorldPos;

void main() {
  float dist = length(vWorldPos.xz);
  if (dist > 44.0) discard;

  // Concentric rings every 4 meters + cartesian hairlines every 2 meters
  float ring = abs(fract(dist * 0.25 - 0.5) - 0.5) / max(0.001, fwidth(dist * 0.25));
  float ringLine = 1.0 - smoothstep(0.0, 1.35, ring);

  vec2 gridUv = vWorldPos.xz * 0.5;
  vec2 gridDeriv = fwidth(gridUv);
  vec2 gridDist = abs(fract(gridUv - 0.5) - 0.5) / max(vec2(0.001), gridDeriv);
  float gridLine = 1.0 - min(min(gridDist.x, gridDist.y), 1.0);

  // Expanding cognitive directive ripple across the floor
  float rippleRadius = uRippleAge * 26.0;
  float rippleMask = exp(-pow((dist - rippleRadius) * 0.65, 2.0)) * exp(-uRippleAge * 0.9);

  float fade = (1.0 - smoothstep(14.0, 43.0, dist)) * smoothstep(1.2, 3.2, dist);
  vec3 lineColor = mix(uPrimaryColor * 0.55, uAccentColor, clamp(ringLine * 0.6 + rippleMask, 0.0, 1.0));
  float alpha = (gridLine * 0.14 + ringLine * 0.28 + rippleMask * 0.55) * fade;

  if (alpha < 0.005) discard;
  gl_FragColor = vec4(lineColor, alpha);
}
`;

export const SYNAPSE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const SYNAPSE_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uHighlight;

varying vec2 vUv;

void main() {
  float pulse = fract(vUv.x * 2.0 - uTime * uSpeed);
  float packet = smoothstep(0.0, 0.18, pulse) * (1.0 - smoothstep(0.18, 0.45, pulse));
  vec3 col = mix(uColorA, uColorB, vUv.x);
  float glow = 0.35 + packet * 1.45 + uHighlight * 0.8;
  gl_FragColor = vec4(col * glow, 0.72 + packet * 0.28);
}
`;
