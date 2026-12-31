# pull-request-vir

GitHub Action for pull requests.

type docs: https://electrovir.github.io/pull-request-vir

## usage

1.  Install this package into whatever repo you're planning to use it.
    -   `npm i -D pull-request-vir`
2.  Create a config file somewhere in the repo (not within source code).

    1. The config file can be named anything but must be JavaScript or TypeScript.
    2. If using TypeScript, import the `Config` type into the config file.
    3. Create a config object that matches that type and export it as the default output:

        ```typescript
        import {type Config} from 'pull-request-vir';

        export default {
            // see type definition for full config options
            assignToAuthor: true,
            blockNoMerge: true,
            reviewRules: [
                {
                    autoAdd: true,
                    users: [
                        'electrovir',
                        'another-user',
                        'ghost',
                    ],
                    required: 2,
                    codeOwns: {
                        paths: [/^src\/backend\//],
                    },
                },
                {
                    // always request this reviewer on pull requests assigned to 'junior-dev'
                    autoAdd: true,
                    users: ['senior-dev'],
                    required: 1,
                    appliesTo: ['junior-dev'],
                    // write 'senior-dev' into the description as the primary reviewer
                    isPrimary: true,
                },
                {
                    // require 'reviewer-b' and either 'reviewer-a' or 'backup-a'
                    autoAdd: true,
                    users: [
                        'reviewer-a',
                        'reviewer-b',
                    ],
                    required: 2,
                    // backups are never automatically requested, add them by hand when needed
                    backups: {
                        'reviewer-a': ['backup-a'],
                    },
                },
            ],
            reviewOrder: [
                {
                    // on pull requests by 'junior-dev', only request 'reviewer-b' once 'reviewer-a' has approved
                    authors: ['junior-dev'],
                    waitFor: ['reviewer-a'],
                    reviewers: ['reviewer-b'],
                },
            ],
        } satisfies Config;
        ```

3.  Define a GitHub Actions workflow that uses `pull-request-vir`:

    ```yaml
    # recommended triggers
    on:
        pull_request_review:
            types: [submitted, dismissed]
        pull_request:
            types:
                [
                    opened,
                    reopened,
                    labeled,
                    edited,
                    ready_for_review,
                    review_requested,
                    review_request_removed,
                ]
    jobs:
        merge-checks:
            runs-on: ubuntu-latest
            steps:
                # pull-request-vir runs git commands in the checkout, including a fetch, so keep its default credentials
                - uses: actions/checkout@v4.1.1
                  with:
                      # full history, so pull-request-vir can find where the pull request branched off
                      fetch-depth: 0
                - uses: electrovir/pull-request-vir@latest
                  with:
                      config_file: relative/path/to/config.ts
    ```

4.  Merge the config into your repo's default branch and watch the magic. The config, and every file it imports, is always read from the default branch, not from the pull request being checked, so config changes only take effect once they're merged. The config can't import npm packages, except for type imports. A pull request can still edit the workflow file itself (GitHub runs the pull request's copy of it), so protect `.github/workflows/` with code owners.
