# Susie

> A multi-model AI coding assistant for VS Code, backed by a secure Fastify API.

![VS Code](https://img.shields.io/badge/VS%20Code-Extension-007ACC?logo=visualstudiocode&logoColor=white)
![Fastify](https://img.shields.io/badge/Server-Fastify-000000?logo=fastify&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-18%2B-339933?logo=nodedotjs&logoColor=white)
![Valkey](https://img.shields.io/badge/Cache%20%26%20PubSub-Valkey%2FRedis-DC382D?logo=redis&logoColor=white)

Susie provides code analysis, correction, autocomplete, and chat through a VS Code extension. A server-side model registry routes requests through Hugging Face Inference Providers. One fine-grained Hugging Face token authenticates every supported model; the credential remains on the server. Each extension installation authenticates with a unique Bearer token stored in VS Code SecretStorage.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Developer machine"]
    EXT["VS Code extension"]
    SS[("SecretStorage")]
    EXT --- SS
  end
  subgraph API["Fastify API"]
    AUTH["SHA-256 install-token verification"]
    ROUTER["Model registry and router"]
    WS["Authenticated WebSocket gateway"]
    EXT -->|"HTTPS + Bearer"| AUTH
    AUTH --> ROUTER
    EXT <-->|"WSS + Bearer"| WS
  end
  subgraph Providers["Model providers"]
    K["Moonshot · Kimi"]
    Z["Z.ai · GLM"]
    D["DeepSeek"]
    Q["Qwen / local endpoint"]
    GW["Optional OpenAI-compatible gateway"]
  end
  VK[("Valkey / Redis<br/>model-aware cache + install pub/sub")]
  ROUTER --> K
  ROUTER --> Z
  ROUTER --> D
  ROUTER --> Q
  ROUTER -. optional routing .-> GW
  ROUTER <--> VK
  WS <--> VK
```

### Components

| Component | Responsibility |
|---|---|
| VS Code extension | Model selection, status bar, commands, code actions, chat, token lifecycle |
| Fastify API | REST endpoints, install authentication, request validation, provider routing |
| Model registry | Canonical model IDs, aliases, provider configuration and capability discovery |
| OpenAI-compatible adapter | Chat completions, timeouts, JSON parsing, optional SSE streaming |
| Valkey / Redis | Cache keyed by feature, provider, canonical model and SHA-256 prompt hash; per-install pub/sub |
| Install registry | SHA-256 token-hash allowlist today; database-backed lookup can replace it later |

## Supported models

| Canonical ID | Provider | Default routing |
|---|---|---|
| `kimi-k2.6` | Moonshot AI | `https://api.moonshot.ai/v1` |
| `glm-5.1` | Zhipu / Z.ai | `https://api.z.ai/api/paas/v4` |
| `glm-5.3` | Zhipu / Z.ai | `https://api.z.ai/api/paas/v4` |
| `deepseek-v4.1-flash` | DeepSeek | `https://api.deepseek.com/v1` |
| `qwen3.8-27b` | Qwen / self-hosted | Set `QWEN_BASE_URL` |

The canonical IDs are stable application identifiers. Provider-side model IDs can be overridden with the corresponding `*_MODEL_ID` variables. An optional `OPENAI_COMPAT_BASE_URL` and `OPENAI_COMPAT_API_KEY` route the catalog through a compatible gateway.

The API exposes authenticated GET /v1/models (and GET /models) with each model's enabled state, availability status, provider, tier and capabilities, based on Hugging Face's live model catalog. Requests may include an optional canonical `model`; omitted values use `DEFAULT_MODEL`. The server returns the resolved `model` and `provider` in every AI response.

## Quick start

Requirements: Node.js 18+, npm, and an optional Valkey/Redis instance.

```bash
docker run -d --name valkey -p 6379:6379 valkey/valkey
cd server
npm install
cp .env.example .env
# Set at least one provider key, DEFAULT_MODEL and KNOWN_INSTALL_TOKEN_HASHES.
npm run dev
```

In another terminal:

```bash
cd extension
npm install
npm run build
npm test
```

Open the repository in VS Code and press F5 to launch the Extension Development Host.

## Server configuration

Copy `server/.env.example` to `.env`. Set HF_TOKEN to a fine-grained Hugging Face token with Make calls to Inference Providers permission. Do not commit .env or place HF_TOKEN in extension settings.

### Environment variables

| Variable | Purpose |
|---|---|
| `DEFAULT_MODEL` | Server fallback model; defaults to `deepseek-v4.1-flash` |
| `MOONSHOT_API_KEY` / `MOONSHOT_BASE_URL` | Enables Kimi and optionally overrides its API base URL |
| `ZHIPU_API_KEY` / `ZHIPU_BASE_URL` | Enables GLM models and optionally overrides the API base URL (including Coding Plan endpoints) |
| `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` | Enables DeepSeek; key remains supported during migration and base URL is overridable |
| `QWEN_BASE_URL` / `QWEN_API_KEY` | Qwen local or hosted OpenAI-compatible endpoint |
| `OPENAI_COMPAT_BASE_URL` / `OPENAI_COMPAT_API_KEY` | Optional gateway override for all catalog models |
| `*_MODEL_ID` | Optional upstream model identifier overrides |
| `LLM_TIMEOUT_MS` | Upstream request timeout |
| `LLM_MAX_PER_SECOND` | Shared request pacing per provider |
| `KNOWN_INSTALL_TOKEN_HASHES` | Comma-separated SHA-256 hashes of authorized install tokens |
| `VALKEY_URL` | Redis-compatible cache and pub/sub connection |
| `RATE_LIMIT_*_PER_MINUTE` | Per-install request budgets enforced by model tier through Valkey (or process-local fallback) |

The exact environment template is:

```env
PORT=3000
HOST=0.0.0.0
LOG_LEVEL=info
DEFAULT_MODEL=deepseek-v4.1-flash
LLM_TIMEOUT_MS=45000
LLM_MAX_PER_SECOND=5
KNOWN_INSTALL_TOKEN_HASHES=
VALKEY_URL=redis://localhost:6379

MOONSHOT_API_KEY=
MOONSHOT_BASE_URL=https://api.moonshot.ai/v1
ZHIPU_API_KEY=
ZHIPU_BASE_URL=https://api.z.ai/api/paas/v4
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
QWEN_BASE_URL=
QWEN_API_KEY=
QWEN_ALLOW_ANONYMOUS=false

OPENAI_COMPAT_BASE_URL=
OPENAI_COMPAT_API_KEY=

KIMI_MODEL_ID=kimi-k2.6
GLM_51_MODEL_ID=glm-5.1
GLM_53_MODEL_ID=glm-5.3
DEEPSEEK_MODEL_ID=deepseek-flash
QWEN_MODEL_ID=Qwen/Qwen3.8-27B

RATE_LIMIT_FAST_PER_MINUTE=120
RATE_LIMIT_STANDARD_PER_MINUTE=60
RATE_LIMIT_REASONING_PER_MINUTE=30
RATE_LIMIT_PREMIUM_PER_MINUTE=20
```

## VS Code configuration

Example user or workspace `settings.json`:

```json
{
  "susie.serverUrl": "https://susie-w9xo.onrender.com",
  "susie.defaultModel": "kimi-k2.6",
  "susie.taskModels": {
    "autocomplete": "deepseek-v4.1-flash",
    "codeBreakdown": "glm-5.1",
    "codeCorrection": "glm-5.3",
    "chat": "kimi-k2.6"
  }
}
```

Use **Susie: Select AI Model** or click the Susie model in the status bar to select a model for the current workspace. The extension checks `/v1/models` and only offers models enabled by the server. `susie.taskModels` optionally overrides the default for autocomplete, breakdown, correction and chat.

### One-time settings migration

Existing installations should move their previous backend URL value to `susie.serverUrl`. The per-install token remains in VS Code SecretStorage; it does not need to be regenerated solely because the setting namespace changed.

## Authentication and token rotation

The extension generates a cryptographically random per-install token and stores it in VS Code `SecretStorage`. Every REST request and WebSocket connection sends `Authorization: Bearer <install-token>`.

The server hashes the token with SHA-256 and compares the hash against `KNOWN_INSTALL_TOKEN_HASHES`. Raw tokens are never stored or logged. To register an installation, run **Susie: Copy Install Token Hash** from the Command Palette. The SHA-256 hash is copied to the clipboard; add that hash to the server environment. The raw token remains in SecretStorage.

```bash
printf %s "YOUR_INSTALL_TOKEN" | sha256sum
```

Add the resulting hash (not the raw token) to `KNOWN_INSTALL_TOKEN_HASHES` in the server environment and restart/redeploy the service.

Use **Command Palette → Susie: Rotate Install Token** to generate a new token. The new hash is copied to the clipboard. Register it on the server before removing the old hash. Rotation invalidates the previous token once its hash is removed.

## Cache and real-time notifications

Valkey cache keys include the feature namespace, resolved provider, canonical model ID and SHA-256 hash of the prompt/message content. Identical prompts sent to different models or providers cannot collide.

Long-running task notifications use a Valkey pub/sub channel scoped to the SHA-256 install-token hash. A WebSocket connection is authenticated independently and subscribes only to its own install channel. The server accepts reconnects using the same SecretStorage-backed Bearer token. The current extension source does not yet instantiate a WebSocket client; the authenticated gateway/pub-sub contract is ready for that client integration.

## Hugging Face routing and availability

Susie uses https://router.huggingface.co/v1/chat/completions with the OpenAI-compatible request format. Hugging Face handles provider routing and billing. Optional HF_ROUTING_POLICY values fastest or cheapest select a routing policy; HF_*_PROVIDER variables can pin individual models to a provider.

Model discovery checks the router's authenticated GET /v1/models endpoint. A Hub repository is not assumed to be inference-enabled: Susie only enables exact repository IDs returned by the router and fails closed when discovery is unavailable. Availability is cached for five minutes by default.

Inference Providers are usage-based. A single token consolidates authentication, but it does not make inference free. Confirm current provider availability and pricing before production use.

## Provider compatibility notes

- **Kimi K2.6:** the adapter accepts OpenAI-compatible multimodal content-part arrays, including `image_url`; official Kimi API supports image and video content. Third-party vLLM/SGLang deployments may support a narrower subset, so verify image/video payload types against the chosen endpoint. Thinking mode is enabled by default by the official API.
- **GLM-5.1:** the current Z.ai API guide uses `thinking: {"type":"enabled"}` and supports streaming and structured JSON output. The registry enables thinking but leaves any reasoning-effort override unset. **GLM-5.3:** the published API guidance specifies `thinking: {"type":"enabled"}` and `reasoning_effort` values `low`, `high`, or `max` (default `max`); the registry currently applies `max`.
- **DeepSeek V4.1 Flash:** the legacy `DEEPSEEK_API_KEY` remains the credential fallback. The current API model ID is `deepseek-flash` (served by V4.1 Flash); the canonical Susie ID remains `deepseek-v4.1-flash`. The adapter uses the documented base URL `https://api.deepseek.com` and enables thinking with `reasoning_effort: high`.
- **Qwen3.8-27B:** set `QWEN_BASE_URL` to the OpenAI-compatible server's base URL (normally including `/v1`). The upstream Hugging Face/vLLM model ID is `Qwen/Qwen3.8-27B`; the adapter sends Qwen's `chat_template_kwargs` and `reasoning_effort: xhigh` defaults. Ollama-compatible servers may require a different model tag and may ignore Qwen-specific template fields. Anonymous local endpoints require explicit `QWEN_ALLOW_ANONYMOUS=true`.
- **Gateway routing:** setting `OPENAI_COMPAT_BASE_URL` takes precedence over direct provider endpoints and uses `OPENAI_COMPAT_API_KEY`; the gateway must recognize each configured upstream model ID.

Provider model IDs and special payload parameters are intentionally configurable rather than guessed. Validate them with real provider credentials before production rollout.

## Deployment (Render)

The existing Render web service uses repository root directory `server`, build command `npm install`, and start command `npm start`. Configure HF_TOKEN, DEFAULT_MODEL, KNOWN_INSTALL_TOKEN_HASHES and VALKEY_URL in the Render Environment tab. Do not copy secrets into source control.

The service currently tracks main; this refactor is prepared on a feature branch and should be reviewed and merged before production deployment. After merge, verify /health, authenticated /v1/models, an AI request, and WebSocket upgrade/reconnect behavior.

## Tests

```bash
cd server
npm test
cd ../extension
npm test
npm run build
```

Tests cover Hugging Face repository mapping, provider routing options, live model discovery, fail-closed availability, missing-token handling, model-specific cache keys and feature service behavior.

## Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| `401 Unauthorized` | Install-token hash is not registered | Hash the token from SecretStorage and add the hash to `KNOWN_INSTALL_TOKEN_HASHES` |
| `400 MODEL_NOT_ALLOWED` | Request uses an unsupported model ID | Use one of the five canonical IDs |
| `503 PROVIDER_NOT_CONFIGURED` | Provider key or endpoint is missing | Configure the selected provider's server-side variables |
| `502 AI_PROVIDER_ERROR` | Provider returned an upstream error or invalid JSON | Check provider availability and the configured upstream model ID; never log credentials |
| Model appears disabled | Required key or base URL is missing | Check the Render environment variable names and redeploy |
| No real-time notifications | WebSocket upgrade blocked or token invalid | Confirm WSS proxy support and Bearer authentication |
| Cache seems stale | Provider/model/prompt combination matches an earlier response | Check model ID and prompt; cache keys are model-specific |
| Extension cannot reach API | Incorrect `susie.serverUrl` or server unavailable | Check the setting and `/health` |

