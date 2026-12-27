import { guard } from '../atlas/server/access.mjs'

export function onRequest(context) {
  return guard(context)
}
