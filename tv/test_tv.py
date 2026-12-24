"""python3 -m unittest discover tv"""
import importlib.util
import json
import pathlib
import socket
import struct
import tempfile
import threading
import unittest
import unittest.mock
import urllib.error
import urllib.request

spec = importlib.util.spec_from_file_location("vibefax_tv", pathlib.Path(__file__).with_name("vibefax-tv.py"))
tv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tv)

KEY = tv.make_key("0123456789ABCDEF")


def seal(key, text, nonce=b"\7" * 12):
    stream = b"".join(tv._block(key, 1 + i, nonce) for i in range(len(text) // 64 + 1))
    body = bytes(a ^ b for a, b in zip(text, stream))
    mac = body + bytes(-len(body) % 16) + struct.pack("<QQ", 0, len(body))
    return nonce + body + tv._poly1305(tv._block(key, 0, nonce), mac)


class Seal(unittest.TestCase):
    def test_rfc_8439_example(self):
        # Section 2.8.2 of the RFC
        key, nonce = bytes(range(0x80, 0xa0)), bytes.fromhex("070000004041424344454647")
        extra = bytes.fromhex("50515253c0c1c2c3c4c5c6c7")
        cipher = bytes.fromhex(
            "d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b"
            "1a71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc"
            "3ff4def08e4b7a9de576d26586cec64b6116")
        tag = bytes.fromhex("1ae10b594f09e26a7e902ecbd0600691")
        text = tv.unseal(key, nonce + cipher + tag, extra)
        self.assertTrue(text.startswith(b"Ladies and Gentlemen of the class of '99"))

    def test_wrong_key_or_changed_byte(self):
        message = seal(KEY, b"hello")
        self.assertEqual(tv.unseal(KEY, message), b"hello")
        self.assertIsNone(tv.unseal(tv.make_key("X" * 16), message))
        for i in range(len(message)):
            self.assertIsNone(tv.unseal(KEY, message[:i] + bytes([message[i] ^ 1]) + message[i + 1:]))
        self.assertIsNone(tv.unseal(KEY, b"short"))


class Receiver(unittest.TestCase):
    def setUp(self):
        self.station = tv.Handler.station = tv.Station(KEY, 91, 25)
        self.server = tv.Server(("127.0.0.1", 0), tv.Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = "http://127.0.0.1:%d/" % self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def post(self, body, method="POST"):
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url, body, method=method), timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def message(self, **over):
        m = {"from": "a", "boot": self.station.boot, "count": 1, "rows": [[["HELLO", 7, 0]]], "live": True, "news": False, "chime": None}
        return seal(KEY, json.dumps({**m, **over}).encode())

    def test_pairing_and_replay(self):
        status, reply = self.post(self.message(boot=""))
        self.assertEqual((status, json.loads(reply)["boot"]), (409, self.station.boot))
        self.assertIsNone(self.station.frame)
        self.assertEqual(self.post(self.message())[0], 200)
        self.assertEqual("".join(c[0] for c in self.station.frame[0]), "HELLO")
        self.assertEqual(self.post(self.message())[0], 409, "the same message again")
        self.assertEqual(self.post(self.message(count=2))[0], 200)

    def test_one_broadcaster_at_a_time(self):
        self.assertEqual(self.post(self.message())[0], 200)
        self.assertEqual(self.post(self.message(**{"from": "b"}))[0], 423)
        self.station.at -= tv.SILENCE + 1
        status, reply = self.post(self.message(**{"from": "b"}))
        self.assertEqual((status, json.loads(reply)["count"]), (409, 1), "an old recording of another computer")
        self.assertEqual(self.post(self.message(count=2, **{"from": "b"}))[0], 200)

    def test_strangers(self):
        self.assertEqual(self.post(b"x" * 100), (403, b""))
        self.assertEqual(self.post(b"x")[0], 413)
        self.assertEqual(self.post(None, "GET")[0], 501)
        with socket.create_connection(self.server.server_address) as s:
            s.sendall(b"POST / HTTP/1.1\r\nContent-Length: 999999999\r\n\r\n")
            self.assertIn(b"413", s.recv(100))
        self.assertIsNone(self.station.frame)

    def test_bad_pictures(self):
        for rows in (None, [], [[["x", 9, 0]]], [[["x", True, 0]]], [[["x", 1]]], [[["x" * 201, 1, 0]]], [[]] * 71, [["x"]], [[[1, 1, 1]]]):
            self.assertEqual(self.post(self.message(rows=rows))[0], 400, rows)
        self.post(self.message(rows=[[["a\x1b]52;c;evil\x07\u202e\u9b00b", 7, 0]]]))
        text = "".join(c[0] for c in self.station.frame[0])
        self.assertNotIn("\x1b", text)
        self.assertNotIn("\x07", text)
        self.assertNotIn("\u202e", text)

    def test_more_guests_than_seats(self):
        idle = [socket.create_connection(self.server.server_address) for _ in range(tv.MAX_GUESTS)]
        try:
            self.assertEqual(self.post(self.message())[0], 200, "a picture gets through all the same")
            idle[0].settimeout(3)
            self.assertEqual(idle[0].recv(1), b"", "whoever sat there longest made room")
        finally:
            for s in idle:
                s.close()

    def test_long_headers(self):
        for lines in (b"A: " + b"x" * 5000 + b"\r\n", b"A: x\r\n" * 50):
            with socket.create_connection(self.server.server_address) as s:
                s.sendall(b"POST / HTTP/1.1\r\n" + lines + b"\r\n")
                self.assertIn(b"431", s.recv(100))


class Pairing(unittest.TestCase):
    def test_the_code_stays_and_is_shown_until_it_was_used(self):
        with tempfile.TemporaryDirectory() as home:
            folder = home + "/state"
            code, paired = tv.load_code(folder)
            self.assertEqual((len(code), paired), (16, False))
            self.assertEqual(tv.load_code(folder), (code, False))
            tv.mark_paired(folder)
            self.assertEqual(tv.load_code(folder), (code, True))
            pathlib.Path(folder, "code").unlink()
            self.assertFalse(tv.load_code(folder)[1])
            tv.mark_paired(home + "/nowhere")   # not a reason to stop


class Power(unittest.TestCase):
    """A TV on a wire: what is sent to it, and what it says."""

    def setUp(self):
        self.tv, self.station, self.on, self.sent = tv.Tv("/dev/cec0", (0, 0)), tv.Station(KEY, 91, 25), False, []
        self.station.live_at = 0

        def cec(*args):
            if "--give-device-power-status" in args:
                return "" if self.on is None else "pwr-state: %s (0x00)" % ("on" if self.on else "standby")
            self.sent.append(args[-1].split("=")[0])
            self.on = True if args[-1] == "--image-view-on" else self.on
            return "\tPhysical Address           : 2.0.0.0\n"
        self.tv.cec = cec

    def news(self, at):
        self.station.news = self.station.live_at = at
        self.tv.step(self.station, at)

    def test_wakes_for_news_and_sleeps_when_quiet(self):
        self.news(100)
        self.assertEqual((self.sent, self.tv.address), (["--image-view-on", "phys-addr"], "2.0.0.0"))
        self.tv.step(self.station, 100 + tv.IDLE - 1)
        self.assertTrue(self.tv.picture)
        self.tv.step(self.station, 100 + tv.IDLE)
        self.assertEqual((self.sent[-1], self.tv.picture), ("--standby", False))
        for self.on, at, picture in ((None, 2000, False), (True, 2040, True)):   # off, then on by remote
            self.tv.step(self.station, at)
            self.assertEqual(self.tv.picture, picture)

    def test_wakes_a_tv_that_sleeps_too_deeply_to_answer(self):
        self.news(100)
        self.tv.step(self.station, 100 + tv.IDLE)
        self.on, self.sent[:] = None, []
        self.news(5000)
        self.assertEqual(self.sent, ["--image-view-on", "phys-addr"])

    def test_the_address_of_an_unplugged_tv_is_not_used(self):
        self.tv.locate("\tPhysical Address           : f.f.f.f\n")
        self.assertEqual(self.tv.address, "1.0.0.0")

    def test_leaves_a_tv_alone_that_someone_watches(self):
        self.on = True
        self.news(100)
        self.tv.step(self.station, 5000)
        self.assertEqual(self.sent, [])
        self.on = False
        self.news(6000)
        self.tv.hear(["Received from TV to all (0 to 15): ROUTING_CHANGE (0x80):\n", "\torig-phys-addr: 2.0.0.0\n", "\tnew-phys-addr: 3.0.0.0\n"])
        self.tv.step(self.station, 6000 + tv.IDLE)
        self.assertEqual((self.sent[2:], self.tv.picture), ([], True), "another input is on screen")
        self.on = False
        self.news(9000)
        self.tv.hear(["Received from TV to all (0 to 15): STANDBY (0x36)\n"])
        self.on = True
        self.tv.step(self.station, 9000 + tv.IDLE)
        self.assertNotIn("--standby", self.sent, "switched off and on again by hand")


class Install(unittest.TestCase):
    def test_a_second_install_restarts_the_service_with_the_new_options(self):
        with tempfile.TemporaryDirectory() as home:
            calls = []

            def systemctl(*args):
                calls.append(args)
                return unittest.mock.Mock(returncode=0, stdout={"is-active": self.state}.get(args[0], ""), stderr="")
            with unittest.mock.patch.multiple(tv, LIB=home + "/lib", UNIT=home + "/unit", need_root=lambda: None, systemctl=systemctl,
                                              pick_font=lambda *_: ("font", 91), make_font=lambda *_: None), \
                    unittest.mock.patch.object(tv.time, "sleep"), unittest.mock.patch("builtins.print"), \
                    unittest.mock.patch.object(tv.sys, "argv", ["x", "install", "--tv-power", "--cec-device", "/dev/cec1"]):
                self.state = "active\n"
                tv.main()
                self.assertLess(calls.index(("enable", "vibefax-tv.service")), calls.index(("disable", "getty@tty1.service")))
                self.assertLess(calls.index(("disable", "getty@tty1.service")), calls.index(("restart", "vibefax-tv.service")))
                self.assertIn("--tv-power --cec-device /dev/cec1", pathlib.Path(home, "unit").read_text())
                self.state = "activating\n"
                with self.assertRaisesRegex(SystemExit, "journalctl"):
                    tv.main()


class Drawing(unittest.TestCase):
    def test_card_fits(self):
        for cols, rows in ((60, 20), (91, 25), (137, 38), (200, 70)):
            for paired in (True, False):
                frame = tv.card(cols, rows, "0123456789ABCDEF", 8100, paired, "192.168.1.20")
                self.assertEqual((len(frame), {len(r) for r in frame}), (rows, {cols}))
                text = "\n".join("".join(c[0] for c in r) for r in frame)
                self.assertEqual("/p100 tv 192.168.1.20 0123-4567-89AB-CDEF" in text, not paired)

    def test_hours(self):
        self.assertEqual(tv.hours("23-8"), (23, 8))
        with self.assertRaises(Exception):
            tv.hours("25-8")


if __name__ == "__main__":
    unittest.main()
