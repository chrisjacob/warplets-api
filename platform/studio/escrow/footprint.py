"""Offline size and rent estimates for a hypothetical escrow. No RPC or funding."""
from struct import pack

import solders
from solders.hash import Hash
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.rent import Rent
from solders.transaction import Transaction


BUDGET = 1232
PAGE = 16
# Separate positions. Packed alternative shares a single discriminator, sale
# and initial ordinal. Each slot retains the complete wallet-specific payload.
HEADER = 8 + 32 + 4
SLOT = 32 + 8 + 1 + 32 + 1 + 4 + 8 + 8


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def measure(count):
    sponsor = Keypair()
    # Only the cursor is writable among instruction accounts. The sole
    # signer pays the fee and is not passed to the hypothetical program.
    accounts = [AccountMeta(Pubkey.new_unique(), False, i == 1)
                for i in range(count + 2)]
    data = pack("<8sIB", b"testpage", 0, count)
    ix = Instruction(Pubkey.new_unique(), data, accounts)
    message = Message([ix], sponsor.pubkey())
    wire = bytes(Transaction([sponsor], message, Hash.new_unique()))
    tx = Transaction.from_bytes(wire)
    check(tx.verify_with_results() == [True], "Expected one valid local signature")
    check(len(set(tx.message.account_keys)) == count + 4, "Unexpected address alias")
    header = tx.message.header
    check(header.num_readonly_signed_accounts == 0 and
          header.num_readonly_unsigned_accounts == count + 2, "Unexpected privileges")
    decoded = tx.message.instructions[0]
    check(len(decoded.accounts) == count + 2 and len(data) == 13 and decoded.data == data,
          "Unexpected instruction payload")
    return len(wire)


def sol(lamports):
    whole, fraction = divmod(lamports, 1_000_000_000)
    return f"{whole}.{fraction:09d}"


def main():
    check(solders.__version__ == "0.29.0", "Use the pinned solders 0.29.0 lab")
    print("Offline simulation only. No deployed program, chain rent quote, or funding.")
    print("Signed legacy transaction, one instruction, no compute budget instructions.")
    previous = 0
    for count in range(1, 64):
        size = measure(count)
        # Short vectors here use one-byte length prefixes. Each additional
        # position adds a 32-byte address and a one-byte instruction index.
        check(size == 248 + 33 * count, "Unexpected legacy packet size")
        if count in (1, PAGE):
            print(f"{count} position(s) in {size} bytes")
        if size > BUDGET:
            check(count > PAGE, "Page does not fit")
            print(f"Up to {count - 1} positions ({previous} bytes) fit in {BUDGET} bytes")
            print(f"{count} positions exceed the limit ({size} bytes)")
            break
        previous = size
    else:
        raise RuntimeError("Packet limit not found")

    rent = Rent.default()
    position = rent.minimum_balance(HEADER + SLOT)
    packed = rent.minimum_balance(HEADER + PAGE * SLOT)
    print("Hypothetical Rent.default() minimum balances in lamports")
    print(f"One {HEADER + SLOT}-byte position requires {position}")
    print(f"One {HEADER + PAGE * SLOT}-byte packed page requires {packed}")
    print("Excludes sale, cursor, token accounts, indexing and all transaction fees.")
    print("One complete verification pass. Packed pages reserve unused slots.")
    print("Positions   Pages   Separate_SOL     Packed_SOL")
    for count in (40, 100, 10_000, 100_000):
        pages = (count + PAGE - 1) // PAGE
        print(f"{count:9} {pages:7} {sol(position * count):>14} {sol(packed * pages):>14}")


if __name__ == "__main__":
    main()
