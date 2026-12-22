import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MuseVideo2 } = require('../dist/nodes/MuseVideo2/MuseVideo2.node.js');

function createMockContext(params, onHttp) {
  return {
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, _idx, fallback) => (name in params ? params[name] : fallback),
    getNode: () => ({ name: 'Muse Video 2 (BeatAPI)' }),
    continueOnFail: () => false,
    helpers: {
      httpRequestWithAuthentication: async function (_credName, options) {
        return onHttp(options);
      },
    },
  };
}

test('createVideoTask sends strict muse-video-2 payload with reference_images and Idempotency-Key', async () => {
  const node = new MuseVideo2();
  let captured = null;
  const ctx = createMockContext(
    {
      operation: 'createVideoTask',
      prompt: 'Product bottle spins on dark stone pedestal',
      referenceImages: 'https://cdn.beatapi.io/samples/smart-bottle.png',
      duration: 8,
      videoAspectRatio: '9:16',
      callbackUrl: 'https://hooks.example.com/beatapi',
      idempotencyKey: '',
    },
    (opts) => {
      captured = opts;
      return { data: { id: 'task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ', status: 'queued' } };
    },
  );

  const [rows] = await node.execute.call(ctx);
  assert.equal(rows.length, 1);
  assert.equal(captured.method, 'POST');
  assert.equal(captured.url, 'https://api.beatapi.io/v1/videos/tasks');
  assert.ok(captured.headers['Idempotency-Key'].length >= 16);
  assert.deepEqual(captured.body, {
    model: 'muse-video-2',
    prompt: 'Product bottle spins on dark stone pedestal',
    duration: 8,
    aspect_ratio: '9:16',
    reference_images: ['https://cdn.beatapi.io/samples/smart-bottle.png'],
    callback_url: 'https://hooks.example.com/beatapi',
  });
  for (const forbidden of ['images', 'reference_videos', 'reference_audios', 'generate_audio', 'seed', 'task_type']) {
    assert.equal(forbidden in captured.body, false);
  }
});

test('createImageTask sends strict muse-image-2 payload with images and no forbidden fields', async () => {
  const node = new MuseVideo2();
  let captured = null;
  const ctx = createMockContext(
    {
      operation: 'createImageTask',
      prompt: 'Place the bottle on a sunlit wooden counter',
      images: 'https://cdn.beatapi.io/samples/smart-bottle.png\nhttps://cdn.beatapi.io/samples/neon-singer.png',
      imageAspectRatio: '4:3',
      callbackUrl: '',
      idempotencyKey: 'fixed-idem-key-001',
    },
    (opts) => {
      captured = opts;
      return { data: { id: 'task_2Nf8Kq5WmR7xTb3Lc9Vh4YdP6sJa1eZu', status: 'queued' } };
    },
  );

  const [rows] = await node.execute.call(ctx);
  assert.equal(rows.length, 1);
  assert.equal(captured.url, 'https://api.beatapi.io/v1/images/tasks');
  assert.equal(captured.headers['Idempotency-Key'], 'fixed-idem-key-001');
  assert.deepEqual(captured.body, {
    model: 'muse-image-2',
    prompt: 'Place the bottle on a sunlit wooden counter',
    aspect_ratio: '4:3',
    images: [
      'https://cdn.beatapi.io/samples/smart-bottle.png',
      'https://cdn.beatapi.io/samples/neon-singer.png',
    ],
  });
  for (const forbidden of [
    'resolution',
    'size',
    'output_format',
    'quality',
    'seed',
    'background',
    'enhance_prompt',
    'n',
    'reference_images',
  ]) {
    assert.equal(forbidden in captured.body, false);
  }
});

test('getTask and cancelTask target /v1/tasks/{task_id} endpoints', async () => {
  const node = new MuseVideo2();
  const seen = [];
  for (const operation of ['getTask', 'cancelTask']) {
    const ctx = createMockContext(
      { operation, taskId: 'task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ' },
      (opts) => {
        seen.push({ method: opts.method, url: opts.url });
        return { data: { id: 'task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ', status: 'succeeded' } };
      },
    );
    await node.execute.call(ctx);
  }
  assert.deepEqual(seen, [
    { method: 'GET', url: 'https://api.beatapi.io/v1/tasks/task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ' },
    { method: 'POST', url: 'https://api.beatapi.io/v1/tasks/task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ/cancel' },
  ]);
});

test('all three n8n workflows parse as valid JSON targeting api.beatapi.io without forbidden fields', async () => {
  const dir = new URL('../workflows', import.meta.url).pathname;
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(files, [
    'muse-image-2-to-video-2-chain.json',
    'muse-video-2-text-to-video-poll.json',
    'muse-video-2-webhook-callback.json',
  ]);
  for (const f of files) {
    const raw = await readFile(join(dir, f), 'utf8');
    const obj = JSON.parse(raw);
    assert.ok(Array.isArray(obj.nodes) && obj.nodes.length >= 4);
    assert.ok(raw.includes('https://api.beatapi.io/v1/'));
    assert.equal(raw.includes('generate_audio'), false);
    assert.equal(raw.includes('reference_videos'), false);
  }
});

test('chain workflow routes failed tasks to Stop and Error with retry limits, and webhook workflow blocks invalid callback_url', async () => {
  const dir = new URL('../workflows', import.meta.url).pathname;

  const chainRaw = await readFile(join(dir, 'muse-image-2-to-video-2-chain.json'), 'utf8');
  const chain = JSON.parse(chainRaw);
  const chainNodesByName = new Map(chain.nodes.map((n) => [n.name, n]));

  // Image poll: succeeded -> Step 2; else -> Image Failed? -> Stop and Error / retry check (<60)
  assert.equal(chain.connections['Image Succeeded?'].main[0][0].node, 'Step 2: Muse Video 2 ($0.10 / 10s)');
  assert.equal(chain.connections['Image Succeeded?'].main[1][0].node, 'Image Failed?');
  assert.equal(chain.connections['Image Failed?'].main[0][0].node, 'Stop and Error (Image Failed)');
  assert.equal(chainNodesByName.get('Stop and Error (Image Failed)').type, 'n8n-nodes-base.stopAndError');
  const imgRetryCheck = chainNodesByName.get('Image Poll Within Limit (<60 tries / 300s)?');
  assert.ok(imgRetryCheck, 'Missing image poll retry limit check node');
  assert.equal(chain.connections['Image Poll Within Limit (<60 tries / 300s)?'].main[0][0].node, 'Wait 5s (Image Poll)');
  assert.equal(
    chain.connections['Image Poll Within Limit (<60 tries / 300s)?'].main[1][0].node,
    'Stop and Error (Image Poll Timeout)',
  );

  // Video poll: succeeded -> done; else -> Video Failed? -> Stop and Error / retry check (<75)
  assert.equal(chain.connections['Video Succeeded?'].main[1][0].node, 'Video Failed?');
  assert.equal(chain.connections['Video Failed?'].main[0][0].node, 'Stop and Error (Video Failed)');
  assert.equal(chainNodesByName.get('Stop and Error (Video Failed)').type, 'n8n-nodes-base.stopAndError');
  const vidRetryCheck = chainNodesByName.get('Video Poll Within Limit (<75 tries / 600s)?');
  assert.ok(vidRetryCheck, 'Missing video poll retry limit check node');
  assert.equal(chain.connections['Video Poll Within Limit (<75 tries / 600s)?'].main[0][0].node, 'Wait 8s (Video Poll)');
  assert.equal(
    chain.connections['Video Poll Within Limit (<75 tries / 600s)?'].main[1][0].node,
    'Stop and Error (Video Poll Timeout)',
  );

  // Webhook workflow: no placeholder fallback domain and pre-POST callback_url gate
  const webhookRaw = await readFile(join(dir, 'muse-video-2-webhook-callback.json'), 'utf8');
  assert.equal(webhookRaw.includes('your-n8n.example.com'), false, 'Fallback placeholder domain must be removed');
  const webhook = JSON.parse(webhookRaw);
  const webhookNodesByName = new Map(webhook.nodes.map((n) => [n.name, n]));
  assert.equal(webhook.connections['Submit Video Job'].main[0][0].node, 'Validate Public HTTPS callback_url');
  assert.equal(
    webhook.connections['Validate Public HTTPS callback_url'].main[0][0].node,
    'POST /v1/videos/tasks (with callback_url)',
  );
  assert.equal(
    webhook.connections['Validate Public HTTPS callback_url'].main[1][0].node,
    'Stop and Error (Invalid callback_url)',
  );
  assert.equal(webhookNodesByName.get('Stop and Error (Invalid callback_url)').type, 'n8n-nodes-base.stopAndError');

  const validateNode = webhookNodesByName.get('Validate Public HTTPS callback_url');
  const regexCond = validateNode.parameters.conditions.conditions.find((c) => c.id === 'callback-is-public-https');
  assert.ok(regexCond && typeof regexCond.rightValue === 'string');
  const callbackRe = new RegExp(regexCond.rightValue);
  for (const bad of [
    '',
    'http://example.org/cb',
    'https://example.org:99999/a',
    'https://example.org:65536/a',
    'https://example.org:0/a',
    'https://public.example@127.0.0.1/a',
    'https://localhost/webhook',
    'https://127.0.0.1/webhook',
    'https://app.local/webhook',
  ]) {
    assert.equal(callbackRe.test(bad), false, `Expected callback_url regex to reject: ${bad}`);
  }
  for (const good of [
    'https://hooks.example.org/webhook',
    'https://hooks.example.org:8443/webhook',
    'https://hooks.example.org:65535/cb?token=abc',
    'https://fc-studio.example.com/webhook',
  ]) {
    assert.equal(callbackRe.test(good), true, `Expected callback_url regex to accept: ${good}`);
  }
});

test('README passes strict HTTPS URL allowlist checks', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes('./assets/readme-hero.webp'));
  assert.ok(readme.includes('https://docs.beatapi.io/api-reference/video-api/muse-video-2'));
  assert.ok(readme.includes('https://docs.beatapi.io/api-reference/image-api/muse-image-2'));
  assertReadmeLinks(readme);
});

function assertReadmeUrls(readme) {
  const allowedHosts = new Set([
    'beatapi.io',
  'www.youtube.com',
    'docs.beatapi.io',
    'cdn.beatapi.io',
    'api.beatapi.io',
    'github.com',
    'www.npmjs.com',
    'registry.npmjs.org',
    'nodejs.org',
  ]);
  const urls = readme.match(/https:\/\/[^\s)"'<>`]+/g) || [];
  assert.ok(urls.length > 0);
  for (const raw of urls) {
    const cleaned = raw.replace(/[.,;:]+$/, '');
    const parsed = new URL(cleaned);
    assert.ok(allowedHosts.has(parsed.hostname), `Non-allowlisted host "${parsed.hostname}" in ${cleaned}`);
    if (parsed.hostname === 'github.com') {
      assert.ok(parsed.pathname.startsWith('/BeatAPI/'), `github.com URL must be under /BeatAPI/: ${cleaned}`);
    }
  }
}

function assertReadmeLinks(readme) {
  // Check the source before URL extraction can truncate a quoted suffix.
  const link = '[Spotify · EP09](https://open.spotify.com/episode/0BfkxP916YtdZ44YA953vz)';
  const parts = readme.split(link);
  assert.equal(parts.length, 2, 'Expected exactly one EP09 link in README.md (Spotify is otherwise a non-allowlisted host)');
  assert.ok(/\\\r?\n$/.test(parts[0]) && !/^# /m.test(parts[0]), 'EP09 must follow a media row line break before the title');
  const remaining = parts.join(' ');
  assert.doesNotMatch(remaining, /\/\/(?:[\w-]+\.)*spotify\.com\b/i, 'Additional Spotify link: non-allowlisted host');
  assertReadmeUrls(remaining);
}

test('only the exact Spotify EP09 Markdown link is allowed once in the README', () => {
  const episode = 'https://open.spotify.com/episode/0BfkxP916YtdZ44YA953vz';
  const link = '[Spotify · EP09](' + episode + ')';
  const check = (line) => assertReadmeLinks('[Video](https://www.youtube.com)\\\n' + line);
  assert.doesNotThrow(() => check(link));
  for (const suffix of ["'", "'x", '"x', '`x', '?source=test', '/extra', '#t']) {
    assert.throws(() => check(link.replace(')', suffix + ')')), /exactly one/);
  }
  for (const mark of ['.', ':', ',', ';', '.:,;', ';,.:']) {
    assert.doesNotThrow(() => check(link + mark));
    assert.throws(() => check(link.replace(')', mark + ')')), /exactly one/);
  }
  for (const invalid of [
    '', episode, link.replace('EP09', 'EP11'), link + '\n' + link,
    link.replace('spotify.com', 'spotify.com.example.org'),
    link.replace('0BfkxP916YtdZ44YA953vz', '2V1xLy5Jz8kV6KP7djeA9J'),
  ]) {
    assert.throws(() => check(invalid), /exactly one/);
  }
  for (const prefix of ['!', '# Title\n', '~~~\n', '<!--\n']) {
    assert.throws(() => check(prefix + link), /media row/);
  }
  assert.throws(() => check(link + '\n[extra](' + episode + '?t=1)'), /non-allowlisted host/i);
  assert.throws(() => check(link + '\nhttps://youtu.be/hC2K2Mi1SKA'), /non-allowlisted host/i);
  assert.throws(() => check(link + '\nhttps://github.com/not-owner/a'), /BeatAPI/);
});
