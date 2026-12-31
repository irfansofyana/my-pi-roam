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

The gateway's `GET /v1/models` list (the ones LiteLLM's `mode` calls `chat` or `responses`; without a
`mode`, those whose name isn't one of embeddings, speech, images and the like), each model
resolved to a pi-ai definition:

1. facts from `/model/info` (read with the admin key, or else the API key): the upstream model
   (`litellm_params.model`), the prices per token, `max_input_tokens`, `max_output_tokens` (or the older `max_tokens`), and the
   rest of the table below;
2. pi-ai's shipped catalog for a model of the same name (so `claude-opus-4-5` gets Claude's limits and thinking);
3. the defaults: 128k context, 8k output, no price, text only, no reasoning.

**API by name:** `anthropic/...` or a `claude...` name speaks `anthropic-messages` (LiteLLM serves that format at
`/v1/messages`, native for Claude); a model LiteLLM serves only at `/v1/responses` speaks
`openai-responses`; everything else `openai-completions`. A model's Settings can set another API instead, and say when
the gateway also serves the model on `openai-responses`.

### What LiteLLM knows, and what Pi does with it

A refresh reads these from `/model/info`; nothing needs setting by hand. Where the gateway says nothing, Pi's catalog
answers for a model it knows.

| `/model/info` | In Pi |
| --- | --- |
| `supports_vision`, `supports_image_input`, `supported_modalities` | pictures in the conversation are sent |
| `…_cost_per_token_above_<N>k_tokens`, `tiered_pricing` | requests above that size are counted at their own price |
| `supports_prompt_caching` (and the catalog's cache times) | **Prompt cache** in the gateway's Settings; a Claude's prompt is marked for caching on `openai-completions` too |
| `supports_adaptive_thinking`, `thinking_always_on` | effort instead of a token budget; no Off |
| `supports_sampling_params: false` | no temperature is sent to that Claude |
| `supports_max_completion_tokens`, `supports_stream_options` | the older `max_tokens`, or no usage asked for in the stream |
| `supports_function_calling: false` | a **No tools** mark: agents need tools |
| `deprecation_date` | a note in the model's settings |

### Settings of a model

**Overrides:** each model may be given an API, images, thinking levels, name, reasoning, context window, output tokens, a price per million
tokens (input, output, cache read, cache write) or Hide. Overrides stay across refreshes; **Reset to the gateway's**
clears a model's.

In Settings, type in **Search models** to find one by any words of its name, id or API ("sonnet 4.5" finds
`claude-sonnet-4-5`), or narrow the list to the models that think, that you customized, or that are hidden. A press
opens a model: its API, **Images**, **Thinking** with its levels, and **Show in the model picker** apply at once; its
name, limits, price and Advanced wait for **Save**, also while you look up another model.

**Advanced** holds what few models need:

- **Adaptive thinking** (on `anthropic-messages`): an effort instead of a token budget.
- **Request fields**: a JSON object put into every request's body, such as `{"temperature": 0.2, "guardrails": ["pii"]}`.
  Only on the OpenAI APIs, and not the fields Pi writes itself (`model`, `messages`, `input`, `instructions`, `tools`,
  `stream`).
- **Request headers**: a JSON object of names and texts, such as `{"x-litellm-tags": "pi"}`. They are kept as plain text,
  not in the vault, so the headers that carry a key are refused.
- **Compatibility**: Pi's `compat` options for the model's API, over the ones found out.

Not covered: making images or speech, other request fields per thinking level, and the prices of LiteLLM's priority, flex
and batch tiers.

## Thinking

The thinking level sits after the model's name, below the message box, for a model that can think. A model can when
`/model/info` says `supports_reasoning`, or, when it says nothing, when Pi's catalog knows the model. The model behind
the gateway's name counts first, so a name of your own (`team-smart`) works when `/model/info` tells its upstream.

For any other model open it in Settings and switch **Thinking** on. That offers Off, Minimal, Low, Medium and High;
**Levels offered** turns each level on or off, for any model.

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
  a token budget, which newer ones refuse: switch on **Adaptive thinking** under Advanced, or set
  such a model to `openai-completions`, where LiteLLM picks the form.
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
