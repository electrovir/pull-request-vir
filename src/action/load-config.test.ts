import {assert, assertWrap} from '@augment-vir/assert';
import {mapObjectValues} from '@augment-vir/common';
import {describe, it, itCases} from '@augment-vir/test';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertValidShape, ShapeMismatchError} from 'object-shape-tester';
import {pullRequestVirConfigShape} from '../config/config.js';
import {
    findReviewOrderLoopAuthors,
    findUnknownBackupKeys,
    findUnknownReviewOrderReviewers,
    loadConfig,
    sanitizeConfig,
    validateConfig,
} from './load-config.js';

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
});

describe(validateConfig.name, () => {
    itCases(validateConfig, [
        {
            it: 'accepts a valid config',
            input: {
                blockNoMerge: false,
            },
            expect: {
                blockNoMerge: false,
            },
        },
        {
            it: 'calls a config function',
            input() {
                return Promise.resolve({
                    blockNoMerge: false,
                });
            },
            expect: {
                blockNoMerge: false,
            },
        },
        {
            it: 'rejects an empty config',
            input: {},
            throws: {
                matchMessage: 'It is empty.',
            },
        },
        {
            it: 'rejects a config that is not an object',
            input: 5,
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
        {
            it: 'rejects a named export',
            input: {
                config: {
                    blockNoMerge: false,
                },
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
        {
            it: 'rejects an undefined setting',
            input: {
                blockNoMerge: undefined,
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
        {
            it: 'rejects an empty username',
            input: {
                reviewRules: [
                    {
                        users: [''],
                    },
                ],
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
        {
            it: 'rejects a misspelled rule setting',
            input: {
                reviewRules: [
                    {
                        user: ['a'],
                    },
                ],
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
        {
            it: 'rejects a misspelled user override setting',
            input: {
                reviewRules: [
                    {
                        users: ['a'],
                        userOverrides: {
                            a: {
                                user: ['b'],
                            },
                        },
                    },
                ],
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
    ]);
});

describe(loadConfig.name, () => {
    async function loadConfigFile({
        fileContents,
        packageType,
    }: Readonly<{
        fileContents: string;
        packageType: 'commonjs' | 'module';
    }>) {
        const repoDir = await mkdtemp(join(tmpdir(), 'pull-request-vir-'));

        try {
            await mkdir(join(repoDir, 'configs'));
            await writeFile(
                join(repoDir, 'package.json'),
                JSON.stringify({
                    type: packageType,
                }),
            );
            await writeFile(join(repoDir, 'configs', 'pull-request-vir.config.ts'), fileContents);

            return (await loadConfig(repoDir)).blockNoMerge;
        } finally {
            await rm(repoDir, {
                recursive: true,
            });
        }
    }

    itCases(loadConfigFile, [
        {
            it: 'loads a default export from an ES module',
            input: {
                fileContents: 'export default {blockNoMerge: false};',
                packageType: 'module',
            },
            expect: false,
        },
        {
            it: 'loads a default export from a CommonJS module',
            input: {
                fileContents: 'export default {blockNoMerge: false};',
                packageType: 'commonjs',
            },
            expect: false,
        },
        {
            it: 'rejects an ES module without a default export',
            input: {
                fileContents: 'export const blockNoMerge = false;',
                packageType: 'module',
            },
            throws: {
                matchMessage: 'It must have a default export.',
            },
        },
        {
            it: 'rejects a CommonJS module without a default export',
            input: {
                fileContents: 'export const blockNoMerge = false;',
                packageType: 'commonjs',
            },
            throws: {
                matchConstructor: ShapeMismatchError,
            },
        },
    ]);

    it('rejects a missing config file', async () => {
        const repoDir = await mkdtemp(join(tmpdir(), 'pull-request-vir-'));

        try {
            await assert.throws(() => loadConfig(repoDir), {
                matchMessage: 'does not exist on the default branch.',
            });
        } finally {
            await rm(repoDir, {
                recursive: true,
            });
        }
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

describe(findUnknownReviewOrderReviewers.name, () => {
    itCases(findUnknownReviewOrderReviewers, [
        {
            it: 'finds a reviewer that is in no rule or override',
            input: {
                reviewRules: [
                    {
                        users: [
                            'a',
                        ],
                        userOverrides: {
                            author: {
                                users: [
                                    'b',
                                ],
                            },
                        },
                    },
                ],
                reviewOrder: [
                    {
                        waitFor: [
                            'not-a-user',
                        ],
                        reviewers: [
                            'a',
                            'b',
                            'c',
                        ],
                    },
                ],
            },
            expect: [
                'c',
            ],
        },
    ]);
});

describe(findReviewOrderLoopAuthors.name, () => {
    itCases(findReviewOrderLoopAuthors, [
        {
            it: 'finds a loop through several entries',
            input: {
                reviewOrder: [
                    {
                        waitFor: [
                            'a',
                        ],
                        reviewers: [
                            'b',
                        ],
                    },
                    {
                        authors: [
                            'author',
                        ],
                        waitFor: [
                            'b',
                        ],
                        reviewers: [
                            'c',
                        ],
                    },
                    {
                        waitFor: [
                            'c',
                        ],
                        reviewers: [
                            'a',
                        ],
                    },
                ],
            },
            expect: [
                'author',
            ],
        },
        {
            it: 'allows opposite orders for different authors and a reviewer waiting for themselves',
            input: {
                reviewOrder: [
                    {
                        authors: [
                            'first-author',
                        ],
                        waitFor: [
                            'a',
                        ],
                        reviewers: [
                            'a',
                            'b',
                        ],
                    },
                    {
                        authors: [
                            'second-author',
                        ],
                        waitFor: [
                            'b',
                        ],
                        reviewers: [
                            'a',
                        ],
                    },
                ],
            },
            expect: [],
        },
        {
            it: 'reports a loop for any author',
            input: {
                reviewOrder: [
                    {
                        waitFor: [
                            'a',
                        ],
                        reviewers: [
                            'b',
                        ],
                    },
                    {
                        waitFor: [
                            'b',
                        ],
                        reviewers: [
                            'a',
                        ],
                    },
                ],
            },
            expect: [
                'any author',
            ],
        },
    ]);
});
