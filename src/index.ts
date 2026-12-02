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
    inputs: {
      language: core.getInput('language'),
      failOn: core.getInput('fail-on'),
      addLabel: core.getInput('add-label'),
      configPath: core.getInput('config-path'),
    },
    client,
    logger: { info: core.info, warning: core.warning },
  });

  if (result.status === 'skipped') return;
  await core.summary.addRaw(result.body, true).write();
  core.setOutput('comment-id', result.status === 'commented' ? String(result.commentId) : '');
  core.setOutput('score', String(result.score));
  core.setOutput('level', result.level);
  core.setOutput('ai-authored', result.ai);
  if (result.failMessage) core.setFailed(result.failMessage);
}

main().catch((error: unknown) => {
  core.setFailed(error instanceof Error ? error.message : String(error));
});
