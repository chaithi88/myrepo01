/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_MODE?: string;
  readonly VITE_CLOUD_API_URL?: string;
  readonly VITE_SCHOOL_ID?: string;
  readonly VITE_ACTOR_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
