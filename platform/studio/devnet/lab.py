"""Isolated, no external wallet input. Fixed public Devnet and generated test identity only."""
import ctypes as c
import json
import os
from base64 import b64decode
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import sys
from urllib.request import build_opener, HTTPRedirectHandler, Request

import solders
from solders.keypair import Keypair
from solders.pubkey import Pubkey

if not __debug__ or not sys.flags.isolated or solders.__version__ != "0.29.0":
    raise RuntimeError("Use the pinned lab with -I -B and assertions enabled")

HERE = Path(__file__).resolve().parent
GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
RPC = "https://api.devnet.solana.com"
FINAL = {"commitment": "finalized"}
B64 = {**FINAL, "encoding": "base64"}
STATE = Path(os.environ["LOCALAPPDATA"]) / "10X.meme" / "devnet-lab-v1"


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("No RPC redirects")


def rpc(method, *params):
    body = json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)).encode("ascii")
    request = Request(RPC, data=body, headers={"Content-Type": "application/json"})
    with build_opener(Direct()).open(request, timeout=20) as response:
        assert response.geturl() == RPC and response.status == 200
        reply = json.load(response)
    assert reply["id"] == 1 and reply["jsonrpc"] == "2.0"
    if "error" in reply:
        raise RuntimeError(f"{method} RPC {reply['error']['code']}")
    return reply["result"]


class Blob(c.Structure):
    _fields_ = [("size", c.c_uint32), ("data", c.c_void_p)]


def dpapi(source, seal):
    """Windows current-user protection. No plaintext key file or shell transport."""
    buf = c.create_string_buffer(source)
    blob, out = Blob(len(source), c.addressof(buf)), Blob()
    action = c.windll.crypt32.CryptProtectData if seal else c.windll.crypt32.CryptUnprotectData
    try:
        if not action(c.byref(blob), None, None, None, None, 1, c.byref(out)):
            raise c.WinError()
        return c.string_at(out.data, out.size)
    finally:
        c.memset(c.addressof(buf), 0, len(source))
        if out.data:
            c.memset(out.data, 0, out.size)
            c.windll.kernel32.LocalFree(c.c_void_p(out.data))


def wallet(create=False):
    path = STATE / "payer.dpapi"
    if create and not path.exists():
        STATE.mkdir(parents=True, exist_ok=True)
        sealed = dpapi(os.urandom(32), True)
        with path.open("xb") as handle:
            handle.write(sealed)
    payer = Keypair.from_seed(dpapi(path.read_bytes(), False))
    challenge = b"10X isolated Devnet payer check v1 " + GENESIS.encode() + os.urandom(32)
    assert payer.sign_message(challenge).verify(payer.pubkey(), challenge)
    return payer


def status(key):
    balance = rpc("getBalance", str(key), FINAL)
    print(json.dumps(dict(utc=datetime.now(timezone.utc).isoformat(), genesis=GENESIS,
                          payer=str(key), finalizedSlot=balance["context"]["slot"],
                          lamports=balance["value"])))
    return balance["value"]


def main(mode):
    if mode not in ("init", "status"):
        raise ValueError("Expected init or status")
    assert rpc("getGenesisHash") == GENESIS
    payer = wallet(create=mode == "init")
    status(payer.pubkey())


if __name__ == "__main__":
    assert len(sys.argv) == 2
    main(sys.argv[1])
