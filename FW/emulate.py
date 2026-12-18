"""Run the built ARM application with deterministic driver and radio doubles.
Exercises main, GATT registration, CCCD handling, sampling, packing and retries.
Does not simulate the electrical board, BLE stack, sensor ICs or MotionFX.
"""
from pathlib import Path
import json
import struct
import sys
from uuid import UUID

OUT = Path(__file__).resolve().parent / "build"
local_deps = OUT.parent / ".local/emulator"
if local_deps.is_dir():
    sys.path.append(str(local_deps))

from elftools.elf.elffile import ELFFile
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE
from unicorn.arm_const import (UC_ARM_REG_R0, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_PC)

m = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
m.mem_map(0x10040000, 0x40000)
m.mem_map(0x20000000, 0x6000)
m.mem_map(0xe000e000, 0x1000)  # NVIC
with (OUT/"sensorlab.elf").open("rb") as fp:
    elf = ELFFile(fp)
    symbols = {s.name:s["st_value"] for s in elf.get_section_by_name(".symtab").iter_symbols()}
    for segment in elf.iter_segments():
        if segment["p_type"] == "PT_LOAD" and segment["p_filesz"]:
            m.mem_write(segment["p_vaddr"], segment.data())

def write(p, fmt, *args):
    m.mem_write(p, struct.pack("<"+fmt, *args))

def word(p):
    return struct.unpack("<I",m.mem_read(p,4))[0]

def uuid(p):
    return str(UUID(bytes=bytes(m.mem_read(p,16))[::-1]))

def intercept(label, fn):
    addr = symbols[label] & ~1
    m.mem_write(addr, b"\x70\x47")  # return through LR
    def hook(cpu, pc, size, user):
        sp = cpu.reg_read(UC_ARM_REG_SP)
        args = [cpu.reg_read(UC_ARM_REG_R0+i) for i in range(4)]
        args += [word(sp+i*4) for i in range(6)]
        cpu.reg_write(UC_ARM_REG_R0, fn(args) or 0)
    m.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

def zero(args):
    return 0

# ST APIs are intercepted at entry to retain the actual linked application code.
for label in symbols:
    if not label.endswith((".c",".o")) and label.startswith((
        "lsm6dso_", "lis2mdl_", "lps22hh_", "HTS221_", "VL53L1X_", "MotionFX_CM0P_",
    )) and symbols[label] & 1:
        if label.endswith(("_get","_update")) or label.startswith(("VL53L1X_Get","HTS221_Get_","VL53L1X_Check")):
            continue
        intercept(label, zero)
for label in """SystemInit SdkEvalIdentification Clock_Init GPIO_Configuration ADC_DMA_Configuration
    SdkEvalLedInit SdkEvalLedOn SdkEvalLedOff SdkEvalI2CInit GPIO_WriteBit Clock_Wait
    BlueNRG_Stack_Initialization aci_gatt_init aci_hal_set_tx_power_level aci_l2cap_connection_parameter_update_req
    ADC_Cmd ADC_GetRawData""".split():
    intercept(label, zero)
# A one-shot conversion raises EOC once. Reading the flag clears it.
adc_flags = iter([0, 1] * 11)
intercept("ADC_GetFlagStatus", lambda a:next(adc_flags))
intercept("ADC_ConvertBatterySensor", lambda a:struct.unpack("<I",struct.pack("<f",3.25))[0])
for label, fmt, values in [
    ("lsm6dso_device_id_get","B",[0x6c]), ("lsm6dso_reset_get","B",[0]),
    ("lis2mdl_device_id_get","B",[0x40]), ("lps22hh_device_id_get","B",[0xb3]),
    ("HTS221_Get_DeviceID","B",[0xbc]), ("VL53L1X_GetSensorId","H",[0xeacc]),
    ("lsm6dso_acceleration_raw_get","hhh",[-10000,5000,16394]),
    ("lsm6dso_angular_rate_raw_get","hhh",[20000,-19000,2]),
    ("lis2mdl_magnetic_raw_get","hhh",[-300,200,30000]),
    ("VL53L1X_CheckForDataReady","B",[1]), ("VL53L1X_GetRangeStatus","B",[0]),
    ("VL53L1X_GetDistance","H",[432]), ("HTS221_Get_Temperature","h",[-125]),
    ("HTS221_Get_Humidity","H",[632]), ("lps22hh_pressure_raw_get","I",[1013*4096+1024]),
]:
    intercept(label, lambda a,f=fmt,v=values: write(a[1],f,*v))
def orientation(args):
    write(args[0],"4f",0,0,-.6,.8)
    write(args[0]+40,"f",127.25)
intercept("MotionFX_CM0P_update", orientation)

info = {"chars":{}}
handles = {}
def gap(a):
    write(a[3],"H",4)
    write(a[4],"H",5)
    write(a[5],"H",7)

def service(a):
    info["service"] = uuid(a[1])
    assert a[3] == 34
    write(a[4],"H",10)

def char(a):
    handle = 11 + len(handles)*3
    assert a[0]==10 and a[4]==0x12 and a[6]==1 and a[8]==0, a
    handles[handle] = (uuid(a[2]),a[3])
    write(a[9],"H",handle)

rejected = False
def update(a):
    global rejected
    data = bytes(m.mem_read(a[4],a[3]))
    if a[0]==4:
        assert data==b"TileLab1"
        return
    key, size = handles[a[1]]
    assert size==len(data) and a[2]==0
    if data[4]==0:
        if not rejected and a[1]==11:
            rejected=True
            return 0x64  # artificial backpressure on acceleration
        info["chars"].setdefault(key, data.hex())
def scan(a):
    assert a[0]==18 and uuid(a[1]+2)==info["service"]
def advertising(a):
    assert bytes(m.mem_read(a[6],a[5]))==b"\x09TileLab1"
    info["advertised"]=True

for label, fn in [("aci_gap_init",gap), ("aci_gatt_add_service",service), ("aci_gatt_add_char",char),
                  ("aci_gatt_update_char_value",update), ("hci_le_set_scan_response_data",scan),
                  ("aci_gap_set_discoverable",advertising)]:
    intercept(label,fn)

# Pause the polling loop every millisecond to inject external events.
tick = symbols["BTLE_StackTick"] & ~1
m.mem_write(tick,b"\x70\x47")
stop = 0x1007fff0
m.reg_write(UC_ARM_REG_SP,0x20006000)
def execute(start, until):
    m.emu_start(start|1, until, count=500000)
    pc=m.reg_read(UC_ARM_REG_PC)
    assert pc==until, f"Application stalled at {pc:#x}"

def event(fn,*args):
    ctx=m.context_save()
    sp=m.reg_read(UC_ARM_REG_SP)-48
    m.reg_write(UC_ARM_REG_SP,sp)
    for i,arg in enumerate(args):
        if i<4: m.reg_write(UC_ARM_REG_R0+i,arg)
        else: write(sp+4*(i-4),"I",arg)
    m.reg_write(UC_ARM_REG_LR,stop|1)
    execute(symbols[fn], stop)
    m.context_restore(ctx)

execute(symbols["main"],tick)
assert len(handles)==11
for t in range(1,551):
    write(symbols["SystemClockTick"],"I",t)
    if t==2:
        event("hci_le_connection_complete_event",0,1)
    if t in (30,300):
        ptr=0x20005000
        write(ptr,"H",int(t==30))
        event("aci_gatt_attribute_modified_event",1,11+7*3+2,0,2,ptr)
    if t in (40,310):
        assert m.mem_read(symbols["recording"],1)[0]==int(t==40)
    if 30<t<300 and t%10==0:
        write(symbols["ADC_Buffer"],"80h",*([-500,500]*40))
        event("half_buffer",0)
    if t==60:
        assert len(info["chars"])>=7 and rejected
    execute(m.reg_read(UC_ARM_REG_LR),tick)
assert len(info["chars"])==11 and info["advertised"], info
assert bytes(m.mem_read(symbols["recording"],1))==b"\0"
dest = OUT/"frames.json"
fixture = json.loads((OUT.parent.parent/"WEB/tests/tilelab1.json").read_text(encoding="utf8"))
assert info == fixture, "ARM packets differ from the decoder test vectors"
dest.write_text(json.dumps(info,indent=2)+"\n",encoding="utf8")
print("ARM smoke test passed. Wrote",dest)
