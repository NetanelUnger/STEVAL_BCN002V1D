/* STEVAL-BCN002V1 (BlueNRG-2) | TileLab1, one readable/notifiable value per signal */
#include <math.h>
#include "BlueNRG1_it.h"
#include "BlueNRG1_conf.h"
#include "ble_const.h"
#include "bluenrg1_stack.h"
#include "SDK_EVAL_Config.h"
#include "sleep.h"
#include "sensor.h"
#include "SensorDemo_config.h"
#include "hw_config.h"
#include "clock.h"
#include "motion_fx_cm0p.h"
#include "protocol.h"

volatile uint32_t SystemClockTick;
void SysTick_Handler(void) { SystemClockTick++; SysCount_Handler(); }
void Blue_Handler(void) { RAL_Isr(); }
SleepModes App_SleepMode_Check(SleepModes requested) { return SLEEPMODE_RUNNING; }

static uint16_t service, handles[COUNT];
static Frame values[COUNT];
static bool pending[COUNT], advertising_needed = true, connected, audio_requested;
static uint8_t name[] = {AD_TYPE_COMPLETE_LOCAL_NAME,'T','i','l','e','L','a','b','1'};

static void publish(enum Channel id, uint32_t ms, enum Quality quality, const void *value) {
    pack(&values[id], id, ms, quality, value);
    pending[id] = true;
}

// Each channel has one pending slot. Coalesce samples under radio backpressure.
// Keep the GATT database current for Read even when notifications are disabled.
static void pump(void) {
    static unsigned next;
    for (unsigned i = 0; i < COUNT; ++i) {
        unsigned c = next;
        next = (next + 1) % COUNT;
        if (!pending[c]) continue;
        if (aci_gatt_update_char_value(service, handles[c], 0, lengths[c], values[c].bytes) == 0)
            pending[c] = false;
        break;
    }
}

static bool create_service(void) {
    uint16_t gap, devname, appearance;
    Service_UUID_t uuid;
    memcpy(uuid.Service_UUID_128, lab_uuid, 16);
    if (aci_gatt_init() ||
        aci_gap_init(GAP_PERIPHERAL_ROLE, 0, 8, &gap, &devname, &appearance) ||
        aci_gatt_update_char_value(gap, devname, 0, 8, name+1) ||
        aci_gatt_add_service(UUID_TYPE_128, &uuid, PRIMARY_SERVICE, 1+3*COUNT, &service))
        return false;
    for (int c=0; c<COUNT; c++) {
        Char_UUID_t ch;
        memcpy(ch.Char_UUID_128, lab_uuid, 16);
        ch.Char_UUID_128[12] = c+1;
        if (aci_gatt_add_char(service, UUID_TYPE_128, &ch, lengths[c], CHAR_PROP_READ | CHAR_PROP_NOTIFY,
                              ATTR_PERMISSION_NONE, GATT_NOTIFY_ATTRIBUTE_WRITE, 16, 0, &handles[c]))
            return false;
        publish(c, 0, c == SOUND ? OFF : STARTING, NULL);
        if (aci_gatt_update_char_value(service, handles[c], 0, lengths[c], values[c].bytes))
            return false;
        pending[c] = false;
    }
    return true;
}

static void advertise(void) {
    uint8_t scan[31] = {17, 0x07};
    memcpy(scan+2, lab_uuid, 16);
    if (!hci_le_set_scan_response_data(18, scan) &&
        !aci_gap_set_discoverable(ADV_IND, 0x160, 0x160, STATIC_RANDOM_ADDR, NO_WHITE_LIST_USE,
                                  sizeof name, name, 0, NULL, 0, 0)) {
        advertising_needed = false;
        SdkEvalLedOn(LED3);
    }
}
void hci_le_connection_complete_event(uint8_t status, uint16_t handle, uint8_t role, uint8_t type,
                                     uint8_t address[6], uint16_t interval, uint16_t latency,
                                     uint16_t timeout, uint8_t accuracy) {
    if (status) { advertising_needed = true; return; }
    connected = true;
    SdkEvalLedOff(LED3);
    SdkEvalLedOn(LED2);
    aci_l2cap_connection_parameter_update_req(handle, 8, 17, 0, 400);
}
void hci_disconnection_complete_event(uint8_t status, uint16_t handle, uint8_t reason) {
    connected = audio_requested = false;
    advertising_needed = true;
    SdkEvalLedOff(LED2);
}
void aci_gatt_attribute_modified_event(uint16_t connection, uint16_t attr, uint16_t offset,
                                       uint16_t size, uint8_t data[]) {
    // The stack handles all CCCDs. Only audio needs to start/stop a peripheral.
    if (connected && attr == handles[SOUND]+2 && offset == 0 && size == 2)
        audio_requested = (data[0] & 1) != 0;
}

static bool imu, magnet, barometer, climate, ranging;
#define TOF_ADDR VL53L1_I2C_SLAVE_ADDR
static void init_sensors(void) {
    uint8_t id=0, reset=1;
    SdkEvalI2CInit(400000);
    GPIO_WriteBit(GPIO_Pin_7, Bit_SET);
    Clock_Wait(10);
    if (!lsm6dso_device_id_get(0,&id) && id == LSM6DSO_ID) {
        lsm6dso_reset_set(0, PROPERTY_ENABLE);
        for (int n=0; n<20 && reset; n++) {
            Clock_Wait(1);
            lsm6dso_reset_get(0, &reset);
        }
        imu = !reset && !lsm6dso_i3c_disable_set(0, LSM6DSO_I3C_DISABLE)
            && !lsm6dso_block_data_update_set(0, PROPERTY_ENABLE)
            && !lsm6dso_auto_increment_set(0, PROPERTY_ENABLE)
            && !lsm6dso_xl_full_scale_set(0, LSM6DSO_2g)
            && !lsm6dso_gy_full_scale_set(0, LSM6DSO_2000dps)
            && !lsm6dso_xl_data_rate_set(0, LSM6DSO_XL_ODR_52Hz)
            && !lsm6dso_gy_data_rate_set(0, LSM6DSO_GY_ODR_52Hz);
    }
    magnet = !lis2mdl_device_id_get(0, &id) && id == LIS2MDL_ID
        && !lis2mdl_data_rate_set(0, LIS2MDL_ODR_50Hz)
        && !lis2mdl_block_data_update_set(0, PROPERTY_ENABLE)
        && !lis2mdl_set_rst_mode_set(0, LIS2MDL_SET_SENS_ODR_DIV_63)
        && !lis2mdl_offset_temp_comp_set(0, PROPERTY_ENABLE)
        && !lis2mdl_operating_mode_set(0, LIS2MDL_CONTINUOUS_MODE);
    barometer = !lps22hh_device_id_get(0,&id) && id == LPS22HH_ID
        && !lps22hh_i3c_interface_set(0, LPS22HH_I3C_DISABLE)
        && !lps22hh_block_data_update_set(0, PROPERTY_ENABLE)
        && !lps22hh_data_rate_set(0, LPS22HH_50_Hz_LOW_NOISE);
    climate = !HTS221_Get_DeviceID(0, &id) && id == 0xbc
        && !HTS221_Set_AvgH(0, HTS221_AVGH_4) && !HTS221_Set_AvgT(0, HTS221_AVGT_2)
        && !HTS221_Set_BduMode(0, HTS221_ENABLE) && !HTS221_Set_Odr(0, HTS221_ODR_12_5HZ)
        && !HTS221_Set_HeaterState(0, HTS221_DISABLE)
        && !HTS221_Set_PowerDownMode(0, HTS221_RESET) && !HTS221_Activate(0);
    uint16_t model=0;
    for (int n=0; n<10 && model!=0xeacc; n++) {
        Clock_Wait(10);
        VL53L1X_GetSensorId(TOF_ADDR, &model);
    }
    ranging = model==0xeacc && !VL53L1X_SensorInit(TOF_ADDR)
        && !VL53L1X_SetDistanceMode(TOF_ADDR,2) && !VL53L1X_SetTimingBudgetInMs(TOF_ADDR,50)
        && !VL53L1X_SetInterMeasurementInMs(TOF_ADDR,100) && !VL53L1X_StartRanging(TOF_ADDR);
    MotionFX_CM0P_initialize();
    MotionFX_CM0P_setOrientation("wsu","wsu","neu");
    MotionFX_CM0P_enable_gbias(MFX_CM0P_ENGINE_ENABLE);
    MotionFX_CM0P_enable_9X(MFX_CM0P_ENGINE_ENABLE);
    MotionFX_CM0P_enable_euler(MFX_CM0P_ENGINE_ENABLE);
    MotionFX_CM0P_enable_6X(MFX_CM0P_ENGINE_DISABLE);
}

static void motion(uint32_t ms, uint32_t elapsed) {
    axis3bit16_t a={0}, g={0}, m={0};
    bool a_ok = imu && !lsm6dso_acceleration_raw_get(0, a.u8bit);
    bool g_ok = imu && !lsm6dso_angular_rate_raw_get(0, g.u8bit);
    bool m_ok = magnet && !lis2mdl_magnetic_raw_get(0, m.u8bit);
    int16_t mg[3];
    int32_t mdps[3], mgauss[3];
    MFX_CM0P_input_t input = {0};
    static MFX_CM0P_output_t result;
    for (int i=0; i<3; ++i) {
        mg[i] = LSM6DSO_FROM_FS_2g_TO_mg(a.i16bit[i]);
        mdps[i] = LSM6DSO_FROM_FS_2000dps_TO_mdps(g.i16bit[i]);
        mgauss[i] = LIS2MDL_FROM_LSB_TO_mG(m.i16bit[i]);
        input.acc[i] = mg[i] * .001f;
        input.gyro[i] = mdps[i] * .001f;
        input.mag[i] = mgauss[i] * FROM_MGAUSS_TO_UT50;
    }
    publish(ACC, ms, a_ok ? VALID : FAULT, mg);
    publish(GYRO, ms, g_ok ? VALID : FAULT, mdps);
    publish(MAG, ms, m_ok ? VALID : FAULT, mgauss);
    if (a_ok && g_ok && m_ok) {
        MotionFX_CM0P_update(&result, &input, elapsed * .001f);
        float angle = result.rotation_9X[0];
        if (angle < 0) angle += 360;
        uint16_t degrees = (uint16_t)(angle*100) % 36000;
        int16_t quaternion[4];
        for (int i=0; i<4; i++) quaternion[i] = result.quaternion_9X[i] * 10000;
        publish(HEADING, ms, VALID, &degrees);
        publish(ROT, ms, VALID, quaternion);
    } else {
        publish(HEADING, ms, FAULT, NULL);
        publish(ROT, ms, FAULT, NULL);
    }
}

static void environment(uint32_t ms) {
    uint16_t rh=0;
    int16_t temp=0;
    axis1bit32_t raw={0};
    bool t_ok = climate && !HTS221_Get_Temperature(0, &temp);
    bool h_ok = climate && !HTS221_Get_Humidity(0, &rh);
    bool p_ok = barometer && !lps22hh_pressure_raw_get(0, raw.u8bit);
    uint32_t pa = ((uint32_t)raw.i32bit * 100u + 2048u) / 4096u;
    publish(TEMP, ms, t_ok ? VALID : FAULT, &temp);
    publish(HUM, ms, h_ok ? VALID : FAULT, &rh);
    publish(PRESS, ms, p_ok ? VALID : FAULT, &pa);
}

static void distance(uint32_t ms) {
    static uint32_t last;
    uint8_t ready=0, status=0;
    uint16_t mm=0;
    if (ranging && !VL53L1X_CheckForDataReady(TOF_ADDR,&ready)) {
        if (ready) {
            bool ok = !VL53L1X_GetRangeStatus(TOF_ADDR,&status) && !VL53L1X_GetDistance(TOF_ADDR,&mm);
            VL53L1X_ClearInterrupt(TOF_ADDR);
            last = ms;
            publish(DIST, ms, !ok ? FAULT : status || !mm || mm>4000 ? OUT_OF_RANGE : VALID, &mm);
            return;
        }
    }
    if (ms-last >= 500) {
        last=ms;
        publish(DIST, ms, FAULT, NULL);
    }
}

// PDM via ADC/DMA. Reduce 100 ms of samples to RMS and peak locally.
volatile int16_t ADC_Buffer[PCM_BUFFER_SIZE];
static struct {
    int32_t input, output;
    uint32_t n, peak;
    uint64_t energy;
} filter;
static volatile uint32_t audio_peak, audio_mean_square;
static volatile bool audio_ready;
static bool recording;

static void half_buffer(unsigned start) {
    for (int i=0; i<(PCM_BUFFER_SIZE)/2; ++i) {
        int32_t raw = ADC_Buffer[start+i]*8;
        filter.output = 252*(filter.output + raw - filter.input)/256;
        filter.input = raw;
        int32_t magnitude = filter.output < 0 ? -filter.output : filter.output;
        if (magnitude > 32767) magnitude = 32767;
        if ((uint32_t)magnitude > filter.peak) filter.peak = magnitude;
        filter.energy += (uint32_t)(magnitude*magnitude);
    }
    filter.n += (PCM_BUFFER_SIZE)/2;
    if (filter.n == 800) {
        audio_mean_square = filter.energy / 800;
        audio_peak = filter.peak;
        audio_ready = true;
        filter.energy = filter.n = filter.peak = 0;
    }
}
void DMA_Handler(void) {
    if (DMA_GetFlagStatus(DMA_FLAG_HT0)) {
        DMA_ClearFlag(DMA_FLAG_HT0);
        half_buffer(0);
    }
    if (DMA_GetFlagStatus(DMA_FLAG_TC0)) {
        DMA_ClearFlag(DMA_FLAG_TC0);
        half_buffer((PCM_BUFFER_SIZE)/2);
    }
}

static int16_t dbfs(float amplitude) {
    if (amplitude <= 0) return -9600;
    float level = 2000.0f * log10f(amplitude / 32768.0f);
    return level < -9600 ? -9600 : (int16_t)level;
}

static void set_audio(bool enable) {
    ADC_DMA_Configuration(ADC_Input_None);
    audio_ready = false;
    memset(&filter, 0, sizeof filter);
    if (enable) ADC_DMA_Configuration(ADC_Input_Microphone);
    recording = enable;
}

static void adc_tick(uint32_t ms) {
    static uint32_t battery_ms, sound_ms;
    static unsigned conversions_left;
    static float sum;
    if (conversions_left) {
        // A PDM-to-voltage switch leaves a transient in the ADC filter.
        // Allow BLE to run between conversions. Reading IRQRAW consumes EOC.
        if (ADC_GetFlagStatus(ADC_FLAG_EOC) != RESET) {
            int16_t raw = ADC_GetRawData();
            if (conversions_left <= 4) sum += ADC_ConvertBatterySensor(raw, ADC_ReferenceVoltage_0V6);
            if (--conversions_left) {
                ADC_Cmd(ENABLE);
                return;
            }
            uint16_t mv = (uint16_t)(sum * 250.0f + 0.5f);
            publish(VOLTS, ms, VALID, &mv);
        } else if (ms - battery_ms < 80) {
            return;
        } else {
            conversions_left = 0;
            publish(VOLTS, ms, FAULT, NULL);
        }
        // Resume only if the client still wants audio.
        if (recording != audio_requested)
            publish(SOUND, ms, audio_requested ? STARTING : OFF, NULL);
        set_audio(audio_requested);
        sound_ms = ms;
        return;
    }
    if (recording != audio_requested) {
        set_audio(audio_requested);
        sound_ms = ms;
        publish(SOUND, ms, recording ? STARTING : OFF, NULL);
    }
    if (recording && audio_ready) {
        NVIC_DisableIRQ(DMA_IRQn);
        uint32_t mean_square = audio_mean_square, peak = audio_peak;
        audio_ready = false;
        NVIC_EnableIRQ(DMA_IRQn);
        int16_t levels[2] = {dbfs(sqrtf(mean_square)), dbfs(peak)};
        publish(SOUND, ms, VALID, levels);
        sound_ms = ms;
    } else if (recording && ms-sound_ms >= 500) {
        publish(SOUND, ms, FAULT, NULL);
        sound_ms = ms;
    }
    // Only switch the ADC at a window boundary or when audio is idle.
    if ((!battery_ms || ms-battery_ms >= 5000) && (!recording || sound_ms == ms)) {
        battery_ms = ms;
        sum = 0;
        conversions_left = 11;
        ADC_DMA_Configuration(ADC_Input_BattSensor);
    }
}

int main(void) {
    SystemInit();
    SdkEvalIdentification();
    Clock_Init();
    GPIO_Configuration();
    ADC_DMA_Configuration(ADC_Input_None);
    SdkEvalLedInit(LED1);
    SdkEvalLedInit(LED2);
    SdkEvalLedInit(LED3);
    init_sensors();
    if (BlueNRG_Stack_Initialization(&BlueNRG_Stack_Init_params) || !create_service()) {
        SdkEvalLedOn(LED1);
        for (;;) {}
    }
    aci_hal_set_tx_power_level(1, 0x04);
    uint32_t move=SystemClockTick, ambient=move, range=move, adv=move-500;
    for (;;) {
        BTLE_StackTick();
        uint32_t now=SystemClockTick;
        if (advertising_needed && now-adv>=500) { adv=now; advertise(); }
        adc_tick(now);
        if (now-move >= 50) {
            motion(now, now-move);
            move=now;
        } else if (now-range >= 25) {
            distance(now);
            range=now;
        } else if (now-ambient >= 500) {
            environment(now);
            ambient=now;
        }
        pump();
    }
}
