import {check} from '@augment-vir/assert';
import {
    ensureArray,
    joinWithFinalConjunction,
    log,
    omitObjectKeys,
    removeDuplicates,
    wait,
    type SelectFrom,
} from '@augment-vir/common';
import {
    type PullRequestReviews,
    type PullRequestVirConfig,
    type ReviewRule,
    type ScriptParams,
} from '../../config/config.js';
import {SilentError} from '../../silent.error.js';
import {logJson} from '../../util/log-json.js';
import {
    determineReviewRuleContext,
    isAppliesToMatched,
    isCodeOwnsMatched,
    isFallbackActive,
    resolveRule,
    type ReviewRuleContext,
} from '../review-rules.js';
import {describeMissingApprovals, determineReviewerSpots} from '../reviewer-spots.js';

export async function requireReviewers({
    config,
    octokit,
    pullRequest,
    repo,
    reviews,
    codeOwners,
}: Readonly<
    SelectFrom<
        ScriptParams,
        {
            config: {
                assignToAuthor: true;
                reviewRules: true;
                reviewOrder: true;
            };
            octokit: {
                rest: {
                    pulls: {
                        listFiles: true;
                        requestReviewers: true;
                    };
                };
            };
            repo: true;
            reviews: true;
            pullRequest: {
                number: true;
                user: {
                    login: true;
                };
                assignees: {
                    login: true;
                };
            };
            codeOwners: true;
        }
    >
>): Promise<void> {
    if (!config.reviewRules?.length) {
        log.success('No review rules, skipping review checks.');
        return;
    }

    /** Wait for logging to finish? Cause GitHub Actions jumbles them all up. */
    await wait({
        milliseconds: 100,
    });

    const context = determineReviewRuleContext({
        config,
        pullRequest,
        reviews,
        codeOwners,
    });

    const ruleResults = config.reviewRules.map((rule, index) => {
        return {
            ...checkReviewRule({
                reviews,
                rawRule: rule,
                context,
                ruleIndex: index,
            }),
            ruleIndex: index,
            rule,
        };
    });

    const reviewersToAdd = removeDuplicates(
        ruleResults.flatMap((ruleResult) => ruleResult.reviewersToAdd),
    );
    const heldReviewers = reviewersToAdd.filter((reviewer) => {
        return isReviewerHeld({
            reviewer,
            reviewOrder: config.reviewOrder || [],
            reviewRules: config.reviewRules || [],
            author: context.author,
            reviews,
            reviewersToAdd,
        });
    });
    const reviewersToRequest = reviewersToAdd.filter(
        (reviewer) => !heldReviewers.includes(reviewer),
    );

    if (heldReviewers.length) {
        log.faint(
            `Waiting on other approvals before adding reviewers: ${joinWithFinalConjunction(heldReviewers, 'and')}`,
        );
    }

    if (reviewersToRequest.length) {
        log.faint(`Adding reviewers: ${joinWithFinalConjunction(reviewersToRequest, 'and')}`);
        await octokit.rest.pulls.requestReviewers({
            ...repo,
            pull_number: pullRequest.number,
            reviewers: reviewersToRequest,
        });
    }

    const failedRules = ruleResults
        .filter((ruleResult) => ruleResult.failureReason)
        .map((ruleResult) => omitObjectKeys(ruleResult, ['reviewersToAdd']));

    /** Wait for logging to finish? Cause GitHub Actions jumbles them all up. */
    await wait({
        milliseconds: 100,
    });

    if (failedRules.length) {
        log.error('Failed review rules.');
        logJson(failedRules, 'error');
        throw new SilentError();
    }

    log.success('All review rules have passed.');
}

/**
 * Whether the reviewer must wait to be added because a `reviewOrder` entry for them names someone
 * on the pull request who hasn't approved yet, either themselves or through one of their backups.
 */
function isReviewerHeld({
    reviewer,
    reviewOrder,
    reviewRules,
    author,
    reviews,
    reviewersToAdd,
}: Readonly<{
    reviewer: string;
    reviewOrder: Readonly<NonNullable<PullRequestVirConfig['reviewOrder']>>;
    reviewRules: ReadonlyArray<Readonly<ReviewRule>>;
    author: string;
    reviews: Readonly<PullRequestReviews>;
    reviewersToAdd: ReadonlyArray<string>;
}>) {
    return reviewOrder.some((entry) => {
        return (
            ensureArray(entry.reviewer).includes(reviewer) &&
            (!entry.authors?.length || entry.authors.includes(author)) &&
            entry.waitFor.some((waitForUser) => {
                const approvers = [
                    waitForUser,
                    ...reviewRules
                        .flatMap((rule) => {
                            return determineReviewerSpots(resolveRule(rule, author), author);
                        })
                        .filter((spot) => spot.user === waitForUser)
                        .flatMap((spot) => spot.reviewers),
                ];

                return (
                    waitForUser !== reviewer &&
                    (waitForUser in reviews || reviewersToAdd.includes(waitForUser)) &&
                    !approvers.some((approver) => reviews[approver])
                );
            })
        );
    });
}

function checkReviewRule({
    reviews,
    rawRule,
    context,
    ruleIndex,
}: {
    reviews: Readonly<PullRequestReviews>;
    rawRule: Readonly<ReviewRule>;
    context: ReviewRuleContext;
    ruleIndex: number;
}): {
    failureReason?: string | undefined;
    reviewersToAdd: string[];
} {
    const rule = resolveRule(rawRule, context.author);

    if (!rule.users || !check.isLengthAtLeast(rule.users, 1)) {
        log.warning(`No users for rule at index '${ruleIndex}'`);
        return {
            reviewersToAdd: [],
        };
    } else if (rule.users.length === 1 && context.author && rule.users[0] === context.author) {
        log.faint('Ignoring rule because the author is the only rule user.');
        logJson(rule, 'faint');
        return {
            reviewersToAdd: [],
        };
    } else if (
        isAppliesToMatched(rule, context.assignees) &&
        (isCodeOwnsMatched(rule, context.codeOwners) || isFallbackActive(rule, context))
    ) {
        return {
            reviewersToAdd: rule.autoAdd
                ? determineReviewerSpots(rule, context.author)
                      .map((spot) => spot.user)
                      .filter((user) => !(user in reviews))
                : [],
            failureReason: describeMissingApprovals({
                rule,
                reviews,
                author: context.author,
            }),
        };
    } else {
        return {
            reviewersToAdd: [],
        };
    }
}
