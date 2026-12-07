import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SoundEngine } from '../audio/SoundEngine';
import { DEFAULT_HOTBAR, IS_SOLID, RENDER_TYPE_CODE, getBlockDef } from '../blocks/BlockRegistry';
import { BlockHighlight } from '../graphics/BlockHighlight';
import { CloudSystem } from '../graphics/CloudSystem';
import { HeldItemView } from '../graphics/HeldItemView';
import { ParticleSystem } from '../graphics/ParticleSystem';
import { SkySystem } from '../graphics/SkySystem';
import { TerrainMaterials, createTerrainMaterials } from '../graphics/TerrainMaterial';
import { WaterUniforms, createWaterMaterial } from '../graphics/WaterMaterial';
import { BlockIconRenderer } from '../textures/BlockIconRenderer';
import { TextureAtlas } from '../textures/TextureAtlas';
import { BlockId, BlockIdType, GameSettings, QualityPreset, TimePreset } from '../types/blocks';
import { HUD, UiMode } from '../ui/HUD';
import { World } from '../world/World';
import { PlayerController } from './PlayerController';
import { RaycastHit, raycastVoxel } from './Raycaster';

declare global {
  interface Window {
    __AETHERCRAFT__?: {
      enterWorld: () => void;
      setTimePreset: (preset: TimePreset) => void;
      setMode: (mode: UiMode) => void;
      setPhotoMode: (enabled: boolean) => void;
      getPlayerPos: () => { x: number; y: number; z: number; yaw: number; pitch: number; flying: boolean };
      getStats: () => { fps: number; chunks: number; biome: string; mode: UiMode };
    };
  }
}

const QUALITY_PRESETS: Record<QualityPreset, Pick<GameSettings, 'bloomEnabled' | 'shadowsEnabled' | 'renderDistance' | 'resolutionScale'>> = {
  fast: { bloomEnabled: false, shadowsEnabled: false, renderDistance: 4, resolutionScale: 0.85 },
  balanced: { bloomEnabled: true, shadowsEnabled: true, renderDistance: 5, resolutionScale: 1.0 },
  ultra: { bloomEnabled: true, shadowsEnabled: true, renderDistance: 7, resolutionScale: 1.25 },
};

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly atlas: TextureAtlas;
  private readonly iconRenderer: BlockIconRenderer;
  private readonly terrainMaterials: TerrainMaterials;
  private readonly waterMaterial: THREE.ShaderMaterial;
  private readonly waterUniforms: WaterUniforms;

  private readonly sky: SkySystem;
  private readonly clouds: CloudSystem;
  private readonly particles: ParticleSystem;
  private readonly highlight: BlockHighlight;
  private readonly heldItem: HeldItemView;
  private readonly world: World;
  private readonly player: PlayerController;
  private readonly sound: SoundEngine;
  private readonly hud: HUD;

  private mode: UiMode = 'title';
  private photoMode = false;
  private hotbar: BlockIdType[] = [...DEFAULT_HOTBAR];
  private activeSlot = 0;

  private settings: GameSettings = {
    qualityPreset: 'balanced',
    resolutionScale: 1.0,
    bloomEnabled: true,
    shadowsEnabled: true,
    renderDistance: 5,
    fov: 72,
    autoCycleTime: false,
    muted: false,
  };

  private currentHit: RaycastHit | null = null;
  private lastFrameTime = performance.now();
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private hudSyncTimer = 0;
  private forceShadowRefresh = true;

  private leftMouseHeld = false;
  private rightMouseHeld = false;
  private actionCooldown = 0;

  private readonly rayDir = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.updatePixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.1, 320);

    const width = window.innerWidth;
    const height = window.innerHeight;
    let renderTarget: THREE.WebGLRenderTarget;
    try {
      renderTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples: 2,
      });
    } catch {
      renderTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
    }

    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.composer.setPixelRatio(this.getEffectivePixelRatio());
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
      0.26,
      0.42,
      0.94
    );
    const outputPass = new OutputPass();

    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(outputPass);

    this.atlas = new TextureAtlas();
    this.iconRenderer = new BlockIconRenderer(this.atlas);
    this.terrainMaterials = createTerrainMaterials(this.atlas);
    const waterSetup = createWaterMaterial();
    this.waterMaterial = waterSetup.material;
    this.waterUniforms = waterSetup.uniforms;

    this.sky = new SkySystem(this.scene);
    this.clouds = new CloudSystem(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.highlight = new BlockHighlight(this.scene);
    this.heldItem = new HeldItemView(this.atlas, width / height);
    this.heldItem.setBlock(this.hotbar[this.activeSlot]);
    this.sound = new SoundEngine();

    this.world = new World(202612, this.atlas, {
      solid: this.terrainMaterials.solid,
      flora: this.terrainMaterials.flora,
      glass: this.terrainMaterials.glass,
      water: this.waterMaterial,
    });
    this.scene.add(this.world.group);

    this.world.prebuildAround(0, 0, 3);

    this.player = new PlayerController(
      canvas,
      this.camera,
      (wx, wy, wz) => {
        const belowId = this.world.getBlock(wx, wy, wz);
        if (belowId !== BlockId.AIR) {
          this.sound.playBlockAction(getBlockDef(belowId).soundGroup, 'step');
        }
      },
      () => this.sound.playSplash(),
      () => this.sound.playLand()
    );
    const spawn = this.world.getSpawnInfo();
    this.player.spawnAt(spawn.x, spawn.y, spawn.z, spawn.yaw, spawn.pitch);

    this.hud = new HUD(hudRoot, this.iconRenderer, {
      onEnterWorld: (seed) => this.enterWorld(seed),
      onResumeGame: () => this.resumeGame(),
      onSelectTimePreset: (preset) => {
        this.sound.playUiClick();
        this.sky.setPreset(preset);
        this.forceShadowRefresh = true;
        this.syncHudState();
      },
      onSetTimeOfDay: (val) => {
        this.sky.timeOfDay = val;
        this.forceShadowRefresh = true;
        this.syncHudState();
      },
      onSelectHotbarSlot: (idx) => {
        this.sound.playUiClick();
        this.selectSlot(idx);
      },
      onAssignBlockToSlot: (blockId) => {
        this.sound.playUiClick();
        this.hotbar[this.activeSlot] = blockId;
        this.heldItem.setBlock(blockId);
        this.hud.flashToast(blockId);
        this.resumeGame();
      },
      onSelectQualityPreset: (preset) => this.applyQualityPreset(preset),
      onUpdateSettings: (partial) => this.applySettings(partial),
      onRegenerateWorld: (seed) => this.regenerateWorld(seed),
      onTeleportHome: () => this.teleportHome(),
      onResetEdits: () => this.resetEdits(),
      onCaptureScreenshot: () => this.captureScreenshot(),
      onToggleFlight: () => {
        this.sound.playUiClick();
        this.player.toggleFlight();
        this.syncHudState();
      },
    });

    this.bindEvents();
    this.exposeDebugHandle();
    this.syncHudState();
    this.loop();
  }

  private getEffectivePixelRatio(): number {
    return Math.max(0.65, Math.min(window.devicePixelRatio, 1.5) * this.settings.resolutionScale);
  }

  private updatePixelRatio(): void {
    const ratio = this.getEffectivePixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.composer?.setPixelRatio(ratio);
  }

  private applyQualityPreset(preset: QualityPreset): void {
    this.sound.playUiClick();
    const p = QUALITY_PRESETS[preset];
    this.applySettings({
      qualityPreset: preset,
      bloomEnabled: p.bloomEnabled,
      shadowsEnabled: p.shadowsEnabled,
      renderDistance: p.renderDistance,
      resolutionScale: p.resolutionScale,
    });
  }

  private blurActiveUi(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  }

  private enterWorld(seed: number): void {
    this.sound.unlock();
    this.sound.playUiClick();
    if (seed !== this.world.getSeed()) {
      this.regenerateWorld(seed);
    }
    this.blurActiveUi();
    this.setMode('playing');
    this.player.requestPointerLock();
  }

  private resumeGame(): void {
    this.sound.playUiClick();
    this.blurActiveUi();
    this.setMode('playing');
    this.player.requestPointerLock();
  }

  private teleportHome(): void {
    const spawn = this.world.getSpawnInfo();
    this.player.spawnAt(spawn.x, spawn.y, spawn.z, spawn.yaw, spawn.pitch);
    this.hud.showNotice('스폰 지점으로 이동했습니다');
    this.resumeGame();
  }

  private resetEdits(): void {
    this.world.clearSavedEdits();
    const spawn = this.world.getSpawnInfo();
    this.player.spawnAt(spawn.x, spawn.y, spawn.z, spawn.yaw, spawn.pitch);
    this.forceShadowRefresh = true;
    this.hud.showNotice('모든 블록 변경이 초기화되었습니다');
    this.resumeGame();
  }

  private regenerateWorld(seed: number): void {
    this.world.regenerate(seed);
    const spawn = this.world.getSpawnInfo();
    this.player.spawnAt(spawn.x, spawn.y, spawn.z, spawn.yaw, spawn.pitch);
    this.forceShadowRefresh = true;
    this.syncHudState();
  }

  private applySettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.bloomPass.enabled = this.settings.bloomEnabled;
    this.renderer.shadowMap.enabled = this.settings.shadowsEnabled;
    this.sky.sunLight.castShadow = this.settings.shadowsEnabled;
    this.world.setShadowsEnabled(this.settings.shadowsEnabled);
    this.world.setRenderDistance(this.settings.renderDistance);
    this.sound.muted = this.settings.muted;
    this.forceShadowRefresh = true;

    if (partial.resolutionScale !== undefined) {
      this.updatePixelRatio();
    }
    if (partial.fov !== undefined) {
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
    }
    this.syncHudState();
  }

  private selectSlot(idx: number): void {
    const normalized = ((idx % 9) + 9) % 9;
    this.activeSlot = normalized;
    const blockId = this.hotbar[this.activeSlot];
    this.heldItem.setBlock(blockId);
    this.hud.flashToast(blockId);
    this.syncHudState();
  }

  private setMode(next: UiMode): void {
    this.mode = next;
    if (next !== 'playing') {
      this.leftMouseHeld = false;
      this.rightMouseHeld = false;
      this.player.resetKeys();
      this.player.exitPointerLock();
    }
    this.syncHudState();
  }

  private renderFrame(): void {
    if (this.settings.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.mode === 'playing' && !this.photoMode) {
      this.heldItem.render(this.renderer);
    }
  }

  private captureScreenshot(): void {
    this.sound.playUiClick();
    this.renderFrame();
    const link = document.createElement('a');
    link.download = `aethercraft-${Date.now()}.png`;
    link.href = this.canvas.toDataURL('image/png');
    link.click();
    this.hud.showNotice('스크린샷이 저장되었습니다');
  }

  private syncHudState(): void {
    const focusX = this.mode === 'title' ? 0 : this.player.position.x;
    const focusZ = this.mode === 'title' ? 0 : this.player.position.z;
    this.hud.render({
      mode: this.mode,
      photoMode: this.photoMode,
      fps: this.currentFps,
      biome: this.world.getBiomeAt(focusX, focusZ),
      timeOfDay: this.sky.timeOfDay,
      timePreset: this.sky.getNearestPreset(),
      isFlying: this.player.isFlying,
      isSneaking: this.player.isSneaking,
      isUnderwater: this.player.isEyeUnderwater,
      pointerLocked: this.player.isPointerLocked(),
      posX: Math.floor(this.player.position.x),
      posY: Math.floor(this.player.position.y),
      posZ: Math.floor(this.player.position.z),
      targetBlock: this.currentHit ? this.currentHit.blockId : null,
      hotbar: this.hotbar,
      activeSlot: this.activeSlot,
      seed: this.world.getSeed(),
      settings: this.settings,
      loadedChunks: this.world.getLoadedChunkCount(),
    });
  }

  private handleBlockBreak(): void {
    this.heldItem.triggerSwing();
    if (!this.currentHit) return;
    const { x, y, z, blockId } = this.currentHit;
    if (y <= 1) return;
    const def = getBlockDef(blockId);
    if (this.world.setBlock(x, y, z, BlockId.AIR)) {
      this.particles.spawnBurst(x, y, z, def.particleColor, 14);
      this.sound.playBlockAction(def.soundGroup, 'break');
    }
  }

  private handleBlockPlace(): void {
    this.heldItem.triggerSwing();
    if (!this.currentHit) return;
    const { x, y, z, nx, ny, nz, blockId } = this.currentHit;
    const placeId = this.hotbar[this.activeSlot];

    // Replace flora directly in-place
    const replaceInPlace = RENDER_TYPE_CODE[blockId] === 1;
    const tx = replaceInPlace ? x : x + nx;
    const ty = replaceInPlace ? y : y + ny;
    const tz = replaceInPlace ? z : z + nz;

    if (IS_SOLID[placeId] && this.player.intersectsBlock(tx, ty, tz)) {
      return;
    }

    const existing = this.world.getBlock(tx, ty, tz);
    if (existing !== BlockId.AIR && existing !== BlockId.WATER && RENDER_TYPE_CODE[existing] !== 1) {
      return;
    }

    const def = getBlockDef(placeId);
    if (this.world.setBlock(tx, ty, tz, placeId)) {
      this.particles.spawnBurst(tx, ty, tz, def.particleColor, 6);
      this.sound.playBlockAction(def.soundGroup, 'place');
    }
  }

  private handlePickBlock(): void {
    if (!this.currentHit) return;
    const id = this.currentHit.blockId;
    if (id === BlockId.AIR || id === BlockId.WATER) return;
    const existingIdx = this.hotbar.indexOf(id);
    if (existingIdx !== -1) {
      this.selectSlot(existingIdx);
    } else {
      this.hotbar[this.activeSlot] = id;
      this.heldItem.setBlock(id);
      this.hud.flashToast(id);
      this.syncHudState();
    }
    this.sound.playUiClick();
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.heldItem.setAspect(w / h);
      this.updatePixelRatio();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    });

    window.addEventListener('blur', () => {
      this.leftMouseHeld = false;
      this.rightMouseHeld = false;
    });

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.canvas) {
        this.leftMouseHeld = false;
        this.rightMouseHeld = false;
      }
      this.syncHudState();
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this.blurActiveUi();

      if (!this.player.isPointerLocked()) {
        if (e.button === 2) {
          this.handleBlockPlace();
        } else if (e.button === 1) {
          e.preventDefault();
          this.handlePickBlock();
        }
        return;
      }

      if (e.button === 0) {
        this.leftMouseHeld = true;
        this.actionCooldown = 0.24;
        this.handleBlockBreak();
      } else if (e.button === 2) {
        this.rightMouseHeld = true;
        this.actionCooldown = 0.24;
        this.handleBlockPlace();
      } else if (e.button === 1) {
        e.preventDefault();
        this.handlePickBlock();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        if (this.mode === 'playing' && !this.player.isPointerLocked() && e.target === this.canvas && !this.player.wasDragLook()) {
          this.player.requestPointerLock();
          this.handleBlockBreak();
        }
        this.leftMouseHeld = false;
      } else if (e.button === 2) {
        this.rightMouseHeld = false;
      }
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'playing') return;
        const delta = Math.sign(e.deltaY);
        if (delta !== 0) {
          this.selectSlot(this.activeSlot + delta);
        }
      },
      { passive: true }
    );

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (this.mode === 'title') {
        if (e.code === 'Enter') {
          this.enterWorld(this.hud.getSeedInputValue());
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'Tab') {
        e.preventDefault();
        if (this.mode === 'palette' || this.mode === 'studio') {
          this.resumeGame();
        } else {
          this.setMode('studio');
        }
        return;
      }

      if (e.code === 'KeyE' || e.key === 'ㄷ') {
        e.preventDefault();
        this.sound.playUiClick();
        if (this.mode === 'palette') {
          this.resumeGame();
        } else {
          this.setMode('palette');
        }
        return;
      }

      if (this.mode !== 'playing') return;

      if (e.code.startsWith('Digit')) {
        const num = parseInt(e.code.replace('Digit', ''), 10);
        if (num >= 1 && num <= 9) {
          this.selectSlot(num - 1);
        }
      } else if (e.code === 'KeyF' || e.key === 'ㄹ') {
        const flying = this.player.toggleFlight();
        this.hud.showNotice(flying ? '크리에이티브 비행 켜짐' : '중력 보행 모드');
        this.sound.playUiClick();
        this.syncHudState();
      } else if (e.code === 'KeyT' || e.key === 'ㅅ') {
        const order: TimePreset[] = ['golden', 'morning', 'dusk', 'night'];
        const cur = this.sky.getNearestPreset();
        const next = order[(order.indexOf(cur) + 1) % order.length];
        this.sky.setPreset(next);
        this.forceShadowRefresh = true;
        const labels: Record<TimePreset, string> = {
          golden: '골든 아워 · Golden Hour',
          morning: '맑은 아침 · Crisp Morning',
          dusk: '노을 황혼 · Velvet Dusk',
          night: '별빛 밤 · Starlit Night',
        };
        this.hud.showNotice(labels[next]);
        this.sound.playUiClick();
        this.syncHudState();
      } else if (e.code === 'KeyH' || e.key === 'ㅗ') {
        this.photoMode = !this.photoMode;
        this.sound.playUiClick();
        this.syncHudState();
      } else if (e.code === 'KeyP' || e.key === 'ㅔ') {
        this.captureScreenshot();
      } else if (e.code === 'KeyM' || e.key === 'ㅡ') {
        this.applySettings({ muted: !this.settings.muted });
        this.hud.showNotice(this.settings.muted ? '사운드 음소거' : '사운드 켜짐');
      } else if (e.code === 'KeyQ' || e.key === 'ㅂ') {
        this.handlePickBlock();
      } else if (e.code === 'KeyR' || e.key === 'ㄱ') {
        const nextSeed = Math.floor(100000 + Math.random() * 899999);
        this.regenerateWorld(nextSeed);
        this.hud.showNotice(`새 월드 생성 (#${nextSeed})`);
      }
    });
  }

  private exposeDebugHandle(): void {
    window.__AETHERCRAFT__ = {
      enterWorld: () => this.enterWorld(this.world.getSeed()),
      setTimePreset: (preset) => {
        this.sky.setPreset(preset);
        this.forceShadowRefresh = true;
        this.syncHudState();
      },
      setMode: (mode) => this.setMode(mode),
      setPhotoMode: (enabled) => {
        this.photoMode = enabled;
        this.syncHudState();
      },
      getPlayerPos: () => ({
        x: Number(this.player.position.x.toFixed(2)),
        y: Number(this.player.position.y.toFixed(2)),
        z: Number(this.player.position.z.toFixed(2)),
        yaw: Number(this.player.yaw.toFixed(3)),
        pitch: Number(this.player.pitch.toFixed(3)),
        flying: this.player.isFlying,
      }),
      getStats: () => ({
        fps: this.currentFps,
        chunks: this.world.getLoadedChunkCount(),
        biome: this.world.getBiomeAt(this.player.position.x, this.player.position.z),
        mode: this.mode,
      }),
    };
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);

    const now = performance.now();
    const dt = Math.min(0.08, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.elapsed += dt;

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.mode === 'title') {
      this.player.updateTitleOrbit(this.elapsed);
      this.world.updateStreaming(0, 0, 2.5);
      this.currentHit = null;
    } else {
      this.player.update(dt, this.world, this.mode === 'playing');
      this.world.updateStreaming(this.player.position.x, this.player.position.z, 3.5);

      if (this.mode === 'playing') {
        this.camera.getWorldDirection(this.rayDir);
        this.currentHit = raycastVoxel(this.camera.position, this.rayDir, this.world, 7.5);

        // Continuous mining/placing while holding mouse button under pointer lock
        if (this.player.isPointerLocked() && (this.leftMouseHeld || this.rightMouseHeld)) {
          this.actionCooldown -= dt;
          if (this.actionCooldown <= 0) {
            this.actionCooldown = 0.22;
            if (this.leftMouseHeld) this.handleBlockBreak();
            else if (this.rightMouseHeld) this.handleBlockPlace();
          }
        }
      } else {
        this.currentHit = null;
      }
    }

    // Smooth sprint FOV boost
    const targetFov = this.settings.fov + (this.mode === 'playing' && this.player.isSprinting ? 6 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, 12 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.sky.setUnderwater(this.mode !== 'title' && this.player.isEyeUnderwater);

    const camPos = this.camera.position;
    const palette = this.sky.update(
      this.elapsed,
      camPos.x,
      camPos.y,
      camPos.z,
      this.settings.autoCycleTime,
      dt,
      this.settings.renderDistance
    );

    if (this.settings.shadowsEnabled && (palette.shadowDirty || this.world.shadowsDirty || this.forceShadowRefresh)) {
      this.renderer.shadowMap.needsUpdate = true;
      this.world.shadowsDirty = false;
      this.forceShadowRefresh = false;
    }

    this.terrainMaterials.uniforms.uTime.value = this.elapsed;
    this.terrainMaterials.uniforms.uDayFactor.value = palette.dayFactor;

    this.waterUniforms.uTime.value = this.elapsed;
    this.waterUniforms.uSunDir.value.copy(palette.sunDir);
    this.waterUniforms.uSunColor.value.copy(palette.sunColor);
    this.waterUniforms.uSkyTop.value.copy(palette.skyTop);
    this.waterUniforms.uSkyHorizon.value.copy(palette.skyHorizon);
    this.waterUniforms.uFogColor.value.copy(palette.fogColor);
    this.waterUniforms.uFogNear.value = this.sky.fog.near;
    this.waterUniforms.uFogFar.value = this.sky.fog.far;
    this.waterUniforms.uDayFactor.value = palette.dayFactor;

    this.clouds.update(this.elapsed, camPos.x, camPos.z, palette.cloudColor);
    this.particles.update(dt, this.elapsed, camPos.x, camPos.y, camPos.z, palette.dayFactor);
    this.highlight.update(this.currentHit, this.elapsed);
    this.heldItem.update(
      dt,
      this.player.walkBobPhase,
      this.player.walkBobAmount,
      palette.sunColor,
      palette.skyTop,
      palette.dayFactor
    );

    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.12) {
      this.hudSyncTimer = 0;
      this.syncHudState();
    }

    this.renderFrame();
  };
}
