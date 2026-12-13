/**
 * Offline harness: prove the shim repairs the exact failure it targets.
 *
 * The two worlds below load the real `@deepseek-ai/dsh-client-resources` client
 * chunk. The "ArkWeb" world replaces `URL` with a parser that reports an empty
 * host for `dsh-resource://` addresses, which is what Huawei Browser does; the
 * "normal" world keeps the platform parser.
 *
 * Not covered here: the React preview UI, the Host, and real ArkWeb. Those are
 * verified in the page / on the phone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RESOURCES_CLIENT =
  process.env.DSH_RESOURCES_CLIENT ??
  '/opt/node24/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-resources/lib/client.js';

const resourcesSource = readFileSync(RESOURCES_CLIENT, 'utf8');
const shimSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

/** The snapshot store the resources chunk expects from `dsh-client-store`. */
function createSnapshotStore(initial) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

/** Run one module-loader chunk and hand back what it registered. */
function loadChunk(source) {
  const loaded = [];
  const window = { __ModuleLoader__: { load(spec) { loaded.push(spec); } } };
  new Function('window', source)(window);
  assert.equal(loaded.length, 1, 'the chunk registers exactly one module');
  return loaded[0];
}

const fakeRequire = (name) => {
  if (name === '@deepseek-ai/dsh-client-store') return { createSnapshotStore };
  throw new Error(`unexpected require: ${name}`);
};

/** A parser that behaves like ArkWeb for `dsh-resource://` addresses. */
function arkParser(RealURL) {
  return class ArkURL extends RealURL {
    constructor(url, base) {
      super(url, base);
      if (String(url).startsWith('dsh-resource://')) {
        Object.defineProperty(this, 'hostname', { get: () => '', configurable: true });
      }
    }
  };
}

/** One isolated browser world: the resources chunk applied to a minimal context. */
function makeWorld({ ark }) {
  const RealURL = globalThis.URL;
  if (ark) globalThis.URL = arkParser(RealURL);

  const provided = {};
  const disposers = [];
  const ctx = {
    effect(fn) {
      const disposer = fn();
      disposers.push(disposer);
      return disposer;
    },
    get: (name) => provided[name],
    reflect: { provide(name, value) { provided[name] = value; return () => {}; } },
    slots: { provideRoot() {} },
  };

  const resourcesChunk = loadChunk(resourcesSource);
  resourcesChunk.factory(fakeRequire).apply(ctx);
  const resources = provided.resources;
  assert.ok(resources, 'the resources service is provided');

  resources.register({
    protocol: 'file',
    async *open(address) {
      yield { ok: true, value: `body:${address}` };
    },
  });

  return {
    resources,
    ctx,
    applyShim() {
      const shim = loadChunk(shimSource);
      shim.factory().apply(ctx);
    },
    restore() {
      globalThis.URL = RealURL;
    },
  };
}

/** Let the registry's consume() loop run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

test('ArkWeb-like parser reproduces the failure without the shim', async () => {
  const world = makeWorld({ ark: true });
  try {
    const address = 'dsh-resource://file/session/x/a.md';
    const source = world.resources.source(address);
    const unsubscribe = source.subscribe(() => {});

    assert.equal(world.resources.records.get(address).protocol, undefined);
    assert.equal(source.getSnapshot().status, 'none');
    await settled();
    assert.equal(source.getSnapshot().status, 'none', 'no provider is found for the undefined key');

    unsubscribe();
  } finally {
    world.restore();
  }
});

test('the shim names the record after its address and the preview goes live', async () => {
  const world = makeWorld({ ark: true });
  try {
    world.applyShim();

    const address = 'dsh-resource://file/session/x/a.md';
    const source = world.resources.source(address);
    assert.equal(world.resources.records.get(address).protocol, 'file');

    const unsubscribe = source.subscribe(() => {});
    await settled();
    assert.equal(source.getSnapshot().status, 'live');
    assert.equal(source.getSnapshot().value, `body:${address}`);

    unsubscribe();
  } finally {
    world.restore();
  }
});

test('the shim repairs records that already exist', async () => {
  const world = makeWorld({ ark: true });
  try {
    const address = 'dsh-resource://file/session/x/early.md';
    world.resources.source(address); // record created before the shim

    world.applyShim();
    assert.equal(world.resources.records.get(address).protocol, 'file');

    const source = world.resources.source(address);
    const unsubscribe = source.subscribe(() => {});
    await settled();
    assert.equal(source.getSnapshot().status, 'live');

    unsubscribe();
  } finally {
    world.restore();
  }
});

test('the shim covers protocols beyond file', async () => {
  const world = makeWorld({ ark: true });
  try {
    world.resources.register({
      protocol: 'plan',
      async *open(address) {
        yield { ok: true, value: `plan:${address}` };
      },
    });
    world.applyShim();

    const address = 'dsh-resource://plan/abc';
    const source = world.resources.source(address);
    const unsubscribe = source.subscribe(() => {});
    await settled();
    assert.equal(source.getSnapshot().status, 'live');
    assert.equal(source.getSnapshot().value, `plan:${address}`);

    unsubscribe();
  } finally {
    world.restore();
  }
});

test('on a normal parser the shim stays inert', async () => {
  const world = makeWorld({ ark: false });
  try {
    world.applyShim();

    assert.equal(Object.hasOwn(world.resources, 'record'), false, 'no instance method is patched');

    const address = 'dsh-resource://file/session/x/a.md';
    const source = world.resources.source(address);
    const unsubscribe = source.subscribe(() => {});
    await settled();
    assert.equal(source.getSnapshot().status, 'live');

    unsubscribe();
  } finally {
    world.restore();
  }
});
