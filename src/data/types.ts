export type ThemeMode = 'dark' | 'light';

export type WorkViewMode = 'visual' | 'index';

export interface SocialLink {
  readonly id: string;
  readonly label: string;
  readonly url: string | null;
  readonly status: 'verified' | 'missing';
  readonly handle?: string;
}

export interface ProfileMetric {
  readonly id: string;
  readonly value: string;
  readonly label: string;
  readonly detail?: string;
}

export interface PortfolioProfile {
  readonly fullName: string;
  readonly displayName: string;
  readonly monogram: string;
  readonly role: string;
  readonly tagline: string;
  readonly summary: string;
  readonly location: string;
  readonly availability: string;
  readonly email: string;
  readonly github: string;
  readonly socials: readonly SocialLink[];
  readonly missingSocials: readonly string[];
  readonly metrics: readonly ProfileMetric[];
}

export interface ShaderPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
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

export interface ProjectVisualSpec {
  readonly palette: readonly string[];
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly mood: string;
  readonly lightingKelvin: number;
  readonly compositionBrief: string;
  readonly aspectRatio: '16/9' | '4/3' | '3/2' | '21/9' | '4/5';
  readonly posterSrc?: string;
  readonly posterAlt: string;
}

export interface ProjectWork {
  readonly id: string;
  readonly slug: string;
  readonly indexCode: string;
  readonly title: string;
  readonly brand: string;
  readonly brandId: string;
  readonly category: string;
  readonly year: string;
  readonly role: string;
  readonly featured: boolean;
  readonly summary: string;
  readonly challenge: string;
  readonly craftApproach: string;
  readonly lightingAndColor: string;
  readonly deliverables: readonly string[];
  readonly tools: readonly string[];
  readonly visualSpec: ProjectVisualSpec;
}

export interface BrandColorTokens {
  readonly canvas: string;
  readonly surface: string;
  readonly primary: string;
  readonly accent: string;
  readonly ink: string;
}

export interface BrandWorld {
  readonly id: string;
  readonly name: string;
  readonly discipline: string;
  readonly tagline: string;
  readonly description: string;
  readonly lightingKelvin: number;
  readonly lightingMood: string;
  readonly colorTokens: BrandColorTokens;
  readonly editorialPrinciples: readonly string[];
  readonly shaderPreset: ShaderPreset;
  readonly projectIds: readonly string[];
}

export interface PipelineStage {
  readonly id: string;
  readonly stageNumber: number;
  readonly name: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly tools: readonly string[];
}

export interface StackItem {
  readonly name: string;
  readonly role: string;
  readonly detail?: string;
}

export interface StackCategory {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly items: readonly StackItem[];
}

export interface TimelineEntry {
  readonly id: string;
  readonly period: string;
  readonly role: string;
  readonly organization: string;
  readonly location?: string;
  readonly summary: string;
  readonly highlights: readonly string[];
}

export interface PortfolioData {
  readonly profile: PortfolioProfile;
  readonly heroPreset: ShaderPreset;
  readonly works: readonly ProjectWork[];
  readonly brandWorlds: readonly BrandWorld[];
  readonly pipeline: readonly PipelineStage[];
  readonly stack: readonly StackCategory[];
  readonly timeline: readonly TimelineEntry[];
}

export interface HeroShaderController {
  readonly backend: 'webgl2' | 'webgl' | '2d';
  setTheme(theme: ThemeMode): void;
  setPreset(preset: ShaderPreset): void;
  setReducedMotion(reduced: boolean): void;
  resize(): void;
  destroy(): void;
}

export interface GradeLabController {
  readonly backend: 'webgl2' | 'webgl' | '2d';
  setBrandWorld(world: BrandWorld): void;
  setSplit(ratio: number): void;
  setTheme(theme: ThemeMode): void;
  setReducedMotion(reduced: boolean): void;
  resize(): void;
  destroy(): void;
}

export interface ModalController {
  open(project: ProjectWork, triggerEl?: HTMLElement | null): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export interface SectionCallbacks {
  onToggleTheme(): void;
  onSelectWorkView(mode: WorkViewMode): void;
  onSelectBrandWorld(brandId: string): void;
  onOpenProject(projectId: string, triggerEl: HTMLElement | null): void;
  onGradeSplitChange(ratio: number): void;
}

export interface AppState {
  theme: ThemeMode;
  workView: WorkViewMode;
  activeBrandId: string;
  gradeSplit: number;
  reducedMotion: boolean;
}
