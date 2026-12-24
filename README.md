# VIBEFAX

**Your Claude Code sessions on an old teletext page. Type `/p100`.**

![The board: sessions at work, one asks for permission, one finishes with confetti](docs/demo.gif)

Several sessions run, and you keep checking which one is done and which one sits there with a question. VIBEFAX puts them all on one page. When one finishes, the screen fills with **DONE!** and confetti. When one needs you, it says **YOUR MOVE!**

It is a small plugin with no server, no account and no dependencies. If you have a Raspberry Pi and a TV, it can go [on the TV](tv/README.md) too.

## Install

You need Claude Code 2.1.335 or newer (`claude --version`).

```sh
claude plugin install vibefax --marketplace danbog1999/vibefax
```

Then start `claude` and type `/p100 demo` for a 45-second tour with invented sessions, or `/p100` for your own. A session shows up after its first prompt. In sessions that were already open, type `/reload-plugins` once.

`claude "/p100"` in a spare terminal tab keeps the board open all day. It also opens in the Code tab of the Claude desktop app.

## The pages

| Page | What is on it |
|---|---|
| **P100 Sessions** | Who works, who waits and for what, who is done. What each is doing, for how long, and a strip of its last half hour. |
| **P200 Limits** | Your 5-hour and weekly limits, with a weather forecast: sunny if the week lasts, a storm if you run out before the reset. |
| **P300 GitHub** | Pull requests that wait for your review, and the state of your own. Off until you press `g`. |
| **P400 Replies** | The last eight answers. |
| **P888** | Interrupts when a session finishes, fails or needs you. |
| **P900 Setup** | Every switch, on one page. |

![P200 Limits: a storm is coming tomorrow, because the week runs out at this pace](docs/limits.png)

The pages turn by themselves, as they did in 1985.

## Keys

| Key | |
|---|---|
| `1` `2` `3` `4` `9` | Go to a page |
| `h` | Hold the page |
| `r` | Reveal the text. Prompts and answers are grey blocks until you press it, in case someone looks over your shoulder. |
| `Esc` | Close |

On P900: `l` language, `s` sound (macOS, silent from 23 to 8), `n` the one-line nudge under your prompt when another session waits, `g` GitHub, `m` weekly limit of each model.

| Command | |
|---|---|
| `/p100 sr`, `/p100 en` | Serbian or English |
| `/p100 text`, `/p100 text off` | Show or hide the text without opening the board, also on the TV |
| `/p100 tv <address> <code>` | Send the board to [a TV](tv/README.md); `/p100 tv off` stops |
| `/p100 clear` | Delete everything VIBEFAX has stored and stay off until the next `/p100` |

## Privacy

Out of the box VIBEFAX makes no network calls. It keeps the folder name, your last prompt and Claude's last words in the plugin's own store on your computer. It does not read your files or record commands, though Claude's words may quote them. Three things can reach further, and each is off until you turn it on: GitHub (`g`), model limits (`m`) and the TV. [SECURITY.md](SECURITY.md) says exactly what each one does.

## Update and remove

```sh
claude plugin marketplace update vibefax && claude plugin update vibefax@vibefax
```

To remove it, type `/p100 clear` in Claude Code, then:

```sh
claude plugin uninstall vibefax@vibefax
```

## Good to know

- Limits appear after the first answer of a session, and only with a Claude subscription.
- The forecast needs two hours of readings before it says anything.
- Sessions on other computers are not on the board, and one TV shows one computer.

## Hack on it

Plain JavaScript, no build step.

```sh
claude --plugin-dir .          # run it from this folder
claude plugin test .           # the plugin's tests
python3 -m unittest discover tv   # the TV's tests
```

`hooks/board.js` talks to Claude Code, and `lib/tv.js` sends the picture to the TV through it. The rest of `lib/` is plain functions: `state` for sessions, `show` for which page is on air, `pages` for drawing, `mosaic` for the letters. A new language is one more block in `lib/words.js`, and a test tells you which words are missing.

## Licence

[MIT](LICENSE). Works with Claude Code. Not affiliated with Anthropic.
