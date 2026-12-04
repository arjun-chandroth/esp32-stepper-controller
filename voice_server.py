"""Serve the dashboard and transcribe short PCM clips on the local computer."""
import argparse
import json
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

from vosk import KaldiRecognizer, Model, SetLogLevel

ROOT = Path(__file__).resolve().parent
SAMPLE_RATE = 16000
MAX_BYTES = SAMPLE_RATE * 2 * 10
HOSTS = {"localhost:8001", "127.0.0.1:8001"}

SMALL = ("", *"one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split())
TENS = ("", "", *"twenty thirty forty fifty sixty seventy eighty ninety".split())


def number_words(number):
    if number < 20:
        return SMALL[number]
    if number < 100:
        return f"{TENS[number // 10]} {SMALL[number % 10]}".strip()
    if number < 1000:
        return f"{SMALL[number // 100]} hundred {number_words(number % 100)}".strip()
    return f"{SMALL[number // 1000]} thousand {number_words(number % 1000)}".strip()


def rate_phrases(number):
    canonical = number_words(number)
    variants = {canonical}
    head, _, tail = canonical.partition(" hundred ")
    if tail:
        variants.add(f"{head} hundred and {tail}")
    head, _, tail = canonical.partition(" thousand ")
    if tail and number % 1000 < 100:
        variants.add(f"{head} thousand and {tail}")
    if 110 <= number <= 999 and number % 100 >= 10:
        variants.add(f"{SMALL[number // 100]} {number_words(number % 100)}")
    digits = str(number)
    variants.add(" ".join(SMALL[int(digit)] or "zero" for digit in digits))
    if "0" in digits:
        variants.add(" ".join(SMALL[int(digit)] or "oh" for digit in digits))
    return variants


def command_grammar():
    commands = ["[unk]", "stop", "stop motor", "stop the motor"]
    for number in range(50, 2001):
        for phrase in sorted(rate_phrases(number)):
            for direction in ("clockwise", "counter clockwise", "anti clockwise"):
                commands.append(f"go {phrase} pulses per second {direction}")
    for direction in ("clockwise", "counter clockwise", "anti clockwise"):
        commands.append(f"pulses per second {direction} direction")
        for number in range(50, 2001):
            suffix = f"{number_words(number)} pulses per second {direction}"
            commands.extend(f"{prefix} {suffix}" for prefix in ("go at", "run", "run at"))
    return json.dumps(commands)


class VoiceHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "dashboard"), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != "/transcribe":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        host = self.headers.get("Host")
        if host not in HOSTS or self.headers.get("Origin") != f"http://{host}":
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if self.headers.get_content_type() != "application/octet-stream":
            self.send_error(HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BYTES or length % 2:
            self.send_error(HTTPStatus.BAD_REQUEST, "Expected a short 16-bit PCM clip")
            return

        self.connection.settimeout(5)
        audio = self.rfile.read(length)
        if len(audio) != length:
            self.send_error(HTTPStatus.BAD_REQUEST, "Incomplete audio")
            return
        with self.server.recognizer_lock:
            recognizer = self.server.recognizer
            try:
                complete = recognizer.AcceptWaveform(audio)
                result = json.loads(recognizer.Result() if complete else recognizer.FinalResult())
            finally:
                recognizer.Reset()
        words = result.get("result", [])
        confidence = sum(word["conf"] for word in words) / len(words) if words else 0
        body = json.dumps({"text": result.get("text", ""), "confidence": confidence}).encode()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=ROOT / ".models/vosk-model-small-en-in-0.4")
    args = parser.parse_args()
    if not args.model.is_dir():
        parser.error(f"Model directory missing: {args.model}")
    SetLogLevel(-1)
    model = Model(str(args.model))
    with ThreadingHTTPServer(("127.0.0.1", 8001), VoiceHandler) as server:
        server.recognizer = KaldiRecognizer(model, SAMPLE_RATE, command_grammar())
        server.recognizer.SetWords(True)
        server.recognizer_lock = Lock()
        print("Voice dashboard ready at http://localhost:8001/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
