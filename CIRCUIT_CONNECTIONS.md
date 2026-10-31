# Reality Detector — Complete Hardware Wiring & Build Guide

This document is the exact, step-by-step assembly manual for building the **Reality Detector** hardware using all components listed in [COMPONENTS.md](COMPONENTS.md), connecting the firmware, and streaming real-time data to both the **Mobile App** and **Web Dashboard**.

---

## 1. Components & Specifications

| # | Component | Description & Pins | Connected Voltage |
|---|-----------|-------------------|-------------------|
| 1 | **ESP32 DevKit** | 30/38-pin WROOM-32 MCU | Powered via Micro USB (5V) |
| 2 | **ESP32-CAM** | AI Thinker OV2640 module | 5V & Common GND |
| 3 | **ESP32-CAM MB** | Micro USB baseboard shield | Used for flashing and clean USB power |
| 4 | **Breadboard** | Power rails: 3.3V (Top Red), GND (Top Blue) | Standard pitch |
| 5 | **Jumper Wires** | M-M, M-F, F-F | — |
| 6 | **Sound Sensor Module** | 3 pins: `OUT`, `GND`, `VCC` | **3.3V ONLY** (⚠️ 5V damages GPIO 34) |
| 7 | **Green LED** | Anode (+) long leg, Cathode (-) short leg | Via 330 Ω resistor to 3.3V logic |
| 8 | **Active Piezo Buzzer** | Red wire (+), Black wire (-) | 3.3V GPIO driven |
| 9 | **0.96" 128×64 OLED** | 6 pins: `GND`, `VCC`, `SCL`/`D0`, `SDA`/`D1`, `RES`, `DC` | **3.3V** |
| 10 | **Tactile Push Button** | 2 pins (Normally Open momentary) | GND logic (Internal pullup) |
| 11 | **Resistors** | 330 Ω (LED), 1 kΩ (spare/pullup) | — |

---

## 2. Complete Breadboard Pin-to-Pin Wiring Table

### Power Rails Setup
1. Connect ESP32 Controller **3V3** pin to the Breadboard **Red (+) Rail** (This is your **3.3V Rail**).
2. Connect ESP32 Controller **GND** pin to the Breadboard **Blue (-) Rail** (This is your **GND Rail**).
3. ⚠️ **COMMON GROUND RULE:** Both the ESP32 Controller and ESP32-CAM **MUST** share the same GND rail.

---

### Component Connections Table

| Component | Component Pin / Wire | Connects To | Breadboard / Wire Type | Critical Notes |
|:---|:---|:---|:---|:---|
| **ESP32-CAM** | `5V` | 5V Power / ESP32-CAM MB USB | M-F or USB | Needs clean 5V (≥500mA peak) |
| | `GND` | Breadboard **GND Rail** | M-F | **Must share ground with controller** |
| | `U0T` (GPIO 1) | ESP32 Controller **GPIO 16** (RX2) | M-F | Cross-connected (CAM TX → Ctrl RX) |
| | `U0R` (GPIO 3) | ESP32 Controller **GPIO 17** (TX2) | M-F | Cross-connected (CAM RX ← Ctrl TX) |
| **Sound Sensor** | `VCC` | Breadboard **3.3V Rail** | M-F | ⚠️ **DO NOT USE 5V** — prevents ADC overvoltage |
| | `GND` | Breadboard **GND Rail** | M-F | Ground connection |
| | `OUT` (Analog) | ESP32 Controller **GPIO 34** | M-F | Input-only ADC pin |
| **0.96" OLED (6-Pin SPI)** | `GND` (Pin 1) | Breadboard **GND Rail** | M-F | Ground |
| | `VCC` (Pin 2) | Breadboard **3.3V Rail** | M-F | 3.3V power |
| | `SCL` / `CLK` / `D0` (Pin 3) | ESP32 Controller **GPIO 22** | M-M | SPI Clock |
| | `SDA` / `MOSI` / `D1` (Pin 4) | ESP32 Controller **GPIO 21** | M-M | SPI Data |
| | `RES` / `RST` (Pin 5) | ESP32 Controller **GPIO 19** | M-M | Reset line |
| | `DC` (Pin 6) | ESP32 Controller **GPIO 18** | M-M | Data / Command select |
| **Push Button** | Terminal 1 | ESP32 Controller **GPIO 33** | M-M | Triggers manual check |
| | Terminal 2 | Breadboard **GND Rail** | M-M | Pulls GPIO 33 to LOW when pressed |
| **Green LED** | Long Leg (Anode +) | 330 Ω Resistor → **GPIO 27** | M-M | Current-limited by 330 Ω |
| | Short Leg (Cathode -) | Breadboard **GND Rail** | M-M | Connect directly to GND rail |
| **Active Buzzer** | Red Wire (+) | ESP32 Controller **GPIO 32** | Direct | Beeps on positive detection |
| | Black Wire (-) | Breadboard **GND Rail** | Direct | Common GND |

---

## 3. Why the 6-Pin OLED Screen Turned White & How It Is Fixed

### The Problem
* Standard 4-pin OLEDs use **I²C** (`GND`, `VCC`, `SCL`, `SDA`).
* A **6-pin OLED** is almost universally an **SPI interface** (`GND`, `VCC`, `CLK/D0`, `MOSI/D1`, `RES/RST`, `DC`).
* When an SPI OLED is connected to I²C code or when `RES` (Reset) and `DC` are left disconnected:
  1. The OLED never receives the software initialization command sequence.
  2. The display controller memory powers up with all display SRAM pixels energized $\rightarrow$ **The screen displays solid white!**

### The Solution (Already updated in `esp32_controller_firmware.ino`)
We added dual-mode support in [esp32_controller_firmware.ino](esp32_controller/esp32_controller_firmware/esp32_controller_firmware.ino):
```cpp
#define OLED_IS_SPI 1  // Set to 1 for 6-pin SPI OLED; set to 0 for 4-pin I2C OLED
```
When `OLED_IS_SPI` is `1`:
* Pin 3 (`D0`/`SCL`) $\rightarrow$ GPIO 22
* Pin 4 (`D1`/`SDA`) $\rightarrow$ GPIO 21
* Pin 5 (`RES`) $\rightarrow$ GPIO 19
* Pin 6 (`DC`) $\rightarrow$ GPIO 18
* Chip Select (`CS`) is handled internally.

Once wired according to the table above, the display immediately clears and shows:
```text
Reality Detector
Booting (SPI)...
```

---

## 4. Software & Firmware Preparation

### 1. Arduino IDE Setup
In Arduino IDE, open **Tools → Manage Libraries** and ensure the following are installed:
* **Adafruit SSD1306**
* **Adafruit GFX Library**
* **ArduinoJson** (version 7.x)
* **arduinoFFT** (version 2.x)
* **TensorFlow Lite Micro for Arduino** (tflite-micro-arduino)

### 2. Uploading to ESP32-CAM
1. Mount the ESP32-CAM module onto the **ESP32-CAM MB Micro USB Download Module**.
2. Connect to your Mac with a Micro USB cable.
3. Open `esp32_cam/esp32_cam_firmware/esp32_cam_firmware.ino`.
4. In Arduino IDE:
   * **Board:** `AI Thinker ESP32-CAM`
   * **Partition Scheme:** `Huge APP (3MB No OTA/1MB SPIFFS)`
   * **PSRAM:** `Enabled`
   * **Port:** `/dev/cu.usbserial-...`
5. Click **Upload**. (If needed, hold down the `IO0` button on the MB board while uploading).

### 3. Uploading to ESP32 Controller
1. Connect the ESP32 Controller board via Micro USB.
2. Open `esp32_controller/esp32_controller_firmware/esp32_controller_firmware.ino`.
3. In Arduino IDE:
   * **Board:** `ESP32 Dev Module`
   * **Partition Scheme:** `Default 4MB with spiffs`
   * **Port:** Select your controller's serial port
4. Click **Upload**.

---

## 5. Live Demonstration: Connecting to Mobile App & Web Dashboard

### Step 1: Start the Backend API Server
Open a terminal in the project root:
```bash
cd /Users/gurunath_m/Downloads/refocus-model-idp-main
export PYTHONPATH=services/api
./.venv/bin/python -m uvicorn refocus_api.main:create_app --factory --host 0.0.0.0 --port 8000
```
> Your Mac's local IP is: **`10.72.46.202`**  
> Verify health check: [http://127.0.0.1:8000/health](http://127.0.0.1:8000/health)

### Step 2: Launch the Web Dashboard (Clinician & Caregiver)
In a second terminal:
```bash
cd /Users/gurunath_m/Downloads/refocus-model-idp-main
pnpm --filter @refocus/web dev
```
Open your browser at: [http://127.0.0.1:5173](http://127.0.0.1:5173)  
* **Clinician Login:** `clinician@refocus.test` / `FoHcgaT2Fin-Cx3gWdemddxoM08OXIsaIyemP5vhu1Q`
* **Caregiver Login:** `caregiver@refocus.test` / `DuPR3WSNyARJp3uJhAkSOcqWOnQeR_qhXz8mydFzwdM`

### Step 3: Launch the Mobile App (Patient)
On your Android phone (connected to the same Wi-Fi `pokeguy`):
1. Open the **re:Focus** app.
2. In the Server URL box, enter:
   ```text
   http://10.72.46.202:8000
   ```
3. Log in with Patient A credentials:
   * **Username:** `patient.a@refocus.test`
   * **Password:** `ztqIzLJgc0G-MJyBowRVbaU-9HzVfppzlWEgGlUT9mc`

### Step 4: Trigger Active Hardware Detections
1. Power the breadboard. The OLED will initialize and show `Reality Detector`.
2. Press the **Tactile Push Button** (GPIO 33).
3. The ESP32 Controller triggers:
   * Camera captures an image and evaluates person presence (`detected` / `not_detected`).
   * Microphone captures 1 second of audio and runs INT8 Speech FFT log-mel model.
   * Active Buzzer beeps and Green LED illuminates if a person/speech is confirmed.
   * The OLED displays the real-time scores for both modalities.
4. The ESP32 Controller posts the check to `http://10.72.46.202:8000/api/v1/device/checks`.
5. **Immediately check your Mobile App and Web Dashboard:**
   * Mobile app's **status ring** and **activity list** update live with the check findings.
   * Clinician dashboard shows the latest assessment under **Patient A**.
