// The workflow answers each command on a pull request with one comment, and updates it as things go on.

import type { Api } from "./github.ts";

const MARKER = "<!-- shop-deployments -->";

export async function addComment(api: Api, pullRequest: number, text: string): Promise<number> {
  const { id } = await api("POST", `/issues/${pullRequest}/comments`, { body: `${text}\n\n${MARKER}` });
  return id;
}

/** Updates an answer. A deployment does not depend on it, because someone can delete the comment. */
export async function updateComment(api: Api, id: string, text: string): Promise<void> {
  if (!id) return;
  await change(api, id, text).catch((error) => console.log(`::warning::The comment was not updated: ${error.message}`));
}

/** The ID comes from an input, so this changes only comments that a workflow wrote for this. */
export async function change(api: Api, id: string, text: string): Promise<void> {
  if (!/^\d+$/.test(id)) throw new Error("comment_id has to be a number");
  const comment = await api("GET", `/issues/comments/${id}`);
  if (comment.user?.login !== "github-actions[bot]" || !comment.body?.endsWith(MARKER)) {
    throw new Error("This comment does not belong to the deployments");
  }
  await api("PATCH", `/issues/comments/${id}`, { body: `${text}\n\n${MARKER}` });
}
