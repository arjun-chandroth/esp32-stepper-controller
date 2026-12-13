# ESP32 stepper controller · USB and voice control

Set the speed and direction of a NEMA 17 stepper motor from a browser, or speak a command to a local speech recogniser. The ESP32 generates the step pulses in hardware using LEDC and drives the motor through an A4988.

[Wiring](#check-your-existing-wiring) · [Setup](#flash-and-launch) · [Voice commands](#voice-commands) · [Troubleshooting](#troubleshooting) · [UART protocol](#uart-protocol)

## From browser to motor

| Stage | What happens |
| --- | --- |
| Input | Use the [dashboard](dashboard/index.html) in desktop Chrome or Edge. The [voice interface](dashboard/voice.mjs) provides an optional second input. |
| Transport | The [serial client](dashboard/serial.js) sends commands over USB to UART0 at 115200 baud. |
| Output | The ESP32 reports the configured pulse rate. The motor runs open-loop, so the display cannot confirm shaft speed or position. |

## Check your existing wiring

Defaults assume a classic ESP32 development board with a USB-to-UART bridge on GPIO1 (TX) and GPIO3 (RX). Edit the pin definitions in [main/stepper.c](main/stepper.c) to match your circuit before flashing.

| A4988 signal | Connection |
| --- | --- |
| STEP | GPIO19 |
| DIR | GPIO18 |
| ENABLE / EN | GPIO27, with a 10 kΩ pull-up to 3.3 V to keep the driver disabled during reset |
| VDD | ESP32 3.3 V logic supply |
| GND | Common ESP32 ground and motor supply negative |
| RESET and SLEEP | Both high at 3.3 V during operation |
| MS1, MS2, MS3 | All at ground for full-step mode |
| VMOT | Separate motor power supply within your carrier's rated range |
| 1A/1B and 2A/2B | One motor winding per output pair, following your carrier's labels |

Power down before rewiring or plugging in the motor. Verify the two winding pairs with an ohmmeter. Follow your carrier's decoupling guidance and fit a bulk capacitor close to VMOT and GND, rated above your supply voltage. Set the driver's current limit using the actual motor's phase-current rating and your carrier's sense-resistor value and thermal rating. NEMA 17 specifies the frame size, so use the motor's own datasheet for its electrical ratings. See the [A4988 datasheet](https://www.allegromicro.com/-/media/files/datasheets/a4988-datasheet.pdf).

## Flash and launch

Clone this repository and open it in VS Code or a terminal. If you already flashed the previous version of this project, you can keep using that firmware with the upgraded dashboard.

```sh
git clone https://github.com/arjun-chandroth/esp32-stepper-controller.git
cd esp32-stepper-controller
```

From this project directory, in an ESP-IDF 5.5 shell:

```sh
idf.py set-target esp32
idf.py -p /dev/ttyUSB0 -b 115200 flash
```

Set up the voice dashboard on Linux:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-voice.txt
mkdir -p .models
curl -fL https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip -o .models/indian-english.zip
python3 -m zipfile -e .models/indian-english.zip .models
.venv/bin/python voice_server.py
```

Install the model and Python package once. To start the dashboard later, run only the last command. The dashboard server listens on the loopback interface and runs voice recognition on this computer without sending audio to an online service.

For manual USB controls alone, you can serve the dashboard without installing the voice dependencies:

```sh
python3 -m http.server 8001 --bind 127.0.0.1 --directory dashboard
```

Replace `/dev/ttyUSB0` with the board's port. Open [the local dashboard](http://localhost:8001) in desktop Chrome for voice and USB serial support. Close any serial monitor, select **Connect USB**, and choose the board. Once it reports **Controller online**, start at 50–100 pulses/s and select **Apply & run**. Apply again to change speed or direction. If the direction labels are reversed for your wiring and viewing side, invert the DIR polarity in `ramp_motor()`.

Speed ranges from 50 to 2,000 STEP pulses/s. RPM = pulses/s × 60 ÷ (motor full steps per revolution × microsteps per full step). At 100 pulses/s a 1.8° motor in full-step mode is commanded to turn at 30 RPM. Actual speed depends on whether the motor can follow the pulses under load.

The firmware ramps speed changes and slows to zero before reversing. **Stop motor** immediately stops pulses and disables the driver, releasing holding torque. Disconnect sends STOP and a 1.5-second firmware timeout also stops and disables the driver if valid commands stop arriving. After a timeout, select **Apply & run** to restart. Keep the dashboard tab active while running because browsers may throttle background timers.

In VS Code, use **Terminal → Run Task → ESP32: Flash firmware**. The task assumes a Linux installation at `~/esp/esp-idf`. If your ESP-IDF is installed elsewhere, update the export script path in `.vscode/tasks.json`.

Use the sun or moon button beside **Connect USB** to switch themes. The dashboard remembers the selection in that browser.

## Voice commands

1. Disconnect the original dashboard or close its tab to free the serial port. Connect to the ESP32 from this dashboard.
2. Select **Enable voice** and allow microphone access in Chrome. Wait for **Listening locally**.
3. Say **“go 97 pulses per second clockwise direction”**. You can also say **“go ninety-seven pulses per second counterclockwise”** or **“stop motor”**. The voice controls use English (India).
4. Check the transcript, the command sent, and the ESP32's reported output. You can still use the speed and direction controls and **Apply & run** at any time.

Voice starts off. Motion commands require a complete phrase, any whole-number speed from 50 to 2,000, and an explicit direction. Say numbers in full (such as “one hundred and fifty”), in common shorthand (“one fifty”), or one digit at a time (“one five zero”). Ambiguous or low-confidence results are ignored when the browser supplies a confidence score. Speech can still be misheard, so check the displayed speed and direction. **Stop motor** and the spoken stop command also turn off the microphone. Pause briefly after each command so the dashboard can detect the end of the phrase.

The browser sends audio only to the local dashboard server. The server uses the [Vosk Indian English model](https://alphacephei.com/vosk/models) and does not save audio. If microphone access is denied, allow it from the browser's site settings or use the manual controls.

Run the parser checks with `node --test tests/voice-command.test.mjs`.

## Troubleshooting

- If the serial port is busy, disconnect the dashboard and close any serial monitor before flashing.
- If the controller is online and reports a nonzero pulse rate but the shaft is still, check the A4988 motor supply, common ground, RESET/SLEEP and ENABLE levels, and the STEP and DIR connections. Turn off motor power before changing wiring.
- If the motor vibrates without turning, start at 50–100 pulses/s and verify the winding pairs and current limit.

## UART protocol

115200 baud, 8 data bits, no parity, one stop bit. Terminate each command with LF or CRLF.

| Command | Effect |
| --- | --- |
| `RUN 100` | Set a target of 100 pulses/s clockwise |
| `RUN -100` | Set a target of 100 pulses/s counterclockwise |
| `STOP` | Stop pulses and disable the driver |
| `PING` | Refresh the connection timeout and request status |

A valid command returns `STATE <signed-target> <signed-output>`. Invalid commands return an error and leave the requested motion state unchanged. A serial client must keep sending PING or another valid command while running.

---

[Arjun Chandroth’s portfolio](https://arjun-chandroth.github.io/portfolio/) · [More engineering projects](https://arjun-chandroth.github.io/portfolio/#projects) · [Contact](https://arjun-chandroth.github.io/portfolio/#contact)
