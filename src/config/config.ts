import {type AnyFunction, type MaybePromise, type TypedFunction} from '@augment-vir/common';
import {
    classShape,
    defineShape,
    exactShape,
    intersectShape,
    nonEmptyStringShape,
    optionalShape,
    recordShape,
    unionShape,
} from 'object-shape-tester';
import {type SimpleGit} from 'simple-git';
import {type GithubPullRequest, type GithubRepo, type Octokit} from '../data/github.js';

/**
 * A collection of code owners for an individual pull request.
 *
 * @category Shape
 */
export type CodeOwners = {
    [Username in string]: string[] /** A list of matched code owned paths. */;
};

/**
 * Params for each script executed internally and defined externally in the user's config.
 *
 * @category Shape
 */
export type ScriptParams = Readonly<{
    config: Readonly<PullRequestVirConfig>;
    octokit: Readonly<Octokit>;
    git: Readonly<SimpleGit>;
    pullRequest: Readonly<GithubPullRequest>;
    repo: Readonly<GithubRepo>;
    repoDir: string;
    reviews: Readonly<PullRequestReviews>;
    codeOwners: Readonly<CodeOwners>;
    changedFilePaths: ReadonlyArray<string>;
}>;

/**
 * A collection of pull request reviews.
 *
 * @category Shape
 */
export type PullRequestReviews = {
    [username in string]: boolean /** Whether the user has approved the pull request or not. */;
};

/**
 * The sanitized shape for an individual rule without user overrides.
 *
 * @category Shape
 */
export const reviewRuleWithoutOverridesShape = defineShape({
    /**
     * Whether the listed users should be automatically added to the pull request or not.
     *
     * If this is set to false, then the users' reviews will only be required if they have been
     * manually added to the pull request.
     */
    autoAdd: optionalShape(true),
    /**
     * Marks this rule as a fallback rule. A fallback rule's users are only auto-added (and their
     * reviews only required) when no other rule has added any reviewers to the pull request.
     *
     * This is useful for defining default reviewers that should only be pulled in when a pull
     * request isn't already covered by a more specific (e.g. code ownership) rule.
     *
     * Combined with `autoAdd`, `appliesTo`, and `codeOwns`, this rule's users are auto-added when:
     * `autoAdd` is `true` AND an `appliesTo` username is assigned AND (this rule's `codeOwns`
     * matches OR (`isFallback` is `true` AND no other rule added reviewers)).
     */
    isFallback: optionalShape(true),
    /**
     * Marks this rule's users as primary reviewers. When the rule applies to a pull request, its
     * users are written into the pull request's description under a "Primary reviewers" line, which
     * both `checkPrimaryReviewer` and [review-vir](https://github.com/electrovir/review-vir) read.
     *
     * All of the rule's users are marked as primary, regardless of `required`. The description is
     * left alone if it already mentions a primary reviewer that this action didn't insert, so a
     * manually chosen primary reviewer always wins.
     */
    isPrimary: optionalShape(true),
    /**
     * A list of user names to consider as reviewers. No `@` or other prefix is necessary, just type
     * their username directly.
     *
     * @example Users: ['electrovir'],
     */
    users: optionalShape([nonEmptyStringShape()]),
    /**
     * How many of the listed users are required. Use `'all'` to require all of them or a number to
     * require that many of them.
     *
     * If the pull request's author is one of the listed users, no more than all of the other users
     * are required. Assignees who aren't the author still count like any other user.
     *
     * @default 'all'
     */
    required: optionalShape(unionShape(exactShape('all'), 1)),
    /**
     * Lists who can approve in place of each of this rule's `users`, for when one of them is
     * unavailable. Keys are usernames from `users`, values are the usernames of their backups.
     *
     * - A backup's approval only counts for the user it's listed under. If that user approves too,
     *   that's still only one approval. If that user requested changes, the backup's approval still
     *   counts.
     * - A backup listed under several users only counts for one of them on each pull request.
     * - Backups are never automatically added to a pull request, even with `autoAdd`. When `autoAdd`
     *   is off, manually adding a backup requires a review just like manually adding their user
     *   does. To have a backup of several users cover one who was already added, remove that user's
     *   review request.
     * - Backups can't stand in for the pull request's author, are not code owners, and are not marked
     *   as primary reviewers by `isPrimary`. They also don't satisfy `checkPrimaryReviewer`.
     * - `userOverrides` inherit this. An override with its own `backups` replaces all of them.
     *
     * @example
     *
     * ```ts
     * // require 'reviewer-b' and either 'reviewer-a' or 'backup-a'
     * {
     *     autoAdd: true,
     *     users: ['reviewer-a', 'reviewer-b'],
     *     required: 2,
     *     backups: {
     *         'reviewer-a': ['backup-a'],
     *     },
     * }
     * ```
     */
    backups: optionalShape(
        recordShape({
            keys: '',
            values: [nonEmptyStringShape()],
        }),
        {
            alsoUndefined: true,
        },
    ),
    /**
     * Restricts the rule to pull requests that have at least one of these usernames as an assignee.
     * If omitted or empty, the rule applies to all pull requests.
     *
     * A pull request with no assignees counts as assigned to its author, matching what
     * `assignToAuthor` does.
     *
     * @example
     *
     * ```ts
     * // require a review from 'reviewer' on every pull request assigned to 'assignee'
     * {
     *     users: ['reviewer'],
     *     appliesTo: ['assignee'],
     * }
     * ```
     */
    appliesTo: optionalShape([nonEmptyStringShape()]),
    /**
     * The rule will only be required if the pull request changed file paths matching any of the
     * given strings or regular expressions, ignoring the `notPaths` strings or regular
     * expressions.
     */
    codeOwns: optionalShape(
        {
            paths: optionalShape([unionShape(nonEmptyStringShape(), classShape(RegExp))]),
            notPaths: optionalShape([unionShape(nonEmptyStringShape(), classShape(RegExp))]),
        },
        {
            alsoUndefined: true,
        },
    ),
});

/**
 * Base type for {@link ReviewRule} that lacks `userOverrides`.
 *
 * @category Internal
 */
export type ReviewRuleWithoutOverrides = typeof reviewRuleWithoutOverridesShape.runtimeType;

/**
 * The full, sanitized shape for a review rule.
 *
 * @category Shape
 */
export const reviewRuleShape = defineShape(
    intersectShape(reviewRuleWithoutOverridesShape, {
        userOverrides: optionalShape(
            recordShape({
                keys: '',
                values: reviewRuleWithoutOverridesShape,
            }),
            {
                alsoUndefined: true,
            },
        ),
    }),
);

/**
 * A full, sanitized review rule.
 *
 * @category Internal
 */
export type ReviewRule = typeof reviewRuleShape.runtimeType;

/**
 * Shape definition for verifying a config's validity.
 *
 * @category Shape
 */
export const pullRequestVirConfigShape = defineShape({
    /**
     * If the pull request has no assignees, assign the pull request to its author. Set this
     * property to `false` to disable that behavior.
     *
     * @default true
     */
    assignToAuthor: optionalShape(true),
    /**
     * If this PR's base branch is itself used as the base branch in another PR, wait until that PR
     * is merged. This is used for chained PRs or stacked diff PRs to ensure the root of each chain
     * is merged first.
     *
     * @default true
     */
    waitForParentPullRequest: optionalShape(true),
    /**
     * If the pull request has any "no merge" phrases (see below for a list of what those are) in
     * labels, commit messages, added lines, or the PR title, this GitHub Action will fail. If you
     * wish to disable this behavior, set this property to `false`.
     *
     * "no merge" phrases are case insensitive and include:
     *
     * - "no merge"
     * - "no-merge"
     * - "nomerge"
     * - "not merge"
     * - "not-merge"
     * - "notmerge"
     * - "block merge"
     * - "block-merge"
     * - "blockmerge"
     *
     * @default true
     */
    blockNoMerge: optionalShape(true),
    /**
     * Require a primary reviewer to be specified in the Pull Request body and require that reviewer
     * to give an approval. Primary reviewers are detected with the string "primary reviewer" and
     * `@` before each username.
     *
     * @default true
     */
    checkPrimaryReviewer: optionalShape(true),
    /**
     * Ignore all checks on draft PRs.
     *
     * @default true
     */
    ignoreDraft: optionalShape(true),
    /**
     * Reviewer configuration. All rules entry in the array is must match. Meaning, they're combined
     * with "and", &&, or intersection logic.
     */
    reviewRules: optionalShape([reviewRuleShape]),
    /**
     * Holds back automatically adding a reviewer to a pull request until other reviewers on it have
     * approved. Holding a reviewer doesn't change what their review rules require, so a pull
     * request that needs their approval can't merge without it.
     *
     * - A `waitFor` user only holds the reviewer while they're a reviewer on the pull request, either
     *   requested already or about to be added by a review rule. GitHub drops a review request once
     *   its reviewer submits a review, so a `waitFor` user who was added by hand, isn't in an
     *   `autoAdd` rule, and only leaves comments stops holding the reviewer.
     * - An approval from one of a `waitFor` user's `backups` counts as theirs.
     * - A reviewer never waits for themselves, so `reviewer: ['a', 'b']` with `waitFor: ['a']` means
     *   only `'b'` waits.
     * - A reviewer who's already been requested is left alone.
     * - `reviewer` takes one username or a list of them.
     * - `authors` limits an entry to pull requests opened by those users. If omitted or empty, the
     *   entry applies to all pull requests.
     *
     * @example
     *
     * ```ts
     * [
     *     // on pull requests by 'junior-dev', only request 'reviewer-b' once 'reviewer-a' has approved
     *     {
     *         authors: ['junior-dev'],
     *         waitFor: ['reviewer-a'],
     *         reviewer: 'reviewer-b',
     *     },
     * ];
     * ```
     */
    reviewOrder: optionalShape([
        {
            authors: optionalShape([nonEmptyStringShape()]),
            waitFor: [nonEmptyStringShape()],
            reviewer: unionShape(nonEmptyStringShape(), [nonEmptyStringShape()]),
        },
    ]),
    /**
     * Inserts the usernames of code owners into a pull request's description.
     *
     * @default true
     */
    insertCodeOwners: optionalShape(true),
    /** Arbitrary scripts that will be executed in order on a pull request. */
    scripts: optionalShape([
        (() => {}) as AnyFunction as TypedFunction<ScriptParams, Promise<void>>,
    ]),
});

/**
 * Full config used by pull-request-vir.
 *
 * @category Internal
 */
export type PullRequestVirConfig = typeof pullRequestVirConfigShape.runtimeType;

/**
 * Config for pull-request-vir.
 *
 * @category Main
 * @example
 *
 * ```ts
 * import {type Config} from 'pull-request-vir';
 *
 * export default {
 *     assignToAuthor: true,
 *     blockNoMerge: true,
 *     reviewRules: [
 *         {
 *             autoAdd: true,
 *             users: [
 *                 'electrovir',
 *                 'another-user',
 *                 'ghost',
 *             ],
 *             required: 2,
 *             codeOwns: {
 *                 paths: [/^src\/backend\//],
 *             },
 *         },
 *     ],
 * } satisfies Config;
 * ```
 */
export type Config =
    | MaybePromise<PullRequestVirConfig>
    | (() => MaybePromise<PullRequestVirConfig>);
