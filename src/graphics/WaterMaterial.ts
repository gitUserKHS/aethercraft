import * as THREE from 'three';

export interface WaterUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uSkyTop: THREE.IUniform<THREE.Color>;
  uSkyHorizon: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFogNear: THREE.IUniform<number>;
  uFogFar: THREE.IUniform<number>;
  uDayFactor: THREE.IUniform<number>;
}

export function createWaterMaterial(): { material: THREE.ShaderMaterial; uniforms: WaterUniforms } {
  const uniforms: WaterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.5, 0.4, -0.7).normalize() },
    uSunColor: { value: new THREE.Color('#ffd39e') },
    uSkyTop: { value: new THREE.Color('#4d8fd6') },
    uSkyHorizon: { value: new THREE.Color('#f7b887') },
    uFogColor: { value: new THREE.Color('#d8b89f') },
    uFogNear: { value: 36 },
    uFogFar: { value: 78 },
    uDayFactor: { value: 0.7 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
    vertexShader: /* glsl */ `
attribute vec3 aLight;
attribute float aShore;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vLight;
varying float vShore;

void main() {
  vLight = aLight;
  vShore = aShore;
  vNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);

  vec4 wp = modelMatrix * vec4(position, 1.0);
  if (normal.y > 0.5) {
    float wave1 = sin(wp.x * 1.45 + uTime * 2.1) * 0.032;
    float wave2 = cos(wp.z * 1.75 - uTime * 1.75 + wp.x * 0.6) * 0.025;
    wp.y += (wave1 + wave2) * (1.0 - aShore * 0.45);
  }
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uDayFactor;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vLight;
varying float vShore;

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 0.0001);

  float wx = vWorldPos.x;
  float wz = vWorldPos.z;
  float dx = cos(wx * 2.4 + uTime * 2.3) * 0.085 + cos((wx + wz) * 3.8 - uTime * 2.9) * 0.045;
  float dz = sin(wz * 2.6 - uTime * 2.0) * 0.085 + sin((wx - wz) * 4.1 + uTime * 2.5) * 0.045;
  vec3 N = normalize(vNormal + vec3(-dx, 0.0, -dz));

  float ndotv = clamp(dot(N, V), 0.02, 1.0);
  float fresnel = pow(1.0 - ndotv, 4.2) * 0.72 + 0.06;

  vec3 R = reflect(-V, N);
  float reflUp = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 skyRefl = mix(uSkyHorizon, uSkyTop, smoothstep(0.35, 0.92, reflUp));

  vec3 deepTint = mix(vec3(0.02, 0.09, 0.16), vec3(0.04, 0.36, 0.48), uDayFactor);
  vec3 shallowTint = mix(vec3(0.05, 0.22, 0.28), vec3(0.16, 0.74, 0.76), uDayFactor);
  vec3 waterBody = mix(deepTint, shallowTint, clamp(vShore * 0.85 + 0.24, 0.0, 1.0));

  float blk = clamp(vLight.z, 0.0, 1.0);
  waterBody += vec3(1.0, 0.65, 0.28) * (blk * blk * 0.55);

  vec3 color = mix(waterBody, skyRefl, fresnel);

  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 190.0);
  float broadSpec = pow(max(dot(N, H), 0.0), 28.0);
  color += uSunColor * (spec * 1.85 + broadSpec * 0.22) * smoothstep(-0.05, 0.18, uSunDir.y);

  float foamRipple = sin(wx * 5.0 + wz * 4.0 - uTime * 3.2) * 0.5 + 0.5;
  float foamMask = smoothstep(0.45, 0.92, vShore + foamRipple * 0.22);
  vec3 foamCol = mix(vec3(0.45, 0.55, 0.68), vec3(0.95, 0.98, 1.0), uDayFactor);
  color = mix(color, foamCol, foamMask * 0.52);

  float fogFactor = smoothstep(uFogNear, uFogFar, dist);
  color = mix(color, uFogColor, fogFactor);

  float alpha = mix(0.68, 0.92, fresnel);
  alpha = max(alpha, foamMask * 0.82);
  alpha = mix(alpha, 0.96, fogFactor);

  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
  });

  return { material, uniforms };
}
