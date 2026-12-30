import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {simpleGit} from 'simple-git';
import {checkoutDefaultBranch} from './checkout-default-branch.js';

describe(checkoutDefaultBranch.name, () => {
    it('checks out the default branch instead of the pull request or a tag with the same name', async () => {
        const rootDir = await mkdtemp(join(tmpdir(), 'pull-request-vir-test-'));
        const originDir = join(rootDir, 'origin');
        const cloneDir = join(rootDir, 'clone');

        try {
            const origin = simpleGit(rootDir);
            await origin.init([
                '--initial-branch=main',
                originDir,
            ]);
            await origin
                .cwd(originDir)
                .addConfig('user.name', 'test')
                .addConfig('user.email', 'test@example.com');

            async function commitFile(contents: string) {
                await writeFile(join(originDir, 'file.txt'), contents);
                await origin.add('file.txt').commit(contents);
            }

            await commitFile('default branch');
            await origin.checkoutLocalBranch('pull-request');
            await commitFile('pull request');
            await origin.addTag('main').checkout('main');

            await simpleGit(rootDir).clone(`file://${originDir}`, cloneDir, [
                '--depth=1',
                '--branch=pull-request',
            ]);

            const checkoutDir = await checkoutDefaultBranch({
                defaultBranch: 'main',
                git: simpleGit(cloneDir),
            });

            const contents = await readFile(join(checkoutDir, 'file.txt'), 'utf8');
            await rm(checkoutDir, {
                recursive: true,
            });

            assert.strictEquals(contents, 'default branch');
        } finally {
            await rm(rootDir, {
                recursive: true,
            });
        }
    });
});
