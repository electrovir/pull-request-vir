import {assert} from '@augment-vir/assert';
import {describe, it, itCases} from '@augment-vir/test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertValidShape} from 'object-shape-tester';
import {pullRequestVirConfigShape} from '../config/config.js';
import {readConfigFile, sanitizeConfig} from './load-config.js';

describe(sanitizeConfig.name, () => {
    it('produces a valid config', () => {
        assertValidShape(
            sanitizeConfig({
                assignToAuthor: true,
                blockNoMerge: true,
                checkPrimaryReviewer: false,
                ignoreDraft: true,
                insertCodeOwners: true,
                waitForParentPullRequest: true,
                reviewRules: [
                    {
                        autoAdd: true,
                        users: [
                            'electrovir',
                        ],
                        required: 1,
                        userOverrides: {
                            electrovir: {
                                required: 0,
                            },
                        },
                    },
                    {
                        autoAdd: false,
                        users: ['electrovir'],
                    },
                ],
            }),
            pullRequestVirConfigShape,
        );
    });

    it('dedupes appliesTo usernames', () => {
        const sanitized = sanitizeConfig({
            reviewRules: [
                {
                    users: [
                        'a',
                    ],
                },
                {
                    users: [
                        'a',
                    ],
                    appliesTo: [
                        'b',
                        'b',
                        '',
                    ],
                },
            ],
        });

        assert.deepEquals(
            (sanitized.reviewRules || []).map((reviewRule) => reviewRule.appliesTo),
            [
                [],
                [
                    'b',
                ],
            ],
        );
    });
});

describe(readConfigFile.name, () => {
    async function testReadConfigFile(fileContents: string, packageType: 'commonjs' | 'module') {
        const directory = await mkdtemp(join(tmpdir(), 'pull-request-vir-'));

        try {
            const configPath = join(directory, 'pull-request-vir.config.ts');
            await writeFile(
                join(directory, 'package.json'),
                JSON.stringify({
                    type: packageType,
                }),
            );
            await writeFile(configPath, fileContents);
            return await readConfigFile(configPath);
        } finally {
            await rm(directory, {
                recursive: true,
            });
        }
    }

    itCases(testReadConfigFile, [
        {
            it: 'reads a default export',
            inputs: [
                'export default {blockNoMerge: false} satisfies {blockNoMerge: boolean};',
                'module',
            ],
            expect: {
                blockNoMerge: false,
            },
        },
        {
            it: 'reads a default export from a CommonJS package',
            inputs: [
                'export default {blockNoMerge: false};',
                'commonjs',
            ],
            expect: {
                blockNoMerge: false,
            },
        },
        {
            it: 'reads a named config export',
            inputs: [
                'export const config = {blockNoMerge: false};',
                'module',
            ],
            expect: {
                blockNoMerge: false,
            },
        },
        {
            it: 'rejects a misnamed export',
            inputs: [
                'export const wrongName = {blockNoMerge: false};',
                'module',
            ],
            throws: {
                matchMessage: 'must have a default export',
            },
        },
        {
            it: 'rejects a misnamed export from a CommonJS package',
            inputs: [
                'export const wrongName = {blockNoMerge: false};',
                'commonjs',
            ],
            throws: {
                matchMessage: 'must have a default export',
            },
        },
        {
            it: 'rejects a CommonJS file that exports nothing',
            inputs: [
                'const config = {blockNoMerge: false};',
                'commonjs',
            ],
            throws: {
                matchMessage: 'must have a default export',
            },
        },
        {
            it: 'rejects an empty file',
            inputs: [
                '',
                'module',
            ],
            throws: {
                matchMessage: 'must have a default export',
            },
        },
    ]);

    it('reads a function from a default export', async () => {
        assert.isFunction(
            await testReadConfigFile(
                'export default () => {return {blockNoMerge: false};};',
                'commonjs',
            ),
        );
    });
});
