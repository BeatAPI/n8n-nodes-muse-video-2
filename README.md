<a href="https://beatapi.io/muse-video-2-api"><img src="./assets/readme-hero.webp" width="100%" alt="Muse Video 2 & Muse Image 2 n8n Community Node"></a>

[YouTube · REST](https://www.youtube.com/watch?v=hC2K2Mi1SKA) · [日本語](https://www.youtube.com/watch?v=NMXSH49ry20) · [한국어](https://www.youtube.com/watch?v=XeqUflSUJVY) · [Русский](https://www.youtube.com/watch?v=ZuYoNF8W6_s)\
[vs Seedance 2.6](https://www.youtube.com/watch?v=3VsSGC-UBGY) · [日本語](https://www.youtube.com/watch?v=j4DKXfq4Mqg) · [한국어](https://www.youtube.com/watch?v=I5EDhvlm8tw) · [Русский](https://www.youtube.com/watch?v=hZEbmk3MnJY)\
[Spotify · EP09](https://open.spotify.com/episode/0BfkxP916YtdZ44YA953vz)

# Muse Video 2 and Muse Image 2 for n8n

Muse Video 2 is Meta's video generation model for 4–30 second 720p clips with synchronized audio and up to 10 reference images.

The n8n community node and three native HTTP workflows cover video generation, Muse Image 2 keyframes and callbacks.

[Muse Video 2 API](https://beatapi.io/muse-video-2-api) · [Muse Video 2 video examples and prompts](https://beatapi.io/muse-video-2-prompts) · [API pricing](https://beatapi.io/pricing)

[Muse Image 2 API](https://beatapi.io/muse-image-2-api) · [Video API reference](https://beatapi.io/docs/api-reference/video-api/muse-video-2) · [Image API reference](https://beatapi.io/docs/api-reference/image-api/muse-image-2) · [Create API key](https://beatapi.io/dashboard)

**Watch Walkthrough (YouTube):** [Muse Video 2 API + Muse Image 2 API: Pricing & Live Test](https://www.youtube.com/watch?v=2aDvG3wCizQ) · [Muse Image 2 API: $0.008 Pricing, Text & 10-Image Edit Live Test](https://www.youtube.com/watch?v=APan4yUcGqQ) (`00:00` Live Test · `00:35` Image 2 Prompts · `01:12` `reference_images` JSON · `03:00` Pricing & Retries)

**Watch Budget & Pricing Test (YouTube):** [Muse Video 2 API Pricing: 125 Clips for $10? Real Costs at $0.01/s](https://www.youtube.com/watch?v=l9SFnLskI_A) · [Muse Video 2 API · 125 роликов за 833,20 ₽? (RU)](https://www.youtube.com/watch?v=Ugxzk2jEmuI)

## Pricing & Reliability Highlights

| Model | Endpoint | BeatAPI Price | Meta Official Rate | Key Guarantees |
| --- | --- | --- | --- | --- |
| `muse-video-2` | `POST /v1/videos/tasks` | **`$0.01 / sec`** | `$0.08 / sec` (**87.5% off**) | 4–30s, 720p, native synchronized audio, 1–10 `reference_images` at `$0` extra; failed tasks normally refund reserved credits (subject to documented moderation-fee exceptions; reconcile via `data.usage.credits_charged` / `credits_settled`) |
| `muse-image-2` | `POST /v1/images/tasks` | **`$0.008 / img`** | `~$0.01 / img` (**20% off**) | 1 image per task, flat rate across all aspect ratios, 1–10 `images` at `$0` extra; failed tasks normally refund reserved credits (subject to documented moderation-fee exceptions; reconcile via `data.usage.credits_charged` / `credits_settled`) |

## Community Node Operations

Install `@beatapi/n8n-nodes-muse-video-2` in n8n (**Settings → Community Nodes**), add a **BeatAPI API** credential, and use any of the 4 operations:

1. **Create Video Task (`createVideoTask`)** · Calls `POST https://api.beatapi.io/v1/videos/tasks` with `model: "muse-video-2"`, auto-injected `Idempotency-Key`, optional `reference_images` (1–10 public HTTPS URLs), `duration` (4–30s), `aspect_ratio` (`21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16`), and optional `callback_url`.
2. **Create Image Task (`createImageTask`)** · Calls `POST https://api.beatapi.io/v1/images/tasks` with `model: "muse-image-2"`, auto-injected `Idempotency-Key`, optional `images` (1–10 public HTTPS URLs), `aspect_ratio` (`auto`, `1:1`, `16:9`, `9:16`, `4:3`, `3:4`), and optional `callback_url`.
3. **Get Task Status (`getTask`)** · Calls `GET https://api.beatapi.io/v1/tasks/{task_id}` (recommended interval: 8s for video, 5s for image).
4. **Cancel Queued Task (`cancelTask`)** · Calls `POST https://api.beatapi.io/v1/tasks/{task_id}/cancel` to cancel queued tasks and refund reserved credits.

### Built-In Request Guardrails

- Strictly maps `reference_images` to `muse-video-2` and `images` to `muse-image-2` · never cross-wired.
- Never sends unsupported fields that trigger `400 bad_request` (`images`/`reference_videos`/`reference_audios`/`generate_audio`/`seed`/`task_type` on video; `resolution`/`size`/`output_format`/`quality`/`seed`/`background`/`enhance_prompt`/`n`/`reference_images` on image).
- Automatically attaches a unique `Idempotency-Key` header on every create call to prevent double billing during n8n retries.

## 3 Zero-Install Native HTTP Workflows

Import directly in n8n (**Workflows → Import from File**) without installing any community package:

1. [`workflows/muse-video-2-text-to-video-poll.json`](./workflows/muse-video-2-text-to-video-poll.json) · Text-to-Video creation + 8-second poll loop until `succeeded` or `failed`.
2. [`workflows/muse-image-2-to-video-2-chain.json`](./workflows/muse-image-2-to-video-2-chain.json) · Two-stage chain: `muse-image-2` (`$0.008`) edits a product shot, then passes `output.url` into `muse-video-2` `reference_images` (`$0.10` for 10s).
3. [`workflows/muse-video-2-webhook-callback.json`](./workflows/muse-video-2-webhook-callback.json) · Submits a multi-reference 15s clip with `callback_url` and receives `task.succeeded` / `task.failed` on an n8n Webhook node.

## Local Build & Test

```bash
npm install
npm run build
npm test
```

## License

MIT · see [LICENSE](./LICENSE).

## Companion repositories

| Repository | Use |
|---|---|
| [muse-video-2-api](https://github.com/BeatAPI/muse-video-2-api) | Python SDK and API examples |
| [muse-video-2-mcp](https://github.com/BeatAPI/muse-video-2-mcp) | MCP server |
| [n8n-nodes-muse-video-2](https://github.com/BeatAPI/n8n-nodes-muse-video-2) | n8n workflows |
| [comfyui-muse-video-2](https://github.com/BeatAPI/comfyui-muse-video-2) | ComfyUI nodes |
| [awesome-muse-video-2-prompts](https://github.com/BeatAPI/awesome-muse-video-2-prompts) | Prompt gallery |
