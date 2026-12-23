import {
    getObjectTypedKeys,
    joinWithFinalConjunction,
    removeDuplicates,
    type SelectFrom,
} from '@augment-vir/common';
import {type PullRequestReviews, type ReviewRule} from '../config/config.js';

/**
 * One of a rule's users, along with everyone whose approval counts as that user's approval.
 *
 * @category Internal
 */
export type ReviewerSpot = {
    user: string;
    /** The spot's user followed by their backups, without the pull request's author. */
    reviewers: string[];
};

/** The pull request's author gets no spot, not even one for their backups to fill. */
export function determineReviewerSpots(
    rule: Readonly<SelectFrom<ReviewRule, {backups: true; users: true}>>,
    author: string,
): ReviewerSpot[] {
    return (rule.users || [])
        .filter((user) => user !== author)
        .map((user) => {
            return {
                user,
                reviewers: [
                    user,
                    ...(rule.backups?.[user] || []),
                ].filter((reviewer) => reviewer !== author),
            };
        });
}

/**
 * The most spots that the given reviewers can fill at once. Each reviewer fills only one spot, even
 * if they're listed in several.
 */
function countFilledSpots(
    spots: ReadonlyArray<Readonly<ReviewerSpot>>,
    reviewers: ReadonlyArray<string>,
) {
    const spotsByReviewer = new Map<string, Readonly<ReviewerSpot>>();

    return spots.filter((spot) => {
        return tryFillSpot({
            spot,
            reviewers,
            spotsByReviewer,
            triedReviewers: new Set(),
        });
    }).length;
}

/**
 * Fills the spot by mutating `spotsByReviewer`, moving already placed reviewers to other spots if
 * needed. This is Kuhn's algorithm for maximum bipartite matching: placing reviewers without ever
 * moving them counts too few when a shared backup lands in a spot that someone else could've
 * filled.
 *
 * The return type is annotated because TypeScript can't infer it for a recursive function.
 */
function tryFillSpot({
    spot,
    reviewers,
    spotsByReviewer,
    triedReviewers,
}: Readonly<{
    spot: Readonly<ReviewerSpot>;
    reviewers: ReadonlyArray<string>;
    spotsByReviewer: Map<string, Readonly<ReviewerSpot>>;
    triedReviewers: Set<string>;
}>): boolean {
    return spot.reviewers.some((reviewer) => {
        if (!reviewers.includes(reviewer) || triedReviewers.has(reviewer)) {
            return false;
        }
        triedReviewers.add(reviewer);

        const currentSpot = spotsByReviewer.get(reviewer);

        if (
            currentSpot &&
            !tryFillSpot({
                spot: currentSpot,
                reviewers,
                spotsByReviewer,
                triedReviewers,
            })
        ) {
            return false;
        }

        spotsByReviewer.set(reviewer, spot);
        return true;
    });
}

type MissingApprovalsParams = Readonly<{
    rule: Readonly<
        SelectFrom<ReviewRule, {autoAdd: true; backups: true; required: true; users: true}>
    >;
    reviews: Readonly<PullRequestReviews>;
    author: string;
}>;

/** How many more approvals the rule needs. Zero when the rule is satisfied. */
export function countMissingApprovals({rule, reviews, author}: MissingApprovalsParams) {
    const spots = determineReviewerSpots(rule, author);
    const configuredCount =
        rule.required == undefined || rule.required === 'all'
            ? rule.users?.length || 0
            : rule.required;
    /** GitHub doesn't let authors approve their own pull requests. */
    const requiredCount = rule.users?.includes(author)
        ? Math.min(configuredCount, spots.length)
        : configuredCount;

    /** Takes into account manually added reviewers when `autoAdd` is turned off. */
    const actualRequiredCount = rule.autoAdd
        ? requiredCount
        : Math.min(countFilledSpots(spots, getObjectTypedKeys(reviews)), requiredCount);

    return Math.max(
        0,
        actualRequiredCount -
            countFilledSpots(
                spots,
                getObjectTypedKeys(reviews).filter((username) => reviews[username]),
            ),
    );
}

/**
 * Explains which approvals the rule still needs, or `undefined` when the rule is satisfied. Only
 * names people whose approval would get the rule closer to being satisfied, whether or not a review
 * has been requested from them yet.
 */
export function describeMissingApprovals(params: MissingApprovalsParams) {
    const missingApprovalCount = countMissingApprovals(params);

    if (!missingApprovalCount) {
        return undefined;
    }

    const spots = determineReviewerSpots(params.rule, params.author);
    const helpfulReviewers = removeDuplicates(spots.flatMap((spot) => spot.reviewers))
        .filter((reviewer) => {
            return (
                countMissingApprovals({
                    ...params,
                    reviews: {
                        ...params.reviews,
                        [reviewer]: true,
                    },
                }) < missingApprovalCount
            );
        })
        .map((reviewer) => {
            if (spots.some((spot) => spot.user === reviewer)) {
                return reviewer;
            }

            const backedUpUsers = spots
                .filter((spot) => spot.reviewers.includes(reviewer))
                .map((spot) => spot.user);

            return `${reviewer} (backup for ${joinWithFinalConjunction(backedUpUsers, 'and')})`;
        });

    return `Missing ${missingApprovalCount} approvals from: ${joinWithFinalConjunction(helpfulReviewers, 'or')}`;
}
