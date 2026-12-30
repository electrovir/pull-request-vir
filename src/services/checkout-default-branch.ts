import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {type SimpleGit} from 'simple-git';

/**
 * Checks out the latest commit of the repo's default branch into a new temporary directory, so the
 * config can be read without the pull request's changes. The directory is left in place because a
 * config's scripts can still import files from it when they run.
 */
export async function checkoutDefaultBranch({
    defaultBranch,
    git,
}: Readonly<{
    defaultBranch: string;
    git: SimpleGit;
}>) {
    await git.fetch([
        '--no-tags',
        'origin',
        /** A bare name would fetch a tag with the same name instead of the branch. */
        `refs/heads/${defaultBranch}`,
    ]);

    const checkoutDir = await mkdtemp(join(tmpdir(), 'pull-request-vir-'));

    await git.raw([
        'worktree',
        'add',
        '--detach',
        checkoutDir,
        'FETCH_HEAD',
    ]);

    return checkoutDir;
}
