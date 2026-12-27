import { mediaIntentCreate } from '../../../../atlas/server/media.mjs'

export function onRequest(context) {
  return mediaIntentCreate(context)
}
