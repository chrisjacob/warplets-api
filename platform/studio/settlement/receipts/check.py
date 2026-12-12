"""Offline inclusion only. Usage: python -I -B check.py FILE ROOT SALE CUT

Pipe the expected wallet on stdin. Obtain the root and identities independently.
This checks one proposed row, not overall fairness, custody or chain execution.
"""
import hashlib
import json
import os
import re
import stat
import sys

SCHEMA = "10x.proposed-allocation.v1"
LIMIT = 2400
FIELDS = ("schema sale cut success count source index nonce wallet "
          "committed eligible accepted refund tokens siblings").split()


def require(ok):
    if not ok:
        raise ValueError("Invalid receipt or expected inputs")


def compact(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode("ascii")


def digest(*parts):
    return hashlib.sha256(compact([SCHEMA, *parts])).hexdigest()


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value)


def units(text):
    require(matches(r"0|[1-9][0-9]{0,19}", text))
    value = int(text)
    require(value < 2**64)
    return value


def verify(raw, root, sale, cut, wallet):
    require(0 < len(raw) <= LIMIT and matches(r"[a-fA-F0-9]{64}", root))
    row = json.loads(raw.decode("ascii"))
    # Re-encoding also rejects duplicated keys, alternate whitespace and escapes.
    require(isinstance(row, dict) and list(row) == FIELDS and row["schema"] == SCHEMA)
    require(compact(row) + b"\n" == raw)
    for key, expected in (("sale", sale), ("cut", cut), ("wallet", wallet)):
        require(matches(r"[A-Za-z0-9_-]{1,64}", expected) and row[key] == expected)
    require(type(row["success"]) is bool and type(row["eligible"]) is bool)
    width, index = row["count"], row["index"]
    require(type(width) is int and type(index) is int and 0 <= index < width <= 100_000)
    path = row["siblings"]
    require(isinstance(path, list) and len(path) <= (width - 1).bit_length())
    for part in (row["source"], row["nonce"], *path):
        require(matches(r"[a-f0-9]{64}", part))

    committed, accepted, refund, tokens = map(units, (row["committed"], row["accepted"],
                                                    row["refund"], row["tokens"]))
    require(accepted + refund == committed and tokens <= 10_000_000_000_000_000)
    require(not accepted or (row["eligible"] and row["success"]))
    require(accepted or not tokens)

    node = digest("row", index, row["nonce"], wallet, row["committed"], row["eligible"],
                  row["accepted"], row["refund"], row["tokens"])
    used = 0
    while width > 1:
        # An unpaired final node advances unchanged. Position fixes left/right.
        if index % 2 or index + 1 < width:
            require(used < len(path))
            sibling = path[used]
            node = digest("pair", sibling, node) if index % 2 else digest("pair", node, sibling)
            used += 1
        width, index = (width + 1) // 2, index // 2
    require(used == len(path))
    require(digest("root", sale, cut, row["success"], row["count"], row["source"], node) == root.lower())
    return dict(included=True, success=row["success"], eligible=row["eligible"],
                committed=row["committed"], accepted=row["accepted"], refund=row["refund"],
                tokens=row["tokens"], executable=False, chainVerified=False, custodyVerified=False)


def main():
    _, path, root, sale, cut = sys.argv
    text = sys.stdin.buffer.read(67).decode("ascii")
    wallet = re.sub(r"\r?\n\Z", "", text)
    info = os.lstat(path)
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and 0 < info.st_size <= LIMIT)
    with open(path, "rb") as receipt:
        require(os.path.samestat(info, os.fstat(receipt.fileno())))
        raw = receipt.read(LIMIT + 1)
        require(len(raw) == info.st_size)
    sys.stdout.buffer.write(compact(verify(raw, root, sale, cut, wallet)) + b"\n")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RecursionError):
        # Even parser and filesystem messages can contain a private wallet or path.
        sys.exit("Private receipt check failed. Check the file, independent root and expected inputs.")
