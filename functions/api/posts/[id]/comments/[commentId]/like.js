import { postCommentLike } from '../../../../../../atlas/server/posts.mjs'

export function onRequest(context) {
  return postCommentLike(context)
}
