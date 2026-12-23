import {describe, itCases} from '@augment-vir/test';
import {countMissingApprovals, describeMissingApprovals} from './reviewer-spots.js';

const sharedBackupRule = {
    autoAdd: true,
    users: [
        'a',
        'b',
    ],
    backups: {
        a: [
            'backup',
        ],
        b: [
            'backup',
        ],
    },
};

const oneBackupRule = {
    autoAdd: true,
    users: [
        'a',
        'b',
    ],
    backups: {
        a: [
            'backup',
        ],
    },
};

const backupIsUserRule = {
    autoAdd: true,
    users: [
        'a',
        'b',
    ],
    backups: {
        a: [
            'b',
        ],
    },
};

describe(countMissingApprovals.name, () => {
    itCases(countMissingApprovals, [
        {
            it: 'counts a backup shared by several users only once',
            input: {
                rule: sharedBackupRule,
                reviews: {
                    backup: true,
                },
                author: 'author',
            },
            expect: 1,
        },
        {
            it: 'moves a shared backup to the spot that needs it',
            input: {
                rule: {
                    ...sharedBackupRule,
                    backups: {
                        a: [
                            'backup',
                            'other-backup',
                        ],
                        b: [
                            'backup',
                        ],
                    },
                },
                reviews: {
                    backup: true,
                    'other-backup': true,
                },
                author: 'author',
            },
            expect: 0,
        },
        {
            it: 'counts a user who is also a backup only once',
            input: {
                rule: backupIsUserRule,
                reviews: {
                    b: true,
                },
                author: 'author',
            },
            expect: 1,
        },
        {
            it: 'moves a user who is also a backup back to their own spot',
            input: {
                rule: {
                    autoAdd: true,
                    users: [
                        'a',
                        'b',
                    ],
                    backups: {
                        a: [
                            'b',
                            'c',
                        ],
                    },
                },
                reviews: {
                    b: true,
                    c: true,
                },
                author: 'author',
            },
            expect: 0,
        },
        {
            it: 'ignores backups of users that are not in the rule',
            input: {
                rule: {
                    autoAdd: true,
                    users: [
                        'a',
                    ],
                    backups: {
                        other: [
                            'backup',
                        ],
                    },
                },
                reviews: {
                    backup: true,
                },
                author: 'author',
            },
            expect: 1,
        },
        {
            it: 'does not fill the spot of the author',
            input: {
                rule: {
                    ...sharedBackupRule,
                    required: 1,
                },
                reviews: {
                    b: false,
                },
                author: 'a',
            },
            expect: 1,
        },
        {
            it: 'does not require an approval from the author',
            input: {
                rule: {
                    ...sharedBackupRule,
                    required: 'all',
                },
                reviews: {
                    b: true,
                },
                author: 'a',
            },
            expect: 0,
        },
        {
            it: 'keeps the configured count when the author is not a user',
            input: {
                rule: {
                    ...sharedBackupRule,
                    required: 3,
                },
                reviews: {
                    a: true,
                    b: true,
                },
                author: 'author',
            },
            expect: 1,
        },
        {
            it: 'still requires everyone else when the author is a user',
            input: {
                rule: {
                    ...sharedBackupRule,
                    required: 2,
                },
                reviews: {},
                author: 'a',
            },
            expect: 1,
        },
        {
            it: 'requires nothing without autoAdd when nobody was added',
            input: {
                rule: {
                    ...sharedBackupRule,
                    autoAdd: false,
                },
                reviews: {
                    unrelated: false,
                },
                author: 'author',
            },
            expect: 0,
        },
        {
            it: 'requires a review without autoAdd when only a backup was added',
            input: {
                rule: {
                    ...sharedBackupRule,
                    autoAdd: false,
                },
                reviews: {
                    backup: false,
                },
                author: 'author',
            },
            expect: 1,
        },
        {
            it: 'requires one review without autoAdd when a user and their backup were added',
            input: {
                rule: {
                    ...oneBackupRule,
                    autoAdd: false,
                },
                reviews: {
                    a: false,
                    backup: true,
                },
                author: 'author',
            },
            expect: 0,
        },
    ]);
});

describe(describeMissingApprovals.name, () => {
    itCases(describeMissingApprovals, [
        {
            it: 'names users and backups before anyone is requested',
            input: {
                rule: oneBackupRule,
                reviews: {},
                author: 'author',
            },
            expect: 'Missing 2 approvals from: a, backup (backup for a), or b',
        },
        {
            it: 'omits people whose approval would not help',
            input: {
                rule: oneBackupRule,
                reviews: {
                    a: true,
                    b: false,
                },
                author: 'author',
            },
            expect: 'Missing 1 approvals from: b',
        },
        {
            it: 'does not name a backup who is the author',
            input: {
                rule: sharedBackupRule,
                reviews: {},
                author: 'backup',
            },
            expect: 'Missing 2 approvals from: a or b',
        },
        {
            it: 'names every user that a shared backup covers',
            input: {
                rule: sharedBackupRule,
                reviews: {
                    a: true,
                },
                author: 'author',
            },
            expect: 'Missing 1 approvals from: backup (backup for a and b) or b',
        },
        {
            it: 'does not ask again for a user whose approval filled another spot',
            input: {
                rule: backupIsUserRule,
                reviews: {
                    b: true,
                },
                author: 'author',
            },
            expect: 'Missing 1 approvals from: a',
        },
        {
            it: 'names a backup that was not added without autoAdd',
            input: {
                rule: {
                    ...oneBackupRule,
                    autoAdd: false,
                },
                reviews: {
                    a: false,
                },
                author: 'author',
            },
            expect: 'Missing 1 approvals from: a or backup (backup for a)',
        },
        {
            it: 'is undefined when nothing is missing',
            input: {
                rule: backupIsUserRule,
                reviews: {
                    a: true,
                    b: true,
                },
                author: 'author',
            },
            expect: undefined,
        },
    ]);
});
