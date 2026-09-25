/**
 * @rideguard/api-client — shared local-demo helpers.
 * LOCAL / synthetic only. Not a production HTTP SDK.
 */
export {
  DEFAULT_SYNTHETIC_AUD,
  DEFAULT_SYNTHETIC_TTL_SEC,
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  getSyntheticAudience,
  getSyntheticHmacSecret,
  getSyntheticTtlSec,
  mintSyntheticToken,
  resolveLocalSyntheticBearer,
  type MintSyntheticTokenOpts,
  type SyntheticTokenClaims,
} from './mintSyntheticToken.js';
