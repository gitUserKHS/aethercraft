import { CATEGORY_LABELS, PLACEABLE_BLOCKS, getBlockDef } from '../blocks/BlockRegistry';
import { BlockIconRenderer } from '../textures/BlockIconRenderer';
import { BiomeId, BlockCategory, BlockIdType, GameSettings, QualityPreset, TimePreset } from '../types/blocks';

export type UiMode = 'title' | 'playing' | 'palette' | 'studio';

export interface HudState {
  mode: UiMode;
  photoMode: boolean;
  fps: number;
  biome: BiomeId;
  timeOfDay: number;
  timePreset: TimePreset;
  isFlying: boolean;
  isSneaking: boolean;
  isUnderwater: boolean;
  pointerLocked: boolean;
  posX: number;
  posY: number;
  posZ: number;
  targetBlock: BlockIdType | null;
  hotbar: BlockIdType[];
  activeSlot: number;
  seed: number;
  settings: GameSettings;
  loadedChunks: number;
}

export interface HudCallbacks {
  onEnterWorld: (seed: number) => void;
  onResumeGame: () => void;
  onSelectTimePreset: (preset: TimePreset) => void;
  onSetTimeOfDay: (value: number) => void;
  onSelectHotbarSlot: (index: number) => void;
  onAssignBlockToSlot: (blockId: BlockIdType) => void;
  onSelectQualityPreset: (preset: QualityPreset) => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onRegenerateWorld: (seed: number) => void;
  onTeleportHome: () => void;
  onResetEdits: () => void;
  onCaptureScreenshot: () => void;
  onToggleFlight: () => void;
}

const BIOME_NAMES: Record<BiomeId, string> = {
  meadow: '햇살 초원',
  sakura: '벚꽃 숲',
  forest: '자작나무 숲',
  highlands: '석회 고지대',
  lagoon: '에메랄드 석호',
  peaks: '만년설 봉우리',
};

const TIME_PRESET_META: Array<{ id: TimePreset; label: string; sub: string; swatch: string }> = [
  { id: 'golden', label: '골든 아워', sub: 'Golden Hour', swatch: 'linear-gradient(135deg, #ffaf66, #d9697b)' },
  { id: 'morning', label: '맑은 아침', sub: 'Crisp Day', swatch: 'linear-gradient(135deg, #6bbbf5, #dff1ff)' },
  { id: 'dusk', label: '노을 황혼', sub: 'Velvet Dusk', swatch: 'linear-gradient(135deg, #e06d70, #3a346e)' },
  { id: 'night', label: '별빛 밤', sub: 'Starlit Night', swatch: 'linear-gradient(135deg, #1b2852, #5369a6)' },
];

const QUALITY_PRESET_META: Array<{ id: QualityPreset; label: string; sub: string }> = [
  { id: 'fast', label: '초고속 · Fast', sub: '블룸·그림자 끔 · 최고 FPS' },
  { id: 'balanced', label: '균형 · Balanced', sub: '셰이더 + 60+ FPS 권장' },
  { id: 'ultra', label: '고화질 · Ultra', sub: '넓은 시야 + 고해상도' },
];

export class HUD {
  private readonly titleLayer: HTMLElement;
  private readonly gameplayLayer: HTMLElement;
  private readonly paletteModal: HTMLElement;
  private readonly studioModal: HTMLElement;
  private readonly underwaterTint: HTMLElement;

  // Dynamic gameplay refs
  private readonly fpsVal: HTMLElement;
  private readonly biomeVal: HTMLElement;
  private readonly timeVal: HTMLElement;
  private readonly coordsVal: HTMLElement;
  private readonly flightBadge: HTMLElement;
  private readonly controlHintPill: HTMLElement;
  private readonly crosshair: HTMLElement;
  private readonly targetPill: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly noticeEl: HTMLElement;
  private readonly hotbarSlots: HTMLElement[] = [];

  // Title refs
  private readonly seedInput: HTMLInputElement;
  private readonly titleMoodButtons = new Map<TimePreset, HTMLElement>();

  // Palette refs
  private activeCategory: BlockCategory | 'all' = 'all';
  private readonly paletteGrid: HTMLElement;
  private readonly categoryButtons = new Map<string, HTMLElement>();

  // Studio refs
  private readonly studioTimeSlider: HTMLInputElement;
  private readonly studioTimeReadout: HTMLElement;
  private readonly studioMoodCards = new Map<TimePreset, HTMLElement>();
  private readonly studioQualityButtons = new Map<QualityPreset, HTMLElement>();
  private readonly toggleAutoCycle: HTMLInputElement;
  private readonly toggleBloom: HTMLInputElement;
  private readonly toggleShadows: HTMLInputElement;
  private readonly toggleMute: HTMLInputElement;
  private readonly fovSlider: HTMLInputElement;
  private readonly fovReadout: HTMLElement;
  private readonly distSlider: HTMLInputElement;
  private readonly distReadout: HTMLElement;

  private toastTimer: number | null = null;
  private noticeTimer: number | null = null;
  private lastHotbarKey = '';
  private lastBiomeText = '';
  private lastTimeText = '';
  private lastCoordsText = '';
  private lastFpsText = '';
  private lastMoveBadgeKey = '';
  private lastTargetBlock: BlockIdType | null | undefined = undefined;
  private lastActiveSlot = -1;
  private lastPointerLocked: boolean | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly icons: BlockIconRenderer,
    private readonly cb: HudCallbacks
  ) {
    this.root.innerHTML = '';

    this.underwaterTint = this.el('div', 'underwater-tint');
    this.root.appendChild(this.underwaterTint);

    // 1. LIVE TITLE OVERLAY (Asymmetric left editorial glass panel)
    this.titleLayer = this.el('div', 'title-overlay');
    const titleCard = this.el('div', 'glass-panel title-card');

    const badge = this.el('div', 'eyebrow-badge');
    badge.innerHTML = `<span class="pulse-dot"></span>WEBGL2 · TYPESCRIPT · SHADER SANDBOX`;
    titleCard.appendChild(badge);

    const h1 = this.el('h1', 'brand-title');
    h1.textContent = 'AETHERCRAFT';
    titleCard.appendChild(h1);

    const subtitle = this.el('p', 'brand-subtitle');
    subtitle.textContent = '따스한 빛과 그림자, 일렁이는 수면 위로 나만의 공간을 빚어내는 실시간 복셀 아틀리에.';
    titleCard.appendChild(subtitle);

    // Mood selector on title
    const moodSection = this.el('div', 'title-section');
    const moodLabel = this.el('div', 'section-label');
    moodLabel.textContent = '실시간 라이팅 프리셋';
    moodSection.appendChild(moodLabel);

    const moodGrid = this.el('div', 'title-mood-row');
    for (const m of TIME_PRESET_META) {
      const btn = this.el('button', 'mood-pill') as HTMLButtonElement;
      btn.type = 'button';
      btn.innerHTML = `<span class="mood-dot" style="background:${m.swatch}"></span><span>${m.label}</span>`;
      btn.addEventListener('click', () => this.cb.onSelectTimePreset(m.id));
      moodGrid.appendChild(btn);
      this.titleMoodButtons.set(m.id, btn);
    }
    moodSection.appendChild(moodGrid);
    titleCard.appendChild(moodSection);

    // Seed row
    const seedRow = this.el('div', 'seed-row');
    const seedWrap = this.el('div', 'seed-input-wrap');
    const seedPrefix = this.el('span', 'seed-prefix');
    seedPrefix.textContent = 'SEED';
    this.seedInput = document.createElement('input');
    this.seedInput.type = 'number';
    this.seedInput.className = 'seed-input';
    this.seedInput.value = '202612';
    seedWrap.append(seedPrefix, this.seedInput);

    const randomBtn = this.el('button', 'icon-btn') as HTMLButtonElement;
    randomBtn.type = 'button';
    randomBtn.title = '시드 무작위 변경';
    randomBtn.textContent = '↻';
    randomBtn.addEventListener('click', () => {
      const next = Math.floor(100000 + Math.random() * 899999);
      this.seedInput.value = String(next);
      this.cb.onRegenerateWorld(next);
    });
    seedRow.append(seedWrap, randomBtn);
    titleCard.appendChild(seedRow);

    // Primary CTA
    const enterBtn = this.el('button', 'primary-cta') as HTMLButtonElement;
    enterBtn.type = 'button';
    enterBtn.innerHTML = `<span>월드 입장</span><span class="cta-arrow">→</span>`;
    enterBtn.addEventListener('click', () => this.cb.onEnterWorld(this.getSeedInputValue()));
    titleCard.appendChild(enterBtn);

    // Minimal keycaps hint
    const hints = this.el('div', 'title-keycaps');
    hints.innerHTML = `
      <span><kbd>WASD</kbd> 이동</span>
      <span><kbd>Space</kbd> 점프</span>
      <span><kbd>Shift</kbd> 앉기·하강</span>
      <span><kbd>Ctrl</kbd> 달리기</span>
      <span><kbd>F</kbd> 비행</span>
      <span><kbd>E</kbd> 블록 팔레트</span>
    `;
    titleCard.appendChild(hints);

    this.titleLayer.appendChild(titleCard);
    this.root.appendChild(this.titleLayer);

    // 2. GAMEPLAY HUD LAYER
    this.gameplayLayer = this.el('div', 'gameplay-hud');

    // Top-left compact telemetry pill
    const statusPill = this.el('div', 'glass-pill status-pill');
    this.biomeVal = this.el('span', 'status-biome');
    this.timeVal = this.el('span', 'status-time');
    this.coordsVal = this.el('span', 'status-coords');
    this.fpsVal = this.el('span', 'status-fps');
    this.flightBadge = this.el('button', 'status-mode-btn') as HTMLButtonElement;
    this.flightBadge.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.cb.onToggleFlight();
    });
    statusPill.append(
      this.biomeVal,
      this.divider(),
      this.timeVal,
      this.divider(),
      this.coordsVal,
      this.divider(),
      this.flightBadge,
      this.divider(),
      this.fpsVal
    );
    this.gameplayLayer.appendChild(statusPill);

    // Top-right quick shortcut hints
    const shortcutPill = this.el('div', 'glass-pill shortcut-pill');
    shortcutPill.innerHTML = `
      <span><kbd>E</kbd> 팔레트</span>
      <span><kbd>T</kbd> 시간대</span>
      <span><kbd>H</kbd> 포토</span>
      <span><kbd>P</kbd> 스냅샷</span>
      <span><kbd>Esc</kbd> 스튜디오</span>
    `;
    this.gameplayLayer.appendChild(shortcutPill);

    // Center crosshair + subtle target pill
    this.crosshair = this.el('div', 'crosshair');
    this.crosshair.innerHTML = `<span class="ch-ring"></span><span class="ch-dot"></span>`;
    this.gameplayLayer.appendChild(this.crosshair);

    this.targetPill = this.el('div', 'glass-pill target-pill');
    this.gameplayLayer.appendChild(this.targetPill);

    // Notice & Hotbar toast
    this.noticeEl = this.el('div', 'glass-pill notice-banner');
    this.gameplayLayer.appendChild(this.noticeEl);

    this.toastEl = this.el('div', 'block-toast');
    this.gameplayLayer.appendChild(this.toastEl);

    this.controlHintPill = this.el('div', 'glass-pill control-hint-pill');
    this.controlHintPill.textContent = '화면 클릭: 시점 잠금 · 드래그: 시점 회전 · WASD 이동 · Space 점프';
    this.gameplayLayer.appendChild(this.controlHintPill);

    // Floating Glassmorphic Hotbar
    const hotbar = this.el('div', 'glass-panel hotbar');
    for (let i = 0; i < 9; i++) {
      const slot = this.el('button', 'hotbar-slot') as HTMLButtonElement;
      slot.type = 'button';
      slot.innerHTML = `<span class="slot-num">${i + 1}</span><img class="slot-icon" alt="" />`;
      slot.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        this.cb.onSelectHotbarSlot(i);
      });
      hotbar.appendChild(slot);
      this.hotbarSlots.push(slot);
    }
    this.gameplayLayer.appendChild(hotbar);
    this.root.appendChild(this.gameplayLayer);

    // 3. CREATIVE BLOCK PALETTE MODAL (E)
    this.paletteModal = this.el('div', 'modal-backdrop');
    const paletteCard = this.el('div', 'glass-panel modal-card palette-card');

    const pHeader = this.el('div', 'modal-header');
    pHeader.innerHTML = `
      <div>
        <div class="modal-eyebrow">CREATIVE PALETTE</div>
        <h2 class="modal-title">건축 & 자연 블록 팔레트</h2>
      </div>
    `;
    const pClose = this.el('button', 'close-btn') as HTMLButtonElement;
    pClose.type = 'button';
    pClose.textContent = '✕';
    pClose.addEventListener('click', () => this.cb.onResumeGame());
    pHeader.appendChild(pClose);
    paletteCard.appendChild(pHeader);

    const catRow = this.el('div', 'category-tabs');
    const cats: Array<{ id: BlockCategory | 'all'; label: string }> = [
      { id: 'all', label: '전체 블록' },
      { id: 'masonry', label: CATEGORY_LABELS.masonry },
      { id: 'timber', label: CATEGORY_LABELS.timber },
      { id: 'nature', label: CATEGORY_LABELS.nature },
      { id: 'botanical', label: CATEGORY_LABELS.botanical },
      { id: 'luminous', label: CATEGORY_LABELS.luminous },
    ];
    for (const c of cats) {
      const tab = this.el('button', 'cat-tab') as HTMLButtonElement;
      tab.type = 'button';
      tab.textContent = c.label;
      tab.addEventListener('click', () => {
        this.activeCategory = c.id;
        this.rebuildPaletteGrid();
      });
      catRow.appendChild(tab);
      this.categoryButtons.set(c.id, tab);
    }
    paletteCard.appendChild(catRow);

    this.paletteGrid = this.el('div', 'palette-grid');
    paletteCard.appendChild(this.paletteGrid);

    const pFoot = this.el('div', 'modal-footer-hint');
    pFoot.textContent = '블록을 클릭하면 현재 활성화된 핫바 슬롯에 즉시 장착됩니다 · E / Esc 닫기';
    paletteCard.appendChild(pFoot);

    this.paletteModal.appendChild(paletteCard);
    this.root.appendChild(this.paletteModal);
    this.rebuildPaletteGrid();

    // 4. ATMOSPHERE STUDIO & SETTINGS MODAL (Esc / Tab)
    this.studioModal = this.el('div', 'modal-backdrop');
    const studioCard = this.el('div', 'glass-panel modal-card studio-card');

    const sHeader = this.el('div', 'modal-header');
    sHeader.innerHTML = `
      <div>
        <div class="modal-eyebrow">ATMOSPHERE STUDIO</div>
        <h2 class="modal-title">라이팅 · 셰이더 스튜디오</h2>
      </div>
    `;
    const sClose = this.el('button', 'close-btn') as HTMLButtonElement;
    sClose.type = 'button';
    sClose.textContent = '✕';
    sClose.addEventListener('click', () => this.cb.onResumeGame());
    sHeader.appendChild(sClose);
    studioCard.appendChild(sHeader);

    // Mood cards
    const moodCardsWrap = this.el('div', 'studio-mood-grid');
    for (const m of TIME_PRESET_META) {
      const card = this.el('button', 'studio-mood-card') as HTMLButtonElement;
      card.type = 'button';
      card.innerHTML = `
        <span class="studio-swatch" style="background:${m.swatch}"></span>
        <span class="studio-mood-text">
          <strong>${m.label}</strong>
          <small>${m.sub}</small>
        </span>
      `;
      card.addEventListener('click', () => this.cb.onSelectTimePreset(m.id));
      moodCardsWrap.appendChild(card);
      this.studioMoodCards.set(m.id, card);
    }
    studioCard.appendChild(moodCardsWrap);

    // Performance / Quality presets
    const qualitySection = this.el('div', 'studio-slider-row');
    const qualityLabel = this.el('div', 'slider-label-row');
    qualityLabel.innerHTML = `<span>성능 · 그래픽 프리셋</span>`;
    qualitySection.appendChild(qualityLabel);

    const qualityRow = this.el('div', 'quality-preset-row');
    for (const q of QUALITY_PRESET_META) {
      const btn = this.el('button', 'quality-pill') as HTMLButtonElement;
      btn.type = 'button';
      btn.innerHTML = `<strong>${q.label}</strong><small>${q.sub}</small>`;
      btn.addEventListener('click', () => this.cb.onSelectQualityPreset(q.id));
      qualityRow.appendChild(btn);
      this.studioQualityButtons.set(q.id, btn);
    }
    qualitySection.appendChild(qualityRow);
    studioCard.appendChild(qualitySection);

    // Time slider
    const timeRow = this.el('div', 'studio-slider-row');
    const timeLabelRow = this.el('div', 'slider-label-row');
    this.studioTimeReadout = this.el('span', 'mono-val');
    timeLabelRow.innerHTML = `<span>태양 고도 · 시간 흐름</span>`;
    timeLabelRow.appendChild(this.studioTimeReadout);
    this.studioTimeSlider = document.createElement('input');
    this.studioTimeSlider.type = 'range';
    this.studioTimeSlider.min = '0';
    this.studioTimeSlider.max = '1';
    this.studioTimeSlider.step = '0.002';
    this.studioTimeSlider.className = 'studio-range';
    this.studioTimeSlider.addEventListener('input', () => {
      this.cb.onSetTimeOfDay(parseFloat(this.studioTimeSlider.value));
    });
    timeRow.append(timeLabelRow, this.studioTimeSlider);
    studioCard.appendChild(timeRow);

    // Quality & camera sliders
    const slidersGrid = this.el('div', 'studio-two-col');

    const fovBox = this.el('div', 'studio-slider-row');
    const fovLbl = this.el('div', 'slider-label-row');
    this.fovReadout = this.el('span', 'mono-val');
    fovLbl.innerHTML = `<span>시야각 (FOV)</span>`;
    fovLbl.appendChild(this.fovReadout);
    this.fovSlider = document.createElement('input');
    this.fovSlider.type = 'range';
    this.fovSlider.min = '55';
    this.fovSlider.max = '95';
    this.fovSlider.step = '1';
    this.fovSlider.className = 'studio-range';
    this.fovSlider.addEventListener('input', () => {
      this.cb.onUpdateSettings({ fov: parseInt(this.fovSlider.value, 10) });
    });
    fovBox.append(fovLbl, this.fovSlider);

    const distBox = this.el('div', 'studio-slider-row');
    const distLbl = this.el('div', 'slider-label-row');
    this.distReadout = this.el('span', 'mono-val');
    distLbl.innerHTML = `<span>청크 가시거리</span>`;
    distLbl.appendChild(this.distReadout);
    this.distSlider = document.createElement('input');
    this.distSlider.type = 'range';
    this.distSlider.min = '4';
    this.distSlider.max = '8';
    this.distSlider.step = '1';
    this.distSlider.className = 'studio-range';
    this.distSlider.addEventListener('input', () => {
      this.cb.onUpdateSettings({ renderDistance: parseInt(this.distSlider.value, 10) });
    });
    distBox.append(distLbl, this.distSlider);

    slidersGrid.append(fovBox, distBox);
    studioCard.appendChild(slidersGrid);

    // Toggles grid
    const togglesGrid = this.el('div', 'studio-toggles');
    const mkToggle = (label: string, onChange: (checked: boolean) => void): HTMLInputElement => {
      const wrap = this.el('label', 'toggle-chip');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.addEventListener('change', () => onChange(input.checked));
      const box = this.el('span', 'toggle-switch');
      const txt = this.el('span', 'toggle-text');
      txt.textContent = label;
      wrap.append(input, box, txt);
      togglesGrid.appendChild(wrap);
      return input;
    };

    this.toggleBloom = mkToggle('HDR 블룸 글로우', (v) => this.cb.onUpdateSettings({ bloomEnabled: v }));
    this.toggleShadows = mkToggle('실시간 소프트 섀도우', (v) => this.cb.onUpdateSettings({ shadowsEnabled: v }));
    this.toggleAutoCycle = mkToggle('낮·밤 자동 순환', (v) => this.cb.onUpdateSettings({ autoCycleTime: v }));
    this.toggleMute = mkToggle('효과음 음소거', (v) => this.cb.onUpdateSettings({ muted: v }));

    studioCard.appendChild(togglesGrid);

    // Studio footer actions
    const sActions = this.el('div', 'studio-actions');
    const homeBtn = this.el('button', 'secondary-btn') as HTMLButtonElement;
    homeBtn.type = 'button';
    homeBtn.textContent = '스폰 귀환';
    homeBtn.addEventListener('click', () => this.cb.onTeleportHome());

    const resetBtn = this.el('button', 'secondary-btn') as HTMLButtonElement;
    resetBtn.type = 'button';
    resetBtn.textContent = '변경 초기화';
    resetBtn.addEventListener('click', () => this.cb.onResetEdits());

    const snapBtn = this.el('button', 'secondary-btn') as HTMLButtonElement;
    snapBtn.type = 'button';
    snapBtn.textContent = 'PNG 저장';
    snapBtn.addEventListener('click', () => this.cb.onCaptureScreenshot());

    const regenBtn = this.el('button', 'secondary-btn') as HTMLButtonElement;
    regenBtn.type = 'button';
    regenBtn.textContent = '새 시드';
    regenBtn.addEventListener('click', () => {
      const next = Math.floor(100000 + Math.random() * 899999);
      this.seedInput.value = String(next);
      this.cb.onRegenerateWorld(next);
      this.cb.onResumeGame();
    });

    const resumeBtn = this.el('button', 'primary-cta compact-cta') as HTMLButtonElement;
    resumeBtn.type = 'button';
    resumeBtn.textContent = '계속하기';
    resumeBtn.addEventListener('click', () => this.cb.onResumeGame());

    sActions.append(homeBtn, resetBtn, snapBtn, regenBtn, resumeBtn);
    studioCard.appendChild(sActions);

    this.studioModal.appendChild(studioCard);
    this.root.appendChild(this.studioModal);
  }

  public getSeedInputValue(): number {
    const parsed = parseInt(this.seedInput.value, 10);
    return Number.isFinite(parsed) ? parsed : 202612;
  }

  public flashToast(blockId: BlockIdType): void {
    const def = getBlockDef(blockId);
    this.toastEl.innerHTML = `<strong>${def.nameKo}</strong> <span>· ${def.nameEn}</span>`;
    this.toastEl.classList.add('visible');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 1500);
  }

  public showNotice(text: string): void {
    this.noticeEl.textContent = text;
    this.noticeEl.classList.add('visible');
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      this.noticeEl.classList.remove('visible');
    }, 1900);
  }

  public render(state: HudState): void {
    this.underwaterTint.classList.toggle('active', state.isUnderwater && state.mode !== 'title');

    this.titleLayer.classList.toggle('visible', state.mode === 'title');
    this.gameplayLayer.classList.toggle('visible', state.mode === 'playing' && !state.photoMode);
    this.paletteModal.classList.toggle('visible', state.mode === 'palette');
    this.studioModal.classList.toggle('visible', state.mode === 'studio');

    // Title moods
    for (const [id, btn] of this.titleMoodButtons.entries()) {
      btn.classList.toggle('active', state.timePreset === id);
    }

    // Gameplay telemetry (cached to avoid redundant DOM text writes)
    const biomeText = BIOME_NAMES[state.biome];
    if (biomeText !== this.lastBiomeText) {
      this.lastBiomeText = biomeText;
      this.biomeVal.textContent = biomeText;
    }
    const timeText = this.formatClock(state.timeOfDay);
    if (timeText !== this.lastTimeText) {
      this.lastTimeText = timeText;
      this.timeVal.textContent = timeText;
    }
    const coordsText = `X ${state.posX} · Y ${state.posY} · Z ${state.posZ}`;
    if (coordsText !== this.lastCoordsText) {
      this.lastCoordsText = coordsText;
      this.coordsVal.textContent = coordsText;
    }
    const fpsText = `${state.fps} FPS`;
    if (fpsText !== this.lastFpsText) {
      this.lastFpsText = fpsText;
      this.fpsVal.textContent = fpsText;
    }
    const moveKey = state.isFlying ? 'fly' : state.isSneaking ? 'sneak' : 'walk';
    if (moveKey !== this.lastMoveBadgeKey) {
      this.lastMoveBadgeKey = moveKey;
      this.flightBadge.textContent =
        moveKey === 'fly' ? '✈ 비행' : moveKey === 'sneak' ? '⬇ 앉기' : '🚶 보행';
      this.flightBadge.classList.toggle('flying', state.isFlying);
    }
    if (state.pointerLocked !== this.lastPointerLocked) {
      this.lastPointerLocked = state.pointerLocked;
      this.controlHintPill.classList.toggle('visible', !state.pointerLocked);
    }

    if (state.targetBlock !== this.lastTargetBlock) {
      this.lastTargetBlock = state.targetBlock;
      if (state.targetBlock !== null) {
        const def = getBlockDef(state.targetBlock);
        this.crosshair.classList.add('targeting');
        this.targetPill.textContent = def.nameKo;
        this.targetPill.classList.add('visible');
      } else {
        this.crosshair.classList.remove('targeting');
        this.targetPill.classList.remove('visible');
      }
    }

    // Hotbar icons & active class (only touch DOM when hotbar or activeSlot changes)
    const hotbarKey = state.hotbar.join(',');
    const iconsDirty = hotbarKey !== this.lastHotbarKey;
    const slotDirty = state.activeSlot !== this.lastActiveSlot;
    if (iconsDirty) {
      this.lastHotbarKey = hotbarKey;
    }
    if (slotDirty) {
      this.lastActiveSlot = state.activeSlot;
    }

    if (iconsDirty || slotDirty) {
      for (let i = 0; i < 9; i++) {
        const slot = this.hotbarSlots[i];
        slot.classList.toggle('active', i === state.activeSlot);
        if (iconsDirty) {
          const blockId = state.hotbar[i];
          const def = getBlockDef(blockId);
          const img = slot.querySelector('.slot-icon') as HTMLImageElement;
          img.src = this.icons.getIconDataUrl(blockId);
          slot.title = `${def.nameKo} (${def.nameEn})`;
        }
      }
    }

    // Studio state sync (only when studio modal is open and slider not actively focused)
    if (state.mode === 'studio') {
      if (document.activeElement !== this.studioTimeSlider) {
        this.studioTimeSlider.value = state.timeOfDay.toFixed(3);
      }
      this.studioTimeReadout.textContent = timeText;
      for (const [id, card] of this.studioMoodCards.entries()) {
        card.classList.toggle('active', state.timePreset === id);
      }
      for (const [id, btn] of this.studioQualityButtons.entries()) {
        btn.classList.toggle('active', state.settings.qualityPreset === id);
      }
      if (document.activeElement !== this.fovSlider) {
        this.fovSlider.value = String(state.settings.fov);
      }
      this.fovReadout.textContent = `${state.settings.fov}°`;
      if (document.activeElement !== this.distSlider) {
        this.distSlider.value = String(state.settings.renderDistance);
      }
      this.distReadout.textContent = `${state.settings.renderDistance} 청크`;
      this.toggleBloom.checked = state.settings.bloomEnabled;
      this.toggleShadows.checked = state.settings.shadowsEnabled;
      this.toggleAutoCycle.checked = state.settings.autoCycleTime;
      this.toggleMute.checked = state.settings.muted;
    }
  }

  private rebuildPaletteGrid(): void {
    for (const [cat, btn] of this.categoryButtons.entries()) {
      btn.classList.toggle('active', cat === this.activeCategory);
    }

    this.paletteGrid.innerHTML = '';
    const list =
      this.activeCategory === 'all'
        ? PLACEABLE_BLOCKS
        : PLACEABLE_BLOCKS.filter((b) => b.category === this.activeCategory);

    for (const def of list) {
      const item = this.el('button', 'palette-item') as HTMLButtonElement;
      item.type = 'button';
      const iconUrl = this.icons.getIconDataUrl(def.id);
      item.innerHTML = `
        <img src="${iconUrl}" alt="${def.nameKo}" />
        <span class="p-name">${def.nameKo}</span>
        <span class="p-sub">${def.nameEn}</span>
      `;
      item.addEventListener('click', () => this.cb.onAssignBlockToSlot(def.id));
      this.paletteGrid.appendChild(item);
    }
  }

  private formatClock(timeOfDay: number): string {
    const hoursFloat = (timeOfDay * 24) % 24;
    const h = Math.floor(hoursFloat);
    const m = Math.floor((hoursFloat - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  private el(tag: string, className: string): HTMLElement {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  private divider(): HTMLElement {
    return this.el('span', 'pill-sep');
  }
}
