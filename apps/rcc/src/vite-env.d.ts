/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLOUD_API_URL?: string;
  readonly VITE_SCHOOL_ID?: string;
  /** app_user id used as JWT `sub` when minting local synthetic tokens. */
  readonly VITE_ACTOR_ID?: string;
  /** Optional pre-minted compact HS256 JWT (LOCAL DEMO ONLY). */
  readonly VITE_SYNTHETIC_TOKEN?: string;
  /** Optional HMAC secret aligned with API SYNTHETIC_AUTH_HMAC_SECRET (LOCAL DEMO ONLY). */
  readonly VITE_SYNTHETIC_AUTH_HMAC_SECRET?: string;
  /** Optional audience aligned with API SYNTHETIC_AUTH_AUD (default rideguard-local). */
  readonly VITE_SYNTHETIC_AUTH_AUD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
