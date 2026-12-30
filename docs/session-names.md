# Session names

Names each session by what it is about, in place of its first message. The model the session already uses writes the title; nothing has to be set up.

| Before | After |
| --- | --- |
| `tolong dong cek kenapa tombol bayar di halaman checkout suka ga jalan kalau dibuka dari hp, terus…` | `Tombol bayar checkout macet` |

- A new session gets its title while the agent is still working on the first message.
- If the first message is vague ("continue"), the title comes after the agent's first answer.
- A name you, an agent or an automation chose is never replaced.
- Older sessions named by their first message get a title at their next message.
- A session is named once. To change the name later, use **Rename** as before.

It costs one small request per session, two when the first message was vague, counted in the session's usage. Switch the plugin off in **Settings → Plugins** to go back to Pi Roam's own names.

How it works and its files: [`plugins/session-names/README.md`](../plugins/session-names/README.md).
