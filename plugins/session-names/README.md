# Session names

A plugin for Pi Roam that names each session by what it is about. Pi Roam itself names a session with the first 100 characters of its first message; this plugin has the session's own model turn that into a short title.

## What it does

- **As the first message goes out**, the model is asked for a title of 3 to 7 words in the language you write in, so a long run has its name from the start. The agent is never held up: the request runs beside the conversation.
- **When the first message doesn't say what it is about** (a greeting, "continue", a bare link), it asks once more after the agent answered, and then reads the answer too.
- **A name someone chose is never replaced**: it renames a session only while its name is exactly the one Pi Roam made from the first message. A name you typed, one an agent or an automation gave, and a rename that lands while the model thinks all stay.
- **Older sessions** still carrying their first message as their name get a title at their next message.
- **Once per session**: a named session is left alone, also when its subject changes. Rename it by hand as before.

Subagents' conversations are not named. A session started with an image and no words keeps Pi Roam's name.

## What it costs

One small request per session (two when the first message was vague) to the session's own model, with at most 1,500 characters each of the first message, the two newest ones and the newest answer. It counts in the session's usage. A failed request leaves the name as it was and is tried again at the next message, at most four requests while the session's worker lives.

There is nothing to set: switch the plugin off in Settings → Plugins to go back to Pi Roam's names.

## Files

- `worker.ts`: when to ask, what the model reads, and the request (`GenerationTask`'s `beforeRequest` and `onRunEnd`).
- `title.ts`: the instructions, the excerpt, and the title cleaned from the model's answer.
- `server.ts`, `own.ts`: `SessionNaming`, for the session's own worker only, which renames the session while its name is still the expected one.
- `test/`: `title.test.ts`, `worker.test.ts`.
