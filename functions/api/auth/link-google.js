import { authLinkGoogle } from '../../../atlas/server/auth.mjs'

export function onRequest(context) {
  return authLinkGoogle(context)
}
