"""Build the STEVAL-BCN002V1 BlueNRG-2 image. This script never accesses a device."""
import hashlib
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil
import struct
import subprocess
import sys

HERE = Path(__file__).resolve().parent
OUT = HERE / "build"
SDK = Path(os.environ.get("BLUETILE_SDK", HERE / ".local/sdk")).resolve()
LIB = SDK / "Library"
DEMO = SDK / "Project/BLE_Examples/BLE_SensorDemo"
EVAL = LIB / "SDK_Eval_BlueNRG1/src"
TOF = EVAL / "VL53L1X_UltraLite"
RESET = SDK / "Firmware/BLE_Examples/BLE_OTA_ResetManager/BlueNRG-2/BLE_OTA_ResetManager.bin"
BASE, PAGE, LIMIT = 0x10040000, 2048, 0x1007e800

def compiler():
    if exe := os.environ.get("ARM_GCC") or shutil.which("arm-none-eabi-gcc"):
        return Path(exe).resolve()
    installed = sorted(Path("C:/ST").glob("STM32CubeIDE_*/STM32CubeIDE/plugins/*gnu-tools-for-stm32*/tools/bin/arm-none-eabi-gcc.exe"))
    if not installed:
        raise SystemExit("Set ARM_GCC to arm-none-eabi-gcc or put it on PATH.")
    return installed[-1]

def run(*cmd):
    subprocess.run(cmd, cwd=OUT, check=True)

def check_vectors(blob, base):
    stack, entry = struct.unpack_from("<II", blob)
    if not (0x20000000 < stack <= 0x20006000 and entry & 1 and base <= entry < base+len(blob)):
        raise SystemExit(f"Bad vectors at {base:#x}: {stack:#x} {entry:#x}")

def main():
    if not RESET.exists():
        raise SystemExit("Set BLUETILE_SDK to the extracted STSW-BLUETILE-DK 1.3.0 directory.")
    OUT.mkdir(exist_ok=True)
    gcc = compiler()
    copy = gcc.with_name("arm-none-eabi-objcopy"+gcc.suffix)
    run(gcc, "--version")
    inc = [DEMO / "inc", TOF / "core", TOF / "platform"] + [
        LIB / sub for sub in """hal/inc BlueNRG1_Periph_Driver/inc CMSIS/Device/ST/BlueNRG1/Include
        CMSIS/Include Bluetooth_LE/inc BLE_Application/layers_inc BLE_Application/Utils/inc
        BLE_Application/OTA/inc SDK_Eval_BlueNRG1/inc BlueNRG1_BlueVoice_Library/Inc MotionFX/Inc""".split()]
    definitions = """LS_SOURCE=LS_SOURCE_EXTERNAL_32KHZ SMPS_INDUCTOR=SMPS_INDUCTOR_10uH
        BLUENRG2_DEVICE HS_SPEED_XTAL=HS_SPEED_XTAL_32MHZ ENABLE_BLUEVOICE=1 ENABLE_DEBUG=0
        ENABLE_MOTIONFX=1 FORCE_CORE_TO_16MHZ=1 BLUENRG_TILE""".split()
    # The vendor initialization polls the first distance measurement forever on
    # failure. Bound both polls without changing any files in the installed SDK.
    tof = (TOF / "core/VL53L1X_api.c").read_bytes()
    poll = b"while(tmp==0){"
    if tof.count(poll) != 2:
        raise SystemExit("Unexpected VL53L1X driver. Check SDK version.")
    (OUT / "VL53L1X_api.c").write_bytes(tof.replace(poll,
        b"for (int attempts=2500;tmp==0;){if (--attempts==0) return -1;"))
    sources = [HERE / "main.c", DEMO / "src/hw_config.c", OUT / "VL53L1X_api.c",
               TOF / "platform/vl53l1_platform.c", LIB / "Bluetooth_LE/src/stack_user_cfg.c",
               LIB / "CMSIS/Device/ST/BlueNRG1/Source/system_bluenrg1.c"]
    # The second assembly entry point also needs Thumb metadata on modern GNU ld.
    asm = (LIB / "hal/src/context_switch.s").read_bytes()
    (OUT/"context_switch.s").write_bytes(asm.replace(b"../inc/asm.h", b"asm.h").replace(
        b"EXPORT_FUNC(CS_contextRestore)", b".thumb_func\nEXPORT_FUNC(CS_contextRestore)"))
    # Never let a missing I2C peripheral stop the BLE event loop indefinitely.
    i2c = (EVAL/"SDK_EVAL_I2C.c").read_bytes()
    i2c, count = re.subn(rb"while (\(I2C_WaitFlushTx[^\n;]+\));",
        rb"unsigned budget=10000; while \1 {if (!--budget) return ERROR;}", i2c)
    if count != 4 or i2c.count(b"do {") != 6:
        raise SystemExit("Unexpected I2C driver. Check SDK version.")
    (OUT/"SDK_EVAL_I2C.c").write_bytes(i2c.replace(b"do {", b"do { if (!--budget) return ERROR;"))
    sources += [OUT/"context_switch.s", OUT/"SDK_EVAL_I2C.c"]
    sources += [LIB / "hal/src" / f for f in "clock.c miscutil.c osal.c sleep.c".split()]
    sources += [EVAL / (f+".c") for f in """HTS221 LIS2MDL LPS22HH LSM6DSO SDK_EVAL_Button
               SDK_EVAL_Com SDK_EVAL_Config SDK_EVAL_Led""".split()]
    sources += sorted((LIB / "BlueNRG1_Periph_Driver/src").glob("*.c"))
    target = ["-mcpu=cortex-m0", "-mthumb", "-mfloat-abi=soft"]
    def compile_source(src):
        flags = ["-x", "assembler-with-cpp"] if src.suffix == ".s" else [
            "-std=gnu11", "-fcommon", "-Os", "-ffunction-sections", "-fdata-sections",
            "-fno-unwind-tables", "-fno-strict-aliasing"]
        if src.parent == HERE:
            flags += ["-Wall", "-Werror=implicit-function-declaration", "-Werror=incompatible-pointer-types"]
        else:
            flags += ["-Wno-error=implicit-function-declaration", "-Wno-error=incompatible-pointer-types"]
        obj = src.stem + ".o"
        # ST's HTS221 assertions include __FILE__. Keep local paths out of flash.
        run(gcc, *target, *flags, f"-ffile-prefix-map={HERE}=FW", f"-ffile-prefix-map={SDK}=SDK",
            *["-D"+d for d in definitions], *["-I"+str(p) for p in inc],
            "-c", src, "-o", obj)
        return obj
    with ThreadPoolExecutor(max_workers=6) as pool:
        objects = list(pool.map(compile_source, sources))
    archives = [LIB / name for name in """Bluetooth_LE/library/libbluenrg1_stack.a
                cryptolib/libcrypto.a MotionFX/Lib/libMotionFX110_CM0P_GCC_os.a""".split()]
    run(gcc, *target, "-nostartfiles", "--specs=nano.specs", "--specs=nosys.specs",
        "-Wl,--gc-sections,-Map=sensorlab.map,--print-memory-usage", "-T",
        DEMO / "TrueSTUDIO/BlueNRG-2/BlueNRG2.ld", *objects, "-Wl,--start-group",
        *archives, "-lm", "-lc", "-lgcc", "-Wl,--end-group", "-o", "sensorlab.elf")
    run(copy, "-O", "binary", "--gap-fill=0xff", "sensorlab.elf", "app.bin")
    reset, app = RESET.read_bytes(), (OUT/"app.bin").read_bytes()
    check_vectors(reset, BASE)
    check_vectors(app, BASE+PAGE)
    if len(reset) > PAGE or BASE + PAGE + len(app) > LIMIT or struct.pack("<I", 0xaa5555aa) not in app[:192]:
        raise SystemExit("Unexpected flash layout or missing application tag")
    image = reset.ljust(PAGE, b"\xff") + app
    (OUT/"sensorlab.bin").write_bytes(image)
    run(copy, "-I", "binary", "-O", "ihex", f"--change-addresses={BASE:#x}", "sensorlab.bin", "sensorlab.hex")
    run(copy, "-I", "ihex", "-O", "binary", "sensorlab.hex", "roundtrip.bin")
    if (OUT/"roundtrip.bin").read_bytes() != image:
        raise SystemExit("Intel HEX verification failed")
    print(f"{OUT / 'sensorlab.hex'}  {len(image)} bytes  BIN SHA256 {hashlib.sha256(image).hexdigest()}")

if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.returncode)
