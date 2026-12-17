import { randomUUID } from 'node:crypto';
import { NodeOperationError } from 'n8n-workflow';
import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';

const BASE_URL = 'https://api.beatapi.io';

const VIDEO_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
const IMAGE_ASPECT_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4'] as const;

function parseUrlList(raw: string, fieldName: 'reference_images' | 'images'): string[] {
  const urls = raw
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (urls.length > 10) {
    throw new Error(`"${fieldName}" accepts at most 10 public HTTPS URLs (<= 40 MB each).`);
  }
  for (let i = 0; i < urls.length; i += 1) {
    let parsed: URL;
    try {
      parsed = new URL(urls[i]);
    } catch {
      throw new Error(`"${fieldName}[${i}]" must be a valid public HTTPS URL.`);
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      throw new Error(`"${fieldName}[${i}]" must be a public HTTPS URL.`);
    }
  }
  return urls;
}

function validateCallbackUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2048) {
    throw new Error('"callback_url" must be at most 2048 characters.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('"callback_url" must be a valid public HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new Error('"callback_url" must be a public HTTPS URL.');
  }
  return trimmed;
}

function validatePrompt(raw: string): string {
  const count = [...raw].length;
  if (count < 1 || count > 5000) {
    throw new Error('"prompt" must be between 1 and 5000 characters.');
  }
  return raw;
}

export class MuseVideo2 implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Muse Video 2 & Image 2 (BeatAPI)',
    name: 'museVideo2',
    group: ['transform'],
    version: 1,
    description:
      'Generate Muse Video 2 clips ($0.01/s, 87.5% off) and Muse Image 2 images ($0.008/img) via BeatAPI async tasks.',
    defaults: { name: 'Muse Video 2 (BeatAPI)' },
    inputs: ['main'],
    outputs: ['main'],
    credentials: [{ name: 'beatApiApi', required: true }],
    properties: [
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        default: 'createVideoTask',
        options: [
          {
            name: 'Create Video Task (muse-video-2)',
            value: 'createVideoTask',
            action: 'Create a Muse Video 2 async task ($0.01/sec)',
          },
          {
            name: 'Create Image Task (muse-image-2)',
            value: 'createImageTask',
            action: 'Create a Muse Image 2 async task ($0.008/img)',
          },
          {
            name: 'Get Task Status',
            value: 'getTask',
            action: 'Poll GET /v1/tasks/{task_id}',
          },
          {
            name: 'Cancel Queued Task',
            value: 'cancelTask',
            action: 'Cancel a queued task via POST /v1/tasks/{task_id}/cancel',
          },
        ],
      },
      {
        displayName: 'Prompt',
        name: 'prompt',
        type: 'string',
        typeOptions: { rows: 4 },
        default: '',
        required: true,
        description: '1–5000 characters describing subject, action, camera, style, and sound.',
        displayOptions: { show: { operation: ['createVideoTask', 'createImageTask'] } },
      },
      {
        displayName: 'Reference Image URLs (reference_images)',
        name: 'referenceImages',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description:
          'Optional 1–10 public HTTPS URLs (comma or newline separated, <=40 MB each). Sent as reference_images for muse-video-2.',
        displayOptions: { show: { operation: ['createVideoTask'] } },
      },
      {
        displayName: 'Duration (Seconds)',
        name: 'duration',
        type: 'number',
        typeOptions: { minValue: 4, maxValue: 30, numberPrecision: 0 },
        default: 10,
        description: 'Whole seconds from 4 to 30 (default 10). Billed at $0.01/sec; 720p with native synchronized audio.',
        displayOptions: { show: { operation: ['createVideoTask'] } },
      },
      {
        displayName: 'Video Aspect Ratio',
        name: 'videoAspectRatio',
        type: 'options',
        default: '16:9',
        options: VIDEO_ASPECT_RATIOS.map((r) => ({ name: r, value: r })),
        displayOptions: { show: { operation: ['createVideoTask'] } },
      },
      {
        displayName: 'Input Image URLs (images)',
        name: 'images',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description:
          'Optional 1–10 public HTTPS URLs (comma or newline separated, <=40 MB each). Sent as images for muse-image-2.',
        displayOptions: { show: { operation: ['createImageTask'] } },
      },
      {
        displayName: 'Image Aspect Ratio',
        name: 'imageAspectRatio',
        type: 'options',
        default: 'auto',
        options: IMAGE_ASPECT_RATIOS.map((r) => ({ name: r, value: r })),
        displayOptions: { show: { operation: ['createImageTask'] } },
      },
      {
        displayName: 'Callback URL (Optional)',
        name: 'callbackUrl',
        type: 'string',
        default: '',
        description: 'Optional public HTTPS webhook URL (<=2048 chars) notified on task.succeeded or task.failed.',
        displayOptions: { show: { operation: ['createVideoTask', 'createImageTask'] } },
      },
      {
        displayName: 'Idempotency-Key (Optional)',
        name: 'idempotencyKey',
        type: 'string',
        default: '',
        description: 'Optional unique key (<=255 chars). Auto-generated UUID when left blank to prevent duplicate charges.',
        displayOptions: { show: { operation: ['createVideoTask', 'createImageTask'] } },
      },
      {
        displayName: 'Task ID',
        name: 'taskId',
        type: 'string',
        default: '',
        required: true,
        description: 'BeatAPI task ID returned by task creation (e.g. task_7Qm2Xc9LpR4vT8sKa1Nf6YbH3eWdJ0uZ).',
        displayOptions: { show: { operation: ['getTask', 'cancelTask'] } },
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const output: INodeExecutionData[] = [];
    for (const [index] of this.getInputData().entries()) {
      try {
        const op = String(this.getNodeParameter('operation', index));

        if (op === 'getTask' || op === 'cancelTask') {
          const taskId = String(this.getNodeParameter('taskId', index) || '').trim();
          if (!taskId) {
            throw new Error('"taskId" is required.');
          }
          const url =
            op === 'getTask'
              ? `${BASE_URL}/v1/tasks/${encodeURIComponent(taskId)}`
              : `${BASE_URL}/v1/tasks/${encodeURIComponent(taskId)}/cancel`;
          const json = await this.helpers.httpRequestWithAuthentication.call(this, 'beatApiApi', {
            method: op === 'getTask' ? 'GET' : 'POST',
            url,
            json: true,
            timeout: 30_000,
          });
          output.push({ json: json as IDataObject, pairedItem: { item: index } });
          continue;
        }

        const prompt = validatePrompt(String(this.getNodeParameter('prompt', index) || ''));
        const callbackUrl = validateCallbackUrl(String(this.getNodeParameter('callbackUrl', index) || ''));
        const rawIdem = String(this.getNodeParameter('idempotencyKey', index) || '').trim();
        const idempotencyKey = rawIdem || randomUUID();
        if (idempotencyKey.length > 255) {
          throw new Error('"Idempotency-Key" must be at most 255 characters.');
        }

        if (op === 'createVideoTask') {
          const duration = Number(this.getNodeParameter('duration', index, 10));
          if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
            throw new Error('"duration" must be a whole integer between 4 and 30 seconds.');
          }
          const aspectRatio = String(this.getNodeParameter('videoAspectRatio', index, '16:9'));
          if (!(VIDEO_ASPECT_RATIOS as readonly string[]).includes(aspectRatio)) {
            throw new Error(`"aspect_ratio" must be one of: [${VIDEO_ASPECT_RATIOS.join(' ')}].`);
          }
          const refRaw = String(this.getNodeParameter('referenceImages', index) || '');
          const referenceImages = parseUrlList(refRaw, 'reference_images');

          const body: IDataObject = {
            model: 'muse-video-2',
            prompt,
            duration,
            aspect_ratio: aspectRatio,
          };
          if (referenceImages.length > 0) {
            body.reference_images = referenceImages;
          }
          if (callbackUrl) {
            body.callback_url = callbackUrl;
          }

          const json = await this.helpers.httpRequestWithAuthentication.call(this, 'beatApiApi', {
            method: 'POST',
            url: `${BASE_URL}/v1/videos/tasks`,
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': idempotencyKey,
            },
            body,
            json: true,
            timeout: 60_000,
          });
          output.push({
            json: { ...(json as IDataObject), idempotency_key: idempotencyKey },
            pairedItem: { item: index },
          });
          continue;
        }

        if (op === 'createImageTask') {
          const aspectRatio = String(this.getNodeParameter('imageAspectRatio', index, 'auto'));
          if (!(IMAGE_ASPECT_RATIOS as readonly string[]).includes(aspectRatio)) {
            throw new Error(`"aspect_ratio" must be one of: [${IMAGE_ASPECT_RATIOS.join(' ')}].`);
          }
          const imgRaw = String(this.getNodeParameter('images', index) || '');
          const images = parseUrlList(imgRaw, 'images');

          const body: IDataObject = {
            model: 'muse-image-2',
            prompt,
            aspect_ratio: aspectRatio,
          };
          if (images.length > 0) {
            body.images = images;
          }
          if (callbackUrl) {
            body.callback_url = callbackUrl;
          }

          const json = await this.helpers.httpRequestWithAuthentication.call(this, 'beatApiApi', {
            method: 'POST',
            url: `${BASE_URL}/v1/images/tasks`,
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': idempotencyKey,
            },
            body,
            json: true,
            timeout: 60_000,
          });
          output.push({
            json: { ...(json as IDataObject), idempotency_key: idempotencyKey },
            pairedItem: { item: index },
          });
          continue;
        }

        throw new Error(`Unsupported operation: ${op}`);
      } catch (cause) {
        if (!this.continueOnFail()) {
          throw new NodeOperationError(this.getNode(), cause as Error, { itemIndex: index });
        }
        output.push({ json: { error: (cause as Error).message }, pairedItem: { item: index } });
      }
    }
    return [output];
  }
}
