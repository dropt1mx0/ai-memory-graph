export const BLOOM_COMPOSITE_SHADER = {
  uniforms: {
    baseTexture: { value: null },
    bloomTexture: { value: null },
    uBloomStrength: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D baseTexture;
    uniform sampler2D bloomTexture;
    uniform float uBloomStrength;

    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(baseTexture, vUv);
      vec4 bloom = texture2D(bloomTexture, vUv);
      gl_FragColor = vec4(base.rgb + bloom.rgb * uBloomStrength, base.a);
    }
  `,
};
