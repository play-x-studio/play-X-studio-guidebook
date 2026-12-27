import { mediaIntentUpload } from '../../../../atlas/server/media.mjs'

export function onRequest(context) {
  return mediaIntentUpload(context)
}
