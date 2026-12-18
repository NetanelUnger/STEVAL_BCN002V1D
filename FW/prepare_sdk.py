"""Extract the build inputs of the pinned STSW-BLUETILE-DK mirror on Windows.

Pass the local Git repository path, or --download to fetch that revision from
GitHub. No administrator rights, SDK modifications or device access required.
"""
import argparse
from pathlib import Path
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent / ".local"
REV = "1a5540e45b08fd37d98be4025f591f20fa691bc1"
URL = "https://github.com/bubenicek/STSW-BLUETILE-DK-1.3.0.git"
PATHS = ["Docs/license.txt", "Project/BLE_Examples/BLE_SensorDemo",
         "Firmware/BLE_Examples/BLE_OTA_ResetManager/BlueNRG-2"] + [
             "Library/" + n for n in ("BLE_Application", "BlueNRG1_BlueVoice_Library",
             "BlueNRG1_Periph_Driver", "Bluetooth_LE", "CMSIS", "cryptolib",
             "hal", "MotionFX", "SDK_Eval_BlueNRG1")]

def run(*args):
    subprocess.run(["git", *args], check=True)

def prepare(repo):
    out = ROOT / "sdk"
    if out.exists():
        raise SystemExit(f"{out} already exists. Use it with build.py or set BLUETILE_SDK.")
    ROOT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as work:
        if not repo:
            repo = Path(work) / "upstream"
            run("init", "--bare", repo)
            run("-C", repo, "fetch", "--depth=1", URL, REV)
        archive = Path(work) / "sources.tar"
        run("-C", repo, "archive", "--format=tar", "-o", archive, REV, *PATHS)
        src = Path(work) / "sdk"
        with tarfile.open(archive) as tar:
            for entry in tar:
                # Three upstream symlinks are aliases that differ only by case.
                # Skipping them on Windows avoids replacing the actual headers.
                if not entry.isfile():
                    continue
                dest = (src / entry.name).resolve()
                if not dest.is_relative_to(src):
                    raise ValueError("Unexpected archive path")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(tar.extractfile(entry).read())
        src.rename(out)
    print("Ready:", out, REV)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    source = ap.add_mutually_exclusive_group(required=True)
    source.add_argument("--repo", type=Path, help="Existing Git checkout of the SDK mirror")
    source.add_argument("--download", action="store_true", help="Fetch the pinned mirror from GitHub")
    prepare(ap.parse_args().repo)
