"""Check a physically flashed TileLab1 via BLE. Never writes firmware."""
import argparse
import asyncio
from contextlib import suppress
import struct
from time import monotonic

from bleak import BleakClient, BleakScanner

SERVICE = "53b10000-7602-4c48-9b4d-407a63ef1101"
FORMATS = {
    "acceleration":"hhh", "gyroscope":"iii", "magnetic":"iii", "distance":"H",
    "temperature":"h", "humidity":"H", "pressure":"I", "sound":"hh",
    "voltage":"H", "heading":"H", "rotation":"hhhh",
}
IDS = {f"53b100{i:02x}"+SERVICE[8:]:name for i,name in enumerate(FORMATS,1)}

def parse(name, data):
    tick, quality, *values = struct.unpack("<IB"+FORMATS[name], data)
    if quality == 3 and name == "distance":
        return tick, "out of range"
    if quality == 1 or (quality == 4 and name == "sound"):
        return tick, None
    if quality:
        raise ValueError(f"{name}: status {quality}")
    if name == "sound" and not -9600 <= values[0] <= values[1] <= 0:
        raise ValueError("Unexpected sound level")
    if name == "humidity" and values[0] > 1000:
        raise ValueError("Humidity exceeds 100 percent")
    if name == "heading" and values[0] >= 36000:
        raise ValueError("Heading exceeds one turn")
    return tick, values

async def check(client, with_sound):
    service = client.services.get_service(SERVICE)
    if not service:
        raise RuntimeError("TileLab1 service missing. Check the firmware and cached services.")
    chars = {IDS[c.uuid]:c for c in service.characteristics if c.uuid in IDS}
    if chars.keys() != FORMATS.keys() or len(service.characteristics) != len(IDS):
        raise RuntimeError(f"Incorrect characteristic set. Found {list(chars)}")
    supply_mv = None
    for name, c in chars.items():
        if not {"read","notify"}.issubset(c.properties):
            raise ValueError(f"{name}: missing Read or Notify")
        raw = await client.read_gatt_char(c, use_cached=False)
        print(f"Read {name}: {parse(name, raw)}")
        if name == "voltage" and raw[4] == 0:
            supply_mv = int.from_bytes(raw[5:], "little")
        if name=="sound" and raw[4]!=4:
            raise ValueError("Microphone should be off before subscribing")
    print("11 distinct Read + Notify characteristics. Initial reads passed.")
    messages = asyncio.Queue()
    def rx(c, data):
        messages.put_nowait((IDS[c.uuid], bytes(data)))
    selected = [k for k in FORMATS if k!="sound" or with_sound]
    async def run(names, count, seconds):
        active, ticks, latest = [], {n:set() for n in names}, {}
        try:
            for n in names:
                await client.start_notify(chars[n], rx)
                active.append(n)
            deadline = monotonic() + seconds
            while min(map(len,ticks.values())) < count:
                left = deadline-monotonic()
                try:
                    key, data = await asyncio.wait_for(messages.get(),left)
                except TimeoutError:
                    raise RuntimeError(f"Insufficient samples for {[k for k in names if len(ticks[k])<count]}") from None
                if key not in ticks:
                    raise ValueError(f"Unexpected notification from {key}")
                tick, value = parse(key, data)
                if value is not None:
                    if key == "voltage" and supply_mv and abs(value[0] - supply_mv) > 200:
                        raise ValueError(f"Supply changed by over 200 mV: {supply_mv} -> {value[0]}")
                    ticks[key].add(tick)
                    latest[key] = value
            print("OK", {k:len(v) for k,v in ticks.items()})
            if len(names)>1:
                print("Concurrent raw values:", latest)
        finally:
            for n in reversed(active):
                with suppress(Exception):
                    await client.stop_notify(chars[n])
            await asyncio.sleep(.15)
            while not messages.empty():
                messages.get_nowait()
    for name in selected:
        await run([name],1,7 if name=="voltage" else 3)
    await run(selected,2,14)
    if with_sound:
        if (await client.read_gatt_char(chars["sound"],use_cached=False))[4] != 4:
            raise ValueError("Microphone did not turn off")
    else:
        print("Microphone notifications skipped. Use --sound for the numeric levels test.")

async def main(args):
    devices = await BleakScanner.discover(timeout=6, return_adv=True)
    matches = [d for d, adv in devices.values()
               if (adv.local_name=="TileLab1" or SERVICE in adv.service_uuids)
               and (not args.address or d.address.lower()==args.address.lower())]
    if len(matches)!=1:
        raise SystemExit(f"Expected one TileLab1. Found {len(matches)}. Use --address if needed.")
    async with BleakClient(matches[0],winrt={"use_cached_services":False}) as client:
        await check(client,args.sound)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--address",help="Check only this Bluetooth address")
    parser.add_argument("--sound", action="store_true",help="Also subscribe to numeric microphone levels")
    asyncio.run(main(parser.parse_args()))
