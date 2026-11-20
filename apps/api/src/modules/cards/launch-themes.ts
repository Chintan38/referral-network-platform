/**
 * The launch themes: 20 themes plus the festival pack. Each file holds the theme JSON and
 * the demo card shown in previews. The seed adds them to card_templates; admins add more
 * themes in the database without a code change.
 */
import t3dFlipCard from './themes/3d-flip-card.json' with { type: 'json' };
import t3dFloatingLayers from './themes/3d-floating-layers.json' with { type: 'json' };
import t3dLogoShowcase from './themes/3d-logo-showcase.json' with { type: 'json' };
import t3dMetalEmbossed from './themes/3d-metal-embossed.json' with { type: 'json' };
import t3dRotatingCube from './themes/3d-rotating-cube.json' with { type: 'json' };
import t3dTiltParallax from './themes/3d-tilt-parallax.json' with { type: 'json' };
import caFinance from './themes/ca-finance.json' with { type: 'json' };
import classic from './themes/classic.json' with { type: 'json' };
import corporateBlue from './themes/corporate-blue.json' with { type: 'json' };
import doctorClinic from './themes/doctor-clinic.json' with { type: 'json' };
import executiveDark from './themes/executive-dark.json' with { type: 'json' };
import festivalDiwali from './themes/festival-diwali.json' with { type: 'json' };
import festivalIndependenceDay from './themes/festival-independence-day.json' with { type: 'json' };
import festivalNewYear from './themes/festival-new-year.json' with { type: 'json' };
import glassmorphism from './themes/glassmorphism.json' with { type: 'json' };
import itSoftware from './themes/it-software.json' with { type: 'json' };
import lawyerLegal from './themes/lawyer-legal.json' with { type: 'json' };
import manufacturerIndustrial from './themes/manufacturer-industrial.json' with { type: 'json' };
import minimalWhite from './themes/minimal-white.json' with { type: 'json' };
import modernGradient from './themes/modern-gradient.json' with { type: 'json' };
import photographerCreative from './themes/photographer-creative.json' with { type: 'json' };
import realEstate from './themes/real-estate.json' with { type: 'json' };
import restaurantCafe from './themes/restaurant-cafe.json' with { type: 'json' };

export interface LaunchThemeFile {
  sortOrder: number;
  featured: boolean;
  theme: unknown;
  demo: unknown;
}

export const LAUNCH_THEMES: LaunchThemeFile[] = [
  t3dFlipCard,
  t3dFloatingLayers,
  t3dLogoShowcase,
  t3dMetalEmbossed,
  t3dRotatingCube,
  t3dTiltParallax,
  caFinance,
  classic,
  corporateBlue,
  doctorClinic,
  executiveDark,
  festivalDiwali,
  festivalIndependenceDay,
  festivalNewYear,
  glassmorphism,
  itSoftware,
  lawyerLegal,
  manufacturerIndustrial,
  minimalWhite,
  modernGradient,
  photographerCreative,
  realEstate,
  restaurantCafe,
];
