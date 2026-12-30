import {getInput} from '@actions/core';
import {check} from '@augment-vir/assert';
import {
    ensureArray,
    getObjectTypedKeys,
    getObjectTypedValues,
    log,
    mapObject,
    mapObjectValues,
    mergeDefinedProperties,
    omitObjectKeys,
    removeDuplicates,
    type SelectFrom,
} from '@augment-vir/common';
import {parseConfigContents} from 'config-vir';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {types} from 'node:util';
import {assertValidShape} from 'object-shape-tester';
import {
    pullRequestVirConfigShape,
    reviewRuleWithoutOverridesShape,
    type PullRequestVirConfig,
    type ReviewRule,
    type ReviewRuleWithoutOverrides,
} from '../config/config.js';
import {logJson} from '../util/log-json.js';

export async function loadConfig(configRootDir: string): Promise<PullRequestVirConfig> {
    const configPath = join(
        configRootDir,
        getInput('config_file', {
            trimWhitespace: true,
        }) || './configs/pull-request-vir.config.ts',
    );

    log.faint(`Loading config at '${configPath}'`);

    const shouldLoadConfig = existsSync(configPath);

    if (!shouldLoadConfig) {
        log.warning('Config does not exist. Using default values.');
    }

    const config = sanitizeConfig(
        shouldLoadConfig
            ? await validateConfig(
                  await parseConfigContents({
                      configPath,
                  }),
              )
            : {},
    );

    log.faint('');
    log.faint('config loaded:');
    logJson(config, 'faint');

    const unknownBackupKeys = findUnknownBackupKeys(config);

    if (unknownBackupKeys.length) {
        log.warning(
            `Ignoring backups for usernames that aren't in their rule's users: ${unknownBackupKeys.join(', ')}`,
        );
    }

    const unknownReviewOrderReviewers = findUnknownReviewOrderReviewers(config);

    if (unknownReviewOrderReviewers.length) {
        log.warning(
            `Ignoring reviewOrder reviewers that aren't in any review rule's users: ${unknownReviewOrderReviewers.join(', ')}`,
        );
    }

    const reviewOrderLoopAuthors = findReviewOrderLoopAuthors(config);

    if (reviewOrderLoopAuthors.length) {
        log.warning(
            `reviewOrder reviewers wait on each other, so they'll never be added, for pull requests by: ${reviewOrderLoopAuthors.join(', ')}`,
        );
    }

    return config;
}

/** Calls the config first if it's a function. Rejects empty configs and unknown properties. */
export async function validateConfig(rawConfig: unknown) {
    /** `parseConfigContents` returns the whole module when it has no default export. */
    if (types.isModuleNamespaceObject(rawConfig)) {
        throw new Error('Invalid config. It must have a default export.');
    }

    const config: unknown = await (check.isFunction(rawConfig) ? rawConfig() : rawConfig);

    assertValidShape(
        config,
        pullRequestVirConfigShape,
        {
            preventExtraKeys: true,
        },
        'Invalid config.',
    );

    if (check.isEmpty(config)) {
        throw new Error('Invalid config. It is empty.');
    }

    /** `recordShape` doesn't apply `preventExtraKeys` to its values. */
    config.reviewRules
        ?.flatMap((rule) => getObjectTypedValues(rule.userOverrides || {}))
        .forEach((override) => {
            assertValidShape(
                override,
                reviewRuleWithoutOverridesShape,
                {
                    preventExtraKeys: true,
                },
                'Invalid config.',
            );
        });

    return config;
}

/** Fills in defaults and removes duplicate usernames. */
export function sanitizeConfig(config: Readonly<PullRequestVirConfig>): PullRequestVirConfig {
    return {
        ...pullRequestVirConfigShape.default,
        ...config,
        reviewRules: (config.reviewRules || []).map((reviewRule): ReviewRule => {
            const sanitizedRuleWithoutOverrides = sanitizeRuleWithoutOverrides(
                omitObjectKeys(reviewRule, ['userOverrides']),
            );
            return {
                ...sanitizedRuleWithoutOverrides,
                userOverrides: sanitizeUserOverrides(
                    reviewRule.userOverrides,
                    sanitizedRuleWithoutOverrides,
                ),
            };
        }),
    };
}

function sanitizeRuleWithoutOverrides(
    rule: Readonly<ReviewRuleWithoutOverrides>,
): ReviewRuleWithoutOverrides {
    return {
        ...rule,
        users: removeDuplicates(rule.users || []),
        backups: mapObjectValues(rule.backups || {}, (user, backups) => removeDuplicates(backups)),
        appliesTo: removeDuplicates(rule.appliesTo || []),
        required: rule.required ?? 'all',
    };
}

/** Finds `backups` keys that aren't in the `users` of their rule or of any of its overrides. */
export function findUnknownBackupKeys({
    reviewRules,
}: Readonly<SelectFrom<PullRequestVirConfig, {reviewRules: true}>>) {
    return removeDuplicates(
        (reviewRules || []).flatMap((rule) => {
            const variants = [
                rule,
                ...getObjectTypedValues(rule.userOverrides || {}),
            ];
            const users = variants.flatMap((variant) => variant.users || []);

            return variants
                .flatMap((variant) => getObjectTypedKeys(variant.backups || {}))
                .filter((user) => !users.includes(user));
        }),
    );
}

function sanitizeUserOverrides(
    userOverrides: Readonly<ReviewRule['userOverrides']>,
    fallbacks: ReviewRuleWithoutOverrides,
): ReviewRule['userOverrides'] {
    if (!userOverrides || !Object.keys(userOverrides).length) {
        return {};
    }

    return mapObject(userOverrides, (key, value) => {
        return {
            key,
            value: sanitizeRuleWithoutOverrides(mergeDefinedProperties(fallbacks, value)),
        };
    });
}

/** Finds `reviewOrder` reviewers that aren't in the `users` of any rule or of any of its overrides. */
export function findUnknownReviewOrderReviewers({
    reviewRules,
    reviewOrder,
}: Readonly<SelectFrom<PullRequestVirConfig, {reviewRules: true; reviewOrder: true}>>) {
    const users = (reviewRules || []).flatMap((rule) => {
        return [
            rule,
            ...getObjectTypedValues(rule.userOverrides || {}),
        ].flatMap((variant) => variant.users || []);
    });

    return removeDuplicates(
        (reviewOrder || [])
            .flatMap((entry) => ensureArray(entry.reviewer))
            .filter((reviewer) => !users.includes(reviewer)),
    );
}

/**
 * Finds the pull request authors for whom `reviewOrder` reviewers wait on each other in a loop.
 * Entries without `authors` are reported as `'any author'`.
 */
export function findReviewOrderLoopAuthors({
    reviewOrder,
}: Readonly<SelectFrom<PullRequestVirConfig, {reviewOrder: true}>>) {
    const namedAuthors = removeDuplicates(
        (reviewOrder || []).flatMap((entry) => entry.authors || []),
    );

    return [
        ...namedAuthors,
        undefined,
    ]
        .filter((author) => {
            const waits = (reviewOrder || [])
                .filter((entry) => {
                    return (
                        !entry.authors?.length ||
                        (author != undefined && entry.authors.includes(author))
                    );
                })
                .flatMap((entry) => {
                    return ensureArray(entry.reviewer).flatMap((reviewer) => {
                        return (
                            entry.waitFor
                                /** A reviewer never waits for themselves. */
                                .filter((waitForUser) => waitForUser !== reviewer)
                                .map((waitForUser) => {
                                    return {
                                        reviewer,
                                        waitForUser,
                                    };
                                })
                        );
                    });
                });

            return waits.some((wait) => {
                return isWaitingOn({
                    reviewer: wait.waitForUser,
                    user: wait.reviewer,
                    waits,
                    visited: [],
                });
            });
        })
        .map((author) => author || 'any author');
}

/**
 * Whether `reviewer` waits on `user`, directly or through others.
 *
 * The return type is annotated because TypeScript can't infer it for a recursive function.
 */
function isWaitingOn({
    reviewer,
    user,
    waits,
    visited,
}: Readonly<{
    reviewer: string;
    user: string;
    waits: ReadonlyArray<Readonly<{reviewer: string; waitForUser: string}>>;
    visited: ReadonlyArray<string>;
}>): boolean {
    return waits.some((wait) => {
        return (
            wait.reviewer === reviewer &&
            !visited.includes(wait.waitForUser) &&
            (wait.waitForUser === user ||
                isWaitingOn({
                    reviewer: wait.waitForUser,
                    user,
                    waits,
                    visited: [
                        ...visited,
                        wait.waitForUser,
                    ],
                }))
        );
    });
}
