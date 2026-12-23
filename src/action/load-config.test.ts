import {assert, assertWrap} from '@augment-vir/assert';
import {mapObjectValues} from '@augment-vir/common';
import {describe, it, itCases} from '@augment-vir/test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertValidShape, ShapeMismatchError} from 'object-shape-tester';
import {pullRequestVirConfigShape} from '../config/config.js';
import {findUnknownBackupKeys, readConfigFile, sanitizeConfig} from './load-config.js';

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

    it('cleans up backups and passes them on to user overrides', () => {
        const sanitized = sanitizeConfig({
            reviewRules: [
                {
                    users: [
                        'a',
                    ],
                    backups: {
                        a: [
                            'backup',
                            'backup',
                            '',
                        ],
                    },
                    userOverrides: {
                        inherits: {
                            required: 1,
                        },
                        replaces: {
                            backups: {
                                a: [
                                    'other-backup',
                                    'other-backup',
                                ],
                            },
                        },
                        removes: {
                            backups: {},
                        },
                    },
                },
            ],
        });
        assertValidShape(sanitized, pullRequestVirConfigShape);

        const [rule] = assertWrap.isLengthAtLeast(sanitized.reviewRules || [], 1);

        assert.deepEquals(
            {
                rule: rule.backups,
                overrides: mapObjectValues(rule.userOverrides || {}, (username, override) => {
                    return override.backups;
                }),
            },
            {
                rule: {
                    a: [
                        'backup',
                    ],
                },
                overrides: {
                    inherits: {
                        a: [
                            'backup',
                        ],
                    },
                    replaces: {
                        a: [
                            'other-backup',
                        ],
                    },
                    removes: {},
                },
            },
        );
    });

    it('leaves a backup that is not in a list for the shape validation', () => {
        assert.throws(
            () => {
                assertValidShape(
                    sanitizeConfig({
                        reviewRules: [
                            {
                                backups: {
                                    // @ts-expect-error: intentionally the wrong type
                                    a: 'backup',
                                },
                            },
                        ],
                    }),
                    pullRequestVirConfigShape,
                );
            },
            {
                matchConstructor: ShapeMismatchError,
            },
        );
    });
});

describe(findUnknownBackupKeys.name, () => {
    itCases(findUnknownBackupKeys, [
        {
            it: 'finds a key that is not a user',
            input: {
                reviewRules: [
                    {
                        users: ['a'],
                        backups: {
                            a: ['backup'],
                            A: ['backup'],
                        },
                    },
                ],
            },
            expect: ['A'],
        },
        {
            it: 'allows overrides to replace users or add backups',
            input: {
                reviewRules: [
                    {
                        users: ['a'],
                        backups: {
                            a: ['backup'],
                        },
                        userOverrides: {
                            author: {
                                users: ['b'],
                                backups: {
                                    a: ['backup'],
                                    b: ['backup'],
                                },
                            },
                        },
                    },
                ],
            },
            expect: [],
        },
        {
            it: 'accepts a config without rules',
            input: {},
            expect: [],
        },
    ]);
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
