import type { OwnerOptions } from './ownerAuth.js'

const developmentOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]

function validateOwnerOptions(owner: OwnerOptions) {
  if (!owner.login || !owner.passwordHash.startsWith('$argon2id$')) {
    throw new Error(
      'Owner credentials must use a non-empty login and Argon2id hash',
    )
  }
  if (Buffer.byteLength(owner.csrfSecret) < 32) {
    throw new Error('CSRF_SECRET must contain at least 256 bits')
  }
  if (owner.allowedOrigins.length === 0) {
    throw new Error('At least one allowed Origin is required')
  }
  return owner
}

export function resolveOwnerOptions(
  configured: OwnerOptions | undefined,
  nodeEnv: string,
  appOrigin: string | undefined,
) {
  if (configured) return validateOwnerOptions(configured)

  const login = process.env.OWNER_LOGIN
  const passwordHash = process.env.OWNER_PASSWORD_HASH
  const csrfSecret = process.env.CSRF_SECRET
  if (!login || !passwordHash || !csrfSecret) {
    if (nodeEnv === 'production') {
      throw new Error(
        'OWNER_LOGIN, OWNER_PASSWORD_HASH and CSRF_SECRET are required in production',
      )
    }
    return undefined
  }

  return validateOwnerOptions({
    login,
    passwordHash,
    csrfSecret,
    allowedOrigins: appOrigin ? [appOrigin] : developmentOrigins,
  })
}

export function validateAppOrigin(
  appOrigin: string | undefined,
  nodeEnv: string,
) {
  if (nodeEnv !== 'production') return appOrigin
  if (!appOrigin) throw new Error('APP_ORIGIN is required in production')
  const url = new URL(appOrigin)
  if (url.protocol !== 'https:' || url.origin !== appOrigin) {
    throw new Error('APP_ORIGIN must be an HTTPS origin without a path')
  }
  return appOrigin
}
