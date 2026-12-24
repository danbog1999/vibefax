#!/usr/bin/env python3
"""VIBEFAX on a TV: a teletext set for the board in your Claude Code.

Works like the real thing. Your computer broadcasts the pages, this program only shows them.
It needs Python 3.9 and nothing else.

  python3 vibefax-tv.py                  try it in any terminal on Linux or a Mac
  sudo python3 vibefax-tv.py install     make it the picture of a Raspberry Pi, from every start
  sudo python3 vibefax-tv.py uninstall   take it off again

It shows a line to type in Claude Code once: /p100 tv <address> <code>
"""
import argparse
import fcntl
import glob
import gzip
import hashlib
import hmac
import http.client
import json
import math
import os
import re
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 8100
MAX_BODY = 256 * 1024
MAX_GUESTS = 8               # connections handled at once
SILENCE = 30                 # seconds without a picture before the closedown card
IDLE = 20 * 60               # nothing live for this long: the TV may sleep
REPAINT = 30                 # and between full repaints, in case the system printed something over the picture
http.client._MAXLINE, http.client._MAXHEADERS = 1024, 32   # Python's own limits let one request take 200 MB
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"   # no I, L, O or U: easy to read from a sofa

PALETTE = ["000000", "ff3b3b", "22e02c", "fff22a", "2338e8", "ff4cf0", "22eaf0", "ffffff", "8a8a9a"]
BLACK, RED, GREEN, YELLOW, BLUE, MAGENTA, CYAN, WHITE, GREY = range(9)


# ----- the seal: ChaCha20-Poly1305 (RFC 8439), checked in test_tv.py against the RFC's own vectors -----

def _block(key, counter, nonce):
    state = list(struct.unpack("<4I", b"expand 32-byte k") + struct.unpack("<8I", key)
                 + (counter,) + struct.unpack("<3I", nonce))
    x = state[:]
    for _ in range(10):
        for a, b, c, d in ((0, 4, 8, 12), (1, 5, 9, 13), (2, 6, 10, 14), (3, 7, 11, 15),
                           (0, 5, 10, 15), (1, 6, 11, 12), (2, 7, 8, 13), (3, 4, 9, 14)):
            for one, two, three, turn in ((a, b, d, 16), (c, d, b, 12), (a, b, d, 8), (c, d, b, 7)):
                x[one] = (x[one] + x[two]) & 0xffffffff
                v = x[three] ^ x[one]
                x[three] = ((v << turn) | (v >> (32 - turn))) & 0xffffffff
    return struct.pack("<16I", *((i + j) & 0xffffffff for i, j in zip(x, state)))


def _poly1305(key, data):
    r = int.from_bytes(key[:16], "little") & 0x0ffffffc0ffffffc0ffffffc0fffffff
    total = 0
    for i in range(0, len(data), 16):
        total = (total + int.from_bytes(data[i:i + 16] + b"\1", "little")) * r % ((1 << 130) - 5)
    return ((total + int.from_bytes(key[16:32], "little")) & ((1 << 128) - 1)).to_bytes(16, "little")


def unseal(key, message, extra=b""):
    """The text of nonce + ciphertext + tag, or None when it was not sealed with this key."""
    if len(message) < 28:
        return None
    nonce, body, tag = message[:12], message[12:-16], message[-16:]
    pad = lambda data: data + bytes(-len(data) % 16)
    mac = _poly1305(_block(key, 0, nonce), pad(extra) + pad(body) + struct.pack("<QQ", len(extra), len(body)))
    if not hmac.compare_digest(mac, tag):
        return None
    stream = b"".join(_block(key, 1 + i, nonce) for i in range(math.ceil(len(body) / 64)))
    return bytes(a ^ b for a, b in zip(body, stream))


# ----- pairing -----

def load_code(folder):
    """The pairing code and whether a computer has used it. 80 random bits, made once, in a file only this user can read."""
    path = os.path.join(folder, "code")
    try:
        with open(path) as fh:
            code, *paired = fh.read().split()
        if len(code) == 16 and all(c in ALPHABET for c in code):
            return code, bool(paired)
    except (OSError, ValueError):
        pass
    code = "".join(secrets.choice(ALPHABET) for _ in range(16))
    os.makedirs(folder, mode=0o700, exist_ok=True)
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as fh:
        fh.write(code + "\n")
    return code, False


def mark_paired(folder):
    """From now on the code is not shown again, not even after a power cut."""
    try:
        with open(os.path.join(folder, "code"), "a") as fh:
            fh.write("paired\n")
    except OSError:
        pass


def make_key(code):
    return hashlib.sha256(("vibefax tv 1 " + code).encode()).digest()


def address():
    """This machine's address on the network. Nothing is sent: it only asks which way out it would take."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
        except OSError:
            return socket.gethostname()


# ----- what is on air -----

def check_rows(rows, max_cols=200, max_rows=70):
    """The picture as cells, or None. Only plain characters and known colours get through."""
    if not isinstance(rows, list) or not 1 <= len(rows) <= max_rows:
        return None
    out = []
    for runs in rows:
        cells = []
        if not isinstance(runs, list):
            return None
        for run in runs:
            if not (isinstance(run, list) and len(run) == 3 and isinstance(run[0], str)):
                return None
            text, fg, bg = run
            if type(fg) is not int or type(bg) is not int or not (0 <= fg <= 8 and 0 <= bg <= 8):
                return None
            cells += [(c if c.isprintable() and ord(c) < 0x10000 else " ", fg, bg) for c in text]
            if len(cells) > max_cols:
                return None
        out.append(cells)
    return out


class Station:
    """The latest picture and where it came from. The web thread writes, the screen thread reads."""

    def __init__(self, key, cols, rows):
        self.key, self.cols, self.rows = key, cols, rows
        self.lock = threading.Lock()
        self.boot = secrets.token_hex(8)   # names this run, so that a recorded message cannot be played back
        self.sender, self.count = None, 0  # the count only rises, whoever sends
        self.frame, self.at = None, 0.0
        self.live_at = time.monotonic()
        self.news = None                   # when a session last finished or asked for something
        self.chimes = []
        self.changed = threading.Event()

    def on_air(self):
        return self.frame is not None and time.monotonic() - self.at < SILENCE

    def receive(self, body):
        """Takes one sealed message; returns the HTTP status to answer with."""
        text = unseal(self.key, body)
        if text is None:
            return 403
        try:
            m = json.loads(text)
            sender, count, rows = str(m["from"])[:64], int(m["count"]), check_rows(m["rows"])
        except (ValueError, KeyError, TypeError, RecursionError):
            return 400
        if rows is None:
            return 400
        with self.lock:
            if m.get("boot") != self.boot:
                return 409
            if sender != self.sender and self.on_air():
                return 423                 # another computer is broadcasting
            if not self.count < count < 1 << 52:
                return 409
            now = time.monotonic()
            self.sender, self.count, self.frame, self.at = sender, count, rows, now
            if m.get("live") is True:
                self.live_at = now
            if m.get("news") is True:
                self.news = self.live_at = now
            if m.get("chime") in NOTES:
                self.chimes = [m["chime"]]
        self.changed.set()
        return 200


class Handler(BaseHTTPRequestHandler):
    """Accepts sealed pictures and nothing else. There is no page to read here."""
    station = None
    server_version, sys_version = "vibefax", ""
    timeout = 5

    def log_message(self, *_):
        pass

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            size = -1
        if not 28 <= size <= MAX_BODY:
            return self.answer(413)
        body = self.rfile.read(size)
        self.answer(self.station.receive(body) if len(body) == size else 400)

    def answer(self, status):
        s = self.station
        # Only the holder of the code gets this far with a 200 or 409.
        body = json.dumps({"boot": s.boot, "cols": s.cols, "rows": s.rows, "count": s.count}).encode() if status in (200, 409) else b""
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True


class Server(HTTPServer):
    """One short-lived thread per guest, a few guests at a time, and seconds, not minutes, for each."""
    request_queue_size = 16

    def __init__(self, *args):
        self.seats, self.guests = threading.BoundedSemaphore(MAX_GUESTS), []
        super().__init__(*args)

    def process_request(self, request, client):
        if not self.seats.acquire(blocking=False):
            for oldest in self.guests[:1]:   # whoever sits there longest without a picture makes room
                self.cut(oldest)
            if not self.seats.acquire(timeout=1):
                return self.shutdown_request(request)
        self.guests.append(request)
        cutoff = threading.Timer(8, self.cut, (request,))
        cutoff.daemon = True
        cutoff.start()
        threading.Thread(target=self.serve, args=(request, client, cutoff), daemon=True).start()

    @staticmethod
    def cut(request):
        try:
            request.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def serve(self, request, client, cutoff):
        try:
            self.finish_request(request, client)
        except Exception:
            pass                           # a guest that left early, or never spoke HTTP
        finally:
            cutoff.cancel()
            self.guests.remove(request)
            self.shutdown_request(request)
            self.seats.release()


# ----- the screen -----

class Screen:
    """Draws cells on a terminal: 24-bit or 256 colours in a window, the palette on a TV's own console."""

    NEAREST = (16, 203, 40, 226, 26, 207, 45, 231, 246)   # PALETTE for terminals with 256 colours

    def __init__(self, out):
        self.out = out
        self.console = os.environ.get("TERM") == "linux"
        self.exact = os.environ.get("COLORTERM") in ("truecolor", "24bit")
        self.before, self.dark = None, False
        self.saved = None

    def start(self):
        if sys.stdin.isatty():
            import termios
            self.saved = termios.tcgetattr(sys.stdin)
            quiet = termios.tcgetattr(sys.stdin)
            quiet[3] &= ~(termios.ECHO | termios.ICANON)
            termios.tcsetattr(sys.stdin, termios.TCSANOW, quiet)
        if self.console:                   # UTF-8, our palette, and never blank by itself
            self.write("\033%G" + "".join("\033]P%x%s" % (i, c) for i, c in enumerate(PALETTE)) + "\033[9;0]")
        else:
            self.write("\033[?1049h")
        self.write("\033[?25l\033[?7l\033[0m\033[2J")

    def stop(self):
        self.power(True)
        self.write(("\033]R" if self.console else "") + "\033[0m\033[2J\033[H\033[?25h\033[?7h")
        if not self.console:
            self.write("\033[?1049l")
        if self.saved:
            import termios
            termios.tcsetattr(sys.stdin, termios.TCSANOW, self.saved)

    def write(self, text):
        self.out.write(text)
        self.out.flush()

    def size(self):
        cols, rows = shutil.get_terminal_size((91, 25))
        return max(60, min(200, cols)), max(20, min(70, rows))

    def colour(self, fg, bg):
        if self.console:
            return "\033[0;%s3%d;4%dm" % ("1;" if fg >= 8 else "", fg % 8, bg % 8)
        if not self.exact:
            return "\033[38;5;%d;48;5;%dm" % (self.NEAREST[fg], self.NEAREST[bg])
        rgb = lambda i: ";".join(str(b) for b in bytes.fromhex(PALETTE[i]))
        return "\033[38;2;%s;48;2;%sm" % (rgb(fg), rgb(bg))

    def draw(self, frame, cols, rows):
        blank = (" ", WHITE, BLACK)
        frame = [((frame[r] if r < len(frame) else []) + [blank] * cols)[:cols] for r in range(rows)]
        same = self.before if self.before and len(self.before) == rows else [None] * rows
        parts = []
        for r, row in enumerate(frame):
            if row == same[r]:
                continue
            parts.append("\033[%d;1H" % (r + 1))
            last = None
            for ch, fg, bg in row:
                if (fg, bg) != last:
                    parts.append(self.colour(fg, bg))
                    last = (fg, bg)
                parts.append(ch)
        if parts:                          # as one update, where the terminal knows how
            begin, end = ("", "") if self.console else ("\033[?2026h", "\033[?2026l")
            self.write(begin + "".join(parts) + end)
        self.before = frame

    def power(self, on):
        """Turns the console's picture off, so that the TV loses its signal, or back on."""
        if on != self.dark or not self.console:
            return
        try:
            for command in ([4],) if on else ([10, 3], [14]):
                fcntl.ioctl(self.out.fileno(), 0x541C, bytes(command))
            self.dark, self.before = not on, None
        except OSError:
            pass


def card(cols, rows, code, port, paired, where):
    """The card shown while nothing is on air: how to pair, or CLOSEDOWN."""
    frame = [[(" ", WHITE, BLACK)] * cols for _ in range(rows)]

    def text(row, col, line, fg=WHITE, bg=BLACK):
        for i, ch in enumerate(line):
            if 0 <= row < rows and 0 <= col + i < cols:
                frame[row][col + i] = (ch, fg, bg)

    text(0, 1, "P000")
    text(0, 7, "VIBEFAX", YELLOW)
    clock = time.strftime("%H:%M")
    text(0, cols - len(clock) - 1, clock)
    bars = [WHITE, YELLOW, CYAN, GREEN, MAGENTA, RED, BLUE, BLACK]
    for r in range(2, max(6, rows - 13)):
        for c in range(cols):
            frame[r][c] = (" ", WHITE, bars[c * 8 // cols])
    row = max(7, rows - 11)
    shown = "-".join(code[i:i + 4] for i in range(0, 16, 4))
    to = where + ("" if port == PORT else ":%d" % port)
    if paired:
        lines = [("CLOSEDOWN", YELLOW), ("", WHITE), ("The picture comes back when Claude Code runs again.", WHITE), ("", WHITE)]
    else:
        lines = [("READY TO PAIR", YELLOW), ("", WHITE), ("On your computer, type this in Claude Code:", WHITE), ("", WHITE)]
    for line, fg in lines + ([] if paired else [("/p100 tv %s %s" % (to, shown), CYAN), ("", WHITE),
                                                 ("The plugin: github.com/danbog1999/vibefax", GREY)]):
        text(row, max(1, (cols - len(line)) // 2), line, fg)
        row += 1
    return frame


# ----- sound -----

NOTES = {"done": [523.25, 659.25, 783.99, 1046.5], "waiting": [783.99, 783.99, 1046.5], "error": [392, 293.66]}


def write_chime(path, notes, rate=48000):
    """A short run of notes. The nearly silent start wakes up a TV that swallows the first moment of sound."""
    total = int(rate * (0.5 + len(notes) * 0.13 + 0.7))
    samples = [0.0003 * math.sin(2 * math.pi * 440 * n / rate) if n < rate * 0.45 else 0.0 for n in range(total)]
    for i, pitch in enumerate(notes):
        start = int(rate * (0.5 + i * 0.13))
        for n in range(min(int(rate * 0.6), total - start)):
            t = n / rate
            samples[start + n] += 0.3 * min(1.0, t / 0.02) * math.exp(-t * 7) * math.sin(2 * math.pi * pitch * t)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<hh", *[int(max(-1, min(1, v)) * 32767)] * 2) for v in samples))


class Sound:
    def __init__(self, quiet, device):
        self.quiet = quiet
        self.folder = tempfile.mkdtemp(prefix="vibefax-")
        self.player = shutil.which("aplay") or shutil.which("afplay")
        self.device = device
        self.alsa = bool(self.player) and os.path.basename(self.player) == "aplay"
        if self.alsa and not device:
            names = subprocess.run([self.player, "-L"], capture_output=True, text=True).stdout.splitlines()
            self.device = next((n for n in names if n.startswith("hdmi:")), None)

    def play(self, kind):
        start, end = self.quiet
        hour = time.localtime().tm_hour
        if not self.player or (start <= hour < end if start <= end else hour >= start or hour < end):
            return
        path = os.path.join(self.folder, kind + ".wav")
        options = ["-q"] + (["-D", self.device] if self.device else []) if self.alsa else []
        try:
            if not os.path.exists(path):
                os.makedirs(self.folder, exist_ok=True)   # systems clean their temporary folders
                write_chime(path, NOTES[kind])
            subprocess.Popen([self.player, *options, path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass                           # no chime is worth losing the picture for

    def close(self):
        shutil.rmtree(self.folder, ignore_errors=True)


# ----- the TV itself, over HDMI-CEC, only with --tv-power -----

class Tv:
    """Wakes the TV when a session has news and lets it sleep when all is quiet.

    Not every TV obeys the command to sleep, but most switch themselves off when their input loses
    its picture. So both are done: the command, and the picture off. The picture comes back with the
    next news, or when someone turns the TV on again.
    """

    def __init__(self, device, quiet):
        self.device, self.quiet = device, quiet
        self.picture = True                # what the screen thread should show
        self.ours = False                  # this program woke the TV, and may put it to sleep
        self.address = self.shown = "1.0.0.0"   # our HDMI input, and the one on screen
        self.woke = 0.0                    # when, so that the chime can wait for the TV
        self.done = None                   # the news already acted on
        self.asleep_seen, self.asked = False, 0.0

    def cec(self, *args):
        return subprocess.run(["cec-ctl", "-d", self.device, *args], capture_output=True, text=True, timeout=15).stdout

    def locate(self, said):
        """Which input we are on, as cec-ctl reports it with every command. f.f.f.f means that no TV is connected."""
        m = re.search(r"Physical Address\s*:\s*([0-9a-e](?:\.[0-9a-f]){3})", said or "")
        self.address = m.group(1) if m else self.address

    def is_on(self):
        for _ in range(2):                 # a TV now and then lets a question go unanswered
            m = re.search(r"pwr-state:\s*(.+?)\s*\(", self.cec("--to", "0", "--give-device-power-status"))
            if m:
                return m.group(1) in ("on", "to-on")
        return None

    def run(self, station):
        try:
            self.locate(self.cec("--playback", "--osd-name", "VIBEFAX"))
        except (OSError, subprocess.SubprocessError):
            return
        threading.Thread(target=self.listen, daemon=True).start()
        while True:
            try:
                self.step(station, time.monotonic())
            except (OSError, subprocess.SubprocessError):
                pass
            time.sleep(3)

    def listen(self):
        """Follows what the TV says on the bus: another input chosen, or switched off by hand."""
        while True:
            try:
                with subprocess.Popen(["cec-ctl", "-d", self.device, "--wait-for-msgs"],
                                      stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True) as ears:
                    self.hear(ears.stdout)
            except OSError:
                pass
            time.sleep(5)

    def hear(self, lines):
        said = None
        for line in lines:
            m = re.match(r"\s*Received from .*?: ([A-Z_]+) \(", line)
            if m:
                said = m.group(1)
                if said == "STANDBY":
                    self.ours = False
            m = re.match(r"\s*(new-)?phys-addr:\s*([0-9a-f.]+)", line)
            if m and (said == "ROUTING_CHANGE" and m.group(1)
                      or said in ("ACTIVE_SOURCE", "SET_STREAM_PATH", "ROUTING_INFORMATION")):
                self.shown = m.group(2)

    def step(self, station, now):
        start, end = self.quiet
        hour = time.localtime().tm_hour
        night = start <= hour < end if start <= end else hour >= start or hour < end
        with station.lock:
            news, live_at = station.news, station.live_at
        if news and news != self.done:
            self.done = news
            if night:
                return
            slept, self.picture = not self.picture, True
            on = self.is_on()              # a TV that is on may be showing something else: leave it alone
            if on is False or on is None and slept:
                self.locate(self.cec("--to", "0", "--image-view-on"))
                self.cec("--active-source", "phys-addr=" + self.address)
                self.ours, self.shown, self.woke = True, self.address, now
        elif self.ours and now - live_at >= IDLE:
            self.ours = False
            if self.shown == self.address:   # someone may be watching another input by now
                self.cec("--to", "0", "--standby")
                self.picture = self.asleep_seen = False
        elif not self.picture and now - self.asked >= 30:
            self.asked = now
            on = self.is_on()
            if not on:                     # asleep, or too fast asleep to answer
                self.asleep_seen = True
            elif self.asleep_seen:
                self.picture = True


# ----- running -----

def hours(text):
    m = re.fullmatch(r"(\d{1,2})-(\d{1,2})", text)
    if not m or int(m[1]) > 23 or int(m[2]) > 24:
        raise argparse.ArgumentTypeError("hours look like 23-8")
    return int(m[1]), int(m[2])


def show(args):
    folder = os.environ.get("STATE_DIRECTORY") or os.path.expanduser("~/.config/vibefax-tv")
    code, paired = load_code(folder)
    screen = Screen(sys.stdout)
    station = Handler.station = Station(make_key(code), *screen.size())
    try:
        server = Server((args.listen, args.port), Handler)
    except OSError as e:
        sys.exit("vibefax-tv: port %d is taken or not allowed (%s)" % (args.port, e.strerror))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    sound = None if args.no_sound else Sound(args.quiet, args.audio_device)
    tv = Tv(args.cec_device, args.quiet) if args.tv_power and shutil.which("cec-ctl") else None
    if tv:
        threading.Thread(target=tv.run, args=(station,), daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    signal.signal(signal.SIGTSTP, signal.SIG_IGN)   # Ctrl-Z would leave the terminal half drawn
    args.address = args.address or (args.listen if args.listen != "0.0.0.0" else None)
    where, painted, last, rung = args.address or address(), 0.0, None, 0.0
    screen.start()
    try:
        while True:
            station.changed.wait(1)
            station.changed.clear()
            cols, rows = station.cols, station.rows = screen.size()
            with station.lock:
                frame, fresh = station.frame if station.on_air() else None, station.frame is not None
                chimes, station.chimes = station.chimes, []
            if fresh and not paired:
                paired = True
                mark_paired(folder)
            now = time.monotonic()
            if tv and last and tv.woke > rung and now - tv.woke > 6:
                rung, chimes = now, chimes or [last]   # a sleeping TV was deaf to the first one
            for kind in chimes:
                last = kind
                if sound:
                    sound.play(kind)
            if now - painted > REPAINT:
                painted, screen.before = now, None
            screen.power(tv.picture if tv else True)
            if not screen.dark:
                if not frame and not args.address and not paired:
                    where = address()      # the network may come up after we do
                screen.draw(frame or card(cols, rows, code, args.port, paired, where), cols, rows)
    except KeyboardInterrupt:
        pass
    finally:
        screen.stop()
        if sound:
            sound.close()


# ----- a Raspberry Pi with a TV: `install` -----

LIB, UNIT = "/usr/local/lib/vibefax-tv", "/etc/systemd/system/vibefax-tv.service"
SERVICE = """[Unit]
Description=VIBEFAX, teletext for Claude Code sessions
Wants=network-online.target
After=network-online.target systemd-user-sessions.service getty@tty1.service
Conflicts=getty@tty1.service

[Service]
DynamicUser=yes
SupplementaryGroups=audio video
StateDirectory=vibefax-tv
StateDirectoryMode=0700
ExecStartPre=+/usr/bin/env chvt 1
ExecStartPre=+/usr/bin/env setfont -C /dev/tty1 {lib}/vibefax.psf
ExecStart={python} -I {lib}/vibefax-tv.py {options}
Environment=TERM=linux LANG=C.UTF-8
StandardInput=tty
StandardOutput=tty
StandardError=journal
TTYPath=/dev/tty1
TTYReset=yes
TTYVHangup=yes
Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=200M

[Install]
WantedBy=multi-user.target
"""


def make_font(source, target):
    """A Terminus console font with the block characters it lacks, drawn over Cyrillic and Greek letters."""
    data = gzip.open(source).read()
    magic, _, header, flags, count, size, height, width = struct.unpack("<8I", data[:32])
    if magic != 0x864AB572 or not flags & 1:
        raise ValueError("not a PSF2 font with a Unicode table")
    glyphs = [data[header + i * size:header + (i + 1) * size] for i in range(count)]
    entries = data[header + count * size:].split(b"\xff")[:count]
    names = [e.split(b"\xfe")[0].decode("utf-8") for e in entries]
    have = set("".join(names))
    spare = [i for i, n in enumerate(names) if n and all(0x370 <= ord(c) <= 0x4FF for c in n)]
    row, half, mid = (width + 7) // 8, width // 2, height // 2
    shapes = {ch: (lambda x, y, m=m: m >> ((x >= half) + 2 * (y >= mid)) & 1)
              for m, ch in enumerate(" ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█") if m}
    shapes.update({ch: (lambda x, y, n=n: y >= height - round(height * n / 8))
                   for n, ch in enumerate("▁▂▃▄▅▆▇█", 1) if ch not in shapes})
    shapes["▪"] = lambda x, y: abs(x - half + .5) < width / 4 and abs(y - mid + .5) < width / 4
    for ch, inside in shapes.items():
        if ch in have:
            continue
        i, bits = spare.pop(), bytearray(size)
        for y in range(height):
            for x in range(width):
                if inside(x, y):
                    bits[y * row + x // 8] |= 0x80 >> (x % 8)
        glyphs[i], entries[i] = bytes(bits), ch.encode("utf-8")
    with open(target, "wb") as fh:
        fh.write(struct.pack("<8I", magic, 0, 32, 1, count, size, height, width))
        fh.write(b"".join(glyphs) + b"".join(e + b"\xff" for e in entries))


def screen_pixels():
    try:
        w, h = open("/sys/class/graphics/fb0/virtual_size").read().split(",")
        return int(w), int(h)
    except (OSError, ValueError):
        return 1280, 720


def pick_font(width, height):
    """The largest Terminus that still leaves room for 80 x 24."""
    for h, w in ((32, 16), (28, 14), (24, 12), (22, 11), (20, 10)):
        found = glob.glob("/usr/share/consolefonts/Uni2-Terminus%dx%d.psf.gz" % (h, w))
        if found and width // w >= 80 and height // h >= 24:
            return found[0], width // w
    return None, 0


def need_root():
    if os.geteuid() != 0:
        sys.exit("Run this with sudo: it writes a service and takes over the TV's console.")
    if not shutil.which("systemctl"):
        sys.exit("This needs systemd, as on Raspberry Pi OS. Without it, run vibefax-tv.py in a terminal.")


def systemctl(*args):
    return subprocess.run(["systemctl", *args], capture_output=True, text=True)


def install(args):
    need_root()
    os.umask(0o022)                        # the service runs as another user and must be able to read its files
    width, height = screen_pixels()
    font, cols = pick_font(width, height)
    if not font:
        sys.exit("No Terminus console font fits this screen. On Raspberry Pi OS: sudo apt install console-setup kbd")
    os.makedirs(LIB, mode=0o755, exist_ok=True)
    make_font(font, LIB + "/vibefax.psf")
    me = os.path.abspath(__file__)
    if me != LIB + "/vibefax-tv.py":
        shutil.copyfile(me, LIB + "/vibefax-tv.py")
    options = ["--port %d" % args.port, "--listen " + args.listen, "--quiet %d-%d" % args.quiet]
    options += [flag for flag, on in (("--no-sound", args.no_sound), ("--tv-power", args.tv_power)) if on]
    options += ["--address " + args.address] if args.address else []
    options += ["--audio-device " + args.audio_device] if args.audio_device else []
    options += ["--cec-device " + args.cec_device] if args.tv_power else []
    with open(UNIT, "w") as fh:
        fh.write(SERVICE.format(lib=LIB, python=sys.executable, options=" ".join(options)))
    systemctl("daemon-reload")
    systemctl("enable", "vibefax-tv.service")
    systemctl("disable", "getty@tty1.service")   # not --now: this may be running in that very terminal
    systemctl("restart", "vibefax-tv.service")   # takes the terminal over, and picks up new options or a new version
    time.sleep(2)
    if systemctl("is-active", "vibefax-tv.service").stdout.strip() != "active":
        sys.exit("The service did not start. This says why: journalctl -u vibefax-tv")
    print("VIBEFAX is on the TV now, and after every start. Until a computer is paired, the TV shows the line to type in Claude Code.")
    if systemctl("get-default").stdout.strip() == "graphical.target":
        print("This machine starts a desktop, which covers it. To give the TV to VIBEFAX:\n"
              "  sudo systemctl set-default multi-user.target && sudo reboot")
    if cols > 140:
        print("The screen is %d x %d, so the text will be small. For large text, add\n  video=HDMI-A-1:1280x720@60\n"
              "to the line in /boot/firmware/cmdline.txt, reboot, and run this again." % (width, height))
    if args.tv_power and not shutil.which("cec-ctl"):
        print("--tv-power needs cec-ctl: sudo apt install v4l-utils, then run this again.")


def uninstall(_):
    need_root()
    systemctl("disable", "--now", "vibefax-tv.service")
    for path in (UNIT, LIB + "/vibefax.psf", LIB + "/vibefax-tv.py"):
        if os.path.exists(path):
            os.remove(path)
    for folder in (LIB, "/var/lib/private/vibefax-tv"):
        shutil.rmtree(folder, ignore_errors=True)
    if os.path.islink("/var/lib/vibefax-tv"):
        os.remove("/var/lib/vibefax-tv")
    systemctl("daemon-reload")
    systemctl("enable", "--now", "getty@tty1.service")
    print("VIBEFAX is gone and the TV has its login prompt back. In Claude Code, type /p100 tv off.")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("what", nargs="?", choices=["show", "install", "uninstall"], default="show")
    p.add_argument("--port", type=int, default=PORT)
    p.add_argument("--listen", default="0.0.0.0", metavar="ADDRESS", help="listen on this address only")
    p.add_argument("--address", help="the address to show for pairing, when the guess is wrong")
    p.add_argument("--no-sound", action="store_true")
    p.add_argument("--quiet", type=hours, default=(23, 8), metavar="FROM-TO", help="hours without sound or waking the TV (23-8)")
    p.add_argument("--audio-device", help="for aplay -D; found by itself on a Raspberry Pi")
    p.add_argument("--tv-power", action="store_true", help="wake the TV for news and let it sleep when quiet (HDMI-CEC)")
    p.add_argument("--cec-device", default="/dev/cec0")
    args = p.parse_args()
    for value in (args.listen, args.address or "", args.audio_device or ""):
        if not re.fullmatch(r"[\w.:,=-]*", value):
            p.error("unexpected characters in %r" % value)
    if not re.fullmatch(r"/dev/[\w-]+", args.cec_device):
        p.error("--cec-device looks like /dev/cec0")
    {"show": show, "install": install, "uninstall": uninstall}[args.what](args)


if __name__ == "__main__":
    main()
