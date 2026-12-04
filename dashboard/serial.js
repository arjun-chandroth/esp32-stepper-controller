"use strict";

const byId = (id) => document.getElementById(id);
const connect = byId("connect");
const run = byId("run");
const stop = byId("stop");
const speed = byId("speed");
const encoder = new TextEncoder();
let connection;

function setReady(ready) {
  run.disabled = !ready;
  stop.disabled = !ready;
  document.dispatchEvent(new Event("stepper-ready"));
}

function showState(target, actual) {
  byId("rate").textContent = Math.abs(actual).toLocaleString();
  const direction = (rate) => rate > 0 ? "clockwise" : "counterclockwise";
  byId("target").textContent = target === 0 ? "Motor stopped" :
    `Target: ${Math.abs(target).toLocaleString()} pulses/s ${direction(target)}` +
      (actual ? ` · Output ${direction(actual)}` : " · Driver paused");
}

function send(session, command) {
  return session.writer.write(encoder.encode(command + "\n"));
}

async function readReplies(session) {
  const decoder = new TextDecoder();
  let pending = "";
  while (!session.closing) {
    const { value, done } = await session.reader.read();
    if (done || session.closing) break;
    pending += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = pending.indexOf("\n")) !== -1) {
      const line = pending.slice(0, newline).trim();
      pending = pending.slice(newline + 1);
      const state = /^STATE (-?\d+) (-?\d+)$/.exec(line);
      if (state) {
        session.lastReply = performance.now();
        byId("status").textContent = "Controller online";
        setReady(true);
        showState(Number(state[1]), Number(state[2]));
      } else if (line.startsWith("ERR ")) {
        byId("status").textContent = line.slice(4);
      }
    }
    if (pending.length > 512) pending = "";
  }
}

async function close(session, message, sendStop = false) {
  if (session.closing) return;
  session.closing = true;
  clearInterval(session.heartbeat);
  setReady(false);
  connect.disabled = true;
  byId("status").textContent = message;
  byId("rate").textContent = "—";
  byId("target").textContent = "No controller status.";
  try {
    if (sendStop) await send(session, "STOP");
  } catch {
    // With no heartbeats, the controller times out.
  } finally {
    await session.reader.cancel().catch(() => {});
    await session.readTask.catch(() => {});
    session.reader.releaseLock();
    session.writer.releaseLock();
    await session.port.close().catch(() => {});
    connection = undefined;
    connect.textContent = "Connect USB";
    connect.disabled = false;
  }
}

function heartbeat(session) {
  if (session.closing) return;
  if (performance.now() - session.lastReply > 2000) {
    void close(session, "Controller stopped responding. Reconnect to try again.");
    return;
  }
  // Avoid queuing heartbeats if the serial write stalls.
  if (session.sendingHeartbeat) return;
  session.sendingHeartbeat = true;
  void send(session, "PING")
    .catch(() => close(session, "Serial connection lost"))
    .finally(() => { session.sendingHeartbeat = false; });
}

connect.addEventListener("click", async () => {
  if (connection) {
    await close(connection, "Disconnected", true);
    return;
  }
  connect.disabled = true;
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    const session = {
      port,
      reader: port.readable.getReader(),
      writer: port.writable.getWriter(),
      lastReply: performance.now(),
    };
    connection = session;
    connect.textContent = "Disconnect";
    byId("status").textContent = "Waiting for controller…";
    session.readTask = readReplies(session);
    void session.readTask.then(
      () => close(session, "Serial connection lost"),
      () => close(session, "Serial connection lost"),
    );
    session.heartbeat = setInterval(() => heartbeat(session), 250);
    heartbeat(session);
  } catch (error) {
    byId("status").textContent = error.name === "NotFoundError" ?
      "No serial port selected" : `Could not open serial port. ${error.message}`;
  } finally {
    connect.disabled = false;
  }
});

function command(message) {
  const session = connection;
  if (session && !session.closing) {
    void send(session, message).catch(() => close(session, "Serial connection lost"));
  }
}

byId("controls").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!run.disabled) command(`RUN ${Number(speed.value) * Number(byId("direction").value)}`);
});
stop.addEventListener("click", () => command("STOP"));
speed.addEventListener("input", () => { byId("speed-value").value = speed.value; });

if (!("serial" in navigator)) {
  connect.disabled = true;
  byId("status").textContent = "Open this dashboard on localhost in desktop Chrome or Edge.";
}
