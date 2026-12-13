/**
 * Titan SISO WiFi solar demo for ESP8266 (NodeMCU) — danphe-web frontend counterpart.
 * Connects as a Titan-Bus TCP node to the danphe-web DevServer (demo TCP 7081)
 * and streams simulated solar registers as 6-byte SISO frames every 2 seconds.
 * Register map (Titan regs, int16 engineering values):
 *   50050 PV voltage V, 50051 PV current A, 50052 Power W, 50053 Battery SOC %,
 *   50054 Grid voltage V, 50055 Temperature C, 50056 Energy Wh, 50057 Setpoint W (writable)
 *
 * Flash (after setting WIFI_SSID / WIFI_PASSWORD / SERVER_HOST below):
 *   arduino-cli compile --fqbn esp8266:esp8266:nodemcuv2 .
 *   arduino-cli upload  --fqbn esp8266:esp8266:nodemcuv2 --port COM4 .
 *
 * Based on D:\titan-bus examples (TitanMicroBus_Arduino.h). Registration uses the
 * 24-byte macro CMD_REGISTER frame, which danphe-web's DolphinServer handles
 * (node registration + ACK). The 4-byte 'TR' ticket from the P2P example is NOT
 * used — danphe-web's stream parser does not handle 'TR' frames.
 */
#include <ESP8266WiFi.h>
#include <math.h>
#include "TitanMicroBus_Arduino.h"

// ── Developer config: set these for your LAN ──────────────────────────────
static const char* WIFI_SSID = "YOUR_WIFI_SSID";
static const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
static const char* SERVER_HOST = "192.168.1.9";   // danphe-web PC LAN IP
static const uint16_t SERVER_TCP_PORT = 7081;     // danphe-web demo TCP (DevServer default: 9091)
static const uint32_t NODE_ID = 300;

#define REG_PV_VOLTAGE   50050
#define REG_PV_CURRENT   50051
#define REG_POWER        50052
#define REG_SOC          50053
#define REG_GRID_VOLTAGE 50054
#define REG_TEMP         50055
#define REG_ENERGY       50056
#define REG_SETPOINT     50057
#define CMD_REGISTER     0x00

WiFiClient client;
TitanArduinoBus titanBus;
static int16_t setpointW = 500;
static unsigned long lastSendMs = 0;

static void onSiso(uint16_t reg, int16_t val) {
  if (reg == REG_SETPOINT) setpointW = val;
}

static void sendReg(uint16_t reg, int16_t val) {
  uint8_t buf[6];
  TitanArduino_PackSISO(reg, val, buf);
  client.write(buf, 6);
}

static void sendSolar(unsigned long nowMs) {
  float t = nowMs / 1000.0f;
  int16_t pvV = (int16_t)(240 + (int)(sinf(t * 0.3f) * 6.0f));
  int16_t pvA = (int16_t)(12 + (int)(sinf(t * 0.22f + 1.0f) * 2.0f));
  if (pvA < 0) pvA = 0;
  int16_t power = (int16_t)(pvV * pvA);
  int16_t soc = (int16_t)(85 + (int)(sinf(t * 0.05f) * 10.0f));
  if (soc < 5) soc = 5;
  if (soc > 100) soc = 100;
  int16_t gridV = (int16_t)(230 + (int)(sinf(t * 0.5f) * 1.0f));
  int16_t temp = (int16_t)(38 + (int)(sinf(t * 0.1f) * 2.0f));
  int16_t energy = (int16_t)((nowMs / 1000UL) / 10UL);

  sendReg(REG_PV_VOLTAGE, pvV);
  sendReg(REG_PV_CURRENT, pvA);
  sendReg(REG_POWER, power);
  sendReg(REG_SOC, soc);
  sendReg(REG_GRID_VOLTAGE, gridV);
  sendReg(REG_TEMP, temp);
  sendReg(REG_ENERGY, energy);
  sendReg(REG_SETPOINT, setpointW);
  client.flush();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH); // LED off (active LOW on NodeMCU)

  TitanArduino_Init(&titanBus, NODE_ID);
  TitanArduino_OnSISO(&titanBus, onSiso);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Connecting WiFi");
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("WiFi OK %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("WiFi FAILED - check SSID/password");
  }
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    delay(1000);
    return;
  }

  if (!client.connected()) {
    if (client.connect(SERVER_HOST, SERVER_TCP_PORT)) {
      uint8_t frame[24];
      uint16_t sz = TitanArduino_Pack(&titanBus, 0, CMD_REGISTER, NULL, 0, frame);
      client.write(frame, sz);
      Serial.println("Connected to Titan TCP Bus, REGISTER announced");
    } else {
      delay(2000);
      return;
    }
  }

  while (client.available()) {
    uint8_t b = (uint8_t)client.read();
    TitanArduino_Feed(&titanBus, &b, 1);
  }

  unsigned long now = millis();
  if (now - lastSendMs >= 2000) {
    lastSendMs = now;
    digitalWrite(LED_BUILTIN, LOW); // TX activity blink
    sendSolar(now);
    digitalWrite(LED_BUILTIN, HIGH);
  }
}
