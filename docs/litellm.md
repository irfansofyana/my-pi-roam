# LiteLLM

One plugin, one model provider kind: a named LiteLLM gateway. See [plugins/litellm/README.md](../plugins/litellm/README.md)
for behaviour; this page is the tour.

## Adding a gateway

Settings → This Pi → LiteLLM gateways → **Add gateway**: a name ("LiteLLM prd"), the gateway's address
(`https://litellm.example.com`, with or without `/v1`), the API key requests use, and optionally an admin key (a proxy
admin key) that may read `/model/info` and `/key/info`. The plugin makes a thing of kind `litellm.models` at Global,
named as you named it, saves the keys in Pi's vault, and refreshes its models. The gateway then shows in the model
picker as its own provider.

## Models

The gateway's `GET /v1/models` list (chat models: embeddings, speech, images and the like are left out), each model
resolved to a pi-ai definition:

1. facts from `/model/info` (read with the admin key, or else the API key): the upstream model
   (`litellm_params.model`), the prices per token, `max_input_tokens`, `max_tokens`, vision, reasoning and its levels;
2. pi-ai's shipped catalog for a model of the same name (so `claude-sonnet-4-5` gets Claude's limits and thinking);
3. the defaults: 128k context, 8k output, no price, text only, no reasoning.

**API by name:** `anthropic/...` or a `claude...` name speaks `anthropic-messages` (LiteLLM serves that format at
`/v1/messages`, native for Claude); everything else `openai-completions`. A model's Settings can set
`openai-responses` or another API instead.

**Overrides:** each model may be given an API, name, reasoning, context window, output tokens, a price per million
tokens (input, output, cache read, cache write) or Hide. Settings edits the context window, output tokens and name under a
model's **Limits**, the price under **Cost**. Overrides stay across refreshes; Reset clears them.

## Thinking

The thinking level sits after the model's name, below the message box, for a model that can think. A model can when
`/model/info` says `supports_reasoning`, or, when it says nothing, when Pi's catalog knows the model. The model behind
the gateway's name counts first, so a name of your own (`team-smart`) works when `/model/info` tells its upstream.

For any other model press **Turn thinking on** in its row. That offers Off, Minimal, Low, Medium and High.

The levels offered are the ones in the gateway's `reasoning_effort_levels` or `supports_<level>_reasoning_effort`, then
the ones in Pi's catalog. The chosen one goes to LiteLLM as:

| API | Sent |
| --- | --- |
| `openai-completions` | `reasoning_effort` |
| `openai-responses` | `reasoning.effort` |
| `anthropic-messages`, newer Claudes (4.6 and later) | `thinking: adaptive` and `output_config.effort` |
| `anthropic-messages`, older Claudes | `thinking: enabled` and `budget_tokens` |

- A gateway saved before this was added needs **Refresh models** once.
- LiteLLM passes `thinking` on as it comes. A Claude that neither `/model/info` nor its name tells the version of gets
  a token budget, which newer ones refuse: set such a model to `openai-completions`, where LiteLLM picks the form.
- Off sends `reasoning_effort: "none"` only to models known to take it, and nothing to the others, which then do as
  they do by default.

## Keys and usage

- The API key is read on the server for `authorize` (with a per-model address: `<gateway>` for `anthropic-messages`,
  `<gateway>/v1` for the OpenAI-shaped APIs).
- Token usage is pi-ai's, so Pi's own session spend shows a cost from the model's prices (catalog or override).
- The worker adapter also captures LiteLLM's headers and streamed events: a provider-reported cost
  (`x-litellm-response-cost` above 0, or an in-stream `usage.response_cost` when the gateway enables
  `litellm.include_cost_in_streaming_usage`) replaces the catalog estimate on the final message's usage.
- With an admin key, **Check usage** (loaded with the gateway's page) reads `GET /key/info?key=<api key>` and shows the
  key's spend, budget and reset time; without an admin key it says so.
