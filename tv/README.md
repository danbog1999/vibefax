# VIBEFAX on a TV

A Raspberry Pi behind the TV, the board in letters you can read from the sofa, and a chime when a session needs you. It draws straight on the Pi's text console: no desktop, no browser, about 25 MB of memory.

![YOUR MOVE! on the screen](../docs/your-move.png)

It works like real teletext. Your computer broadcasts the pages and the Pi only shows them.

## Set it up

You need the VIBEFAX plugin on your computer and a Raspberry Pi (or another Debian or Ubuntu machine) on the same network, connected to the TV. Raspberry Pi OS already has all the rest.

**1. On the Pi**, get the one file and install it:

```sh
curl -fLO https://raw.githubusercontent.com/danbog1999/vibefax/main/tv/vibefax-tv.py
sudo python3 vibefax-tv.py install
```

**2. On your computer**, type the line the TV now shows into Claude Code, once:

```
/p100 tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N
```

That is all. The TV shows the board whenever Claude Code runs, and a test card with a clock when it does not. Once a picture has arrived, the code is not shown again.

Anyone in the room can read a TV, so prompts and answers are grey blocks unless you have revealed them. In Claude Code, `/p100 text` shows them on the TV and on the board, and `/p100 text off` hides them.

No Pi at hand? `python3 vibefax-tv.py` runs the same thing in any terminal on Linux or a Mac.

To update, repeat step 1 with the same options. The pairing stays.

## Options

Give them to `install`. Run it again to change them: each time it takes only the options you give it then.

| Option | |
|---|---|
| `--tv-power` | Wake the TV when a session finishes or needs you, and let it sleep after 20 quiet minutes. Uses HDMI-CEC, so CEC must be on in the TV's own settings, and it needs `sudo apt install v4l-utils`. A TV that is already on, or that someone has switched to another input, is left alone. |
| `--quiet 23-8` | The hours without sound and without waking the TV. |
| `--no-sound` | No chime at all. |
| `--port 8100` | Another port. The TV then shows it in the pairing line. |
| `--listen`, `--address` | Accept pictures on one address only, for example the Pi's VPN address. Show another address in the pairing line. |
| `--cec-device /dev/cec1` | With `--tv-power`, when the TV is on the Pi's second HDMI port. |
| `--audio-device` | The same for the chime: `hdmi:CARD=vc4hdmi1,DEV=0` is the second port. `aplay -L` lists the names. |

## When something is off

- **P900 on your computer** says whether the TV answers.
- **Tiny letters on a 4K TV:** add ` video=HDMI-A-1:1280x720@60` to the end of the one line in `/boot/firmware/cmdline.txt`, reboot, and run `install` again.
- **The desktop covers it:** `sudo systemctl set-default multi-user.target && sudo reboot`. `graphical.target` brings the desktop back.
- **A new code**, to pair another computer or to lock out an old one: `sudo rm /var/lib/private/vibefax-tv/code && sudo systemctl restart vibefax-tv`, then pair again. In a terminal: `rm ~/.config/vibefax-tv/code`, and start it again.
- **Anything else:** `journalctl -u vibefax-tv`.

To remove it: `sudo python3 vibefax-tv.py uninstall`, and `/p100 tv off` on your computer.

## What goes over the network

Every message is encrypted and signed with the code from the screen (ChaCha20-Poly1305), and each is good for one use. The Pi accepts nothing else and has no page to open or data to fetch. The text stays hidden on the TV until you reveal it on your computer. More in [SECURITY.md](../SECURITY.md).
