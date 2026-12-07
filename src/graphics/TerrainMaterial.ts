import * as THREE from 'three';
import { TextureAtlas } from '../textures/TextureAtlas';

export interface TerrainUniforms {
  uTime: { value: number };
  uBlockLightColor: { value: THREE.Color };
  uDayFactor: { value: number };
}

export interface TerrainMaterials {
  solid: THREE.MeshLambertMaterial;
  flora: THREE.MeshLambertMaterial;
  glass: THREE.MeshLambertMaterial;
  uniforms: TerrainUniforms;
}

function patchVoxelMaterial(
  material: THREE.MeshLambertMaterial,
  uniforms: TerrainUniforms,
  cacheKey: string,
  windAmplitude: number
): void {
  material.customProgramCacheKey = () => cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uBlockLightColor = uniforms.uBlockLightColor;
    shader.uniforms.uDayFactor = uniforms.uDayFactor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aLight;
attribute float aWind;
attribute float aEmissive;
uniform float uTime;
varying vec3 vVoxelLight;
varying float vEmissive;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vVoxelLight = aLight;
vEmissive = aEmissive;
if (aWind > 0.001) {
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  float phase = wp.x * 0.65 + wp.z * 0.45 + wp.y * 0.2;
  float gust = sin(uTime * 2.1 + phase) * 0.65 + sin(uTime * 3.7 + phase * 1.7) * 0.35;
  transformed.x += gust * ${windAmplitude.toFixed(4)} * aWind;
  transformed.z += cos(uTime * 1.8 + phase * 1.3) * ${(windAmplitude * 0.65).toFixed(4)} * aWind;
}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uBlockLightColor;
uniform float uDayFactor;
varying vec3 vVoxelLight;
varying float vEmissive;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float blk = clamp(vVoxelLight.z, 0.0, 1.0);
float blkStrength = (blk * blk * 1.5 + blk * 0.22) * mix(1.25, 0.72, uDayFactor);
totalEmissiveRadiance += diffuseColor.rgb * uBlockLightColor * blkStrength;
if (vEmissive > 0.04) {
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float brightMask = smoothstep(0.22, 0.65, luma);
  totalEmissiveRadiance += diffuseColor.rgb * (vEmissive * 1.35 * brightMask);
}`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
float voxelAO = clamp(vVoxelLight.x, 0.25, 1.0);
float skyAccess = mix(0.24, 1.0, clamp(vVoxelLight.y, 0.0, 1.0));
reflectedLight.indirectDiffuse *= voxelAO * skyAccess;
reflectedLight.directDiffuse *= mix(0.56, 1.0, voxelAO) * mix(0.32, 1.0, clamp(vVoxelLight.y, 0.0, 1.0));`
      );
  };
}

export function createTerrainMaterials(atlas: TextureAtlas): TerrainMaterials {
  const uniforms: TerrainUniforms = {
    uTime: { value: 0 },
    uBlockLightColor: { value: new THREE.Color('#ffad52') },
    uDayFactor: { value: 0.75 },
  };

  const solid = new THREE.MeshLambertMaterial({
    map: atlas.texture,
  });
  patchVoxelMaterial(solid, uniforms, 'aether-lambert-solid-v2', 0.032);

  const flora = new THREE.MeshLambertMaterial({
    map: atlas.texture,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });
  patchVoxelMaterial(flora, uniforms, 'aether-lambert-flora-v2', 0.085);

  const glass = new THREE.MeshLambertMaterial({
    map: atlas.texture,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  return { solid, flora, glass, uniforms };
}
