import {check} from '@augment-vir/assert';
import {
    awaitedBlockingMap,
    joinWithFinalConjunction,
    log,
    wait,
    type SelectFrom,
} from '@augment-vir/common';
import {type PullRequestReviews, type ReviewRule, type ScriptParams} from '../../config/config.js';
import {type GithubPullRequest, type GithubRepo, type Octokit} from '../../data/github.js';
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

    const failedRules = (
        await awaitedBlockingMap(config.reviewRules, async (rule, index) => {
            const failure = await checkReviewRule({
                reviews,
                rawRule: rule,
                octokit,
                pullRequest,
                repo,
                context,
                ruleIndex: index,
            });
            if (!failure) {
                return undefined;
            }

            return {
                ...failure,
                ruleIndex: index,
                rule,
            };
        })
    ).filter(check.isTruthy);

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

async function checkReviewRule({
    reviews,
    rawRule,
    octokit,
    pullRequest,
    repo,
    context,
    ruleIndex,
}: {
    reviews: Readonly<PullRequestReviews>;
    rawRule: Readonly<ReviewRule>;
    octokit: Readonly<
        SelectFrom<
            Octokit,
            {
                rest: {
                    pulls: {
                        requestReviewers: true;
                    };
                };
            }
        >
    >;
    pullRequest: Readonly<
        SelectFrom<
            GithubPullRequest,
            {
                number: true;
                user: {
                    login: true;
                };
            }
        >
    >;
    repo: Readonly<GithubRepo>;
    context: ReviewRuleContext;
    ruleIndex: number;
}): Promise<undefined | {failureReason: string}> {
    const rule = resolveRule(rawRule, context.author);

    if (!rule.users || !check.isLengthAtLeast(rule.users, 1)) {
        log.warning(`No users for rule at index '${ruleIndex}'`);
        return undefined;
    } else if (!isAppliesToMatched(rule, context.assignees)) {
        /** Ignore this rule because none of the pull request's assignees matches `appliesTo`. */
        return undefined;
    } else if (rule.users.length === 1 && context.author && rule.users[0] === context.author) {
        log.faint('Ignoring rule because the author is the only rule user.');
        logJson(rule, 'faint');
        return undefined;
    } else if (!isCodeOwnsMatched(rule, context.codeOwners) && !isFallbackActive(rule, context)) {
        /** Ignore this rule because its `codeOwns` field is not matched and it is not a fallback. */
        return undefined;
    } else {
        const notRequested = determineReviewerSpots(rule, context.author)
            .map((spot) => spot.user)
            .filter((user) => !(user in reviews));

        if (rule.autoAdd && notRequested.length) {
            log.faint(`Adding reviewers: ${joinWithFinalConjunction(notRequested, 'and')}`);
            await octokit.rest.pulls.requestReviewers({
                ...repo,
                pull_number: pullRequest.number,
                reviewers: notRequested,
            });
        }

        const failureReason = describeMissingApprovals({
            rule,
            reviews,
            author: context.author,
        });

        if (failureReason) {
            return {
                failureReason,
            };
        }

        return undefined;
    }
}
