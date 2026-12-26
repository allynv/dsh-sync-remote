/**
 * HarmonyOS ArkWeb compatibility for DSH's `dsh-resource://` URLs.
 *
 * ArkWeb parses an unregistered custom scheme as an opaque URL: the authority
 * stays empty and the address text moves into the pathname. DSH's resource
 * registry reads the protocol key from `URL.hostname`, so every file preview
 * fails on that engine even though the file provider itself is registered.
 *
 * The page-level shim below probes the engine first and only replaces the
 * `hostname`/`host` getters for `dsh-resource:` when the authority is missing.
 * A standards-conforming browser returns before changing anything.
 */
/**
 * Script body injected before DSH's own boot scripts. It is built from the
 * public URL text rather than pathname so it does not depend on how ArkWeb
 * serializes an opaque custom-scheme URL.
 */
export const ARKWEB_URL_AUTHORITY_COMPAT = '(function(){try{' +
    'var u=new URL("dsh-resource://file/x");if(u.hostname!=="")return;' +
    'var auth=function(u){var h=String(u.href);if(h.slice(0,13).toLowerCase()!=="dsh-resource:")return null;' +
    'var r=h.slice(13);if(r.slice(0,2)!=="//")return null;r=r.slice(2);' +
    'var e=r.search(/[\\/?#]/);var a=(e===-1?r:r.slice(0,e)).toLowerCase();return a===""?null:a;};' +
    'var hn=Object.getOwnPropertyDescriptor(URL.prototype,"hostname");' +
    'var hh=Object.getOwnPropertyDescriptor(URL.prototype,"host");' +
    'if(hn&&hn.get)Object.defineProperty(URL.prototype,"hostname",{configurable:true,enumerable:hn.enumerable,get:function(){' +
    'var a=auth(this);if(a===null)return hn.get.call(this);var i=a.indexOf(":");return i===-1?a:a.slice(0,i);}});' +
    'if(hh&&hh.get)Object.defineProperty(URL.prototype,"host",{configurable:true,enumerable:hh.enumerable,get:function(){' +
    'var a=auth(this);return a===null?hh.get.call(this):a;}});' +
    '}catch(e){}})();';
/**
 * Insert the ArkWeb authority shim immediately after the opening `<head>` tag,
 * before DSH's boot manifest and every client module. The shim must run before
 * the resource registry parses its first resource address.
 * @param html - the Host's rendered index document.
 * @returns the document with the shim, unchanged when it has no `<head>`.
 */
export function injectArkWebCompat(html) {
    if (typeof html !== 'string')
        return html;
    const open = /<head(?:\s[^>]*)?>/i.exec(html);
    if (open === null)
        return html;
    const at = open.index + open[0].length;
    return `${html.slice(0, at)}<script>${ARKWEB_URL_AUTHORITY_COMPAT}</script>${html.slice(at)}`;
}
