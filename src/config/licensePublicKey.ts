// Production license verification public key. Keep the private signing key offline.
export const LICENSE_PUBLIC_KEY_JWK: JsonWebKey = {
  "kty": "EC",
  "crv": "P-256",
  "x": "YXVpWplIxaGsSgj1_MARa5YsjZ7yZPGBqRCZfjd1vyo",
  "y": "DJ5Tto1TiIuzHKt1gIjJWXOkS23ofhOmZ5v9xfSm1Ac",
  "key_ops": ["verify"],
  "ext": true
};
