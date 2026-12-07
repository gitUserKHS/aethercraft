import * as THREE from 'three';
import { TimePreset } from '../types/blocks';

export interface SkyPalette {
  sunDir: THREE.Vector3;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  sunColor: THREE.Color;
  fogColor: THREE.Color;
  cloudColor: THREE.Color;
  dayFactor: number;
  sunElevation: number;
  shadowDirty: boolean;
}

const PRESET_TIMES: Record<TimePreset, number> = {
  morning: 0.34,
  golden: 0.725,
  dusk: 0.77,
  night: 0.04,
};

const COL_A_TOP_1 = new THREE.Color('#3f7cc4');
const COL_A_TOP_2 = new THREE.Color('#2e72cf');
const COL_A_HOR_1 = new THREE.Color('#f2b688');
const COL_A_HOR_2 = new THREE.Color('#a8d5f7');
const COL_A_SUN_1 = new THREE.Color('#ffca88');
const COL_A_SUN_2 = new THREE.Color('#fff4df');
const COL_A_CLD_1 = new THREE.Color('#fff0df');
const COL_A_CLD_2 = new THREE.Color('#ffffff');

const COL_B_TOP_1 = new THREE.Color('#1b2442');
const COL_B_TOP_2 = new THREE.Color('#4276bd');
const COL_B_HOR_1 = new THREE.Color('#9e5770');
const COL_B_HOR_2 = new THREE.Color('#f6ae7d');
const COL_B_SUN_1 = new THREE.Color('#ff7b52');
const COL_B_SUN_2 = new THREE.Color('#ffcb86');
const COL_B_CLD_1 = new THREE.Color('#a37b96');
const COL_B_CLD_2 = new THREE.Color('#ffd6bc');

const COL_C_TOP_1 = new THREE.Color('#18203c');
const COL_C_TOP_2 = new THREE.Color('#090e1d');
const COL_C_HOR_1 = new THREE.Color('#4a3959');
const COL_C_HOR_2 = new THREE.Color('#16223d');
const COL_C_CLD_1 = new THREE.Color('#586588');
const COL_C_CLD_2 = new THREE.Color('#334266');

const COL_NIGHT_SUN_DEF = new THREE.Color('#ff865c');
const COL_NIGHT_MOON_LIGHT = new THREE.Color('#8db4f0');
const COL_NIGHT_HEMI_SKY = new THREE.Color('#304470');
const COL_NIGHT_HEMI_GND = new THREE.Color('#141926');
const COL_DAY_HEMI_TINT = new THREE.Color('#b6dafc');
const COL_WATER_FOG = new THREE.Color('#134d63');

export class SkySystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly ambientLight: THREE.AmbientLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly fog: THREE.Fog;

  public timeOfDay = PRESET_TIMES.golden;
  private readonly sunDir = new THREE.Vector3();
  private readonly moonDir = new THREE.Vector3();
  private readonly skyTop = new THREE.Color();
  private readonly skyHorizon = new THREE.Color();
  private readonly sunColor = new THREE.Color();
  private readonly cloudColor = new THREE.Color();
  private readonly fogColor = new THREE.Color();

  private readonly skyUniforms: {
    uTime: THREE.IUniform<number>;
    uSunDir: THREE.IUniform<THREE.Vector3>;
    uMoonDir: THREE.IUniform<THREE.Vector3>;
    uSkyTop: THREE.IUniform<THREE.Color>;
    uSkyHorizon: THREE.IUniform<THREE.Color>;
    uSunColor: THREE.IUniform<THREE.Color>;
    uDayFactor: THREE.IUniform<number>;
    uTwilightFactor: THREE.IUniform<number>;
  };

  private underwaterBlend = 0;
  private lastSnapX = 999999;
  private lastSnapZ = 999999;
  private lastShadowTime = -1;

  constructor(scene: THREE.Scene) {
    this.fog = new THREE.Fog('#e6b898', 36, 78);
    scene.fog = this.fog;

    this.sunLight = new THREE.DirectionalLight('#ffd3a6', 2.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 165;
    const frustum = 42;
    this.sunLight.shadow.camera.left = -frustum;
    this.sunLight.shadow.camera.right = frustum;
    this.sunLight.shadow.camera.top = frustum;
    this.sunLight.shadow.camera.bottom = -frustum;
    this.sunLight.shadow.bias = -0.0007;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#8cbff2', '#6a5b52', 0.82);
    scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#5e728f', 0.24);
    scene.add(this.ambientLight);

    this.skyUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
      uMoonDir: { value: this.moonDir },
      uSkyTop: { value: this.skyTop },
      uSkyHorizon: { value: this.skyHorizon },
      uSunColor: { value: this.sunColor },
      uDayFactor: { value: 0.7 },
      uTwilightFactor: { value: 0.5 },
    };

    const skyGeom = new THREE.SphereGeometry(260, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform float uDayFactor;
uniform float uTwilightFactor;

varying vec3 vDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, -0.25, 1.0);
  float horizonCurve = pow(1.0 - max(h, 0.0), 3.0);

  vec3 sky = mix(uSkyTop, uSkyHorizon, horizonCurve);

  float sunAlign = max(dot(dir, normalize(uSunDir)), 0.0);
  float mieGlow = pow(sunAlign, 8.0) * (0.35 + uTwilightFactor * 0.65) + pow(sunAlign, 64.0) * 0.55;
  sky += uSunColor * mieGlow * 0.52 * smoothstep(-0.18, 0.25, uSunDir.y);

  float sunDisc = smoothstep(0.9978, 0.9992, sunAlign) * smoothstep(-0.08, 0.06, uSunDir.y);
  sky += uSunColor * sunDisc * 2.8;

  float moonAlign = max(dot(dir, normalize(uMoonDir)), 0.0);
  float moonVisible = smoothstep(-0.05, 0.15, uMoonDir.y) * (1.0 - uDayFactor * 0.85);
  float moonDisc = smoothstep(0.9985, 0.9994, moonAlign) * moonVisible;
  float moonHalo = pow(moonAlign, 36.0) * 0.28 * moonVisible;
  sky += vec3(0.75, 0.86, 1.0) * (moonDisc * 1.55 + moonHalo);

  float nightVis = smoothstep(0.45, 0.05, uDayFactor) * smoothstep(0.02, 0.35, dir.y);
  if (nightVis > 0.005) {
    vec3 starCell = floor(dir * 210.0);
    float r = hash3(starCell);
    if (r > 0.992) {
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + r * 200.0);
      float intensity = (r - 0.992) * 125.0 * twinkle * nightVis;
      sky += vec3(0.86, 0.92, 1.0) * intensity * 1.3;
    }
  }

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
    });

    this.skyMesh = new THREE.Mesh(skyGeom, skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    this.update(0, 0, 26, 0, false, 0.016, 5);
  }

  public setPreset(preset: TimePreset): void {
    this.timeOfDay = PRESET_TIMES[preset];
  }

  public getNearestPreset(): TimePreset {
    let best: TimePreset = 'golden';
    let bestDist = Infinity;
    for (const [k, v] of Object.entries(PRESET_TIMES) as [TimePreset, number][]) {
      const d = Math.min(Math.abs(this.timeOfDay - v), 1 - Math.abs(this.timeOfDay - v));
      if (d < bestDist) {
        bestDist = d;
        best = k;
      }
    }
    return best;
  }

  public setUnderwater(isUnderwater: boolean): void {
    const target = isUnderwater ? 1 : 0;
    this.underwaterBlend += (target - this.underwaterBlend) * 0.15;
  }

  public update(
    elapsed: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    autoCycle: boolean,
    dt = 0.016,
    renderDistance = 5
  ): SkyPalette {
    if (autoCycle) {
      this.timeOfDay = (this.timeOfDay + dt * 0.0085) % 1.0;
    }

    const sunAngle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);

    this.sunDir.set(sunHoriz * 0.76, sunElev, -0.65).normalize();
    this.moonDir.copy(this.sunDir).negate();

    const dayFactor = Math.max(0, Math.min(1, (sunElev + 0.14) / 0.62));
    const twilightFactor = Math.max(0, 1 - Math.abs(sunElev - 0.08) / 0.24);

    if (sunElev > 0.28) {
      const t = Math.min(1, (sunElev - 0.28) / 0.55);
      this.skyTop.copy(COL_A_TOP_1).lerp(COL_A_TOP_2, t);
      this.skyHorizon.copy(COL_A_HOR_1).lerp(COL_A_HOR_2, t);
      this.sunColor.copy(COL_A_SUN_1).lerp(COL_A_SUN_2, t);
      this.cloudColor.copy(COL_A_CLD_1).lerp(COL_A_CLD_2, t);
    } else if (sunElev > -0.1) {
      const t = (sunElev + 0.1) / 0.38;
      this.skyTop.copy(COL_B_TOP_1).lerp(COL_B_TOP_2, t);
      this.skyHorizon.copy(COL_B_HOR_1).lerp(COL_B_HOR_2, t);
      this.sunColor.copy(COL_B_SUN_1).lerp(COL_B_SUN_2, t);
      this.cloudColor.copy(COL_B_CLD_1).lerp(COL_B_CLD_2, t);
    } else {
      const t = Math.max(0, Math.min(1, (-sunElev - 0.1) / 0.4));
      this.skyTop.copy(COL_C_TOP_1).lerp(COL_C_TOP_2, t);
      this.skyHorizon.copy(COL_C_HOR_1).lerp(COL_C_HOR_2, t);
      this.sunColor.copy(COL_NIGHT_SUN_DEF);
      this.cloudColor.copy(COL_C_CLD_1).lerp(COL_C_CLD_2, t);
    }

    const isNight = sunElev < -0.04;
    const activeDir = isNight ? this.moonDir : this.sunDir;
    const snappedX = Math.floor(playerX / 4) * 4;
    const snappedZ = Math.floor(playerZ / 4) * 4;

    const shadowDirty =
      snappedX !== this.lastSnapX ||
      snappedZ !== this.lastSnapZ ||
      Math.abs(this.timeOfDay - this.lastShadowTime) > 0.0025;

    if (shadowDirty) {
      this.lastSnapX = snappedX;
      this.lastSnapZ = snappedZ;
      this.lastShadowTime = this.timeOfDay;
      this.sunLight.position.set(
        snappedX + activeDir.x * 75,
        playerY + Math.max(0.22, activeDir.y) * 75,
        snappedZ + activeDir.z * 75
      );
      this.sunLight.target.position.set(snappedX, 24, snappedZ);
      this.sunLight.target.updateMatrixWorld();
    }

    if (isNight) {
      this.sunLight.color.copy(COL_NIGHT_MOON_LIGHT);
      this.sunLight.intensity = 0.52;
      this.hemiLight.color.copy(COL_NIGHT_HEMI_SKY);
      this.hemiLight.groundColor.copy(COL_NIGHT_HEMI_GND);
      this.hemiLight.intensity = 0.42;
      this.ambientLight.intensity = 0.18;
    } else {
      this.sunLight.color.copy(this.sunColor);
      this.sunLight.intensity = 1.2 + dayFactor * 1.45;
      this.hemiLight.color.copy(this.skyTop).lerp(COL_DAY_HEMI_TINT, 0.45);
      this.hemiLight.groundColor.copy(this.skyHorizon).multiplyScalar(0.52);
      this.hemiLight.intensity = 0.55 + dayFactor * 0.4;
      this.ambientLight.intensity = 0.16 + dayFactor * 0.12;
    }

    const baseFogFar = Math.max(44, renderDistance * 16 - 4);
    const baseFogNear = baseFogFar * 0.45;
    this.fogColor.copy(this.skyHorizon).lerp(this.skyTop, 0.18);
    if (this.underwaterBlend > 0.01) {
      this.fogColor.lerp(COL_WATER_FOG, this.underwaterBlend * 0.85);
      this.fog.near = baseFogNear * (1 - this.underwaterBlend) + 4 * this.underwaterBlend;
      this.fog.far = baseFogFar * (1 - this.underwaterBlend) + 28 * this.underwaterBlend;
    } else {
      this.fog.near = baseFogNear;
      this.fog.far = baseFogFar;
    }
    this.fog.color.copy(this.fogColor);

    this.skyMesh.position.set(playerX, playerY, playerZ);
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uDayFactor.value = dayFactor;
    this.skyUniforms.uTwilightFactor.value = twilightFactor;

    return {
      sunDir: this.sunDir,
      skyTop: this.skyTop,
      skyHorizon: this.skyHorizon,
      sunColor: this.sunColor,
      fogColor: this.fogColor,
      cloudColor: this.cloudColor,
      dayFactor,
      sunElevation: sunElev,
      shadowDirty,
    };
  }
}
