/**
 * dsh-resource-compat: keep `dsh-resource://` previews working on browsers whose
 * URL parser drops the host of a non-special scheme.
 *
 * Huawei Browser (ArkWeb) parses `new URL('dsh-resource://file/<...>')` with
 * `protocol === 'dsh-resource:'` but an **empty hostname**, where Chromium, Gecko
 * and Node report `hostname === 'file'`. This build's `dsh-client-resources`
 * derives a record's protocol key from that hostname, so on that browser every
 * record is keyed `undefined`, `providerOf(undefined)` finds nothing, and the
 * document preview prints 「文件资源服务不可用」 while the file tree (which never
 * consults the registry) still lists directories.
 *
 * The official providers parse their own addresses by string prefix, so a record
 * only has to be named after the protocol in its address. This chunk does that,
 * with two rules that keep it out of the way everywhere else:
 *
 *   - it activates only when a probe shows the parser really drops the host;
 *   - it touches one registry instance, only records created after it (plus any
 *     that already exist keyed `undefined`), and restores the method on dispose.
 *
 * On a normal parser this module registers nothing, polls nothing and touches no
 * service. Once the official package derives the protocol from the address
 * itself, the probe goes false and this chunk becomes inert without an update.
 */
window.__ModuleLoader__.load({
  id: 'dsh-resource-compat',
  factory() {
    /** The address whose parse tells the two parsers apart. */
    const PROBE = 'dsh-resource://file/probe';
    /** `dsh-resource://<protocol>/...` — the protocol is the authority here. */
    const ADDRESS = /^dsh-resource:\/\/([^/?#]+)/;
    /** The resources service may arrive after this chunk: poll, then give up. */
    const POLL_MS = 200;
    const LIMIT_MS = 30_000;

    /** `true` only on a parser that drops the host of a `dsh-resource://` URL. */
    function parserBroken() {
      try {
        const parsed = new URL(PROBE);
        return parsed.protocol === 'dsh-resource:' && parsed.hostname === '';
      } catch {
        return false;
      }
    }

    /** The protocol named in the address, or `undefined` for anything else. */
    function protocolOfAddress(address) {
      const match = ADDRESS.exec(String(address ?? ''));
      return match === null ? undefined : match[1].toLowerCase();
    }

    /**
     * Name one record after its address and, when its provider is already there,
     * move it from `none` to `loading` so the first paint reads as work in
     * progress rather than as "unavailable".
     */
    function repair(resources, record) {
      if (record === undefined || record === null || record.protocol !== undefined) return;
      const protocol = protocolOfAddress(record.address);
      if (protocol === undefined) return;
      record.protocol = protocol;
      let provider;
      try {
        provider = resources.providerOf(protocol);
      } catch {
        provider = undefined;
      }
      if (provider !== undefined && typeof resources.attach === 'function') {
        try {
          resources.attach(record);
        } catch {
          // A record the registry already dropped needs nothing further.
        }
      }
    }

    /** The `records` map, when this build exposes one. */
    function recordsOf(resources) {
      const records = resources.records;
      return records instanceof Map ? records.values() : [];
    }

    /**
     * Patch one registry instance. Returns the cleanup, or `null` while the
     * services the shim needs are still absent (the caller retries).
     */
    function install(ctx) {
      let resources;
      try {
        resources = ctx.get('resources');
      } catch {
        return null;
      }
      if (resources === null || resources === undefined) return null;
      if (typeof resources.record !== 'function' || typeof resources.providerOf !== 'function') return null;

      const original = resources.record;
      const hadOwn = Object.hasOwn(resources, 'record');
      const patched = function record(address) {
        const created = original.call(this, address);
        repair(this, created);
        return created;
      };
      resources.record = patched;
      for (const record of recordsOf(resources)) repair(resources, record);

      return () => {
        if (resources.record !== patched) return;
        if (hadOwn) resources.record = original;
        else delete resources.record;
      };
    }

    return {
      apply(ctx) {
        if (!parserBroken()) return;

        const immediate = install(ctx);
        if (immediate !== null) {
          ctx.effect(() => immediate);
          return;
        }

        const startedAt = Date.now();
        const timer = setInterval(() => {
          const cleanup = install(ctx);
          if (cleanup === null) {
            if (Date.now() - startedAt < LIMIT_MS) return;
            clearInterval(timer);
            // No visible surface for this failure: say it once for the console.
            console.warn('dsh-resource-compat: the resources service never appeared; previews stay unavailable');
            return;
          }
          clearInterval(timer);
          ctx.effect(() => cleanup);
        }, POLL_MS);
        ctx.effect(() => () => clearInterval(timer));
      },
    };
  },
});
