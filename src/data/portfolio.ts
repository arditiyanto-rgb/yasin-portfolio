import type { PortfolioData } from './types.ts';

export const PORTFOLIO_DATA: PortfolioData = {
  profile: {
    fullName: 'Muhammad Yassin Arditiyanto',
    displayName: 'Yassin',
    leadLine: 'Commercial film, color, and direction.',
    aboutStatement:
      'Videographer Supervisor in Jakarta. Directing, grading, and building for six brands.',
    craftLine:
      'Sony FX3 · DaVinci Resolve Studio 20 · Premiere Pro · After Effects · UNISMA Bekasi',
    location: 'Greater Jakarta, Indonesia',
    email: 'arditiyanto@gmail.com',
    instagramHandle: '@yassin_ardityanto',
    instagramUrl: 'https://www.instagram.com/yassin_ardityanto/',
    githubUrl: 'https://github.com/arditiyanto-rgb',
    portraitSrc: './plates/yasin-portrait.webp',
    portraitAlt: 'Studio portrait of Muhammad Yassin Arditiyanto against a dark backdrop',
  },
  works: [
    {
      id: 'work-bose',
      brand: 'Bose',
      brandId: 'bose',
      logoSrc: './logos/bose.png',
      title: 'Noise Cancelling Wired Earbuds',
      year: '2026',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 5200K',
      role: 'Videographer & Video Editor',
      summary:
        'Bose Indonesia studio launch commercial featuring Nastasia Adeline and Deva Aikawa across red and concrete studio sweeps.',
      youtubeId: 'mWx6C7vl9OE',
      youtubeUrl: 'https://www.youtube.com/watch?v=mWx6C7vl9OE',
      triptych: {
        leftSrc: './plates/tri-bose-l.webp',
        leftAlt:
          'Nastasia Adeline wearing Bose Noise Cancelling Wired Earbuds against a textured grey studio backdrop',
        centerSrc: './plates/tri-bose-c.webp',
        centerAlt:
          'Deva Aikawa and Nastasia Adeline wearing Bose wired earbuds in front of a red studio backdrop',
        rightSrc: './plates/tri-bose-r.webp',
        rightAlt:
          'Close perspective shot of Nastasia Adeline reaching toward the camera lens during the Bose commercial',
      },
    },
    {
      id: 'work-breville',
      brand: 'Breville',
      brandId: 'breville',
      logoSrc: './logos/breville.png',
      title: 'The Smart Oven Air Fryer',
      year: '2025',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 4600K',
      role: 'Videographer & Video Editor',
      summary:
        'Breville Indonesia culinary commercial with Chef Firhan filmed in 4600K natural kitchen daylight around whole roasted dishes.',
      youtubeId: 'TxbPc5LcwlI',
      youtubeUrl: 'https://www.youtube.com/watch?v=TxbPc5LcwlI',
      triptych: {
        leftSrc: './plates/tri-breville-l.webp',
        leftAlt: 'Chef Firhan holding a roasted fish tray in a Breville apron',
        centerSrc: './plates/tri-breville-c.webp',
        centerAlt:
          'Wide kitchen scene with Chef Firhan, co-star, and the brushed stainless Breville Smart Oven Air Fryer',
        rightSrc: './plates/tri-breville-r.webp',
        rightAlt:
          'Family dining table plated with roasted chicken and baked fish from the Breville commercial',
      },
    },
    {
      id: 'work-swisse',
      brand: 'Swisse',
      brandId: 'swisse',
      logoSrc: './logos/swisse.png',
      title: 'Collagen VERISOL',
      year: '2025',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 5600K',
      role: 'Videographer & Video Editor',
      summary:
        'Swisse Indonesia commercial pairing clean architectural walk-and-talk beats with a stylized pink Collagen Bank studio set.',
      youtubeId: 'BpKBES2LdiU',
      youtubeUrl: 'https://www.youtube.com/watch?v=BpKBES2LdiU',
      triptych: {
        leftSrc: './plates/tri-swisse-l.webp',
        leftAlt:
          'Talent walking through a bright architectural corridor in the Swisse Collagen commercial',
        centerSrc: './plates/tri-swisse-c.webp',
        centerAlt: 'Three performers inside the pink Collagen Bank studio set for Swisse Indonesia',
        rightSrc: './plates/tri-swisse-r.webp',
        rightAlt:
          'Surprised reaction shot holding a bank card in the Swisse Collagen VERISOL campaign',
      },
    },
    {
      id: 'work-buds-sensitive',
      brand: 'Buds Organics',
      brandId: 'buds',
      logoSrc: './logos/buds.png',
      title: 'Sensitive Skin Deserves Better',
      year: '2025',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 5400K',
      role: 'Videographer & Video Editor',
      summary:
        'Buds Organics Indonesia family film featuring Kayes and baby Elzhard in diffused 5400K morning window light.',
      youtubeId: 'GnabJIf5ZhU',
      youtubeUrl: 'https://www.youtube.com/watch?v=GnabJIf5ZhU',
      triptych: {
        leftSrc: './plates/tri-buds-sensitive-l.webp',
        leftAlt:
          'Kayes holding baby Elzhard during a warm home conversation in the Buds Organics film',
        centerSrc: './plates/tri-buds-sensitive-c.webp',
        centerAlt: 'Kayes holding baby Elzhard by sunlit curtains in Sensitive Skin Deserves Better',
        rightSrc: './plates/tri-buds-sensitive-r.webp',
        rightAlt:
          'Buds Organics Super Soothing lotion and cream tubes arranged on a sunlit tabletop',
      },
    },
    {
      id: 'work-buds-sleep',
      brand: 'Buds Organics',
      brandId: 'buds',
      logoSrc: './logos/buds.png',
      title: 'Better Than Deep Sleep',
      year: '2025',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 5400K',
      role: 'Videographer & Video Editor',
      summary:
        'Buds Organics Indonesia narrative spot casting baby Elzhard behind a miniature executive desk for Calming Rub Cream.',
      youtubeId: 'l7p2hArMvn0',
      youtubeUrl: 'https://www.youtube.com/watch?v=l7p2hArMvn0',
      triptych: {
        leftSrc: './plates/tri-buds-sleep-l.webp',
        leftAlt: 'Mother opening a jar of Buds Organics Calming Rub Cream in soft natural light',
        centerSrc: './plates/tri-buds-sleep-c.webp',
        centerAlt: 'Baby Elzhard dressed in a suit seated behind a Boss Elzhard office nameplate',
        rightSrc: './plates/tri-buds-sleep-r.webp',
        rightAlt:
          'Hand brushing sunlit green leaves for the Buds Organics No Harsh Chemical sequence',
      },
    },
    {
      id: 'work-buds-hair',
      brand: 'Buds Organics',
      brandId: 'buds',
      logoSrc: './logos/buds.png',
      title: 'Natural Hair Growth',
      year: '2025',
      cameraColorSpec: 'Sony FX3 · DaVinci Resolve Studio 20 · 5200K',
      role: 'Videographer & Video Editor',
      summary:
        'Buds Organics Indonesia living-room ensemble comedy built around warm interior lighting and backlit toddler hair texture.',
      youtubeId: 'H7u3XP8dgiA',
      youtubeUrl: 'https://www.youtube.com/watch?v=H7u3XP8dgiA',
      triptych: {
        leftSrc: './plates/tri-buds-hair-l.webp',
        leftAlt:
          'Backlit close-up of toddler hair volume in the Buds Organics Natural Hair Growth commercial',
        centerSrc: './plates/tri-buds-hair-c.webp',
        centerAlt:
          'Living-room cast reacting in surprise during the Buds Organics Hair Volume Booster spot',
        rightSrc: './plates/tri-buds-hair-r.webp',
        rightAlt: 'Comedic close-up reaction inside the living room for Natural Hair Growth',
      },
    },
  ],
  brandWorlds: [
    {
      id: 'bose',
      name: 'Bose',
      shortName: 'Bose',
      logoSrc: './logos/bose.png',
      logoAlt: 'Bose logo',
      lightingKelvin: 4300,
      specLine: 'Chiaroscuro metallic rim light',
      plateSrc: './plates/plate-bose.webp',
    },
    {
      id: 'breville',
      name: 'Breville',
      shortName: 'Breville',
      logoSrc: './logos/breville.png',
      logoAlt: 'Breville logo',
      lightingKelvin: 4600,
      specLine: 'Warm kitchen window daylight',
      plateSrc: './plates/plate-breville.webp',
    },
    {
      id: 'swisse',
      name: 'Swisse',
      shortName: 'Swisse',
      logoSrc: './logos/swisse.png',
      logoAlt: 'Swisse logo',
      lightingKelvin: 5600,
      specLine: 'Crisp athletic studio daylight',
      plateSrc: './plates/plate-swisse.webp',
    },
    {
      id: 'buds',
      name: 'Buds Organics',
      shortName: 'Buds',
      logoSrc: './logos/buds.png',
      logoAlt: 'Buds Organics logo',
      lightingKelvin: 5400,
      specLine: 'Diffused morning window light',
      plateSrc: './plates/plate-buds.webp',
    },
    {
      id: 'hokee',
      name: 'Hokee',
      shortName: 'Hokee',
      logoSrc: './logos/hokee.png',
      logoAlt: 'Hokee Hong Kong Cafe logo',
      lightingKelvin: 3400,
      specLine: 'Warm heritage cafe tungsten',
      plateSrc: './plates/plate-hokee.webp',
    },
    {
      id: 'byonic',
      name: 'Byonic Beauty',
      shortName: 'Byonic',
      logoSrc: './logos/byonic.png',
      logoAlt: 'Byonic Beauty logo',
      lightingKelvin: 5000,
      specLine: 'Backlit mineral daylight',
      plateSrc: './plates/plate-byonic.webp',
    },
  ],
  darkroomEffects: [
    { id: 'curves', label: 'Curves' },
    { id: 'halation', label: 'Halation' },
    { id: 'chromatic', label: 'Chromatic' },
    { id: 'fluted', label: 'Fluted Glass' },
    { id: 'duotone', label: 'Duotone' },
    { id: 'halftone', label: 'Halftone' },
    { id: 'grain', label: 'Grain' },
  ],
  experience: [
    {
      id: 'role-ibj-spv',
      organization: 'PT Inti Berkat Jaya & PAI',
      meta: 'Videographer Supervisor · 2024 to Present',
    },
    {
      id: 'role-creative-benua',
      organization: 'Creative Benua',
      meta: 'Videographer & Editor · 2023 to 2024',
    },
    {
      id: 'role-umyas-boutique',
      organization: 'Umyas Boutique',
      meta: 'Creative Visual & Video · 2022 to 2023',
    },
    {
      id: 'role-sumber-jaya',
      organization: 'Sumber Jaya Electro',
      meta: 'Video Production · 2022',
    },
    {
      id: 'role-ibnu-hajar',
      organization: 'PT Ibnu Hajar Persada',
      meta: 'Media Production · 2022',
    },
    {
      id: 'role-unisma',
      organization: 'BEM & HIMMA UNISMA',
      meta: 'Creative Division · 2020 to 2022',
    },
  ],
};
