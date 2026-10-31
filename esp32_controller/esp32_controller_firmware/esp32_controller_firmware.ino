/*
 * Reality Detector — ESP32 Controller Firmware
 * =============================================
 * Board  : ESP32 DevKitC / WROOM-32
 * Model  : speech-en-bn-recovery-01  (speech_model_data.h)
 * DSP    : audio16k-logmel40-480-320-v1  (speech_dsp_data.h)
 *
 * Input pipeline (analog mic path):
 *   Analog sound sensor → GPIO 34 → analogRead() → 16kHz PCM16 mono →
 *   /32768 → Hann(480)/hop320/FFT512 →
 *   40 mel bins 80–7600Hz → ln(max(x,1e-6)) → normalize(µ=−4.600,σ=5.127) →
 *   INT8 quant(scale=0.018117,zp=−29) → [1,49,40,1] → TFLite → speech score
 *
 * Output thresholds : speech ≥ 0.43, non_speech ≤ 0.23, else uncertain
 *
 * Wiring (matches breadboard diagram):
 *   GPIO 16 (RX2) ← ESP32-CAM GPIO 1 (U0T)
 *   GPIO 17 (TX2) → ESP32-CAM GPIO 3 (U0R)
 *   GPIO 34       ← Analog sound sensor OUT  (3.3 V VCC, input-only pin)
 *   GPIO 22 (SCL) → OLED SSD1306 SCL  (NEW)
 *   GPIO 21 (SDA) → OLED SSD1306 SDA  (NEW)
 *   GPIO 33       ← Button (other terminal → GND, INPUT_PULLUP)
 *   GPIO 27       → LED anode (via 330 Ω)
 *   GPIO 32       → 1 kΩ → NPN base → Buzzer+ ; NPN emitter → GND
 *
 * Dependencies (Arduino Library Manager):
 *   - ESP32 Arduino core ≥ 2.0.0
 *   - TensorFlow Lite Micro for Arduino
 *   - ArduinoJson ≥ 7.0 (for JSON building/parsing)
 *   - arduinoFFT ≥ 2.0 (for RFFT power spectrum)
 *   - Adafruit SSD1306 + Adafruit GFX Library  (NEW)
 *
 * Build: Arduino IDE → Board: ESP32 Dev Module, PSRAM: disabled (model fits in
 * DRAM) Partition: "Default 4MB with spiffs" Flash size: 4MB, CPU: 240MHz
 *
 * NOTE: Sound sensor VCC must be 3.3 V only.
 *       5 V can push OUT above 3.3 V and damage GPIO 34.
 */

#include <Adafruit_GFX.h>     // Adafruit GFX core
#include <Adafruit_SSD1306.h> // SSD1306 OLED driver
#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h> // I²C for OLED
#include <arduinoFFT.h>
#include <math.h>
#include <string.h>

// TFLite Micro
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"

// Frozen speech model (copy from models/speech/)
#include "speech_dsp_data.h"
#include "speech_model_data.h"

// ─── DATA STRUCTURES (Declared early for Arduino prototype generation)
// ─────────
struct SpeechResult {
  bool ok;
  float speech_score;
  float non_speech_score;
  int8_t raw_speech;
  int8_t raw_non_speech;
  String observation; // "detected" | "not_detected" | "uncertain" |
                      // "unable_to_assess"
  uint32_t inference_ms;
};

struct RemoteCommand {
  bool available;
  String command_id;
  String type;
  bool want_vision;
  bool want_audio;
};

struct CamEvent {
  bool valid;
  String event_type; // "person_check" | "heartbeat" | "error"
  String check_id;
  String observation;
  float score;
  int8_t raw0;
  int8_t raw1;
  uint32_t inference_ms;
};

// ─── USER CONFIGURATION
// ────────────────────────────────────────────────────────
#define WIFI_SSID "pokeguy"
#define WIFI_PASSWORD "9092215024"
#define DEVICE_ID "fixture-001"
#define DEVICE_BEARER_TOKEN "Dlg1q8JZoXe920lqDvqX3mCEbvoKV3fE4RxUZrDhsjY"
#define API_BASE_URL "http://10.72.46.202:8000"

// Set to 1 to skip TLS certificate verification (development only)
#define INSECURE_TLS 1

// Polling interval for remote commands (ms)
#define CMD_POLL_INTERVAL_MS 5000
#define HEARTBEAT_INTERVAL_MS 10000

// ─── PIN DEFINITIONS & OLED CONFIGURATION
// ────────────────────────────────────── Analog sound sensor (replaces I2S
// INMP441 — GPIO 25/26 no longer used)
#define MIC_ANALOG_PIN                                                         \
  34 // GPIO 34 — input-only, analog sound sensor OUT (3.3V ONLY!)

// OLED Display Configuration:
// Set OLED_IS_SPI to 1 for 6-pin OLED modules (GND, VCC, SCL/CLK/D0,
// SDA/MOSI/D1, RES/RST, DC) Set OLED_IS_SPI to 0 for 4-pin OLED modules (GND,
// VCC, SCL, SDA)
#define OLED_IS_SPI 1

#define OLED_WIDTH 128
#define OLED_HEIGHT 64

#if OLED_IS_SPI
// 6-pin OLED Pinout:
// Pin 1: GND → GND rail
// Pin 2: VCC → 3.3V rail
// Pin 3: SCL / SCK / D0 → GPIO 22
// Pin 4: SDA / MOSI / D1 → GPIO 21
// Pin 5: RES / RST → GPIO 19
// Pin 6: DC → GPIO 18
#define OLED_CLK_PIN 22
#define OLED_MOSI_PIN 21
#define OLED_RESET_PIN 19
#define OLED_DC_PIN 18
#define OLED_CS_PIN -1 // Grounded internally on 6-pin breakout boards

static Adafruit_SSD1306 display(OLED_WIDTH, OLED_HEIGHT, OLED_MOSI_PIN,
                                OLED_CLK_PIN, OLED_DC_PIN, OLED_RESET_PIN,
                                OLED_CS_PIN);
#else
// 4-pin I2C OLED Pinout:
// Pin 1: GND → GND rail
// Pin 2: VCC → 3.3V rail
// Pin 3: SCL → GPIO 22
// Pin 4: SDA → GPIO 21
#define OLED_SDA_PIN 21
#define OLED_SCL_PIN 22
#define OLED_RESET -1
#define OLED_I2C_ADDR 0x3C

static Adafruit_SSD1306 display(OLED_WIDTH, OLED_HEIGHT, &Wire, OLED_RESET);
#endif

// Control pins
#define BUTTON_PIN 33
#define LED_PIN 27
#define BUZZER_PIN 32

// UART to ESP32-CAM
#define UART_CAM_RX 16
#define UART_CAM_TX 17

// ─── AUDIO / DSP CONSTANTS
// ─────────────────────────────────────────────────────
static const int kSampleRateHz = 16000;
static const int kSamples = 16000; // 1 second
static const int kFrameLen = 480;
static const int kHopLen = 320;
static const int kFftLen = 512;
static const int kFftBins = 257; // kFftLen/2 + 1
static const int kMelBins = 40;
static const int kFrames = 49;
static const float kLogFloor = 1e-6f;
static const float kNormMean = -4.600073076754971f;
static const float kNormStd = 5.1266819829662875f;

// ─── MODEL CONSTANTS
// ───────────────────────────────────────────────────────────
static const float kSpeechInputScale = 0.018116584047675133f;
static const int kSpeechInputZeroPoint = -29;
static const float kOutputScale = 0.00390625f;
static const int kOutputZeroPoint = -128;
static const int kSpeechScoreIndex = 1;
static const float kUncertainLow = 0.23f;
static const float kUncertainHigh = 0.43f;

// TFLite arena — speech model is 14KB; 32KB dynamically allocated on heap to
// avoid static DRAM overflow
constexpr int kTensorArenaSize = 32 * 1024;
static uint8_t *tensor_arena = nullptr;

static const tflite::Model *speech_model_ptr = nullptr;
static tflite::MicroInterpreter *speech_interp_ptr = nullptr;
static TfLiteTensor *speech_input_tensor = nullptr;

// ─── OLED DISPLAY
// ──────────────────────────────────────────────────────────────
static bool oled_available = false;

bool init_oled() {
#if OLED_IS_SPI
  if (!display.begin(SSD1306_SWITCHCAPVCC)) {
    Serial.println("{\"level\":\"error\",\"msg\":\"6-pin SPI OLED failed to "
                   "init. Check wiring (D0=22, D1=21, RES=19, DC=18)!\"}");
    return false;
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("Reality Detector");
  display.println("Booting (SPI)...");
  display.display();
  Serial.println("{\"level\":\"info\",\"msg\":\"6-pin SPI OLED initialized "
                 "successfully\"}");
  return true;
#else
  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  Wire.setClock(100000); // 100 kHz standard mode for breadboard stability

  uint8_t addr = OLED_I2C_ADDR;
  if (!display.begin(SSD1306_SWITCHCAPVCC, addr)) {
    Serial.println("{\"level\":\"warning\",\"msg\":\"OLED not found at 0x3C, "
                   "trying 0x3D...\"}");
    addr = 0x3D;
    if (!display.begin(SSD1306_SWITCHCAPVCC, addr)) {
      Serial.println("{\"level\":\"error\",\"msg\":\"OLED SSD1306 not found at "
                     "0x3C or 0x3D. Check SDA(21)/SCL(22) wiring!\"}");
      return false;
    }
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("Reality Detector");
  display.println("Booting (I2C)...");
  display.display();
  Serial.printf(
      "{\"level\":\"info\",\"msg\":\"I2C OLED initialized at 0x%02X\"}\n",
      addr);
  return true;
#endif
}

// Display up to 4 lines of status text on the OLED
void oled_status(const char *line1, const char *line2 = nullptr,
                 const char *line3 = nullptr, const char *line4 = nullptr) {
  if (!oled_available)
    return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  if (line1) {
    display.println(line1);
  }
  if (line2) {
    display.println(line2);
  }
  if (line3) {
    display.println(line3);
  }
  if (line4) {
    display.println(line4);
  }
  display.display();
}

// Show inference result on OLED with verdict
void oled_result(const String &person_obs, const String &speech_obs,
                 float person_score, float speech_score) {
  if (!oled_available)
    return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("= Reality Detector =");
  display.setCursor(0, 12);
  display.print("Vision: ");
  display.println(person_obs.substring(0, 10));
  display.setCursor(0, 22);
  display.print("Audio:  ");
  display.println(speech_obs.substring(0, 10));
  display.setCursor(0, 36);
  char score_buf[24];
  snprintf(score_buf, sizeof(score_buf), "V:%.2f  A:%.2f", person_score,
           speech_score);
  display.println(score_buf);
  display.setCursor(0, 50);
  if (person_obs == "detected" && speech_obs == "detected") {
    display.println(">> REAL PERSON <<");
  } else if (person_obs == "detected" || speech_obs == "detected") {
    display.println("> Possible person");
  } else if (person_obs == "uncertain" || speech_obs == "uncertain") {
    display.println("  Uncertain...");
  } else {
    display.println("  Clear");
  }
  display.display();
}

// ─── AUDIO BUFFER
// ────────────────────────────────────────────────────────────── Analog read
// gives 12-bit values (0–4095). Map to int16 range for DSP parity. Dynamically
// allocated in setup() to save 32KB of static DRAM (.bss).
static int16_t *audio_buf = nullptr;

// ─── STATE
// ─────────────────────────────────────────────────────────────────────
static uint32_t boot_start_ms = 0;
static uint32_t check_counter = 0;
static char boot_id[40];
static bool busy = false;

// Button debounce
static uint32_t last_button_ms = 0;
static const uint32_t DEBOUNCE_MS = 50;

// ─── LOG QUEUE
// ─────────────────────────────────────────────────────────────────
static uint32_t log_batch_counter = 0;

// ─── DSP HELPERS
// ─────────────────────────────────────────────────────────────── Compute 49×40
// normalized log-mel features into out_features[kFrames][kMelBins] Uses:
//   hann480_coeffs[] from speech_dsp_data.h — 480 float32 periodic Hann
//   coefficients mel_weight_matrix[] from speech_dsp_data.h — 257×40 float32
//   HTK mel matrix (row-major)
void compute_logmel(const int16_t *pcm, float out_features[kFrames][kMelBins]) {
  static double fft_real[kFftLen];
  static double fft_imag[kFftLen];
  ArduinoFFT<double> FFT(fft_real, fft_imag, kFftLen, (double)kSampleRateHz,
                         false);

  for (int frame = 0; frame < kFrames; frame++) {
    int offset = frame * kHopLen;

    // Apply Hann window and fill FFT buffer
    memset(fft_real, 0, sizeof(fft_real));
    memset(fft_imag, 0, sizeof(fft_imag));

    for (int i = 0; i < kFrameLen && (offset + i) < kSamples; i++) {
      float sample = (float)pcm[offset + i] / 32768.0f;
      fft_real[i] = (double)(sample * g_speech_hann[i]);
    }

    // Forward FFT
    FFT.compute(FFT_FORWARD);

    // Power spectrum: real^2 + imag^2 for bins 0..256
    float power[kFftBins];
    for (int b = 0; b < kFftBins; b++) {
      float re = (float)fft_real[b];
      float im = (float)fft_imag[b];
      power[b] = re * re + im * im;
    }

    // Mel filterbank: matrix multiply power[257] ×
    // g_speech_mel_weights[257][40]
    for (int m = 0; m < kMelBins; m++) {
      float mel_val = 0.0f;
      for (int b = 0; b < kFftBins; b++) {
        // g_speech_mel_weights is row-major [257][40]
        mel_val += power[b] * g_speech_mel_weights[b * kMelBins + m];
      }
      // Natural log with floor
      out_features[frame][m] = logf(fmaxf(mel_val, kLogFloor));
    }
  }

  // Normalize with train-partition statistics
  for (int f = 0; f < kFrames; f++) {
    for (int m = 0; m < kMelBins; m++) {
      out_features[f][m] = (out_features[f][m] - kNormMean) / kNormStd;
    }
  }
}

// Quantize normalized features into speech_input_tensor
void quantize_features(const float features[kFrames][kMelBins]) {
  int8_t *dst = speech_input_tensor->data.int8;
  for (int f = 0; f < kFrames; f++) {
    for (int m = 0; m < kMelBins; m++) {
      float q =
          features[f][m] / kSpeechInputScale + (float)kSpeechInputZeroPoint;
      int qi = (int)roundf(q);
      if (qi < -128)
        qi = -128;
      if (qi > 127)
        qi = 127;
      dst[f * kMelBins + m] = (int8_t)qi;
    }
  }
}

// ─── ANALOG MIC CAPTURE
// ──────────────────────────────────────────────────────── Samples GPIO 34 at
// ~16 kHz using a busy-wait timing loop. The analog sound sensor outputs a
// DC-biased signal (centre ~1.65 V ≈ 2048 ADC). DC bias is removed by
// subtracting 2048, then scaled to approximate int16 range.
bool capture_audio() {
  const uint32_t sample_period_us =
      1000000UL / kSampleRateHz; // 62.5 µs @ 16 kHz
  uint32_t t = micros();
  for (int i = 0; i < kSamples; i++) {
    // Busy-wait for next sample slot
    while ((micros() - t) < sample_period_us) { /* spin */
    }
    t += sample_period_us;

    // 12-bit ADC: 0–4095, midpoint ~2048
    int raw = analogRead(MIC_ANALOG_PIN);
    // Remove DC offset, scale to int16 range (×16 gives ≈±32768 for full swing)
    int32_t val = ((int32_t)raw - 2048) * 16;
    if (val > 32767)
      val = 32767;
    if (val < -32768)
      val = -32768;
    audio_buf[i] = (int16_t)val;
  }
  return true;
}

// ─── TFLITE SPEECH MODEL INIT
// ──────────────────────────────────────────────────
bool init_speech_model() {
  speech_model_ptr = tflite::GetModel(g_speech_model);
  if (speech_model_ptr->version() != TFLITE_SCHEMA_VERSION) {
    Serial.printf("{\"level\":\"error\",\"msg\":\"Speech model schema version "
                  "mismatch (model: %d, runtime: %d)\"}\n",
                  (int)speech_model_ptr->version(), TFLITE_SCHEMA_VERSION);
    return false;
  }

  // Register ops for speech-en-bn-recovery-01:
  // Model uses CONV_2D, DEPTHWISE_CONV_2D, MEAN, FULLY_CONNECTED, RELU6
  static tflite::MicroMutableOpResolver<10> resolver;
  resolver.AddConv2D();
  resolver.AddDepthwiseConv2D();
  resolver.AddFullyConnected();
  resolver.AddMean();
  resolver.AddRelu6();
  resolver.AddSoftmax();
  resolver.AddReshape();
  resolver.AddAveragePool2D();
  resolver.AddMaxPool2D();
  resolver.AddQuantize();

  // Allocate tensor arena in PSRAM (if enabled) or internal heap
  if (!tensor_arena) {
    if (psramFound()) {
      tensor_arena = (uint8_t *)ps_malloc(kTensorArenaSize);
    } else {
      tensor_arena = (uint8_t *)malloc(kTensorArenaSize);
    }
  }
  if (!tensor_arena) {
    Serial.println("{\"level\":\"error\",\"msg\":\"Failed to allocate tensor "
                   "arena (out of memory)\"}");
    return false;
  }

  static tflite::MicroInterpreter static_interp(speech_model_ptr, resolver,
                                                tensor_arena, kTensorArenaSize);
  speech_interp_ptr = &static_interp;

  TfLiteStatus alloc_status = speech_interp_ptr->AllocateTensors();
  if (alloc_status != kTfLiteOk) {
    Serial.printf("{\"level\":\"error\",\"msg\":\"Speech AllocateTensors "
                  "failed (status: %d)\"}\n",
                  (int)alloc_status);
    return false;
  }

  speech_input_tensor = speech_interp_ptr->input(0);
  Serial.printf(
      "{\"level\":\"info\",\"msg\":\"Speech arena used: %d bytes\"}\n",
      (int)speech_interp_ptr->arena_used_bytes());
  return true;
}

// ─── SPEECH INFERENCE
// ──────────────────────────────────────────────────────────
SpeechResult run_speech_inference() {
  SpeechResult res{};

  uint32_t cap_start = millis();
  oled_status("Listening...", "Capturing 1s audio");
  if (!capture_audio()) {
    res.ok = false;
    res.observation = "unable_to_assess";
    return res;
  }
  uint32_t cap_end = millis();

  // DSP
  oled_status("Processing...", "Log-mel features");
  static float features[kFrames][kMelBins];
  compute_logmel(audio_buf, features);
  quantize_features(features);

  // Inference
  oled_status("Inferring...", "Speech model");
  uint32_t inf_start = millis();
  if (speech_interp_ptr->Invoke() != kTfLiteOk) {
    res.ok = false;
    res.observation = "unable_to_assess";
    return res;
  }
  uint32_t inf_end = millis();
  res.inference_ms = inf_end - cap_start;

  TfLiteTensor *output = speech_interp_ptr->output(0);
  res.raw_non_speech = output->data.int8[0];
  res.raw_speech = output->data.int8[kSpeechScoreIndex];

  res.non_speech_score =
      ((float)res.raw_non_speech - (float)kOutputZeroPoint) * kOutputScale;
  res.speech_score =
      ((float)res.raw_speech - (float)kOutputZeroPoint) * kOutputScale;

  if (res.speech_score >= kUncertainHigh) {
    res.observation = "detected";
  } else if (res.speech_score <= kUncertainLow) {
    res.observation = "not_detected";
  } else {
    res.observation = "uncertain";
  }

  res.ok = true;
  return res;
}

// ─── API HELPERS
// ───────────────────────────────────────────────────────────────
static WiFiClientSecure tls_client;
static WiFiClient plain_client;
static HTTPClient http;

void api_begin(const String &path) {
  String url = String(API_BASE_URL) + path;
  if (url.startsWith("https://")) {
#if INSECURE_TLS
    tls_client.setInsecure();
#endif
    http.begin(tls_client, url);
  } else {
    http.begin(plain_client, url);
  }
  http.addHeader("Authorization", String("Bearer ") + DEVICE_BEARER_TOKEN);
  http.addHeader("Content-Type", "application/json");
}

// POST heartbeat
void post_heartbeat(bool cam_available, bool mic_available) {
  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["boot_id"] = boot_id;
  doc["firmware_version"] = "refocus-firmware-v1";
  doc["uptime_ms"] = (uint32_t)(millis() - boot_start_ms);
  doc["busy"] = busy;

  auto sensors = doc["sensors"].to<JsonObject>();
  sensors["vision"] = cam_available ? "available" : "unavailable";
  sensors["audio"] = mic_available ? "available" : "unavailable";

  doc["queued_results"] = 0;
  doc["dropped_results"] = 0;

  String body;
  serializeJson(doc, body);

  api_begin("/api/v1/device/heartbeat");
  int code = http.POST(body);
  http.end();

  Serial.printf("{\"level\":\"info\",\"msg\":\"Heartbeat sent\",\"http\":%d}\n",
                code);
}

// POST check result with both person (from CAM UART) and speech observations
void post_check(const String &check_id, const String &origin,
                const String &command_id, uint32_t started_uptime_ms,
                uint32_t completed_uptime_ms, uint32_t total_latency_ms,
                // person
                bool person_ok, const String &person_obs, float person_score,
                uint32_t person_inf_ms, uint32_t vision_win_start,
                uint32_t vision_win_end,
                // speech
                bool speech_ok, const String &speech_obs, float speech_score,
                uint32_t speech_inf_ms, uint32_t audio_win_start,
                uint32_t audio_win_end) {
  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["boot_id"] = boot_id;
  doc["check_id"] = check_id;
  if (command_id.length() > 0) {
    doc["command_id"] = command_id;
  } else {
    doc["command_id"] = nullptr;
  }
  doc["origin"] = origin;
  doc["firmware_version"] = "refocus-firmware-v1";
  doc["policy_version"] = "evidence-v1";
  doc["clock_status"] = "unsynced";
  doc["captured_at_utc"] = nullptr;
  doc["started_uptime_ms"] = started_uptime_ms;
  doc["completed_uptime_ms"] = completed_uptime_ms;
  doc["total_latency_ms"] = total_latency_ms;

  // Vision modality
  auto vision = doc["vision"].to<JsonObject>();
  vision["quality_flags"].to<JsonArray>();
  if (person_ok) {
    vision["capture_status"] = "ok";
    vision["observation"] = person_obs;
    vision["score"] = round(person_score * 10000.0f) / 10000.0f;
    vision["model_version"] = "person-baseline-01";
    vision["preprocessing_version"] = "rgb96-pillow-bilinear-v1";
    vision["window_start_uptime_ms"] = vision_win_start;
    vision["window_end_uptime_ms"] = vision_win_end;
    vision["inference_ms"] = person_inf_ms;
    vision["error_code"] = nullptr;
  } else {
    vision["capture_status"] = "unavailable";
    vision["observation"] = "unable_to_assess";
    vision["score"] = nullptr;
    vision["model_version"] = nullptr;
    vision["preprocessing_version"] = nullptr;
    vision["window_start_uptime_ms"] = nullptr;
    vision["window_end_uptime_ms"] = nullptr;
    vision["inference_ms"] = nullptr;
    vision["error_code"] = "cam_unavailable";
  }

  // Audio modality
  auto audio = doc["audio"].to<JsonObject>();
  audio["quality_flags"].to<JsonArray>();
  if (speech_ok) {
    audio["capture_status"] = "ok";
    audio["observation"] = speech_obs;
    audio["score"] = round(speech_score * 10000.0f) / 10000.0f;
    audio["model_version"] = "speech-en-bn-recovery-01";
    audio["preprocessing_version"] = "audio16k-logmel40-480-320-v1";
    audio["window_start_uptime_ms"] = audio_win_start;
    audio["window_end_uptime_ms"] = audio_win_end;
    audio["inference_ms"] = speech_inf_ms;
    audio["error_code"] = nullptr;
  } else {
    audio["capture_status"] = "unavailable";
    audio["observation"] = "unable_to_assess";
    audio["score"] = nullptr;
    audio["model_version"] = nullptr;
    audio["preprocessing_version"] = nullptr;
    audio["window_start_uptime_ms"] = nullptr;
    audio["window_end_uptime_ms"] = nullptr;
    audio["inference_ms"] = nullptr;
    audio["error_code"] = "audio_unavailable";
  }

  String body;
  serializeJson(doc, body);

  api_begin("/api/v1/device/checks");
  int code = http.POST(body);
  http.end();

  Serial.printf("{\"level\":\"info\",\"msg\":\"Check "
                "posted\",\"check_id\":\"%s\",\"http\":%d}\n",
                check_id.c_str(), code);
}

// Upload a log batch to the API
void post_log_batch(const String &message, const String &level) {
  log_batch_counter++;
  char batch_id[40];
  snprintf(batch_id, sizeof(batch_id), "batch-%lu", log_batch_counter);

  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["device_id"] = DEVICE_ID;
  doc["boot_id"] = boot_id;
  doc["batch_id"] = batch_id;
  doc["firmware_version"] = "refocus-firmware-v1";
  auto entry = doc["entries"].add<JsonObject>();
  entry["uptime_ms"] = (uint32_t)(millis() - boot_start_ms);
  entry["level"] = level;
  entry["message"] = message;

  String body;
  serializeJson(doc, body);

  api_begin("/api/v1/device/logs");
  int code = http.POST(body);
  http.end();
}

// ─── REMOTE COMMAND POLL
// ───────────────────────────────────────────────────────
RemoteCommand poll_command() {
  RemoteCommand cmd{};
  api_begin("/api/v1/device/commands/next");
  int code = http.GET();
  if (code == 200) {
    String payload = http.getString();
    http.end();

    JsonDocument doc;
    if (deserializeJson(doc, payload) == DeserializationError::Ok) {
      cmd.available = true;
      cmd.command_id = doc["command_id"].as<String>();
      cmd.type = doc["type"].as<String>();
      JsonArray mods = doc["modalities"].as<JsonArray>();
      for (JsonVariant m : mods) {
        String mod = m.as<String>();
        if (mod == "vision")
          cmd.want_vision = true;
        if (mod == "audio")
          cmd.want_audio = true;
      }
    }
  } else {
    http.end();
  }
  return cmd;
}

bool ack_command(const String &command_id, const String &status,
                 const String &reason) {
  JsonDocument doc;
  doc["schema_version"] = 1;
  doc["boot_id"] = boot_id;
  doc["status"] = status;
  if (reason.length() > 0) {
    doc["reason_code"] = reason;
  } else {
    doc["reason_code"] = nullptr;
  }

  String body;
  serializeJson(doc, body);

  api_begin(String("/api/v1/device/commands/") + command_id + "/ack");
  int code = http.POST(body);
  String resp = http.getString();
  http.end();

  return (code == 200 || code == 201);
}

// ─── CAMERA UART LISTENER
// ───────────────────────────────────────────────────── Reads JSON lines from
// Serial2 (ESP32-CAM)
static String cam_line_buf;

CamEvent try_read_cam_event() {
  CamEvent ev{};
  while (Serial2.available()) {
    char c = Serial2.read();
    if (c == '\n') {
      JsonDocument doc;
      if (deserializeJson(doc, cam_line_buf) == DeserializationError::Ok) {
        ev.valid = true;
        ev.event_type = doc["event"].as<String>();
        ev.check_id = doc["check_id"] | "";
        ev.observation = doc["observation"] | "unable_to_assess";
        ev.score = doc["score"] | -1.0f;
        ev.inference_ms = doc["inference_ms"] | 0;
        if (!doc["raw_output"].isNull()) {
          ev.raw0 = doc["raw_output"][0].as<int>();
          ev.raw1 = doc["raw_output"][1].as<int>();
        }
      }
      cam_line_buf = "";
    } else {
      cam_line_buf += c;
    }
  }
  return ev;
}

// ─── FEEDBACK
// ──────────────────────────────────────────────────────────────────
void set_led(bool on) { digitalWrite(LED_PIN, on ? HIGH : LOW); }

void beep(int duration_ms = 150) {
  digitalWrite(BUZZER_PIN, HIGH);
  delay(duration_ms);
  digitalWrite(BUZZER_PIN, LOW);
}

void feedback_on_result(const String &person_obs, const String &speech_obs) {
  // Both detected → double beep, LED on
  if (person_obs == "detected" && speech_obs == "detected") {
    set_led(true);
    beep(100);
    delay(80);
    beep(100);
  }
  // Either detected
  else if (person_obs == "detected" || speech_obs == "detected") {
    set_led(true);
    beep(150);
  }
  // Uncertain
  else if (person_obs == "uncertain" || speech_obs == "uncertain") {
    set_led(true);
    beep(50);
    delay(50);
    set_led(false);
  }
  // All clear
  else {
    set_led(false);
  }
}

// ─── PERFORM A FULL CHECK
// ──────────────────────────────────────────────────────
void perform_check(const String &origin, const String &command_id,
                   bool want_vision, bool want_audio) {
  if (busy)
    return;
  busy = true;
  set_led(true);
  oled_status("Checking...", origin.c_str());

  uint32_t started_uptime_ms = (uint32_t)(millis() - boot_start_ms);
  check_counter++;
  String check_id = String(boot_id) + ":" + String(check_counter);

  // Speech inference (analog mic)
  uint32_t audio_win_start = (uint32_t)(millis() - boot_start_ms);
  SpeechResult speech{};
  if (want_audio) {
    speech = run_speech_inference();
  } else {
    speech.ok = false;
    speech.observation = "not_requested";
    speech.speech_score = 0.0f;
  }
  uint32_t audio_win_end = (uint32_t)(millis() - boot_start_ms);

  // Vision result from CAM UART
  uint32_t vision_win_start = started_uptime_ms;
  CamEvent cam_ev = try_read_cam_event();
  uint32_t vision_win_end = (uint32_t)(millis() - boot_start_ms);

  bool person_ok = (cam_ev.valid && cam_ev.observation != "unable_to_assess");
  String person_obs = cam_ev.valid ? cam_ev.observation : "unable_to_assess";
  float person_score = cam_ev.valid ? cam_ev.score : 0.0f;
  uint32_t person_inf = cam_ev.valid ? cam_ev.inference_ms : 0;

  // Update OLED with combined result
  oled_result(person_obs, speech.observation, person_score,
              speech.speech_score);

  uint32_t completed_uptime_ms = (uint32_t)(millis() - boot_start_ms);
  if (completed_uptime_ms <= started_uptime_ms) {
    completed_uptime_ms = started_uptime_ms + 1;
  }
  uint32_t total_latency_ms = completed_uptime_ms - started_uptime_ms;

  if (vision_win_start < started_uptime_ms)
    vision_win_start = started_uptime_ms;
  if (vision_win_end > completed_uptime_ms)
    vision_win_end = completed_uptime_ms;
  if (audio_win_start < started_uptime_ms)
    audio_win_start = started_uptime_ms;
  if (audio_win_end > completed_uptime_ms)
    audio_win_end = completed_uptime_ms;

  post_check(check_id, origin, command_id, started_uptime_ms,
             completed_uptime_ms, total_latency_ms, person_ok, person_obs,
             person_score, person_inf, vision_win_start, vision_win_end,
             speech.ok, speech.observation, speech.speech_score,
             speech.inference_ms, audio_win_start, audio_win_end);

  feedback_on_result(person_obs, speech.observation);

  busy = false;
}

// ─── SETUP
// ─────────────────────────────────────────────────────────────────────
void setup() {
  boot_start_ms = millis();
  snprintf(boot_id, sizeof(boot_id), "boot-ctrl-%lu", boot_start_ms);

  Serial.begin(115200); // Debug / log output
  Serial2.begin(115200, SERIAL_8N1, UART_CAM_RX, UART_CAM_TX);

  Serial.println(
      "{\"level\":\"info\",\"msg\":\"Reality Detector Controller booting\"}");

  // OLED display — I²C on GPIO 21 (SDA) / GPIO 22 (SCL)
  oled_available = init_oled();

  pinMode(LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  // GPIO 34 is input-only — analogRead works without pinMode
  analogReadResolution(12);                          // 12-bit ADC (0–4095)
  analogSetPinAttenuation(MIC_ANALOG_PIN, ADC_11db); // 0–3.3 V full range
  digitalWrite(LED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);

  oled_status("Reality Detector", "Initializing...");

  // Allocate 1-second audio buffer (32KB) dynamically from heap
  if (!audio_buf) {
    audio_buf = (int16_t *)malloc(kSamples * sizeof(int16_t));
  }
  if (!audio_buf) {
    Serial.println("{\"level\":\"error\",\"msg\":\"Failed to allocate audio "
                   "buffer (out of memory)\"}");
    oled_status("ERROR", "Audio buffer", "alloc failed!", "Halting.");
    while (true) {
      delay(1000);
    }
  }

  // Speech model (analog mic — no I2S init needed)
  if (!init_speech_model()) {
    Serial.println(
        "{\"level\":\"error\",\"msg\":\"Speech model init failed — halting\"}");
    oled_status("ERROR", "Speech model", "init failed!", "Halting.");
    while (true) {
      delay(1000);
    }
  }

  // WiFi
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.println("{\"level\":\"info\",\"msg\":\"Connecting to WiFi...\"}");
  oled_status("Reality Detector", "Connecting WiFi...");
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf(
        "{\"level\":\"info\",\"msg\":\"WiFi connected\",\"ip\":\"%s\"}\n",
        WiFi.localIP().toString().c_str());
    oled_status("WiFi OK", WiFi.localIP().toString().c_str());
    post_heartbeat(true, true);
    post_log_batch("Controller initialized", "info");
  } else {
    Serial.println("{\"level\":\"warning\",\"msg\":\"WiFi not connected — API "
                   "unavailable\"}");
    oled_status("WiFi FAILED", "API unavailable", "Local mode only");
  }

  beep(200);
  set_led(true);
  delay(200);
  set_led(false);

  oled_status("Ready!", "Press button or", "wait for remote", "command.");

  Serial.println("{\"level\":\"info\",\"msg\":\"Controller firmware ready\"}");
}

// ─── LOOP
// ──────────────────────────────────────────────────────────────────────
static uint32_t last_hb_ms = 0;
static uint32_t last_poll_ms = 0;
static String active_command_id = "";

void loop() {
  uint32_t now = millis();

  // Read any incoming CAM UART events (passive, always listening)
  try_read_cam_event();

  // ── Physical button ─────────────────────────────────────────────────────
  if (digitalRead(BUTTON_PIN) == LOW) {
    if (now - last_button_ms > DEBOUNCE_MS) {
      last_button_ms = now;
      Serial.println(
          "{\"level\":\"info\",\"msg\":\"Button pressed — triggering check\"}");
      perform_check("button", "", true, true);
    }
  }

  // ── Heartbeat ────────────────────────────────────────────────────────────
  if (now - last_hb_ms >= HEARTBEAT_INTERVAL_MS) {
    last_hb_ms = now;
    if (WiFi.status() == WL_CONNECTED) {
      post_heartbeat(true, true);
    }
  }

  // ── Remote command polling ───────────────────────────────────────────────
  if (now - last_poll_ms >= CMD_POLL_INTERVAL_MS &&
      WiFi.status() == WL_CONNECTED) {
    last_poll_ms = now;
    if (!busy) {
      RemoteCommand cmd = poll_command();
      if (cmd.available && cmd.type == "check") {
        Serial.printf("{\"level\":\"info\",\"msg\":\"Remote command "
                      "received\",\"id\":\"%s\"}\n",
                      cmd.command_id.c_str());

        // Persist and acknowledge
        active_command_id = cmd.command_id;
        bool acked = ack_command(cmd.command_id, "accepted", "");

        if (acked) {
          perform_check("app", cmd.command_id, cmd.want_vision, cmd.want_audio);
          active_command_id = "";
        } else {
          Serial.printf(
              "{\"level\":\"warning\",\"msg\":\"ACK failed for %s\"}\n",
              cmd.command_id.c_str());
          ack_command(cmd.command_id, "failed", "ack_error");
          active_command_id = "";
        }
      }
    }
  }

  delay(10);
}
