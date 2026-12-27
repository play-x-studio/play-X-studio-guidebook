import { mediaIntentComplete } from '../../../../../atlas/server/media.mjs'

export function onRequest(context) {
  return mediaIntentComplete(context)
}
