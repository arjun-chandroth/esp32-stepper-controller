import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVoiceCommand } from "../dashboard/voice-command.mjs";

test("recognizes spoken and numeric speeds without rounding", () => {
  assert.deepEqual(parseVoiceCommand("Go 97 pulses per second clockwise direction."), { type: "run", rate: 97 });
  assert.deepEqual(parseVoiceCommand("go ninety-seven pulses per second counter-clockwise"), { type: "run", rate: -97 });
  assert.deepEqual(parseVoiceCommand("run at one thousand nine hundred and ninety-seven pulses per second anticlockwise"), { type: "run", rate: -1997 });
  assert.deepEqual(parseVoiceCommand("go 2,000 pulses per second clockwise"), { type: "run", rate: 2000 });
  assert.deepEqual(parseVoiceCommand("go fifty pulses per second clockwise"), { type: "run", rate: 50 });
});

test("accepts explicit stop phrases", () => {
  for (const phrase of ["stop", "Stop motor.", "stop the motor"]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: "stop" });
  }
});

test("rejects invalid, partial and contradictory commands", () => {
  for (const phrase of [
    "97 pulses per second clockwise",
    "go 97 pulses per second",
    "go 49 pulses per second clockwise",
    "go 2001 pulses per second clockwise",
    "go -97 pulses per second clockwise",
    "go 97.5 pulses per second clockwise",
    "go 97 pulses per second clockwise or counterclockwise",
    "don't go 97 pulses per second clockwise",
    "stop and go 97 pulses per second clockwise",
    "go ninety nineteen pulses per second clockwise",
  ]) assert.equal(parseVoiceCommand(phrase), null, phrase);
});

test("accepts natural and digit-by-digit forms across the full speed range", () => {
  for (const [words, rate] of [
    ["one hundred and fifty", 150],
    ["one fifty", 150],
    ["one five zero", 150],
    ["one oh five", 105],
    ["two three seven", 237],
    ["five hundred", 500],
    ["one thousand two hundred and fifty", 1250],
    ["one nine nine nine", 1999],
    ["two thousand", 2000],
  ]) {
    assert.deepEqual(parseVoiceCommand(`go ${words} pulses per second counter clockwise direction`), { type: "run", rate: -rate });
  }
  for (let rate = 50; rate <= 2000; rate++) {
    assert.deepEqual(parseVoiceCommand(`run at ${rate} pulses per second clockwise`), { type: "run", rate });
  }
});
