import {assert} from '@augment-vir/assert';
import {describe, it, itCases} from '@augment-vir/test';
import {
    type CodeOwners,
    type PullRequestReviews,
    type PullRequestVirConfig,
} from '../../config/config.js';
import {SilentError} from '../../silent.error.js';
import {sanitizeConfig} from '../load-config.js';
import {requireReviewers} from './require-reviewers.js';

describe(requireReviewers.name, () => {
    async function testRequireReviewers({
        rules,
        reviews,
        author = 'test',
        assignees = [],
        changedFiles = [],
        codeOwners = {},
        reviewOrder = [],
        requestReviewers = () => {},
    }: Readonly<{
        rules: NonNullable<PullRequestVirConfig['reviewRules']>;
        reviewOrder?: NonNullable<PullRequestVirConfig['reviewOrder']>;
        reviews: Readonly<PullRequestReviews>;
        author?: string;
        assignees?: string[];
        changedFiles?: string[];
        codeOwners?: Readonly<CodeOwners>;
        requestReviewers?: (params: Readonly<{reviewers: string[]}>) => void;
    }>) {
        await requireReviewers({
            config: {
                assignToAuthor: true,
                reviewRules: rules,
                reviewOrder,
            },
            octokit: {
                rest: {
                    pulls: {
                        listFiles: (() => {
                            return {
                                data: changedFiles.map((filename) => {
                                    return {
                                        filename,
                                    };
                                }),
                            };
                        }) as any,
                        requestReviewers: requestReviewers as any,
                    },
                },
            },
            pullRequest: {
                number: 1,
                user: {
                    login: author,
                },
                assignees: assignees.map((login) => {
                    return {
                        login,
                    };
                }),
            },
            repo: {
                owner: 'test',
                repo: 'test',
            },
            reviews,
            codeOwners,
        });
    }

    itCases(testRequireReviewers, [
        {
            it: 'passes with no rules',
            input: {
                rules: [],
                reviews: {
                    a: true,
                },
            },
            throws: undefined,
        },
        {
            it: 'passes with 1 required review',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        codeOwns: {},
                        userOverrides: {},
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    a: true,
                },
            },
            throws: undefined,
        },
        {
            it: 'fails with a missing required review',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 2,
                        codeOwns: {},
                        userOverrides: {
                            c: {
                                autoAdd: true,
                                required: 1,
                                codeOwns: undefined,
                                users: [
                                    'a',
                                    'b',
                                ],
                            },
                        },
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    a: true,
                },
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'passes with a missing required review that is overridden',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 2,
                        codeOwns: {},
                        userOverrides: {
                            c: {
                                autoAdd: true,
                                required: 1,
                                codeOwns: {},
                                users: [
                                    'a',
                                    'b',
                                ],
                            },
                        },
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    a: true,
                },
                author: 'c',
            },
            throws: undefined,
        },
        {
            it: 'requires a fallback rule when no other rule adds reviewers',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        isFallback: true,
                        required: 1,
                        codeOwns: {
                            paths: [
                                'src/',
                            ],
                        },
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {},
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'skips a fallback rule when another rule adds reviewers',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        users: [
                            'x',
                        ],
                    },
                    {
                        autoAdd: true,
                        isFallback: true,
                        required: 'all',
                        codeOwns: {
                            paths: [
                                'src/',
                            ],
                        },
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    x: true,
                },
            },
            throws: undefined,
        },
        {
            it: 'requires a fallback rule with matching code ownership even when another rule adds reviewers',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        users: [
                            'x',
                        ],
                    },
                    {
                        autoAdd: true,
                        isFallback: true,
                        required: 'all',
                        codeOwns: {
                            paths: [
                                'src/',
                            ],
                        },
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    x: true,
                },
                author: 'test',
                codeOwners: {
                    a: [
                        'src/thing.ts',
                    ],
                },
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'requires an appliesTo rule when an assignee matches',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        appliesTo: [
                            'assignee',
                        ],
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {},
                assignees: [
                    'someone-else',
                    'assignee',
                ],
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'requires an appliesTo rule for the author of a pull request with no assignees',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        appliesTo: [
                            'author',
                        ],
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {},
                author: 'author',
                assignees: [],
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'skips an appliesTo rule when the author is only an author and not an assignee',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        appliesTo: [
                            'author',
                        ],
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {},
                author: 'author',
                assignees: [
                    'another-user',
                ],
            },
            throws: undefined,
        },
        {
            it: 'skips an appliesTo rule when no assignee matches',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        appliesTo: [
                            'assignee',
                        ],
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {},
                author: 'someone-else',
                assignees: [
                    'another-user',
                ],
            },
            throws: undefined,
        },
        {
            it: 'still requires an assignee who is not the author',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 'all',
                        users: [
                            'a',
                            'b',
                        ],
                    },
                ],
                reviews: {
                    b: true,
                },
                author: 'someone-else',
                assignees: [
                    'a',
                ],
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'does not let a skipped appliesTo rule suppress a fallback rule',
            input: {
                rules: [
                    {
                        autoAdd: true,
                        required: 1,
                        appliesTo: [
                            'assignee',
                        ],
                        users: [
                            'x',
                        ],
                    },
                    {
                        autoAdd: true,
                        isFallback: true,
                        required: 1,
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {},
                author: 'someone-else',
                assignees: [
                    'another-user',
                ],
            },
            throws: {
                matchConstructor: SilentError,
            },
        },
        {
            it: 'skips a fallback rule when only a backup was added to another rule',
            input: {
                rules: [
                    {
                        required: 1,
                        users: [
                            'x',
                        ],
                        backups: {
                            x: [
                                'x-backup',
                            ],
                        },
                    },
                    {
                        autoAdd: true,
                        isFallback: true,
                        required: 1,
                        codeOwns: {
                            paths: [
                                'src/',
                            ],
                        },
                        users: [
                            'a',
                        ],
                    },
                ],
                reviews: {
                    'x-backup': true,
                },
            },
            throws: undefined,
        },
    ]);

    it('requests users but never their backups', async () => {
        const requested: string[][] = [];

        await assert.throws(
            testRequireReviewers({
                rules: [
                    {
                        autoAdd: true,
                        required: 2,
                        users: [
                            'a',
                            'b',
                        ],
                        backups: {
                            a: [
                                'a-backup',
                            ],
                        },
                    },
                ],
                reviews: {},
                requestReviewers({reviewers}) {
                    requested.push(reviewers);
                },
            }),
            {
                matchConstructor: SilentError,
            },
        );

        assert.deepEquals(requested, [
            [
                'a',
                'b',
            ],
        ]);
    });

    describe('with review order', () => {
        async function testReviewOrder({
            author,
            reviews,
        }: Readonly<{
            author: string;
            reviews: Readonly<PullRequestReviews>;
        }>) {
            const requested: string[][] = [];

            await assert.throws(
                testRequireReviewers({
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'lead',
                            ],
                        },
                        {
                            autoAdd: true,
                            users: [
                                'other',
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            reviewers: [
                                'other',
                                'second',
                            ],
                            waitFor: [
                                'lead',
                            ],
                            authors: [
                                'bot',
                            ],
                        },
                        {
                            reviewers: [
                                'lead',
                            ],
                            waitFor: [
                                'second',
                            ],
                            authors: [
                                'junior',
                            ],
                        },
                    ],
                    author,
                    reviews,
                    requestReviewers({reviewers}) {
                        requested.push(reviewers);
                    },
                }),
                {
                    matchConstructor: SilentError,
                },
            );

            return requested;
        }

        itCases(testReviewOrder, [
            {
                it: 'holds back every listed reviewer until the first is added and approves',
                input: {
                    author: 'bot',
                    reviews: {},
                },
                expect: [
                    [
                        'lead',
                    ],
                ],
            },
            {
                it: 'holds back the second reviewer while the first has not approved',
                input: {
                    author: 'bot',
                    reviews: {
                        lead: false,
                        other: false,
                    },
                },
                expect: [],
            },
            {
                it: 'adds the held reviewers, still requiring their approval, once the first approves',
                input: {
                    author: 'bot',
                    reviews: {
                        lead: true,
                    },
                },
                expect: [
                    [
                        'other',
                        'second',
                    ],
                ],
            },
            {
                it: 'uses the order for the matching author',
                input: {
                    author: 'junior',
                    reviews: {},
                },
                expect: [
                    [
                        'other',
                        'second',
                    ],
                ],
            },
            {
                it: 'adds everyone for authors without an order',
                input: {
                    author: 'someone',
                    reviews: {},
                },
                expect: [
                    [
                        'lead',
                        'other',
                        'second',
                    ],
                ],
            },
        ]);

        async function testCustomReviewOrder({
            rules,
            reviewOrder,
            reviews,
        }: Readonly<{
            rules: NonNullable<PullRequestVirConfig['reviewRules']>;
            reviewOrder: NonNullable<PullRequestVirConfig['reviewOrder']>;
            reviews: Readonly<PullRequestReviews>;
        }>) {
            const requested: string[][] = [];

            await assert.throws(
                testRequireReviewers({
                    rules,
                    reviewOrder,
                    reviews,
                    requestReviewers({reviewers}) {
                        requested.push(reviewers);
                    },
                }),
                {
                    matchConstructor: SilentError,
                },
            );

            return requested;
        }

        itCases(testCustomReviewOrder, [
            {
                it: 'does not hold a reviewer for someone who is not on the pull request',
                input: {
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            waitFor: [
                                'lead',
                            ],
                            reviewers: [
                                'second',
                            ],
                        },
                    ],
                    reviews: {},
                },
                expect: [
                    [
                        'second',
                    ],
                ],
            },
            {
                it: 'applies an entry without authors to every author',
                input: {
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'lead',
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            waitFor: [
                                'lead',
                            ],
                            reviewers: [
                                'second',
                            ],
                        },
                    ],
                    reviews: {},
                },
                expect: [
                    [
                        'lead',
                    ],
                ],
            },
            {
                it: 'holds a reviewer until everyone they wait for has approved',
                input: {
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'lead',
                                'other',
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            waitFor: [
                                'lead',
                                'other',
                            ],
                            reviewers: [
                                'second',
                            ],
                        },
                    ],
                    reviews: {
                        lead: true,
                        other: false,
                    },
                },
                expect: [],
            },
            {
                it: 'releases a reviewer once a backup approves for the user they wait for',
                input: {
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'lead',
                            ],
                            backups: {
                                lead: [
                                    'lead-backup',
                                ],
                            },
                        },
                        {
                            autoAdd: true,
                            users: [
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            waitFor: [
                                'lead',
                            ],
                            reviewers: [
                                'second',
                            ],
                        },
                    ],
                    reviews: {
                        lead: false,
                        'lead-backup': true,
                    },
                },
                expect: [
                    [
                        'second',
                    ],
                ],
            },
            {
                it: 'does not hold a reviewer for themselves',
                input: {
                    rules: [
                        {
                            autoAdd: true,
                            users: [
                                'lead',
                                'second',
                            ],
                        },
                    ],
                    reviewOrder: [
                        {
                            waitFor: [
                                'lead',
                            ],
                            reviewers: [
                                'lead',
                                'second',
                            ],
                        },
                    ],
                    reviews: {},
                },
                expect: [
                    [
                        'lead',
                    ],
                ],
            },
        ]);
    });

    describe('with backups and user overrides', () => {
        async function testWithUserOverrides({
            author,
            reviews,
        }: Readonly<{
            author: string;
            reviews: Readonly<PullRequestReviews>;
        }>) {
            await testRequireReviewers({
                rules:
                    sanitizeConfig({
                        reviewRules: [
                            {
                                autoAdd: true,
                                required: 2,
                                users: [
                                    'a',
                                    'b',
                                ],
                                backups: {
                                    a: [
                                        'a-backup',
                                    ],
                                },
                                userOverrides: {
                                    a: {
                                        required: 1,
                                        users: [
                                            'b',
                                        ],
                                    },
                                    b: {
                                        required: 1,
                                        users: [
                                            'a',
                                        ],
                                    },
                                },
                            },
                        ],
                    }).reviewRules || [],
                reviews,
                author,
            });
        }

        const failure = {
            throws: {
                matchConstructor: SilentError,
            },
        };
        const success = {
            throws: undefined,
        };

        itCases(testWithUserOverrides, [
            {
                it: 'bot author: passes with both users',
                input: {
                    author: 'bot',
                    reviews: {
                        a: true,
                        b: true,
                    },
                },
                ...success,
            },
            {
                it: 'bot author: passes with a backup and the other user',
                input: {
                    author: 'bot',
                    reviews: {
                        'a-backup': true,
                        b: true,
                    },
                },
                ...success,
            },
            {
                it: 'bot author: fails with a user and their own backup',
                input: {
                    author: 'bot',
                    reviews: {
                        a: true,
                        'a-backup': true,
                    },
                },
                ...failure,
            },
            {
                it: 'bot author: fails with only the user that has no backup',
                input: {
                    author: 'bot',
                    reviews: {
                        b: true,
                    },
                },
                ...failure,
            },
            {
                it: 'author with a backed up reviewer: passes with the user',
                input: {
                    author: 'b',
                    reviews: {
                        a: true,
                    },
                },
                ...success,
            },
            {
                it: 'author with a backed up reviewer: passes with the backup',
                input: {
                    author: 'b',
                    reviews: {
                        'a-backup': true,
                    },
                },
                ...success,
            },
            {
                it: 'author with a backed up reviewer: fails without approvals',
                input: {
                    author: 'b',
                    reviews: {},
                },
                ...failure,
            },
            {
                it: 'backed up author: passes with the other user',
                input: {
                    author: 'a',
                    reviews: {
                        b: true,
                    },
                },
                ...success,
            },
            {
                it: 'backed up author: fails with only their backup',
                input: {
                    author: 'a',
                    reviews: {
                        'a-backup': true,
                    },
                },
                ...failure,
            },
            {
                it: 'backup author: passes with both users',
                input: {
                    author: 'a-backup',
                    reviews: {
                        a: true,
                        b: true,
                    },
                },
                ...success,
            },
            {
                it: 'backup author: fails with only the other user',
                input: {
                    author: 'a-backup',
                    reviews: {
                        b: true,
                    },
                },
                ...failure,
            },
        ]);
    });
});
