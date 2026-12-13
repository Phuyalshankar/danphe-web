/*
 * Danphe-Web Modbus RTU demo slave for ESP8266 (NodeMCU / Wemos D1).
 * Acts as a fake solar inverter: live-updating holding/input registers
 * over USB Serial (9600 8N1), slave id 1.
 *
 * NOTE: dolphin-cpp's Dolphin language Modbus object is a desktop mock
 * (runtime/protocols.hpp returns synthetic values, no wire protocol), so
 * this sketch implements real Modbus RTU framing directly. Flash with:
 *   arduino-cli compile --fqbn esp8266:esp8266:nodemcuv2 modbus_esp8266_slave
 *   arduino-cli upload  --fqbn esp8266:esp8266:nodemcuv2 --port COM4 modbus_esp8266_slave
 *
 * Register map (0-based protocol addresses, FC03 holding + FC04 input share the array):
 *   0: PV voltage x10 (uint16)        -> bridge scale 0.1
 *   1: PV current x10 (uint16)        -> scale 0.1
 *   2: Power W (uint16)
 *   3: Battery SOC x10 (uint16)       -> scale 0.1
 *   4-5: Grid voltage float32 BE
 *   6: Temperature x10 (uint16)       -> scale 0.1
 *   7-8: Energy Wh uint32 BE (hi, lo)
 *   9: User setpoint (writable, FC06/FC16)
 */
#include <math.h>

static uint16_t regs[16];
static uint8_t frame[64];
static uint8_t frameLen = 0;
static unsigned long lastByteMs = 0;
static unsigned long lastUpdateMs = 0;

static uint16_t crc16(const uint8_t* buf, uint8_t len) {
  uint16_t crc = 0xFFFF;
  for (uint8_t i = 0; i < len; i++) {
    crc ^= buf[i];
    for (uint8_t b = 0; b < 8; b++) crc = (crc & 1) ? ((crc >> 1) ^ 0xA001) : (crc >> 1);
  }
  return crc;
}

static void updateValues(unsigned long nowMs) {
  float t = nowMs / 1000.0f;
  uint16_t pv = (uint16_t)(2400 + (int)(sin(t * 0.3f) * 60));
  uint16_t cur = (uint16_t)(125 + (int)(sin(t * 0.22f + 1.0f) * 18));
  if (cur > 400) cur = 400;
  regs[0] = pv;
  regs[1] = cur;
  regs[2] = (uint16_t)((pv / 10.0f) * (cur / 10.0f));
  regs[3] = (uint16_t)(850 + (int)(sin(t * 0.05f) * 120));
  union { float f; uint8_t b[4]; } u;
  u.f = 230.5f + sin(t * 0.5f) * 0.8f;
  // ESP8266 is little-endian: b[3..0] is BE order.
  // regs[4] = hi word (BE0,BE1), regs[5] = lo word (BE2,BE3).
  regs[4] = ((uint16_t)u.b[3] << 8) | u.b[2];
  regs[5] = ((uint16_t)u.b[1] << 8) | u.b[0];
  regs[6] = (uint16_t)(385 + (int)(sin(t * 0.1f) * 15));
  uint32_t energy = (uint32_t)(nowMs / 1000) / 10;
  regs[7] = (uint16_t)(energy >> 16);
  regs[8] = (uint16_t)(energy & 0xFFFF);
}

static void respondException(uint8_t slave, uint8_t fc, uint8_t code) {
  uint8_t out[5];
  out[0] = slave;
  out[1] = fc | 0x80;
  out[2] = code;
  uint16_t c = crc16(out, 3);
  out[3] = c & 0xFF;
  out[4] = (c >> 8) & 0xFF;
  Serial.write(out, 5);
  digitalWrite(LED_BUILTIN, HIGH);
}

static void handleFrame() {
  uint8_t len = frameLen;
  if (len < 8) return;
  uint16_t want = crc16(frame, len - 2);
  uint16_t got = frame[len - 2] | (frame[len - 1] << 8);
  if (want != got) return;
  uint8_t slave = frame[0];
  if (slave != 1) return;
  uint8_t fc = frame[1];

  digitalWrite(LED_BUILTIN, LOW);  // activity LED on (active LOW on NodeMCU)

  if (fc == 3 || fc == 4) {
    uint16_t addr = (frame[2] << 8) | frame[3];
    uint16_t qty = (frame[4] << 8) | frame[5];
    if (addr + qty > 16) { respondException(slave, fc, 2); return; }
    static uint8_t out[64];
    out[0] = slave;
    out[1] = fc;
    out[2] = (uint8_t)(qty * 2);
    for (uint16_t i = 0; i < qty; i++) {
      out[3 + i * 2] = (regs[addr + i] >> 8) & 0xFF;
      out[4 + i * 2] = regs[addr + i] & 0xFF;
    }
    uint16_t c = crc16(out, 3 + qty * 2);
    out[3 + qty * 2] = c & 0xFF;
    out[4 + qty * 2] = (c >> 8) & 0xFF;
    Serial.write(out, 5 + qty * 2);
  } else if (fc == 6) {
    uint16_t addr = (frame[2] << 8) | frame[3];
    uint16_t val = (frame[4] << 8) | frame[5];
    if (addr >= 16) { respondException(slave, fc, 2); return; }
    regs[addr] = val;
    Serial.write(frame, len);
  } else if (fc == 16) {
    uint16_t addr = (frame[2] << 8) | frame[3];
    uint16_t qty = (frame[4] << 8) | frame[5];
    uint8_t byteCount = frame[6];
    if (addr + qty > 16 || byteCount != qty * 2) { respondException(slave, fc, 2); return; }
    for (uint16_t i = 0; i < qty; i++) regs[addr + i] = (frame[7 + i * 2] << 8) | frame[8 + i * 2];
    uint8_t out[8];
    out[0] = slave;
    out[1] = fc;
    out[2] = frame[2];
    out[3] = frame[3];
    out[4] = frame[4];
    out[5] = frame[5];
    uint16_t c = crc16(out, 6);
    out[6] = c & 0xFF;
    out[7] = (c >> 8) & 0xFF;
    Serial.write(out, 8);
  } else {
    respondException(slave, fc, 1);
    return;
  }

  digitalWrite(LED_BUILTIN, HIGH);
}

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.begin(9600);
  for (int i = 0; i < 16; i++) regs[i] = 0;
  regs[9] = 500;
}

void loop() {
  unsigned long now = millis();
  if (now - lastUpdateMs >= 500) {
    lastUpdateMs = now;
    updateValues(now);
  }
  while (Serial.available()) {
    int b = Serial.read();
    if (b < 0) break;
    if (frameLen < sizeof(frame)) frame[frameLen++] = (uint8_t)b;
    lastByteMs = now;
  }
  if (frameLen >= 8 && (now - lastByteMs) > 5) {
    handleFrame();
    frameLen = 0;
  }
}
