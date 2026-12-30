import type { BenchShaderSpec } from '../engine/bleed-bench.ts';
import type { DarkroomFx } from '../engine/bleed-darkroom.ts';

export type ThemeMode = 'dark' | 'light';

export type BrandKey = 'bose' | 'breville' | 'swisse' | 'buds' | 'hokee' | 'byonic';

export interface PortfolioProfile {
  readonly fullName: string;
  readonly displayName: string;
  readonly leadLine: string;
  readonly aboutStatement: string;
  readonly craftLine: string;
  readonly location: string;
  readonly email: string;
  readonly instagramHandle: string;
  readonly instagramUrl: string;
  readonly githubUrl: string;
  readonly portraitSrc: string;
  readonly portraitAlt: string;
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
  readonly brand: string;
  readonly brandId: BrandKey;
  readonly logoSrc: string;
  readonly title: string;
  readonly year: string;
  readonly cameraColorSpec: string;
  readonly role: string;
  readonly summary: string;
  readonly youtubeId: string;
  readonly youtubeUrl: string;
  readonly triptych: TriptychFrames;
}

export interface BrandWorld {
  readonly id: BrandKey;
  readonly name: string;
  readonly shortName: string;
  readonly logoSrc: string;
  readonly logoAlt: string;
  readonly lightingKelvin: number;
  readonly specLine: string;
  readonly plateSrc: string;
}

export interface DarkroomEffectMeta {
  readonly id: DarkroomFx;
  readonly label: string;
}

export interface ExperienceEntry {
  readonly id: string;
  readonly organization: string;
  readonly meta: string;
}

export interface PortfolioData {
  readonly profile: PortfolioProfile;
  readonly works: readonly PublishedFilm[];
  readonly brandWorlds: readonly BrandWorld[];
  readonly darkroomEffects: readonly DarkroomEffectMeta[];
  readonly experience: readonly ExperienceEntry[];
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
  onSelectDarkroomBrand(brandId: BrandKey): void;
  onToggleDarkroomFx(fx: DarkroomFx): void;
  onDarkroomSplitChange(ratio: number): void;
  onDarkroomPointerX(nx: number): void;
  onSelectBenchShader(shaderId: BenchShaderSpec['id']): void;
  onBenchParamChange(index: 0 | 1 | 2, value: number): void;
}

export interface AppState {
  theme: ThemeMode;
  activeBrandId: BrandKey;
  darkroomSplit: number;
  darkroomFx: Record<DarkroomFx, boolean>;
  activeShaderId: BenchShaderSpec['id'];
}
