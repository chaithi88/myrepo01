/**
 * RideGuard temporary design tokens (D03 unresolved).
 * Prefer importing tokens.css for runtime theming; this map is for typed usage.
 */

export const BRAND_STATUS =
  "TEMPORARY — awaiting authoritative logo and parent-company identity (D03)" as const;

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
    bg: "#E8F8F5",
    fg: "#0E6655",
    border: "#1ABC9C",
    icon: "check-circle",
    label: "Normal",
  },
  stale: {
    bg: "#FEF9E7",
    fg: "#7D6608",
    border: "#F4D03F",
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
    bg: "#F5EEF8",
    fg: "#4A235A",
    border: "#8E44AD",
    icon: "shield-off",
    label: "Denied",
  },
  offline: {
    bg: "#EBEDEF",
    fg: "#2C3E50",
    border: "#7F8C8D",
    icon: "cloud-off",
    label: "Offline",
  },
  loading: {
    bg: "#EAF2F8",
    fg: "#1A5276",
    border: "#5DADE2",
    icon: "spinner",
    label: "Loading",
  },
};

export const modeVisuals: Record<
  OperatingMode,
  { bg: string; fg: string; border: string; label: string }
> = {
  standard: {
    bg: "#EAF2F8",
    fg: "#1B4F72",
    border: "#5DADE2",
    label: "Standard Mode",
  },
  enhanced: {
    bg: "#F5EEF8",
    fg: "#6C3483",
    border: "#AF7AC5",
    label: "Enhanced Security Mode",
  },
};

export const tokens = {
  brandStatus: BRAND_STATUS,
  color: {
    brand: {
      primary: "#1B4F72",
      primaryHover: "#154360",
      secondary: "#148F77",
      accent: "#2874A6",
      onPrimary: "#FFFFFF",
    },
    surface: {
      canvas: "#F4F6F8",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      subtle: "#EEF2F6",
      inverse: "#1C2833",
    },
    text: {
      primary: "#1C2833",
      secondary: "#4D5656",
      muted: "#6C7A89",
      inverse: "#F8F9F9",
      link: "#1A5276",
    },
    border: {
      default: "#C5CED6",
      strong: "#7F8C8D",
      focus: "#1A73E8",
    },
  },
  typography: {
    fontFamilySans:
      '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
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
