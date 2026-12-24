# Security and privacy

## What VIBEFAX sees and keeps

The plugin runs inside Claude Code. Each session writes a small record to the plugin's private store, a file in your Claude configuration folder:

- the name of the project folder (not its path) and of the worktree
- your last prompt, cut to 160 characters, and Claude's last words, cut to 1200 (they may quote a file or a command)
- what kind of tool runs ("Running a command"), how many calls and prompts today, how full the context is
- your limits, and the last eight answers for one day
- your switches and, if you use them, the TV's address and key and the list of your open pull requests

It does not read your files, and it does not record what the tools are asked to do. The texts of a session are removed when it ends, except those eight answers. What a crashed session leaves is removed when a session starts ten minutes later or more. `/p100 clear` deletes everything and keeps every session from writing until you turn VIBEFAX on again.

## What can leave your computer

By default, nothing. VIBEFAX makes no network calls until you turn one of these on, and the only thing it starts is the sound player of macOS, for the chime:

| Switch | What happens |
|---|---|
| `g` GitHub | Runs `gh api graphql` every 5 minutes with one fixed read-only query for your open pull requests and those waiting for your review. VIBEFAX never sees your token. |
| `m` Model limits | Runs `claude -p "/usage"` every 10 minutes in an empty folder, without your settings, tools or MCP servers. It asks no model and costs no tokens. |
| `/p100 tv` | Sends the board to the one address you typed, about once a second while something is going on. |

There is no telemetry and no update check.

## The TV

- The TV makes a random 16-character code (80 bits) and shows it until the first picture arrives, then never again. The key is derived from it. The code itself never travels over the network: VIBEFAX also keeps it out of what Claude Code records and sends along with your next prompt.
- Every message is sealed with ChaCha20-Poly1305 (RFC 8439). Neither side had it built in, so it is implemented in `lib/seal.js` and `tv/vibefax-tv.py`, and both are tested against the RFC's own example. These are not constant-time implementations. That is a fair trade for a picture on your home network, and the reason not to reuse them for anything else.
- Each message names the TV's current run and carries a number that only rises, so a recording cannot be played back.
- The receiver has one job, `POST` of a sealed picture. Nothing can be read from it. It limits size, time and the number of connections, so a stranger on your network can at most disturb the picture while they keep at it, and it accepts only plain characters and nine colours, so a message cannot carry terminal control codes.
- Someone on your network can see that messages are sent, how large they are and when. They cannot read or change them. The TV's short replies (its screen size, the name of its run and the last number) are not encrypted or signed, and the plugin checks them before it uses them.
- Whoever sees the TV before it is paired can read the code. If that worries you, make a new one and pair again (see [tv/README.md](tv/README.md)).
- Installed as a service it runs as its own user without privileges, with a read-only system and no access to home folders.
- Controlling the TV's power is off unless you install with `--tv-power`.

## Text from outside

Prompts, answers and names of folders and pull requests are treated as untrusted. They pass through a list of allowed characters before they are drawn, so escape codes, bidirectional tricks and invisible characters never reach your terminal.

## Reporting a problem

Please use **Security → Report a vulnerability** on GitHub if the button is there. If it is not, open an issue that only says you have found something, without the details. Only the newest version gets fixes.
