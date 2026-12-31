# LiteLLM

LiteLLM gateways as model providers in Pi: each named gateway (prd, stg, ...) is a model provider of its own — its
address and keys kept on the server (keys encrypted in Pi's vault), its models listed from the gateway, per-model API and
cost overrides, and the key's spend read from the gateway's ledger when an admin key is given.

## What it adds

- **A gateway** (`litellm.models`, implementing `pi.providers.model-provider`, named "LiteLLM"): made by the plugin at
  Settings → This Pi → LiteLLM gateways, one per gateway, named as the person named it. Its models are the gateway's
  `GET /v1/models` list (chat models only), resolved at refresh time: facts from `/model/info` (read with the
  admin key, or else the API key), then pi-ai's shipped catalog for a model of the same name, then the defaults (128k context, 8k output, no
  price). `Refresh models` refetches (on a gateway's Settings, or the model provider's own Refresh).
- **Which API a model speaks**, from its name: `anthropic/...` or a `claude...` model speaks `anthropic-messages`
  (LiteLLM's `/v1/messages`), everything else `openai-completions` (`/v1/chat/completions`); `openai-responses` may be
  chosen per model. Overrides in Settings.
- **Thinking levels**: the ones the gateway tells of, then the ones in Pi's catalog, sent in the form each API and model
  takes (`reasoning_effort`, `reasoning.effort`, or a Claude's effort or token budget). Settings turns a model's thinking
  on or off. See [docs/litellm.md](../../docs/litellm.md#thinking).
- **Everything else LiteLLM knows** about a model reaches Pi too: images, prices for long requests, prompt caching,
  adaptive thinking, whether it takes a temperature, and which models only speak the Responses API. See
  [docs/litellm.md](../../docs/litellm.md#what-litellm-knows-and-what-pi-does-with-it).
- **Per-model overrides**: the API, images, the thinking levels offered, extra request fields and headers, Pi's `compat`
  options, the name, reasoning, context window, output tokens, and the price per million tokens
  (input, output, cache read, cache write), or Hide. An override survives refreshes; Reset returns to the catalog's. In Settings, search for a model or narrow the list (thinking, customized, hidden), then open it: its API, images, thinking and Hide apply at once, what is typed with Save.
- **Keys in Pi's vault**: the API key (requests) and an optional admin key (only for `/model/info` and `/key/info`), saved
  through the server's own settings object; a key is never sent to a page or a worker, logged, or answered back.
- **Usage and cost**: pi-ai's usage flows into Pi's own session spend with the model's prices (the catalog's or an
  override's). The plugin's worker adapter also watches each call: LiteLLM's `x-litellm-response-cost` header (trusted
  only above 0: on a stream it is 0, written before the stream is consumed) and an in-stream cost
  (`usage.response_cost`, when the gateway sets `litellm.include_cost_in_streaming_usage`) replace the catalog estimate
  on the final message's `usage.cost.total` (`totalFromProvider` true). With an admin key, a gateway's Settings shows
  the key's spend and budget from `/key/info`.

## Settings

This Pi → LiteLLM gateways: add a gateway (name, address, API key, optional admin key); per gateway, change its address
or keys, set its prompt cache, Refresh models, see the key's usage, and per model change its API, turn images or thinking on or
off, pick its thinking levels, Hide/Show it, set its cost and limits, or open Advanced.
