import { postSubmit } from '../../../../atlas/server/posts.mjs'

export function onRequest(context) {
  return postSubmit(context)
}
