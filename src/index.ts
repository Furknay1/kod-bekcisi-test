import * as core from '@actions/core';
import { context, getOctokit } from '@actions/github';
import { createGitHubClient } from './github';
import { run } from './main';

async function main(): Promise<void> {
  const token = core.getInput('github-token', { required: true });
  const client = createGitHubClient(getOctokit(token), context.repo);

  const result = await run({
    eventName: context.eventName,
    payload: context.payload,
    language: core.getInput('language'),
    client,
    logger: { info: core.info, warning: core.warning },
  });

  if (result.status === 'skipped') return;
  await core.summary.addRaw(result.body, true).write();
  core.setOutput('comment-id', result.status === 'commented' ? String(result.commentId) : '');
}

main().catch((error: unknown) => {
  core.setFailed(error instanceof Error ? error.message : String(error));
});
