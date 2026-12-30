import type { PortfolioData } from './types.ts';

const PLATE_PROVENANCE_NOTE =
  'Original studio lighting & grade study plate matching this brand visual specification.';

export const PORTFOLIO_DATA: PortfolioData = {
  profile: {
    fullName: 'Muhammad Yassin Arditiyanto',
    displayName: 'Yasin',
    monogram: 'YA',
    role: 'Videographer Supervisor and Creative Systems Builder',
    tagline:
      'Commercial cinematography, DaVinci Resolve color direction, and local AI production pipelines.',
    summary:
      'I direct commercial films, design lighting and color systems in DaVinci Resolve, and build local video automation tools across six consumer brands in Greater Jakarta.',
    location: 'Greater Jakarta, Indonesia',
    availability: 'Open to select commercial direction and creative systems collaborations',
    email: 'arditiyanto@gmail.com',
    github: 'https://github.com/arditiyanto-rgb',
    portraitSrc: './plates/yasin-portrait.webp',
    portraitAlt: 'Studio portrait of Muhammad Yassin Arditiyanto against a dark backdrop',
    education: 'Bachelor of Management (Marketing), UNISMA Bekasi',
    socials: [
      {
        id: 'email',
        label: 'Email',
        url: 'mailto:arditiyanto@gmail.com',
        status: 'verified',
        handle: 'arditiyanto@gmail.com',
      },
      {
        id: 'github',
        label: 'GitHub',
        url: 'https://github.com/arditiyanto-rgb',
        status: 'verified',
        handle: '@arditiyanto-rgb',
      },
      {
        id: 'instagram',
        label: 'Instagram',
        url: 'https://www.instagram.com/yassin_ardityanto/',
        status: 'verified',
        handle: '@yassin_ardityanto',
      },
      {
        id: 'linkedin',
        label: 'LinkedIn',
        url: null,
        status: 'missing',
      },
      {
        id: 'behance',
        label: 'Behance',
        url: null,
        status: 'missing',
      },
      {
        id: 'vimeo',
        label: 'Vimeo',
        url: null,
        status: 'missing',
      },
      {
        id: 'youtube',
        label: 'YouTube',
        url: null,
        status: 'missing',
      },
    ],
    missingSocials: ['LinkedIn', 'Behance', 'Vimeo', 'YouTube'],
    metrics: [
      {
        id: 'brands',
        value: '6',
        label: 'Consumer brands',
        detail: 'Breville, Bose, Swisse, Buds Organics, Hokee, and Byonic Beauty',
      },
      {
        id: 'years',
        value: '10+',
        label: 'Years in production',
        detail: 'Commercial photography, live event cinematography, and brand direction since 2016',
      },
      {
        id: 'commercials',
        value: '13',
        label: 'FY26 in-house commercials',
        detail: 'Delivered across studio and location shoots in one fiscal cycle',
      },
      {
        id: 'stages',
        value: '6',
        label: 'Pipeline stages',
        detail: 'Brief research through automated multi-format delivery',
      },
    ],
  },
  heroPreset: {
    id: 'optical-darkroom',
    label: 'Optical darkroom',
    description:
      'Neutral darkroom glass refraction with crimson spectral edge dispersion and fine 35mm grain.',
    ior: 1.48,
    dispersion: 0.026,
    fresnelPower: 3.1,
    tintHex: '#e12631',
    secondaryHex: '#2e2e32',
    halation: 0.34,
    grain: 0.14,
    contrast: 1.12,
    temperatureKelvin: 4800,
    exposure: 0.0,
    saturation: 1.04,
  },
  opticalPresets: [
    {
      id: 'chromatic-glass',
      label: 'Chromatic Glass',
      caption: 'Fluted cylindrical refraction splitting RGB channels across optical glass ribs.',
      params: [
        {
          key: 'paramA',
          label: 'Flutes',
          min: 8,
          max: 48,
          step: 1,
          defaultValue: 26,
          decimals: 0,
        },
        {
          key: 'paramB',
          label: 'Dispersion',
          min: 0,
          max: 0.16,
          step: 0.005,
          defaultValue: 0.07,
          decimals: 3,
        },
        {
          key: 'paramC',
          label: 'Frost',
          min: 0,
          max: 0.12,
          step: 0.005,
          defaultValue: 0.02,
          decimals: 3,
        },
      ],
    },
    {
      id: 'anamorphic-halation',
      label: 'Anamorphic Halation',
      caption: 'Horizontal cinema lens flare with crimson-amber 35mm highlight scatter.',
      params: [
        {
          key: 'paramA',
          label: 'Bloom',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.62,
          decimals: 2,
        },
        {
          key: 'paramB',
          label: 'Streak',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.48,
          decimals: 2,
        },
        {
          key: 'paramC',
          label: 'Threshold',
          min: 0.2,
          max: 0.95,
          step: 0.02,
          defaultValue: 0.58,
          decimals: 2,
        },
      ],
    },
    {
      id: 'liquid-aperture',
      label: 'Liquid Aperture',
      caption: 'Sculpted metallic iris blades bending studio light through reflective chrome.',
      params: [
        {
          key: 'paramA',
          label: 'Blades',
          min: 5,
          max: 12,
          step: 1,
          defaultValue: 8,
          decimals: 0,
        },
        {
          key: 'paramB',
          label: 'Chrome',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.78,
          decimals: 2,
        },
        {
          key: 'paramC',
          label: 'Warp',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.34,
          decimals: 2,
        },
      ],
    },
    {
      id: 'celluloid-grain',
      label: 'Celluloid Grain',
      caption: 'Luminance-weighted 35mm ISO film grain paired with optical halftone contrast.',
      params: [
        {
          key: 'paramA',
          label: 'ISO Grain',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.38,
          decimals: 2,
        },
        {
          key: 'paramB',
          label: 'Halftone',
          min: 0,
          max: 1,
          step: 0.02,
          defaultValue: 0.45,
          decimals: 2,
        },
        {
          key: 'paramC',
          label: 'Contrast',
          min: 0.8,
          max: 1.6,
          step: 0.02,
          defaultValue: 1.18,
          decimals: 2,
        },
      ],
    },
  ],
  brandWorlds: [
    {
      id: 'breville',
      name: 'Breville',
      discipline: 'Culinary appliances and espresso',
      tagline: 'Warm window light across brushed stainless steel, walnut, and real food.',
      description:
        'Culinary precision filmed in natural daylight kitchens. Brushed steel reflects warm key light while real food texture replaces synthetic steam.',
      lightingKelvin: 4600,
      lightingMood: 'Natural kitchen window daylight, 4000K to 5200K',
      plateSrc: './plates/plate-breville.webp',
      plateAlt:
        'Original lighting and grade study plate for Breville in 4600K warm window light over brushed steel and walnut',
      colorTokens: {
        canvas: '#1f2223',
        surface: '#2b2622',
        primary: '#d35b17',
        accent: '#046b99',
        ink: '#f7f3ee',
      },
      editorialPrinciples: [
        'Shape 4000K to 5200K window light across brushed steel, walnut, marble, and ceramic.',
        'Reserve preset blue #046B99 strictly for LCD readouts such as 200C, 9 Bar, and PID.',
        'Keep warm culinary storytelling separate from cool air-purifier scenes in #366082.',
        'Film real cooked food without heavy synthetic steam or promotional web badges.',
      ],
      shaderPreset: {
        id: 'breville-grade',
        label: 'Breville warm kitchen',
        description:
          'Natural 4600K daylight warmth with clean brushed steel neutrality and rich walnut shadows.',
        ior: 1.49,
        dispersion: 0.018,
        fresnelPower: 2.8,
        tintHex: '#d35b17',
        secondaryHex: '#1f2223',
        halation: 0.38,
        grain: 0.15,
        contrast: 1.14,
        temperatureKelvin: 4600,
        exposure: 0.04,
        saturation: 1.08,
      },
      projectIds: ['work-breville'],
    },
    {
      id: 'bose',
      name: 'Bose',
      discipline: 'Architectural acoustic hardware',
      tagline: 'One sharp rim light carving brushed metal, mesh, and leather out of deep shadow.',
      description:
        'Architectural contrast rooted in silence and sound. Monochrome clarity defines the frame, supported by restrained tungsten interiors and zero synthetic soundwaves.',
      lightingKelvin: 4300,
      lightingMood: 'Architectural chiaroscuro rim light',
      plateSrc: './plates/plate-bose.webp',
      plateAlt:
        'Original lighting and grade study plate for Bose with 4300K directional rim light on brushed metal and obsidian shadow',
      colorTokens: {
        canvas: '#131317',
        surface: '#1d1f24',
        primary: '#ffffff',
        accent: '#005bff',
        ink: '#f8f1e7',
      },
      editorialPrinciples: [
        'Carve aluminum, acoustic mesh, and leather into deep #131317 shadow with one directional rim light.',
        'Default to pure monochrome white #FFFFFF and warm stone #CEC6BC, using at most one sonic accent per project.',
        'Reject neon waveforms, fake equalizer graphics, and retail discount clutter.',
        'Deliver locked 48 kHz display masters with zero black letterbox or pillarbox bars.',
      ],
      shaderPreset: {
        id: 'bose-grade',
        label: 'Bose chiaroscuro',
        description:
          'Deep obsidian blacks with crisp metallic edge separation and restrained cool midtones.',
        ior: 1.54,
        dispersion: 0.02,
        fresnelPower: 3.4,
        tintHex: '#005bff',
        secondaryHex: '#131317',
        halation: 0.2,
        grain: 0.12,
        contrast: 1.24,
        temperatureKelvin: 4300,
        exposure: -0.06,
        saturation: 0.86,
      },
      projectIds: ['work-bose', 'work-systems'],
    },
    {
      id: 'swisse',
      name: 'Swisse',
      discipline: 'Active wellness and nutrition',
      tagline: 'Candid athletic daylight framed in Swisse Red, Warm Beige, and Peach.',
      description:
        'Energetic outdoor and studio daylight built around real physical movement. The bottle appears inside active routines rather than staged studio tables.',
      lightingKelvin: 5600,
      lightingMood: 'Crisp candid athletic daylight, 5600K',
      plateSrc: './plates/plate-swisse.webp',
      plateAlt:
        'Original lighting and grade study plate for Swisse in 5600K athletic daylight with crimson and warm beige accents',
      colorTokens: {
        canvas: '#161614',
        surface: '#22211e',
        primary: '#ec3834',
        accent: '#ffb8af',
        ink: '#f3f1e9',
      },
      editorialPrinciples: [
        'Pair full-bleed candid sport photography with clean frame structures in Red #EC3834, Beige #F3F1E9, and Peach #FFB8AF.',
        'Hold clear product and label legibility for at least three seconds inside active movement.',
        'Keep skin tones accurate under 5600K daylight without over-saturating packaging reds.',
        'Follow strict local regulatory compliance with factual daily wellness claims only.',
      ],
      shaderPreset: {
        id: 'swisse-grade',
        label: 'Swisse daylight',
        description:
          'Balanced 5600K outdoor daylight with clean skin luminance and controlled crimson separation.',
        ior: 1.46,
        dispersion: 0.015,
        fresnelPower: 2.6,
        tintHex: '#ec3834',
        secondaryHex: '#22211e',
        halation: 0.16,
        grain: 0.09,
        contrast: 1.08,
        temperatureKelvin: 5600,
        exposure: 0.08,
        saturation: 1.06,
      },
      projectIds: ['work-swisse'],
    },
    {
      id: 'buds',
      name: 'Buds Organics',
      discipline: 'Certified organic baby and kids care',
      tagline: 'Soft morning window light and unretouched natural skin tones.',
      description:
        'Calm, tactile family cinematography shaped with wide diffused daylight. Sub-lines shift cleanly between warm cream amber and crisp soothing ice blue.',
      lightingKelvin: 5400,
      lightingMood: 'Diffused morning window light, 5200K to 5600K',
      plateSrc: './plates/plate-buds.webp',
      plateAlt:
        'Original lighting and grade study plate for Buds Organics in 5400K diffused morning window light with cream and amber tones',
      colorTokens: {
        canvas: '#1d1916',
        surface: '#2a231e',
        primary: '#ff9f19',
        accent: '#64d0e4',
        ink: '#faf7f2',
      },
      editorialPrinciples: [
        'Diffuse 5200K to 5600K morning light for gentle shadow roll-off and open 35 to 45 percent whitespace.',
        'Keep baby and family skin straight out of camera with zero generative AI on faces or skin.',
        'Switch color worlds cleanly between Warm Cream with Amber #FF9F19 and Super Soothing Ice Blue #64D0E4.',
        'Match visible product bottles one-to-one with spoken narration and calm pacing.',
      ],
      shaderPreset: {
        id: 'buds-grade',
        label: 'Buds morning light',
        description:
          'Soft low-contrast 5400K shoulder with warm cream highlights and gentle organic neutrality.',
        ior: 1.44,
        dispersion: 0.012,
        fresnelPower: 2.2,
        tintHex: '#ff9f19',
        secondaryHex: '#2a231e',
        halation: 0.26,
        grain: 0.08,
        contrast: 0.96,
        temperatureKelvin: 5400,
        exposure: 0.08,
        saturation: 0.95,
      },
      projectIds: ['work-buds', 'work-buds-sleep', 'work-buds-hair'],
    },
    {
      id: 'hokee',
      name: 'Hokee',
      discipline: 'Hong Kong cafe heritage hospitality',
      tagline: 'Warm dining-room tungsten over dark timber, brass amber, and jade tile.',
      description:
        'Appetite-first Cha Chaan Teng cinematography built around glossy sauces, crisp crusts, and full shared tables. A custom 33-point LUT locks heritage warmth.',
      lightingKelvin: 3400,
      lightingMood: 'Warm heritage cafe tungsten, 3400K',
      plateSrc: './plates/plate-hokee.webp',
      plateAlt:
        'Original lighting and grade study plate for Hokee in warm 3400K cafe tungsten over dark timber, amber, and jade tile',
      colorTokens: {
        canvas: '#162c1a',
        surface: '#28231b',
        primary: '#c08133',
        accent: '#35706d',
        ink: '#faf7f1',
      },
      editorialPrinciples: [
        'Anchor frames in dark timber #28231B, heritage amber #C08133, jade cafe tile #35706D, and fine 1pt gold borders.',
        'Shoot lively group dining and close appetite textures rather than empty tables or passing social trends.',
        'Apply a calibrated 33-point cube LUT to hold warm golden glazes and rich shadow depth.',
        'Open and close every film with the traditional heritage mark and consistent multi-length cutdowns.',
      ],
      shaderPreset: {
        id: 'hokee-grade',
        label: 'Hokee heritage tungsten',
        description:
          'Warm 3400K amber midtones over deep timber shadows and subtle jade contrast.',
        ior: 1.5,
        dispersion: 0.019,
        fresnelPower: 2.9,
        tintHex: '#c08133',
        secondaryHex: '#162c1a',
        halation: 0.42,
        grain: 0.17,
        contrast: 1.16,
        temperatureKelvin: 3400,
        exposure: 0.02,
        saturation: 1.12,
      },
      projectIds: ['work-hokee'],
    },
    {
      id: 'byonic',
      name: 'Byonic Beauty',
      discipline: 'Beauty-tech shower water filtration',
      tagline: 'Clean bathroom daylight paired with backlit filtration proof in half a second.',
      description:
        'Daily water-care hardware direction balancing luminous bathroom routines with unmistakable visual proof of 12-stage sediment filtration.',
      lightingKelvin: 5000,
      lightingMood: 'Natural bathroom daylight with crisp cylinder backlight',
      plateSrc: './plates/plate-byonic.webp',
      plateAlt:
        'Original lighting and grade study plate for Byonic Beauty in 5000K bathroom daylight with backlit filtration cylinder clarity',
      colorTokens: {
        canvas: '#1e1c1d',
        surface: '#28272a',
        primary: '#4a6b94',
        accent: '#e1574a',
        ink: '#fafbfd',
      },
      editorialPrinciples: [
        'Backlight the transparent filter cylinder so clean water versus sediment reads within 0.5 seconds on mute.',
        'Reserve filtration steel blue #4A6B94 and 0.75pt L-bracket contours for technical proof overlays.',
        'Keep skin and hair texture authentic in bright natural bathroom light without heavy blur.',
        'Separate beauty-tech water filtration cleanly from cosmetic lipstick palettes or legacy coffee cues.',
      ],
      shaderPreset: {
        id: 'byonic-grade',
        label: 'Byonic mineral daylight',
        description:
          'Crisp 5000K mineral clarity with cool steel-blue optical refraction and clean specular water highlights.',
        ior: 1.55,
        dispersion: 0.026,
        fresnelPower: 3.3,
        tintHex: '#4a6b94',
        secondaryHex: '#1e1c1d',
        halation: 0.24,
        grain: 0.09,
        contrast: 1.1,
        temperatureKelvin: 5000,
        exposure: 0.06,
        saturation: 0.98,
      },
      projectIds: ['work-byonic'],
    },
  ],
  works: [
    {
      id: 'work-breville',
      slug: 'breville-smart-oven-air-fryer',
      indexCode: '01',
      title: 'The Smart Oven Air Fryer Commercial',
      brand: 'Breville',
      brandId: 'breville',
      category: 'Commercial direction',
      year: '2025',
      role: 'Videographer and Video Editor',
      featured: true,
      summary:
        'Published Breville Indonesia kitchen commercial with Chef Firhan, built around whole roasted dishes and crisp countertop precision in natural daylight.',
      challenge:
        'Home appliance commercials often fall flat when food looks staged or steel surfaces glare under harsh studio units. The film needed lively culinary energy around Chef Firhan while keeping the Smart Oven Air Fryer readout and brushed steel readable in every frame.',
      craftApproach:
        'I framed bright wide kitchen setups beside tight food-reveal shots so Chef Firhan and family reactions stay central while the oven doors, racks, and golden roast carry the product proof in real time.',
      lightingAndColor:
        'Natural 4000K to 5200K kitchen window light balanced across brushed stainless steel, timber accents, and real cooked dishes. Graded in DaVinci Resolve for clean neutral steel and appetizing warm highlights.',
      deliverables: [
        'Published YouTube commercial master (16:9)',
        'Social cutdowns for digital campaign distribution',
        'Multi-angle culinary demonstration coverage',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Studio Lighting Rig'],
      videoUrl: 'https://www.youtube.com/watch?v=TxbPc5LcwlI',
      youtubeId: 'TxbPc5LcwlI',
      visualSpec: {
        palette: ['#1f2223', '#2b2622', '#9a6947', '#d35b17', '#046b99'],
        primaryColor: '#2b2622',
        accentColor: '#d35b17',
        mood: 'Warm sunlit brushed steel and walnut kitchen',
        lightingKelvin: 4600,
        compositionBrief:
          'Bright home kitchen daylight featuring Chef Firhan beside the brushed stainless Smart Oven Air Fryer with roasted chicken and baked fish.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-breville-oven.webp',
        posterAlt:
          'Published YouTube commercial thumbnail for Breville The Smart Oven Air Fryer featuring Chef Firhan',
        provenanceNote:
          'Published commercial film on Breville Indonesia YouTube channel. Role: Videographer and Video Editor.',
      },
    },
    {
      id: 'work-swisse',
      slug: 'swisse-collagen-verisol-commercial',
      indexCode: '02',
      title: 'Swisse Collagen VERISOL Commercial',
      brand: 'Swisse',
      brandId: 'swisse',
      category: 'Commercial campaign',
      year: '2025',
      role: 'Videographer and Video Editor',
      featured: true,
      summary:
        'Published Swisse Indonesia commercial combining a playful pink Collagen Bank studio set with crisp natural-light product storytelling.',
      challenge:
        'Beauty supplement ads risk feeling repetitive when shot as plain talking-head reviews. The campaign needed a memorable visual metaphor alongside clean, trustworthy product presentation and natural skin tones.',
      craftApproach:
        'I filmed both the stylized pink studio vault scenes and clean architectural walk-and-talk beats, then cut them with tight comedic timing so the VERISOL benefit lands clearly before the direct product close.',
      lightingAndColor:
        'Soft 5600K daylight matched across clean stone hallway frames and saturated pink studio walls, keeping talent skin luminance accurate while holding Swisse Red packaging separation.',
      deliverables: [
        'Published YouTube commercial master (16:9)',
        'Vertical social edits for Reels and TikTok',
        'Studio concept and talent product coverage',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Adobe After Effects'],
      videoUrl: 'https://www.youtube.com/watch?v=BpKBES2LdiU',
      youtubeId: 'BpKBES2LdiU',
      visualSpec: {
        palette: ['#161614', '#f3f1e9', '#ec3834', '#ffb8af', '#60806b'],
        primaryColor: '#22211e',
        accentColor: '#ec3834',
        mood: 'Crisp studio and architectural daylight',
        lightingKelvin: 5600,
        compositionBrief:
          'Direct-to-camera product presentation in soft architectural daylight paired with high-key pink Collagen Bank studio sequences.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-swisse-collagen.webp',
        posterAlt:
          'Published YouTube commercial frame for Swisse Collagen VERISOL showing talent presenting the bottle',
        provenanceNote:
          'Published commercial film on Swisse Indonesia YouTube channel. Role: Videographer and Video Editor.',
      },
    },
    {
      id: 'work-buds',
      slug: 'buds-sensitive-skin-deserves-better',
      indexCode: '03',
      title: 'Sensitive Skin Deserves Better',
      brand: 'Buds Organics',
      brandId: 'buds',
      category: 'Commercial film',
      year: '2025',
      role: 'Videographer and Video Editor',
      featured: true,
      summary:
        'Published Buds Organics Indonesia family film featuring Kayes and baby Elzhard in soft morning window light for the Super Soothing range.',
      challenge:
        'Filming with infants requires calm set energy and flexible single-camera blocking so genuine parent-child reactions stay natural while every soothing cream tube reads clearly on screen.',
      craftApproach:
        'I followed intimate home routines through foreground framing and gentle rack focuses, pairing candid care moments with clean sunlit hero shots of the Soothing Lotion and Moisturising Cream lineup.',
      lightingAndColor:
        'Diffused 5400K morning window light shaped for gentle shadow roll-off and honest unretouched baby skin tones, balancing warm home neutrals with Super Soothing ice-blue accents.',
      deliverables: [
        'Published YouTube commercial master (16:9)',
        'Digital social cutdowns and product reels',
        'Natural-light tabletop product inserts',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Studio Lighting Rig'],
      videoUrl: 'https://www.youtube.com/watch?v=GnabJIf5ZhU',
      youtubeId: 'GnabJIf5ZhU',
      visualSpec: {
        palette: ['#1d1916', '#faf7f2', '#ff9f19', '#64d0e4', '#52312d'],
        primaryColor: '#2a231e',
        accentColor: '#64d0e4',
        mood: 'Diffused warm morning window light',
        lightingKelvin: 5400,
        compositionBrief:
          'Soft daylight family cinematography featuring Kayes and baby Elzhard with the Buds Organics Super Soothing range.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-buds-sensitive.webp',
        posterAlt:
          'Published YouTube commercial thumbnail for Buds Organics Sensitive Skin Deserves Better with Kayes and Elzhard',
        provenanceNote:
          'Published commercial film on Buds Organics Indonesia YouTube channel. Role: Videographer and Video Editor.',
      },
    },
    {
      id: 'work-buds-sleep',
      slug: 'buds-better-than-deep-sleep',
      indexCode: '04',
      title: 'Better Than Deep Sleep Commercial',
      brand: 'Buds Organics',
      brandId: 'buds',
      category: 'Commercial film',
      year: '2025',
      role: 'Videographer and Video Editor',
      featured: false,
      summary:
        'Published Buds Organics Indonesia narrative commercial casting baby Elzhard as Boss Elzhard to introduce Calming Rub Cream.',
      challenge:
        'Turning a soothing bedtime balm into a memorable hook meant blending playful office comedy with warm maternal care without breaking visual continuity across lighting moods.',
      craftApproach:
        'I shot low-angle office desk compositions to sell the miniature executive gag, then transitioned cleanly into soft handheld close-ups of cream application and sunlit botanical inserts.',
      lightingAndColor:
        'Contrasted crisp key-lit boardroom frames against gentle 5400K morning light and natural backlit foliage, holding clean organic skin tones throughout the edit.',
      deliverables: [
        'Published YouTube commercial master (16:9)',
        'Short-form social teaser cuts',
        'Backlit organic ingredient b-roll',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Adobe After Effects'],
      videoUrl: 'https://www.youtube.com/watch?v=l7p2hArMvn0',
      youtubeId: 'l7p2hArMvn0',
      visualSpec: {
        palette: ['#1d1916', '#faf7f2', '#64d0e4', '#ff9f19', '#2b3a4a'],
        primaryColor: '#2a231e',
        accentColor: '#64d0e4',
        mood: 'Playful office contrast into calm soothing daylight',
        lightingKelvin: 5400,
        compositionBrief:
          'Low-angle office framing of baby Elzhard behind a Boss Elzhard desk paired with calm Buds Organics Calming Rub Cream close-ups.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-buds-sleep.webp',
        posterAlt:
          'Published YouTube commercial thumbnail for Buds Organics Better Than Deep Sleep featuring Calming Rub Cream',
        provenanceNote:
          'Published commercial film on Buds Organics Indonesia YouTube channel. Role: Videographer and Video Editor.',
      },
    },
    {
      id: 'work-buds-hair',
      slug: 'buds-natural-hair-growth-commercial',
      indexCode: '05',
      title: 'Natural Hair Growth Commercial',
      brand: 'Buds Organics',
      brandId: 'buds',
      category: 'Color and light',
      year: '2025',
      role: 'Videographer and Video Editor',
      featured: false,
      summary:
        'Published Buds Organics Indonesia living-room comedy film highlighting Hair Volume Booster with warm indoor lighting and crisp hair texture.',
      challenge:
        'Group comedy scenes in a residential living room mix warm pendant fixtures with cool exterior windows. Both expressive ensemble reactions and fine toddler hair texture needed to stay clean in the same shot.',
      craftApproach:
        'I balanced wide living-room blocking with tight reaction pickups and soft backlit toddler close-ups, cutting on vocal beat and expression changes to keep the comedic reveal sharp.',
      lightingAndColor:
        'Blended warm interior practical lamps with soft diffused daylight fill around 5200K, preserving natural skin tones across six cast members and clean separation along fine hair strands.',
      deliverables: [
        'Published YouTube commercial master (16:9)',
        'Vertical social cutdowns for campaign reach',
        'Multi-cast comedic coverage and product inserts',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Studio Lighting Rig'],
      videoUrl: 'https://www.youtube.com/watch?v=H7u3XP8dgiA',
      youtubeId: 'H7u3XP8dgiA',
      visualSpec: {
        palette: ['#1d1916', '#faf7f2', '#ff9f19', '#8ea63c', '#52312d'],
        primaryColor: '#2a231e',
        accentColor: '#ff9f19',
        mood: 'Warm living-room daylight with soft backlit hair detail',
        lightingKelvin: 5200,
        compositionBrief:
          'Expressive living-room ensemble framed in warm interior light beside soft backlit toddler hair close-ups and Hair Volume Booster.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-buds-hair.webp',
        posterAlt:
          'Published YouTube commercial thumbnail for Buds Organics Natural Hair Growth featuring Hair Volume Booster',
        provenanceNote:
          'Published commercial film on Buds Organics Indonesia YouTube channel. Role: Videographer and Video Editor.',
      },
    },
    {
      id: 'work-bose',
      slug: 'bose-noise-cancelling-wired-earbuds',
      indexCode: '06',
      title: 'Noise Cancelling Wired Earbuds Commercial',
      brand: 'Bose',
      brandId: 'bose',
      category: 'Commercial film',
      year: '2026',
      role: 'Videographer and Video Editor',
      featured: true,
      summary:
        'Published Bose Indonesia studio commercial featuring Nastasia Adeline (Adel) and Deva Aikawa for the Noise Cancelling Wired Earbuds.',
      challenge:
        'Filming matte black wired earbuds and thin inline cables against saturated red, cobalt blue, and emerald backdrops makes skin tones shift and fine hardware edges vanish fast. The edit also needed to turn a raw studio set into a sharp throwback launch cut inside fifty seconds.',
      craftApproach:
        'I opened on wide cyclorama crew frames as paper sweeps dropped behind Nastasia Adeline and Deva Aikawa, then tightened into ear-fit close-ups, inline remote details, and macro hardware passes cut to rhythmic camera motion and the Bose line wipe.',
      lightingAndColor:
        'Balanced 5200K studio softbox key light with controlled fill to stop red and green paper spill on skin while keeping black earbud housings crisp. Graded in DaVinci Resolve for accurate skin tones, saturated backdrop separation, and full-frame 16:9 output with zero black bars.',
      deliverables: [
        'Published YouTube commercial master (16:9, 4K)',
        'Vertical 9:16 social cutdowns for campaign release',
        'Studio talent coverage and macro hardware inserts',
      ],
      tools: ['Sony FX3', 'Sony A6600', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro'],
      videoUrl: 'https://www.youtube.com/watch?v=mWx6C7vl9OE',
      youtubeId: 'mWx6C7vl9OE',
      visualSpec: {
        palette: ['#131317', '#c8102e', '#1e7bd7', '#2fa451', '#ffffff'],
        primaryColor: '#131317',
        accentColor: '#c8102e',
        mood: 'High-contrast studio daylight over saturated paper backdrops',
        lightingKelvin: 5200,
        compositionBrief:
          'Studio cyclorama shoot featuring Nastasia Adeline and Deva Aikawa wearing Bose Noise Cancelling Wired Earbuds across red, blue, and green paper backdrops.',
        aspectRatio: '16/9',
        posterSrc: './plates/yt-bose-adel.webp',
        posterAlt:
          'Published YouTube commercial thumbnail for Bose Noise Cancelling Wired Earbuds featuring Nastasia Adeline and Deva Aikawa against a red studio backdrop',
        provenanceNote:
          'Published commercial film on the official Bose Indonesia YouTube channel, filmed and edited by Yasin.',
      },
    },
    {
      id: 'work-hokee',
      slug: 'hokee-cha-chaan-teng-heritage',
      indexCode: '07',
      title: 'Hong Kong Cafe Heritage Appetite Film',
      brand: 'Hokee',
      brandId: 'hokee',
      category: 'Color and light',
      year: '2025',
      role: 'Direction, camera, and post',
      featured: false,
      summary:
        'Appetite-first Cha Chaan Teng commercial storytelling capturing warm table steam, crispy textures, and lively group dining.',
      challenge:
        'Restaurant films lose energy when dishes sit cold on empty sets. The footage needed authentic Hong Kong cafe warmth and immediate appetite appeal across long and six-second social cuts.',
      craftApproach:
        'I timed kitchen plating straight into locked macro and 45-degree camera setups, pairing close food pours with wide bustling dining tables and clean cut-on-action rhythm.',
      lightingAndColor:
        '3400K warm amber dining tungsten against dark wood #28231B and jade tiles #35706D, finished through a calibrated 33-point cube LUT for golden highlights and rich shadows.',
      deliverables: [
        '45s to 60s brand commercial',
        '30s, 15s, and 6s social cutdowns',
        'Operational hospitality training cuts',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Adobe Premiere Pro', 'Custom 33-Point LUT'],
      visualSpec: {
        palette: ['#162c1a', '#28231b', '#c08133', '#35706d', '#e0cb8a'],
        primaryColor: '#28231b',
        accentColor: '#c08133',
        mood: 'Warm tungsten Hong Kong cafe heritage',
        lightingKelvin: 3400,
        compositionBrief:
          'Low-angle warm amber dining light catching rising steam over dark timber and heritage jade tile framed by a crisp 1pt brass rule.',
        aspectRatio: '16/9',
        posterSrc: './plates/plate-hokee.webp',
        posterAlt:
          'Original lighting study plate in Hokee 3400K heritage amber and jade palette',
        provenanceNote: PLATE_PROVENANCE_NOTE,
      },
    },
    {
      id: 'work-byonic',
      slug: 'byonic-water-filtration-proof',
      indexCode: '08',
      title: 'Twelve-Stage Filtration Visual Proof',
      brand: 'Byonic Beauty',
      brandId: 'byonic',
      category: 'Color and light',
      year: '2026',
      role: 'Creative direction and visual systems',
      featured: false,
      summary:
        'Beauty-tech hardware direction designed so clean water versus sediment proof reads within half a second on mute.',
      challenge:
        'Consumers scroll past water-filter hardware unless the filtration mechanism is visually obvious without sound. The brand also required clear separation from cosmetics tropes.',
      craftApproach:
        'I structured a three-beat visual sequence covering daily skin and hair friction, a reveal bridge, and direct filtration proof with crisp 0.75pt technical L-bracket callouts.',
      lightingAndColor:
        'Clean 5000K natural bathroom daylight combined with focused cylinder backlighting that illuminates suspended sediment against crisp mineral clarity and #4A6B94 diagram accents.',
      deliverables: [
        'Launch visual direction system',
        'Mute-first filtration proof sequences',
        '9:16 daily ritual video framework',
      ],
      tools: ['Sony FX3', 'DaVinci Resolve Studio 20', 'Bleed', 'Adobe After Effects'],
      visualSpec: {
        palette: ['#1e1c1d', '#28272a', '#4a6b94', '#e1574a', '#fafbfd'],
        primaryColor: '#28272a',
        accentColor: '#4a6b94',
        mood: 'Clean mineral daylight and backlit water clarity',
        lightingKelvin: 5000,
        compositionBrief:
          'Backlit clear water cylinder splitting suspended mineral particles from pure optical water beside crisp 0.75pt steel-blue technical callout lines.',
        aspectRatio: '16/9',
        posterSrc: './plates/plate-byonic.webp',
        posterAlt:
          'Original lighting study plate in Byonic Beauty 5000K mineral daylight and steel-blue palette',
        provenanceNote: PLATE_PROVENANCE_NOTE,
      },
    },
    {
      id: 'work-systems',
      slug: 'local-ai-video-production-pipeline',
      indexCode: '09',
      title: 'Local AI and Video Production Pipeline',
      brand: 'Creative Systems',
      brandId: 'bose',
      category: 'Production systems',
      year: '2026',
      role: 'Systems architect and builder',
      featured: false,
      summary:
        'Custom local CLI tools unifying searchable video references, hybrid AI previz decisions, hardware FFmpeg exports, LUFS audio checks, and slide QA.',
      challenge:
        'Running six consumer brands with a lean videography team creates repetitive bottlenecks in reference lookup, storyboard compliance, audio loudness checks, and multi-ratio rendering.',
      craftApproach:
        'I built deterministic local tools around Python, SQLite FTS5 video indexing, FFmpeg NVENC hardware encoding, Earshot loudness audits, and automated Google Slides visual checks. Every shot gets a REAL, AI, or HYBRID label during pre-production so real cameras protect hero product accuracy.',
      lightingAndColor:
        'Automated checks verify Rec.709 color consistency, zero black-bar crop detection, exact safe-zone overlays for vertical feeds, and brand hex compliance before client review.',
      deliverables: [
        'SQLite FTS5 reference video catalog',
        'Automated storyboard deck diff and QA CLI',
        'FFmpeg NVENC batch render and crop-check pipeline',
        'Earshot LUFS loudness and sync checker',
      ],
      tools: [
        'Python',
        'FFmpeg NVENC',
        'SQLite FTS5',
        'Earshot',
        'Google Flow',
        'Bleed',
        'Google Slides API',
      ],
      visualSpec: {
        palette: ['#0c0c0d', '#1d1f24', '#e12631', '#046b99', '#f5f5f7'],
        primaryColor: '#1d1f24',
        accentColor: '#e12631',
        mood: 'Precision darkroom instrument telemetry',
        lightingKelvin: 4800,
        compositionBrief:
          'Precision darkroom schematic with Rec.709 waveform curves, crop-detect bounding rules, and clean crimson optical alignment marks on obsidian ground.',
        aspectRatio: '16/9',
        posterSrc: './plates/plate-systems.webp',
        posterAlt:
          'Original darkroom schematic study plate for local video production automation pipeline',
        provenanceNote: PLATE_PROVENANCE_NOTE,
      },
    },
  ],
  pipeline: [
    {
      id: 'stage-brief',
      stageNumber: 1,
      name: 'Brief and visual research',
      shortLabel: 'Research',
      summary:
        'Verify campaign goals, lock brand lighting rules, and query the local indexed commercial reference database before sketching a frame.',
      inputs: ['Campaign objective and deliverables', 'Brand visual and compliance bible'],
      outputs: ['Locked creative direction brief', 'Approved motion reference board'],
      tools: ['SQLite FTS5 Reference Index', 'Google Slides', 'Bleed'],
    },
    {
      id: 'stage-previz',
      stageNumber: 2,
      name: 'Storyboard and AI previz',
      shortLabel: 'Previz',
      summary:
        'Draft atomic one-shot scenes with loop GIF references and mark every shot as REAL, AI, or HYBRID before booking the shoot.',
      inputs: ['Approved narrative script', 'Brand lighting and color tokens'],
      outputs: ['Atomic storyboard deck', 'REAL / AI / HYBRID shot list'],
      tools: ['Google Flow (Veo and Imagen)', 'Runway', 'Google Slides API'],
    },
    {
      id: 'stage-production',
      stageNumber: 3,
      name: 'Production and cinematography',
      shortLabel: 'Shoot',
      summary:
        'Direct lighting ratios, camera movement, and 10-bit 4:2:2 Sony FX3 capture so practical hero products and transitions work on set.',
      inputs: ['Final technical shot list', 'Camera, optics, and lighting rig'],
      outputs: ['10-bit S-Log3 camera masters', 'Verified practical transitions'],
      tools: ['Sony FX3', 'Sony A6600', 'Studio Lighting Rig'],
    },
    {
      id: 'stage-edit',
      stageNumber: 4,
      name: 'Edit and motion assembly',
      shortLabel: 'Edit',
      summary:
        'Shape narrative rhythm, sound-led transitions, and product proof before adapting masters cleanly into 16:9, 1:1, and 9:16 ratios.',
      inputs: ['Camera masters and previz plates', 'Dialogue, voiceover, and music bed'],
      outputs: ['Picture-locked master cut', 'Product-led short-form cutdowns'],
      tools: ['DaVinci Resolve Studio 20', 'Adobe After Effects', 'CapCut'],
    },
    {
      id: 'stage-grade',
      stageNumber: 5,
      name: 'Color grade and audio mastering',
      shortLabel: 'Grade and audio',
      summary:
        'Run Color Space Transform node trees per brand world in DaVinci Resolve while checking LUFS loudness and audio-picture sync in Earshot.',
      inputs: ['Picture-locked timeline', 'Brand Kelvin and palette specs'],
      outputs: ['Rec.709 graded masters', 'LUFS-verified audio mix'],
      tools: ['DaVinci Resolve Studio 20', 'Earshot', 'Topaz Video AI'],
    },
    {
      id: 'stage-delivery',
      stageNumber: 6,
      name: 'Multi-format delivery and automation',
      shortLabel: 'Deliver',
      summary:
        'Batch-export hardware-accelerated NVENC masters with automated crop detection, social safe-zone previews, and cloud archive sync.',
      inputs: ['Graded masters and audio stems', 'Platform codec and safe-zone specs'],
      outputs: ['Zero-bar multi-ratio deliverables', 'Indexed cloud and local archives'],
      tools: ['FFmpeg NVENC', 'Python CLI', 'rclone'],
    },
  ],
  stack: [
    {
      id: 'cinema-post',
      label: 'Cinema and post-production',
      summary:
        'Camera capture, multi-track editorial, 10-bit CST color grading, and loudness-verified audio finishing.',
      items: [
        {
          name: 'Sony FX3 and Sony A6600',
          role: '10-bit 4:2:2 S-Log3 cinema capture',
          detail: 'Primary commercial and studio camera bodies',
        },
        {
          name: 'DaVinci Resolve Studio 20',
          role: 'Editorial and CST color grading',
          detail: 'Node-based S-Log3 and Apple Log 2 grading pipelines',
        },
        {
          name: 'Adobe After Effects and Premiere Pro',
          role: 'Motion graphics and compositing',
          detail: 'Clean supers, callouts, and kinetic product titles',
        },
        {
          name: 'CapCut',
          role: 'Vertical social assembly',
          detail: 'Rapid 9:16 social cutdowns with safe-zone checks',
        },
        {
          name: 'Earshot',
          role: 'LUFS loudness and SFX QA',
          detail: 'Procedural sound design and audio-picture sync audits',
        },
        {
          name: 'FFmpeg NVENC',
          role: 'Hardware transcoding and mastering',
          detail: 'Local GPU proxies, crop detection, and display loops',
        },
      ],
    },
    {
      id: 'visual-design',
      label: 'Visual design and direction',
      summary:
        'Keyframes, brand visual systems, automated review decks, and interactive optical studies.',
      items: [
        {
          name: 'Bleed',
          role: 'Graphic compositing and GPU shaders',
          detail: 'Precision typography, key visuals, and optical effects',
        },
        {
          name: 'Adobe Photoshop',
          role: 'Key art and still retouching',
          detail: 'Campaign stills and packaging cleanup',
        },
        {
          name: 'Google Slides API',
          role: 'Automated storyboard and QA decks',
          detail: 'Programmatic slide updates, visual diffs, and compliance checks',
        },
        {
          name: 'WebGL2 and GLSL',
          role: 'Optical and color-grade studies',
          detail: 'Interactive refraction, grain, and Kelvin lookup demos',
        },
      ],
    },
    {
      id: 'ai-systems',
      label: 'AI and creative engineering',
      summary:
        'Selective hybrid previz, upscaling, searchable media catalogs, and deterministic local tooling.',
      items: [
        {
          name: 'Google Flow (Veo and Imagen)',
          role: 'Concept frames and motion previz',
          detail: 'Fast visual validation before studio booking',
        },
        {
          name: 'Runway',
          role: 'Selective CGI filler and team training',
          detail: 'Guided internal motion studies and hybrid shots',
        },
        {
          name: 'Topaz Video AI',
          role: 'Restoration and upscaling',
          detail: 'Detail recovery for archival and high-res display exports',
        },
        {
          name: 'Python and SQLite FTS5',
          role: 'Production automation and media index',
          detail: 'Local searchable video catalog, contact sheets, and deck linters',
        },
        {
          name: 'rclone',
          role: 'Archive sync and backup',
          detail: 'Automated project mirroring across local and cloud storage',
        },
      ],
    },
  ],
  timeline: [
    {
      id: 'role-ibj-spv',
      period: 'Feb 2024 to Present',
      role: 'Videographer Supervisor & Commercial Video Editor',
      organization: 'PT Inti Berkat Jaya & PT Prima Audio Indonesia',
      location: 'Greater Jakarta, Indonesia',
      summary:
        'Lead commercial cinematography, editing, DaVinci Resolve color direction, and local AI production workflows across six consumer brands.',
      highlights: [
        'Directed, filmed, and edited published commercials for Breville, Swisse, Buds Organics, Bose, Hokee, and Byonic Beauty.',
        'Standardized 10-bit Sony S-Log3 and Apple Log 2 Color Space Transform grading pipelines across distinct brand lighting specs.',
        'Built local Python, FFmpeg NVENC, SQLite FTS5, and Earshot tools to run daily QA, loudness audits, and batch exports.',
      ],
    },
    {
      id: 'role-creative-benua',
      period: 'Jan 2023 to Feb 2024',
      role: 'Videographer & Video Editor',
      organization: 'Creative Benua',
      location: 'Greater Jakarta, Indonesia',
      summary:
        'Shot and edited commercial video campaigns, brand stories, and social media deliverables for client productions.',
      highlights: [
        'Handled studio and location camera setups from lighting and blocking through picture-locked final color.',
      ],
    },
    {
      id: 'role-umyas-boutique',
      period: 'Jan 2022 to Feb 2023',
      role: 'Creative Visual & Video Production',
      organization: 'Umyas Boutique',
      location: 'Bekasi, Indonesia',
      summary:
        'Produced product photography, promotional reels, and visual catalog content for fashion collections.',
      highlights: [
        'Built repeatable lighting setups and short-form vertical video formats for seasonal releases.',
      ],
    },
    {
      id: 'role-sumber-jaya',
      period: 'May 2022 to Sep 2022',
      role: 'Visual Content & Video Production',
      organization: 'Sumber Jaya Electro',
      location: 'Bekasi, Indonesia',
      summary:
        'Created product demonstration videos and visual catalog assets for retail consumer electronics.',
      highlights: [
        'Standardized clean tabletop product framing and fast-turnaround edits for digital storefronts.',
      ],
    },
    {
      id: 'role-ibnu-hajar',
      period: 'Jan 2022 to Apr 2022',
      role: 'Media Production',
      organization: 'PT Ibnu Hajar Persada',
      location: 'Bekasi, Indonesia',
      summary:
        'Filmed and edited institutional documentation, company profile segments, and visual communications.',
      highlights: [
        'Delivered structured multi-camera event coverage and clean edit masters on schedule.',
      ],
    },
    {
      id: 'role-bem-unisma',
      period: 'Jul 2021 to Jan 2022',
      role: 'Media & Creative Documentation',
      organization: 'BEM UNISMA',
      location: 'Bekasi, Indonesia',
      summary:
        'Directed event videography, aftermovies, and campus campaign visuals for the student executive board.',
      highlights: [
        'Coordinated student camera crews across live campus assemblies and public programs.',
      ],
    },
    {
      id: 'role-himma-unisma',
      period: 'Jul 2020 to Jul 2021',
      role: 'Creative Division',
      organization: 'HIMMA UNISMA',
      location: 'Bekasi, Indonesia',
      summary:
        'Designed campaign media and produced event video documentation for the Management student association.',
      highlights: [
        'Established repeatable visual templates and event recap editing workflows for department programs.',
      ],
    },
  ],
};
