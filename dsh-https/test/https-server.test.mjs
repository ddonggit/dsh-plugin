import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpsProxyServer } from '../lib/https-server.js';
import http from 'node:http';
import { Readable, Writable } from 'node:stream';

function makeServer(auth) {
  const config = {
    listen: {},
    upstream: { host: '127.0.0.1', port: 9, protocol: 'http' },
    proxy: {},
  };
  const logger = { info() {}, warn() {}, error() {} };
  const server = new HttpsProxyServer({ config, certStore: {}, logger, auth });
  const calls = { forwarded: 0 };
  server.forwardRequest = () => { calls.forwarded += 1; };
  server.forwardUpgrade = () => { calls.forwarded += 1; };
  return { server, calls };
}

function makeResponse() {
  return {
    statusCode: 0,
    body: '',
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writeHead(status) {
      this.statusCode = status;
      this.headersSent = true;
      return this;
    },
    end(payload) {
      this.writableEnded = true;
      if (payload !== undefined) this.body += Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload);
    },
  };
}

test('a throwing gate is fail-closed for HTTP requests', () => {
  const { server, calls } = makeServer({ handleRequest() { throw new Error('gate exploded'); } });
  const res = makeResponse();
  server.handleRequest({ url: '/api/secret', method: 'GET', headers: {}, socket: {} }, res);
  assert.equal(calls.forwarded, 0, 'the upstream must never see an unauthenticated request');
  assert.equal(res.statusCode, 500);
  assert.equal(res.body, 'Internal Server Error');
});

test('a throwing gate is fail-closed for WebSocket upgrades', () => {
  const { server, calls } = makeServer({ handleUpgrade() { throw new Error('gate exploded'); } });
  const socket = { ended: '', end(value) { this.ended += value; } };
  server.handleUpgrade({ url: '/api/remote.mux', headers: { upgrade: 'websocket' }, socket: {} }, socket, Buffer.alloc(0));
  assert.equal(calls.forwarded, 0, 'the upstream must never see an unauthenticated upgrade');
  assert.match(socket.ended, /^HTTP\/1\.1 500 /);
});

test('a gate that declines still reaches the proxy', () => {
  const { server, calls } = makeServer({ handleRequest() { return false; } });
  server.handleRequest({ url: '/', headers: {}, socket: {} }, makeResponse());
  assert.equal(calls.forwarded, 1);
});

test('a slow upstream response is not killed by the connect timeout', async () => {
  // /compact 这类请求要等模型摘要，几十秒内没有任何字节回传：连接超时不能拿来
  // 当响应超时，否则代理会在等到结果之前先返回 502。
  const upstream = http.createServer((req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    }, 300);
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const config = {
    listen: {},
    upstream: { host: '127.0.0.1', port: upstream.address().port, protocol: 'http' },
    proxy: { keepAlive: true, connectTimeoutMs: 50, responseTimeoutMs: 0, maxConnections: 512, addSecureCookie: true },
  };
  const server = new HttpsProxyServer({ config, certStore: {}, logger: { error() {} } });
  server.agent = new http.Agent({ keepAlive: true });
  const req = new Readable({ read() {} });
  req.url = '/api/commands/execute';
  req.method = 'POST';
  req.headers = { 'content-type': 'application/json' };
  req.push('{"line":"/compact"}');
  req.push(null);
  const chunks = [];
  const res = new Writable({
    write(chunk, _enc, cb) { chunks.push(chunk.toString('utf8')); cb(); },
  });
  res.writeHead = function (status) { this.statusCode = status; this.headersSent = true; return this; };
  const finished = new Promise((resolve) => res.on('finish', resolve));
  server.forwardRequest(req, res);
  await finished;
  upstream.close();
  assert.equal(res.statusCode, 200, 'the proxy must wait for the upstream instead of returning 502');
  assert.equal(chunks.join(''), '{"ok":true}');
});
