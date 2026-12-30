import {context as githubContext} from '@actions/github';
import {type Octokit} from '../data/github.js';

export async function fetchGithubPullRequest(octokit: Readonly<Octokit>, branchName: string) {
    return (
        await octokit.rest.pulls.list({
            ...githubContext.repo,
            head: [
                githubContext.repo.owner,
                branchName,
            ].join(':'),
            state: 'open',
            sort: 'updated',
            direction: 'desc',
        })
    ).data[0];
}
