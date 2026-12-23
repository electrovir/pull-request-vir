import {getInput} from '@actions/core';
import {check} from '@augment-vir/assert';
import {
    ensureErrorAndPrependMessage,
    extractErrorMessage,
    filterObject,
    log,
    mapObject,
    mapObjectValues,
    mergeDefinedProperties,
    omitObjectKeys,
    removeDuplicates,
} from '@augment-vir/common';
import {parseConfigContents} from 'config-vir';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {types} from 'node:util';
import {assertValidShape} from 'object-shape-tester';
import {
    pullRequestVirConfigShape,
    type Config,
    type PullRequestVirConfig,
    type ReviewRule,
    type ReviewRuleWithoutOverrides,
} from '../config/config.js';
import {SilentError} from '../silent.error.js';
import {logJson} from '../util/log-json.js';

export async function loadConfig(repoDir: string): Promise<PullRequestVirConfig> {
    const configPath = join(
        repoDir,
        getInput('config_file', {
            trimWhitespace: true,
        }) || './configs/pull-request-vir.config.ts',
    );

    log.faint(`Loading config at '${configPath}'`);

    const shouldLoadConfig = existsSync(configPath);

    if (!shouldLoadConfig) {
        log.warning('Config does not exist. Using default values.');
    }

    const rawConfigInput = shouldLoadConfig ? await readConfigFile(configPath) : {};

    const rawConfig =
        typeof rawConfigInput === 'function' ? await rawConfigInput() : rawConfigInput;

    const sanitizedConfig = sanitizeConfig(rawConfig);

    log.faint('');
    log.faint('config loaded:');
    logJson(sanitizedConfig, 'faint');

    try {
        assertValidShape(sanitizedConfig, pullRequestVirConfigShape);
    } catch (error) {
        log.error('Invalid config:');
        log.error(extractErrorMessage(error));
        throw new SilentError();
    }

    return sanitizedConfig;
}

/**
 * Reads a file's default export without validating it. Files without a default export can export
 * `config` by name instead. A file with both only has its default export read.
 */
export async function readConfigFile(configPath: string) {
    try {
        /** This is all of the file's exports when it has no default export. */
        const contents = await parseConfigContents({
            configPath,
        });

        if (check.hasKey(contents, 'config')) {
            return contents.config as Config;
        } else if (
            types.isModuleNamespaceObject(contents) ||
            /** Files that Node.js loads as CommonJS have this instead of a module namespace. */
            check.hasKey(contents, '__esModule') ||
            /** A CommonJS file that exports nothing looks identical to `export default {}`. */
            (check.isObject(contents) && check.isEmpty(contents))
        ) {
            throw new Error(`'${configPath}' must have a default export that isn't empty.`);
        } else {
            return contents as Config;
        }
    } catch (error) {
        throw ensureErrorAndPrependMessage(error, 'Failed to import config');
    }
}

export function sanitizeConfig(rawConfig: PullRequestVirConfig): PullRequestVirConfig {
    const sanitizedConfig = filterObject(rawConfig, (key, value: unknown) => {
        return value != undefined;
    });

    return {
        ...pullRequestVirConfigShape.default,
        ...sanitizedConfig,
        reviewRules: (sanitizedConfig.reviewRules || []).map((reviewRule): ReviewRule => {
            const sanitizedRuleWithoutOverrides: ReviewRuleWithoutOverrides = {
                ...omitObjectKeys(reviewRule, ['userOverrides']),
                users: removeDuplicates(reviewRule.users || []).filter(check.isTruthy),
                appliesTo: removeDuplicates(reviewRule.appliesTo || []).filter(check.isTruthy),
                codeOwns: reviewRule.codeOwns
                    ? mapObjectValues(reviewRule.codeOwns, (key, paths) => {
                          return paths.filter((path) => {
                              return (
                                  path && (check.isString(path) || check.instanceOf(path, RegExp))
                              );
                          });
                      })
                    : undefined,
                required: reviewRule.required ?? 'all',
            };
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
            value: mergeDefinedProperties(fallbacks, value),
        };
    });
}
