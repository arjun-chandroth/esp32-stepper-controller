import { parseVoiceCommand } from "./voice-command.mjs";

const toggle = document.getElementById("voice-toggle");
const status = document.getElementById("voice-status");
const transcript = document.getElementById("voice-transcript");
const form = document.getElementById("controls");
const run = document.getElementById("run");
const stop = document.getElementById("stop");
const supported = Boolean(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode);
let active;

function disableVoice(message = "Voice is off.") {
  const session = active;
  active = undefined;
  toggle.textContent = "Enable voice";
  toggle.setAttribute("aria-pressed", "false");
  status.textContent = message;
  if (!session) return;
  session.abort.abort();
  session.stream?.getTracks().forEach(track => track.stop());
  if (session.context) void session.context.close().catch(() => {});
}

async function transcribe(session, audio) {
  if (active !== session || session.decoding || run.disabled) return;
  session.decoding = true;
  status.textContent = "Recognizing command locally…";
  try {
    const response = await fetch("/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: audio,
      signal: session.abort.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { text, confidence } = await response.json();
    if (active !== session || run.disabled) return;
    transcript.textContent = text ? `Heard: “${text}”` : "";
    const command = parseVoiceCommand(text);
    if (command?.type === "stop") {
      stop.click();
      status.textContent = "Stop sent. Voice is off.";
    } else if (!command || confidence < 0.65) {
      status.textContent = "Command unclear. Say “go,” a speed from 50 to 2,000, “pulses per second,” and a direction.";
    } else {
      document.getElementById("speed").value = String(Math.abs(command.rate));
      document.getElementById("speed-value").value = String(Math.abs(command.rate));
      document.getElementById("direction").value = command.rate > 0 ? "1" : "-1";
      form.requestSubmit(run);
      status.textContent = `Sent: ${Math.abs(command.rate)} pulses/s ${command.rate > 0 ? "clockwise" : "counterclockwise"}. Listening…`;
    }
  } catch {
    if (active === session) disableVoice("Local recognition server is unavailable. Reload the dashboard after restarting it.");
  } finally {
    session.decoding = false;
  }
}

toggle.addEventListener("click", async () => {
  if (active) {
    disableVoice();
    return;
  }
  if (!supported || run.disabled) return;

  const session = { abort: new AbortController() };
  active = session;
  toggle.textContent = "Disable voice";
  toggle.setAttribute("aria-pressed", "true");
  status.textContent = "Starting microphone…";
  transcript.textContent = "";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    if (active !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    session.context = new AudioContext({ sampleRate: 16000 });
    await session.context.audioWorklet.addModule("microphone.js");
    if (active !== session) return;
    const mic = session.context.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(session.context, "command-microphone");
    worklet.port.onmessage = event => void transcribe(session, event.data);
    mic.connect(worklet).connect(session.context.destination);
    await session.context.resume();
    if (active === session) status.textContent = "Listening locally. Pause briefly after each command.";
  } catch (error) {
    if (active === session) disableVoice(error.name === "NotAllowedError" ?
      "Microphone access was denied. Allow access and enable voice again." :
      "Could not start the microphone. Check your input device and reload.");
  }
});

function updateAvailability() {
  toggle.disabled = !supported || run.disabled;
  if (run.disabled && active) disableVoice("Voice is off. Reconnect the controller to use it.");
}
document.addEventListener("stepper-ready", updateAvailability);
stop.addEventListener("click", () => {
  if (active) disableVoice();
});
updateAvailability();
if (!supported) status.textContent = "This browser cannot capture local audio. Open the dashboard in desktop Chrome.";
