export type ThemeMode = 'dark' | 'light';

export interface ProofMetric {
  readonly id: string;
  readonly value: string;
  readonly label: string;
}

export interface PortfolioProfile {
  readonly fullName: string;
  readonly displayName: string;
  readonly leadLine: string;
  readonly bio: string;
  readonly education: string;
  readonly location: string;
  readonly email: string;
  readonly instagramHandle: string;
  readonly instagramUrl: string;
  readonly githubUrl: string;
  readonly portraitSrc: string;
  readonly portraitAlt: string;
  readonly stackLine: string;
  readonly metrics: readonly ProofMetric[];
}

export interface ShaderPreset {
  readonly id: string;
  readonly label: string;
  readonly ior: number;
  readonly dispersion: number;
  readonly fresnelPower: number;
  readonly tintHex: string;
  readonly secondaryHex: string;
  readonly halation: number;
  readonly grain: number;
  readonly contrast: number;
  readonly temperatureKelvin: number;
  readonly exposure: number;
  readonly saturation: number;
}

export interface TriptychFrames {
  readonly leftSrc: string;
  readonly leftAlt: string;
  readonly centerSrc: string;
  readonly centerAlt: string;
  readonly rightSrc: string;
  readonly rightAlt: string;
}

export interface PublishedFilm {
  readonly id: string;
  readonly indexLabel: string;
  readonly brand: string;
  readonly brandId: string;
  readonly title: string;
  readonly year: string;
  readonly kelvin: number;
  readonly camera: string;
  readonly cameraColorSpec: string;
  readonly role: string;
  readonly creditLine: string;
  readonly summary: string;
  readonly youtubeId: string;
  readonly youtubeUrl: string;
  readonly triptych: TriptychFrames;
}

export interface BrandColorTokens {
  readonly canvas: string;
  readonly primary: string;
  readonly accent: string;
}

export interface BrandWorld {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly lightingKelvin: number;
  readonly specLine: string;
  readonly plateSrc: string;
  readonly plateAlt: string;
  readonly colorTokens: BrandColorTokens;
  readonly shaderPreset: ShaderPreset;
}

export interface ExperienceEntry {
  readonly id: string;
  readonly period: string;
  readonly organization: string;
  readonly role: string;
}

export interface PortfolioData {
  readonly profile: PortfolioProfile;
  readonly heroPreset: ShaderPreset;
  readonly works: readonly PublishedFilm[];
  readonly brandWorlds: readonly BrandWorld[];
  readonly experience: readonly ExperienceEntry[];
}

export interface HeroOpticalReadout {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly ior: number;
  readonly dragging: boolean;
}

export interface HeroShaderController {
  readonly backend: 'webgl2' | 'webgl' | '2d';
  setTheme(theme: ThemeMode): void;
  setPreset(preset: ShaderPreset): void;
  setReducedMotion(reduced: boolean): void;
  nudge?(dx: number, dy: number): void;
  onReadout?(listener: (readout: HeroOpticalReadout) => void): void;
  resize(): void;
  destroy(): void;
}

export interface GradeLookAdjustments {
  readonly temperatureOffset: number;
  readonly halation: number;
  readonly grain: number;
  readonly intensity: number;
}

export interface ToneCurvePoints {
  readonly shadow: number;
  readonly highlight: number;
}

export interface GradeLabController {
  readonly backend: 'webgl2' | 'webgl' | '2d';
  setBrandWorld(world: BrandWorld): void;
  setSplit(ratio: number): void;
  setTheme(theme: ThemeMode): void;
  setReducedMotion(reduced: boolean): void;
  setAdjustments?(adj: Partial<GradeLookAdjustments>): void;
  setCurvePoints?(curve: ToneCurvePoints): void;
  onHistogram?(listener: (bins: readonly number[]) => void): void;
  resize(): void;
  destroy(): void;
}

export interface ModalController {
  open(film: PublishedFilm, triggerEl?: HTMLElement | null): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export interface SectionCallbacks {
  onToggleTheme(): void;
  onOpenFilm(filmId: string, triggerEl: HTMLElement | null): void;
  onSelectBrandWorld(brandId: string): void;
  onGradeSplitChange(ratio: number): void;
  onCopyEmail(): void;
}

export interface AppState {
  theme: ThemeMode;
  activeBrandId: string;
  gradeSplit: number;
  reducedMotion: boolean;
}
