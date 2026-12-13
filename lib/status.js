/**
 * The settings page's payload: what this plugin is actually running with, where
 * each editable value came from, the values the operator cannot change, and the
 * state of the one thing a human needs from the page — a one-time enrollment
 * link.
 *
 * The token itself is deliberately absent here. It is returned by an explicit
 * mint request and by nothing else, so a payload that gets logged, cached, or
 * polled never carries a credential.
 *
 * The builder is pure so the payload can be asserted without a live gateway;
 * `index.ts` supplies the live objects and `routes.ts` only moves the JSON.
 *
 * @module @allynv/dsh-sync-remote/status
 */
import { LOOPBACK, RP_NAME, defaultStateFile } from './config.js';
/**
 * The OpenSSH command line this deployment's tunnel is equivalent to.
 *
 * The mapping is not obvious from the field names — `-p` is the SSH port, `-R`
 * carries the tunnel port and the local forward, and the SSH port has no field
 * of its own in the command because it defaults to 22. Printing the command
 * makes a mis-filled port visible at a glance instead of only as
 * `ECONNREFUSED` on a port nobody expected to be dialed.
 * @param config - resolved settings.
 * @returns one `ssh` invocation, or null when there is no tunnel to describe.
 */
export function sshEquivalent(config) {
    if (!config.tunnel.enabled || config.tunnel.host === null || config.tunnel.user === null)
        return null;
    const parts = ['ssh'];
    if (config.tunnel.privateKeyFile !== null)
        parts.push('-i', config.tunnel.privateKeyFile);
    parts.push('-p', String(config.tunnel.port));
    parts.push('-N', '-R', `${String(config.tunnel.remotePort)}:${config.tunnel.remoteHost}:${String(config.serverPort)}`);
    parts.push(`${config.tunnel.user}@${config.tunnel.host}`);
    return parts.join(' ');
}
/**
 * Project the live facts into the settings page payload.
 * @param input - the live facts.
 * @returns the payload; no credential is ever part of it.
 */
export function buildStatus(input) {
    const { resolved } = input;
    const effective = {};
    const sources = { ...input.sources };
    if (resolved !== null) {
        effective.publicOrigin = resolved.publicOrigin;
        effective.serverPort = resolved.serverPort;
        effective.clientPort = resolved.target.port;
        effective.sessionTtlHours = resolved.sessionTtlHours;
        effective['tunnel.enabled'] = resolved.tunnel.enabled;
        effective['tunnel.host'] = resolved.tunnel.host;
        // Only a live tunnel has an SSH port: a disabled one carries a placeholder
        // that means nothing. Publishing it would pre-fill the page with `22` and
        // invite a save that turns a placeholder into a configured value.
        if (resolved.tunnel.enabled) {
            effective['tunnel.port'] = resolved.tunnel.port;
        }
        else {
            delete sources['tunnel.port'];
        }
        effective['tunnel.user'] = resolved.tunnel.user;
        effective['tunnel.privateKeyFile'] = resolved.tunnel.privateKeyFile;
        // The page needs this one to decide whether to offer the release action at all:
        // it is the row's own opt-in, never a capability the page may assume.
        effective['tunnel.releaseStaleForward'] = resolved.tunnel.releaseStaleForward;
    }
    return {
        configured: input.configured,
        configError: input.configError,
        effective,
        sources: sources,
        info: {
            bind: resolved === null ? null : `${LOOPBACK}:${String(resolved.serverPort)}`,
            web: resolved === null ? null : `http://${LOOPBACK}:${String(resolved.target.port)}`,
            rpID: resolved === null ? null : resolved.rpID,
            rpName: RP_NAME,
            stateFile: resolved === null ? defaultStateFile() : resolved.stateFile,
            remoteBind: resolved === null || !resolved.tunnel.enabled ? null : `${LOOPBACK}:${String(resolved.tunnel.remotePort)}`,
            hostKey: input.hostKey,
            secureCookies: resolved !== null && resolved.secureCookies,
            // `text()` trims and turns an empty value into undefined, so "set" is
            // exactly "not undefined" and the extra empty-string arm was dead code.
            passphraseSet: resolved !== null && resolved.tunnel.passphrase !== undefined,
            sshEquivalent: resolved === null ? null : sshEquivalent(resolved),
        },
        enrollment: {
            enrolled: input.enrolled,
            pending: input.enrollmentPending,
            expiresAt: input.enrollmentPending ? input.enrollmentExpiresAt : null,
        },
        passkeys: input.passkeys,
        runtime: {
            gateway: input.gatewayListening ? 'listening' : 'off',
            tunnel: input.tunnel,
            fence: input.fence === null ? null : { ...input.fence, ok: input.fence.status !== 403 },
            launch: input.launch,
        },
    };
}
