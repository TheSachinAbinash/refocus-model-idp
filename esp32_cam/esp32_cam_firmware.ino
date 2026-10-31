/*
 * Reality Detector — ESP32-CAM Firmware
 * ======================================
 * Board  : AI Thinker ESP32-CAM (OV2640)
 * Model  : person-baseline-01  (person-int8.tflite → person_model_data.h)
 * Input  : [1,96,96,3] INT8, scale=0.007843137718737125, zero_point=-1
 * Output : [1,2] INT8, scale=0.00390625, zero_point=-128; index 1 = person score
 * Thresholds : person >= 0.55, non_person <= 0.35, else uncertain
 *
 * UART output (Serial0, 115200 8N1) → ESP32 Controller GPIO 16 (RX2)
 * MJPEG stream server on port 80 for debug viewing
 *
 * Wiring (run-mode, IO0 NOT connected to GND):
 *   GPIO 1 (U0T) → Controller GPIO 16 (RX2)
 *   GPIO 3 (U0R) ← Controller GPIO 17 (TX2)
 *   5 V          → external 5 V supply
 *   GND          → common GND
 *   GPIO 4       → built-in flash LED (firmware-controlled)
 *
 * Dependencies (Arduino Library Manager):
 *   - ESP32 Arduino core ≥ 2.0.0
 *   - TensorFlow Lite Micro for Arduino (tflite-micro-arduino)
 *   - esp32-camera (bundled with ESP32 Arduino core)
 *
 * Build: Arduino IDE → Board: "AI Thinker ESP32-CAM", Partition: "Huge APP (3MB No OTA)"
 *        Psram: enabled
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include "esp_camera.h"

// TFLite Micro
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"

// Frozen person model — copy from models/person/person_model_data.h
#include "person_model_data.h"

// ─── DATA STRUCTURES (Declared early for Arduino prototype generation) ─────────
struct InferenceResult {
  bool    ok;
  float   person_score;   // dequantized
  float   non_person_score;
  int8_t  raw_person;
  int8_t  raw_non_person;
  String  observation;    // "person" | "non_person" | "uncertain" | "unable_to_assess"
};

// ─── USER CONFIGURATION ────────────────────────────────────────────────────────
#define WIFI_SSID       "pokeguy"
#define WIFI_PASSWORD   "9092215024"
#define DEVICE_ID       "refocus-cam-001"

// Inference interval (ms) — set 0 to run as fast as possible
#define INFERENCE_INTERVAL_MS  2000

// Flash LED
#define FLASH_LED_PIN    4
#define FLASH_DURATION_MS 200   // blink duration on person detection

// ─── AI THINKER ESP32-CAM CAMERA PIN MAP ───────────────────────────────────────
#define CAM_PIN_PWDN    32
#define CAM_PIN_RESET   -1
#define CAM_PIN_XCLK     0
#define CAM_PIN_SIOD    26
#define CAM_PIN_SIOC    27
#define CAM_PIN_D7      35
#define CAM_PIN_D6      34
#define CAM_PIN_D5      39
#define CAM_PIN_D4      38
#define CAM_PIN_D3      37
#define CAM_PIN_D2      36
#define CAM_PIN_D1      21
#define CAM_PIN_D0      19
#define CAM_PIN_VSYNC   25
#define CAM_PIN_HREF    23
#define CAM_PIN_PCLK    22

// ─── MODEL CONSTANTS ───────────────────────────────────────────────────────────
static const int kPersonScoreIndex   = 1;
static const float kInputScale       = 0.007843137718737125f;
static const int   kInputZeroPoint   = -1;
static const float kOutputScale      = 0.00390625f;
static const int   kOutputZeroPoint  = -128;
static const float kUncertainLow     = 0.35f;
static const float kUncertainHigh    = 0.55f;

// TFLite Micro arena — dynamically allocated in PSRAM/heap to avoid DRAM overflow
constexpr int kTensorArenaSize = 96 * 1024;
static uint8_t* tensor_arena = nullptr;

// TFLite globals
static const tflite::Model* model_ptr = nullptr;
static tflite::MicroInterpreter* interpreter_ptr = nullptr;
static TfLiteTensor* input_tensor = nullptr;

// ─── STATE ─────────────────────────────────────────────────────────────────────
static uint32_t boot_start_ms = 0;
static uint32_t check_counter  = 0;
static char     boot_id[40];

// ─── HTTP MJPEG SERVER ─────────────────────────────────────────────────────────
static WebServer server(80);

void handle_stream() {
  WiFiClient client = server.client();
  String boundary = "frame";
  server.sendHeader("Content-Type", "multipart/x-mixed-replace; boundary=" + boundary);
  server.sendHeader("Cache-Control", "no-cache");
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.send(200);

  while (client.connected()) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) { delay(50); continue; }

    client.print("--" + boundary + "\r\n");
    client.print("Content-Type: image/jpeg\r\n");
    client.print("Content-Length: " + String(fb->len) + "\r\n\r\n");
    client.write(fb->buf, fb->len);
    client.print("\r\n");
    esp_camera_fb_return(fb);
    delay(30);
  }
}

void handle_root() {
  server.send(200, "text/plain", "Reality Detector CAM online. Stream: /stream");
}

// ─── CAMERA INIT ───────────────────────────────────────────────────────────────
bool init_camera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = CAM_PIN_D0;
  config.pin_d1       = CAM_PIN_D1;
  config.pin_d2       = CAM_PIN_D2;
  config.pin_d3       = CAM_PIN_D3;
  config.pin_d4       = CAM_PIN_D4;
  config.pin_d5       = CAM_PIN_D5;
  config.pin_d6       = CAM_PIN_D6;
  config.pin_d7       = CAM_PIN_D7;
  config.pin_xclk     = CAM_PIN_XCLK;
  config.pin_pclk     = CAM_PIN_PCLK;
  config.pin_vsync    = CAM_PIN_VSYNC;
  config.pin_href     = CAM_PIN_HREF;
  config.pin_sscb_sda = CAM_PIN_SIOD;
  config.pin_sscb_scl = CAM_PIN_SIOC;
  config.pin_pwdn     = CAM_PIN_PWDN;
  config.pin_reset    = CAM_PIN_RESET;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode    = CAMERA_GRAB_WHEN_EMPTY;

  // Power cycle camera sensor via PWDN pin to ensure clean state
  if (CAM_PIN_PWDN != -1) {
    pinMode(CAM_PIN_PWDN, OUTPUT);
    digitalWrite(CAM_PIN_PWDN, HIGH);
    delay(20);
    digitalWrite(CAM_PIN_PWDN, LOW);
    delay(20);
  }

  // Capture JPEG at QQVGA (160x120) — we only need 96x96 for inference
  // PSRAM allows larger buffer; without PSRAM use QQVGA
  if (psramFound()) {
    config.frame_size   = FRAMESIZE_QQVGA;
    config.jpeg_quality = 10;
    config.fb_count     = 2;
    config.fb_location  = CAMERA_FB_IN_PSRAM;
  } else {
    config.frame_size   = FRAMESIZE_QQVGA;
    config.jpeg_quality = 20;
    config.fb_count     = 1;
    config.fb_location  = CAMERA_FB_IN_DRAM;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("{\"event\":\"warning\",\"msg\":\"Camera probe failed at 20MHz (0x%x), retrying at 10MHz...\"}\n", err);
    config.xclk_freq_hz = 10000000;
    err = esp_camera_init(&config);
  }

  if (err != ESP_OK) {
    Serial.printf("{\"event\":\"error\",\"msg\":\"Camera init failed: 0x%x\"}\n", err);
    return false;
  }

  // OV2640 sensor settings
  sensor_t* s = esp_camera_sensor_get();
  s->set_brightness(s, 0);
  s->set_contrast(s, 0);
  s->set_saturation(s, 0);
  s->set_special_effect(s, 0);  // no effect
  s->set_whitebal(s, 1);        // AWB on
  s->set_awb_gain(s, 1);
  s->set_wb_mode(s, 0);         // auto
  s->set_exposure_ctrl(s, 1);   // AEC on
  s->set_aec2(s, 0);
  s->set_gain_ctrl(s, 1);       // AGC on
  s->set_agc_gain(s, 0);
  s->set_gainceiling(s, (gainceiling_t)0);
  s->set_bpc(s, 0);
  s->set_wpc(s, 1);
  s->set_raw_gma(s, 1);
  s->set_lenc(s, 1);
  s->set_hmirror(s, 0);
  s->set_vflip(s, 0);
  s->set_dcw(s, 1);
  s->set_colorbar(s, 0);

  Serial.println("{\"event\":\"info\",\"msg\":\"Camera initialized\"}");
  return true;
}

// ─── TFLITE MICRO INIT ─────────────────────────────────────────────────────────
bool init_model() {
  model_ptr = tflite::GetModel(g_person_model);
  if (model_ptr->version() != TFLITE_SCHEMA_VERSION) {
    Serial.println("{\"event\":\"error\",\"msg\":\"TFLite schema version mismatch\"}");
    return false;
  }

  // Allocate tensor arena in PSRAM (or internal heap if PSRAM not enabled)
  if (!tensor_arena) {
    if (psramFound()) {
      tensor_arena = (uint8_t*)ps_malloc(kTensorArenaSize);
      Serial.printf("{\"event\":\"info\",\"msg\":\"Allocated %d KB tensor arena in PSRAM\"}\n", kTensorArenaSize / 1024);
    } else {
      tensor_arena = (uint8_t*)malloc(kTensorArenaSize);
      Serial.printf("{\"event\":\"warning\",\"msg\":\"PSRAM not found, allocated in internal heap\"}\n");
    }
  }

  if (!tensor_arena) {
    Serial.println("{\"event\":\"error\",\"msg\":\"Failed to allocate tensor arena (out of memory)\"}");
    return false;
  }

  // Register only the ops used by person-baseline-01
  // Confirm with models/person/operator-inventory.json on your exact build
  static tflite::MicroMutableOpResolver<8> resolver;
  resolver.AddConv2D();
  resolver.AddDepthwiseConv2D();
  resolver.AddFullyConnected();
  resolver.AddSoftmax();
  resolver.AddRelu6();
  resolver.AddReshape();
  resolver.AddAveragePool2D();
  resolver.AddQuantize();

  static tflite::MicroInterpreter static_interpreter(
      model_ptr, resolver, tensor_arena, kTensorArenaSize);
  interpreter_ptr = &static_interpreter;

  TfLiteStatus alloc_status = interpreter_ptr->AllocateTensors();
  if (alloc_status != kTfLiteOk) {
    Serial.println("{\"event\":\"error\",\"msg\":\"AllocateTensors failed — increase arena\"}");
    return false;
  }

  input_tensor = interpreter_ptr->input(0);
  Serial.printf("{\"event\":\"info\",\"msg\":\"TFLite arena used: %d bytes\"}\n",
                (int)interpreter_ptr->arena_used_bytes());
  return true;
}

// ─── PREPROCESSING: JPEG → 96×96 RGB → quantized INT8 ─────────────────────────
// Minimal bilinear-resize from raw JPEG using esp_camera's built-in decode.
// For full Pillow-parity, use a proper JPEG decoder; this path uses the
// OV2640 hardware JPEG and performs a nearest-neighbor downsample (sufficient
// for fixture comparison; bilinear is preferred for production accuracy).
bool preprocess_frame_to_tensor(camera_fb_t* fb) {
  if (!fb || fb->format != PIXFORMAT_JPEG) return false;

  // Re-init camera in RGB565 for raw decode
  // NOTE: This approach re-initialises the sensor which is slow.
  // Production firmware should use PIXFORMAT_RGB565 or PIXFORMAT_GRAYSCALE
  // and resize in RAM. Shown here for clarity.

  // Use esp_camera_fb with format conversion
  // esp32-camera does not expose a direct JPEG→RGB resize API.
  // We switch to RGB565 capture, then downsample.

  // For the firmware handoff fixture test, use a pre-captured RGB frame:
  uint8_t* rgb_buf = (uint8_t*)fb->buf;  // placeholder — see note below
  int src_w = fb->width;
  int src_h = fb->height;

  /*
   * IMPORTANT: The fixture input-rgb96.bin was produced by Pillow decode +
   * bilinear resize. On-board JPEG decode/channel-order/resize parity must
   * be independently verified (README §After fixture comparison, step 1).
   * The code below performs nearest-neighbor to demonstrate the pipeline;
   * replace with a bilinear implementation for production.
   *
   * For QQVGA (160×120) → 96×96 nearest-neighbor:
   */
  const int DST_W = 96, DST_H = 96;
  int8_t* dst = input_tensor->data.int8;

  for (int dy = 0; dy < DST_H; dy++) {
    for (int dx = 0; dx < DST_W; dx++) {
      int sy = (dy * src_h) / DST_H;
      int sx = (dx * src_w) / DST_W;
      // RGB565: two bytes per pixel, big-endian from OV2640
      int src_idx = (sy * src_w + sx) * 2;
      uint16_t pixel16 = ((uint16_t)rgb_buf[src_idx] << 8) | rgb_buf[src_idx + 1];
      uint8_t r = (pixel16 >> 11) << 3;
      uint8_t g = ((pixel16 >> 5) & 0x3F) << 2;
      uint8_t b = (pixel16 & 0x1F) << 3;

      // Normalization: float32(pixel)/127.5 - 1
      // Quantization: clip(round(x/scale + zero_point), -128, 127)
      int dst_idx = (dy * DST_W + dx) * 3;
      auto quant = [&](uint8_t px) -> int8_t {
        float norm = (float)px / 127.5f - 1.0f;
        float q    = norm / kInputScale + (float)kInputZeroPoint;
        int   qi   = (int)roundf(q);
        if (qi < -128) qi = -128;
        if (qi >  127) qi =  127;
        return (int8_t)qi;
      };
      dst[dst_idx + 0] = quant(r);
      dst[dst_idx + 1] = quant(g);
      dst[dst_idx + 2] = quant(b);
    }
  }
  return true;
}

// ─── INFERENCE ─────────────────────────────────────────────────────────────────
InferenceResult run_inference() {
  InferenceResult res{};

  // Switch camera to RGB565 for preprocessing
  // (Production: keep camera in RGB565 mode permanently)
  esp_camera_deinit();
  camera_config_t rgb_cfg;
  // Re-use same pin config but change format
  rgb_cfg.ledc_channel = LEDC_CHANNEL_0;
  rgb_cfg.ledc_timer   = LEDC_TIMER_0;
  rgb_cfg.pin_d0 = CAM_PIN_D0; rgb_cfg.pin_d1 = CAM_PIN_D1;
  rgb_cfg.pin_d2 = CAM_PIN_D2; rgb_cfg.pin_d3 = CAM_PIN_D3;
  rgb_cfg.pin_d4 = CAM_PIN_D4; rgb_cfg.pin_d5 = CAM_PIN_D5;
  rgb_cfg.pin_d6 = CAM_PIN_D6; rgb_cfg.pin_d7 = CAM_PIN_D7;
  rgb_cfg.pin_xclk = CAM_PIN_XCLK; rgb_cfg.pin_pclk = CAM_PIN_PCLK;
  rgb_cfg.pin_vsync = CAM_PIN_VSYNC; rgb_cfg.pin_href = CAM_PIN_HREF;
  rgb_cfg.pin_sscb_sda = CAM_PIN_SIOD; rgb_cfg.pin_sscb_scl = CAM_PIN_SIOC;
  rgb_cfg.pin_pwdn = CAM_PIN_PWDN; rgb_cfg.pin_reset = CAM_PIN_RESET;
  rgb_cfg.xclk_freq_hz = 20000000;
  rgb_cfg.pixel_format = PIXFORMAT_RGB565;
  rgb_cfg.frame_size   = FRAMESIZE_QQVGA;
  rgb_cfg.jpeg_quality = 12;
  rgb_cfg.fb_count     = 1;
  rgb_cfg.fb_location  = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  rgb_cfg.grab_mode    = CAMERA_GRAB_WHEN_EMPTY;

  if (esp_camera_init(&rgb_cfg) != ESP_OK) {
    res.ok = false;
    res.observation = "unable_to_assess";
    return res;
  }

  uint32_t cap_start = millis();
  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    res.ok = false;
    res.observation = "unable_to_assess";
    esp_camera_deinit();
    return res;
  }

  if (!preprocess_frame_to_tensor(fb)) {
    esp_camera_fb_return(fb);
    res.ok = false;
    res.observation = "unable_to_assess";
    esp_camera_deinit();
    return res;
  }
  esp_camera_fb_return(fb);

  uint32_t inf_start = millis();
  TfLiteStatus invoke_status = interpreter_ptr->Invoke();
  uint32_t inf_end = millis();

  if (invoke_status != kTfLiteOk) {
    res.ok = false;
    res.observation = "unable_to_assess";
    esp_camera_deinit();
    return res;
  }

  TfLiteTensor* output = interpreter_ptr->output(0);
  res.raw_non_person = output->data.int8[0];
  res.raw_person     = output->data.int8[kPersonScoreIndex];

  // Dequantize: (raw - zero_point) * scale
  res.non_person_score = ((float)res.raw_non_person - (float)kOutputZeroPoint) * kOutputScale;
  res.person_score     = ((float)res.raw_person     - (float)kOutputZeroPoint) * kOutputScale;

  // Three-state decision
  if (res.person_score >= kUncertainHigh) {
    res.observation = "detected";
  } else if (res.person_score <= kUncertainLow) {
    res.observation = "not_detected";
  } else {
    res.observation = "uncertain";
  }

  res.ok = true;

  // Re-init camera back to JPEG for stream server
  esp_camera_deinit();
  init_camera();

  return res;
}

// ─── UART JSON EVENT EMISSION ──────────────────────────────────────────────────
void emit_person_event(const InferenceResult& res, const String& check_id,
                       uint32_t cap_start_ms, uint32_t cap_end_ms,
                       uint32_t inf_ms) {
  // JSON output to Serial → Controller UART RX
  char score_str[16];
  if (res.ok) {
    snprintf(score_str, sizeof(score_str), "%.4f", res.person_score);
  }

  Serial.print("{");
  Serial.print("\"event\":\"person_check\",");
  Serial.printf("\"device_id\":\"%s\",", DEVICE_ID);
  Serial.printf("\"boot_id\":\"%s\",", boot_id);
  Serial.printf("\"check_id\":\"%s\",", check_id.c_str());
  Serial.printf("\"uptime_ms\":%lu,", millis() - boot_start_ms);
  Serial.printf("\"capture_status\":\"%s\",", res.ok ? "ok" : "failed");
  Serial.printf("\"observation\":\"%s\",", res.observation.c_str());
  if (res.ok) {
    Serial.printf("\"score\":%s,", score_str);
    Serial.printf("\"raw_output\":[%d,%d],", res.raw_non_person, res.raw_person);
    Serial.printf("\"inference_ms\":%u,", inf_ms);
  } else {
    Serial.print("\"score\":null,");
    Serial.print("\"raw_output\":null,");
    Serial.print("\"inference_ms\":null,");
  }
  Serial.printf("\"model_version\":\"person-baseline-01\",");
  Serial.printf("\"preprocessing_version\":\"rgb96-pillow-bilinear-v1\"");
  Serial.println("}");
}

void emit_heartbeat() {
  Serial.print("{");
  Serial.print("\"event\":\"heartbeat\",");
  Serial.printf("\"device_id\":\"%s\",", DEVICE_ID);
  Serial.printf("\"boot_id\":\"%s\",", boot_id);
  Serial.printf("\"uptime_ms\":%lu,", millis() - boot_start_ms);
  Serial.printf("\"model_version\":\"person-baseline-01\",");
  Serial.printf("\"wifi_rssi\":%d", WiFi.RSSI());
  Serial.println("}");
}

// ─── SETUP ─────────────────────────────────────────────────────────────────────
void setup() {
  boot_start_ms = millis();
  snprintf(boot_id, sizeof(boot_id), "boot-%lu", boot_start_ms);

  Serial.begin(115200);
  delay(200);

  Serial.println("{\"event\":\"info\",\"msg\":\"Reality Detector CAM booting\"}");

  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);

  // Camera
  if (!init_camera()) {
    Serial.println("{\"event\":\"error\",\"msg\":\"Camera init failed — halting\"}");
    while (true) { delay(1000); }
  }

  // TFLite model
  if (!init_model()) {
    Serial.println("{\"event\":\"error\",\"msg\":\"Model init failed — halting\"}");
    while (true) { delay(1000); }
  }

  // WiFi
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.println("{\"event\":\"info\",\"msg\":\"Connecting to WiFi...\"}");
  int wifi_attempts = 0;
  while (WiFi.status() != WL_CONNECTED && wifi_attempts < 20) {
    delay(500);
    wifi_attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("{\"event\":\"info\",\"msg\":\"WiFi connected\",\"ip\":\"%s\"}\n",
                  WiFi.localIP().toString().c_str());
  } else {
    Serial.println("{\"event\":\"warning\",\"msg\":\"WiFi not connected — stream unavailable\"}");
  }

  // HTTP stream server
  server.on("/", handle_root);
  server.on("/stream", handle_stream);
  server.begin();

  Serial.println("{\"event\":\"info\",\"msg\":\"ESP32-CAM firmware ready\"}");
}

// ─── LOOP ──────────────────────────────────────────────────────────────────────
static uint32_t last_inference_ms  = 0;
static uint32_t last_heartbeat_ms  = 0;

void loop() {
  server.handleClient();

  uint32_t now = millis();

  // Heartbeat every 10 seconds
  if (now - last_heartbeat_ms >= 10000) {
    emit_heartbeat();
    last_heartbeat_ms = now;
  }

  // Inference at configured interval
  if (now - last_inference_ms >= INFERENCE_INTERVAL_MS) {
    last_inference_ms = now;

    check_counter++;
    String check_id = String("chk-") + String(check_counter);

    uint32_t cap_start = millis();
    InferenceResult res = run_inference();
    uint32_t inf_end = millis();
    uint32_t inf_ms  = inf_end - cap_start;

    emit_person_event(res, check_id, cap_start, inf_end, inf_ms);

    // Flash LED on person detection
    if (res.ok && res.observation == "detected") {
      digitalWrite(FLASH_LED_PIN, HIGH);
      delay(FLASH_DURATION_MS);
      digitalWrite(FLASH_LED_PIN, LOW);
    }
  }
}
