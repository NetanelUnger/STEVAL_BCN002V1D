#pragma once
#include <stdint.h>
#include <string.h>

// GATT v1. On BlueNRG-2 both integers and 128-bit UUIDs are little endian.
// Byte 12 in the UUID selects the characteristic (zero for the service).
static const uint8_t lab_uuid[16] = {
    0x01,0x11,0xef,0x63,0x7a,0x40,0x4d,0x9b,0x48,0x4c,0x02,0x76,0,0,0xb1,0x53
};
enum Channel { ACC, GYRO, MAG, DIST, TEMP, HUM, PRESS, SOUND, VOLTS, HEADING, ROT, COUNT };
enum Quality { VALID, STARTING, FAULT, OUT_OF_RANGE, OFF };
static const uint8_t lengths[COUNT] = {11,17,17,7,7,7,9,9,7,7,13};
typedef struct { uint8_t bytes[17]; } Frame;

static inline void pack(Frame *out, enum Channel channel, uint32_t tick,
                        enum Quality state, const void *value) {
    memcpy(out->bytes, &tick, sizeof tick);
    out->bytes[4] = state;
    if (state == VALID) memcpy(out->bytes + 5, value, lengths[channel] - 5);
    else memset(out->bytes + 5, 0, lengths[channel] - 5);
}
