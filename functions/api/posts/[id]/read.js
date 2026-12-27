import { postRead } from '../../../../atlas/server/posts.mjs'

export function onRequest(context) {
  return postRead(context)
}
