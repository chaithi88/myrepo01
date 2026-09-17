/**
 * RideGuard Kit design tokens — Safelane Technologies Master Reference v4.0.
 * Colors sampled from brand slides (navy #001C49, teal #008B8B) plus kit green accent.
 * Logo mark raster: packages/ui/assets/rideguard-kit-mark-from-slide.png
 * Full slide pack: docs/design/brand/references/
 */

export const BRAND_STATUS =
  "RideGuard Kit / Safelane Technologies — Master Reference v4.0 (May 2026); D03 theme accepted from brand pack" as const;

export const BRAND = {
  productName: "RideGuard Kit",
  company: "Safelane Technologies",
  tagline: "Safe students. Brighter tomorrows.",
  referenceDoc: "Master Reference Document v4.0",
} as const;

/** Product modes only — never add a third security mode. Roles are separate. */
export const OPERATING_MODES = ["standard", "enhanced"] as const;
export type OperatingMode = (typeof OPERATING_MODES)[number];

/** Staff roles are not operating modes (PRD / TeacherView specs). */
export const STAFF_ROLES = [
  "classroom_teacher",
  "pickup_staff",
  "rcc_operator",
  "exception_operator",
  "school_admin",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const SCREEN_STATES = [
  "normal",
  "stale",
  "error",
  "denied",
  "offline",
  "loading",
] as const;
export type ScreenState = (typeof SCREEN_STATES)[number];

export const CRITICAL_SCREENS = [
  "rcc-live",
  "teacher-classroom-staging",
  "handoff-confirmation",
] as const;
export type CriticalScreen = (typeof CRITICAL_SCREENS)[number];

export const ACTION_LIFECYCLE = [
  "pending",
  "committed",
  "failed",
  "physical",
] as const;
export type ActionLifecycle = (typeof ACTION_LIFECYCLE)[number];

export interface StateVisual {
  bg: string;
  fg: string;
  border: string;
  icon: string;
  label: string;
}

export const screenStateVisuals: Record<ScreenState, StateVisual> = {
  normal: {
    bg: "#E6F7F7",
    fg: "#006666",
    border: "#008B8B",
    icon: "check-circle",
    label: "Normal",
  },
  stale: {
    bg: "#FFF8E6",
    fg: "#8A6D1D",
    border: "#E0B83A",
    icon: "clock-alert",
    label: "Stale",
  },
  error: {
    bg: "#FDEDEC",
    fg: "#922B21",
    border: "#E74C3C",
    icon: "x-circle",
    label: "Error",
  },
  denied: {
    bg: "#F3EEF8",
    fg: "#4A235A",
    border: "#8E44AD",
    icon: "shield-off",
    label: "Denied",
  },
  offline: {
    bg: "#EEF1F4",
    fg: "#1C2833",
    border: "#7F8C8D",
    icon: "cloud-off",
    label: "Offline",
  },
  loading: {
    bg: "#E8EEF6",
    fg: "#001C49",
    border: "#4A6FA5",
    icon: "spinner",
    label: "Loading",
  },
};

export const modeVisuals: Record<
  OperatingMode,
  { bg: string; fg: string; border: string; label: string }
> = {
  standard: {
    bg: "#E8EEF6",
    fg: "#001C49",
    border: "#4A6FA5",
    label: "Standard Mode",
  },
  enhanced: {
    bg: "#E6F7F7",
    fg: "#006666",
    border: "#008B8B",
    label: "Enhanced Security Mode",
  },
};

export const tokens = {
  brandStatus: BRAND_STATUS,
  brand: BRAND,
  color: {
    brand: {
      /** Footer / navy headers from Master Reference slides */
      primary: "#001C49",
      primaryHover: "#001536",
      /** RideGuard Kit column / teal accent */
      secondary: "#008B8B",
      secondaryHover: "#007575",
      /** Success / checkmark green accent */
      accent: "#00A86B",
      onPrimary: "#FFFFFF",
      onSecondary: "#FFFFFF",
    },
    surface: {
      canvas: "#F4F7FA",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      subtle: "#E8EEF6",
      inverse: "#001C49",
    },
    text: {
      primary: "#001C49",
      secondary: "#3D4A5C",
      muted: "#6C7A89",
      inverse: "#F8F9F9",
      link: "#008B8B",
    },
    border: {
      default: "#C5D0DC",
      strong: "#7F8C8D",
      focus: "#008B8B",
    },
  },
  typography: {
    fontFamilySans:
      '"Montserrat", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    fontFamilyMono:
      'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, monospace',
    size: {
      xs: "0.75rem",
      sm: "0.875rem",
      md: "1rem",
      lg: "1.125rem",
      xl: "1.25rem",
      "2xl": "1.5rem",
      "3xl": "1.875rem",
    },
  },
  space: {
    1: "0.25rem",
    2: "0.5rem",
    3: "0.75rem",
    4: "1rem",
    5: "1.25rem",
    6: "1.5rem",
    8: "2rem",
  },
  radius: {
    sm: "0.375rem",
    md: "0.5rem",
    lg: "0.75rem",
    pill: "999px",
  },
  a11y: {
    touchTargetMin: "2.75rem",
    focusRingWidth: "0.1875rem",
    statusMustIncludeTextAndIcon: true,
    modeMustNotRelyOnColorAlone: true,
  },
  layout: {
    rccCompactMinWidth: "1280px",
    noPickupBayUi: true as const,
  },
  screenStateVisuals,
  modeVisuals,
} as const;

export type Tokens = typeof tokens;

/** Human-readable CSS variable names for each screen state. */
export function cssVarsForScreenState(state: ScreenState): {
  bg: string;
  fg: string;
  border: string;
} {
  return {
    bg: `var(--rg-color-state-${state}-bg)`,
    fg: `var(--rg-color-state-${state}-fg)`,
    border: `var(--rg-color-state-${state}-border)`,
  };
}
