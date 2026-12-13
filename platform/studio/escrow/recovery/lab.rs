//! Isolated LiteSVM experiment using a past, synthetic founding window.
//! No release, token, fee, upgrade, sweep or real-world launch route.
#![no_std]
#![forbid(unsafe_code)]

use pinocchio::{
    account_info::AccountInfo as Account, instruction::Signer, no_allocator, nostd_panic_handler,
    program_entrypoint, program_error::ProgramError as Error,
    pubkey::{try_find_program_address, Pubkey}, seeds, sysvars::{clock::Clock, rent::Rent, Sysvar},
    ProgramResult,
};
use pinocchio_system::instructions::{Allocate, Assign, Transfer};

// Reserve one extra entry to reject trailing accounts even if the loader
// helper truncates at the declared maximum. No instruction accepts six.
program_entrypoint!(process, 6);
no_allocator!();
nostd_panic_handler!();

const OPEN: u64 = 1_704_067_200; // 1 Jan 2024 UTC
const DEADLINE: u64 = 1_735_689_600; // 1 Jan 2025 UTC, including leap day
const NOTICE: u64 = OPEN + 3 * 86_400; // illustrative only
const GRACE: u64 = 3_600; // illustrative missed-opening interval
const SOL: u64 = 1_000_000_000;
const MIN: u64 = SOL / 10; // synthetic US$100/SOL
const MAX: u64 = SOL * 100;
const FLOOR: u64 = SOL * 40;
const SALE: &[u8; 8] = b"LABSALE1";
const BID: &[u8; 8] = b"LABBID01";

// Fixed-length little-endian records. No data offsets come from a caller.
// Sale contains its tag, admission key, optional close, clipped sum, funded
// count, unpaid principal and cumulative post-close refunds.
const CLOSE: usize = 40;
const COVER: usize = 48;
const COUNT: usize = 56;
const OWED: usize = 64;
const REFUNDED: usize = 72;
const SALE_SPACE: usize = 80;
const BALANCE: usize = 8;
const SEQUENCE: usize = 16;
const BID_SPACE: usize = 24;

const WINDOW: Error = Error::Custom(1);
const TERMS: Error = Error::Custom(2);
const STALE: Error = Error::Custom(3);
const LOCKED: Error = Error::Custom(4);
const EMPTY: Error = Error::Custom(5);
const INVALID: Error = Error::InvalidAccountData;

fn read(data: &[u8], start: usize) -> u64 {
    let mut bytes = [0; 8];
    bytes.copy_from_slice(&data[start..start + 8]);
    u64::from_le_bytes(bytes)
}
fn put(data: &mut [u8], start: usize, n: u64) {
    data[start..start + 8].copy_from_slice(&n.to_le_bytes());
}
fn add(x: u64, y: u64) -> Result<u64, Error> {
    x.checked_add(y).ok_or(Error::ArithmeticOverflow)
}
fn sub(x: u64, y: u64) -> Result<u64, Error> {
    x.checked_sub(y).ok_or(Error::ArithmeticOverflow)
}

fn sign(a: &Account) -> ProgramResult {
    if !a.is_signer() { return Err(Error::MissingRequiredSignature); }
    Ok(())
}
fn system(a: &Account) -> ProgramResult {
    if a.key() != &pinocchio_system::ID || !a.executable() {
        return Err(Error::IncorrectProgramId);
    }
    Ok(())
}

fn check_address(
    id: &Pubkey, account: &Account, tag: &[u8; 8], parent: &Pubkey, subject: &Pubkey,
) -> Result<u8, Error> {
    let (key, bump) = try_find_program_address(&[tag, parent, subject], id)
        .ok_or(Error::InvalidSeeds)?;
    if account.key() != &key || account.is_signer() || account.executable() {
        return Err(INVALID);
    }
    Ok(bump)
}

// The sponsor funds only missing rent. A pre-existing SOL balance cannot
// establish a membership, count as a commitment, or block allocation.
fn allocate(
    id: &Pubkey, payer: &Account, account: &Account, tag: &[u8; 8], parent: &Pubkey,
    subject: &Pubkey, size: usize,
) -> ProgramResult {
    let bump = [check_address(id, account, tag, parent, subject)?];
    if !account.is_writable() || !account.is_owned_by(&pinocchio_system::ID)
        || !account.data_is_empty() { return Err(Error::AccountAlreadyInitialized); }
    let rent = Rent::get()?.minimum_balance(size);
    let missing = rent.saturating_sub(account.lamports());
    if missing > 0 {
        Transfer { from: payer, to: account, lamports: missing }.invoke()?;
    }
    let seeds = seeds!(tag, parent, subject, &bump);
    let signer = [Signer::from(&seeds)];
    Allocate { account, space: size as u64 }.invoke_signed(&signer)?;
    Assign { account, owner: id }.invoke_signed(&signer)?;
    if !account.is_owned_by(id) || account.data_len() != size || account.lamports() < rent {
        return Err(INVALID);
    }
    account.try_borrow_mut_data()?[..8].copy_from_slice(tag);
    Ok(())
}

fn validate_sale(id: &Pubkey, sale: &Account, authority: Option<&Account>) -> ProgramResult {
    if !sale.is_owned_by(id) || sale.data_len() != SALE_SPACE { return Err(INVALID); }
    let state = sale.try_borrow_data()?;
    if &state[..8] != SALE { return Err(INVALID); }
    let admin: &Pubkey = state[8..40].try_into().map_err(|_| INVALID)?;
    check_address(id, sale, SALE, id, admin)?;
    if let Some(a) = authority {
        sign(a)?;
        if admin != a.key() { return Err(INVALID); }
    }
    Ok(())
}
fn closes(state: &[u8]) -> u64 {
    match read(state, CLOSE) { 0 => DEADLINE, time => time }
}
fn clears(state: &[u8]) -> bool {
    // For this exact rate FLOOR/40 = 1 SOL. The general two-bucket
    // calculation is required for rates where the division is not exact.
    read(state, COUNT) >= 40 && read(state, COVER) >= FLOOR
}
fn require_open(now: u64, state: &[u8]) -> ProgramResult {
    if now < OPEN || now >= closes(state) { return Err(WINDOW); }
    Ok(())
}

fn process(id: &Pubkey, accounts: &[Account], data: &[u8]) -> ProgramResult {
    let now = u64::try_from(Clock::get()?.unix_timestamp).map_err(|_| WINDOW)?;
    match (data, accounts) {
        ([0], [admin, sale, sys]) => {
            if now < OPEN - 86_400 || now >= OPEN { return Err(WINDOW); }
            sign(admin)?;
            system(sys)?;
            allocate(id, admin, sale, SALE, id, admin.key(), SALE_SPACE)?;
            sale.try_borrow_mut_data()?[8..40].copy_from_slice(admin.key());
        }
        ([1], [admin, sale, buyer, bid, sys]) => {
            validate_sale(id, sale, Some(admin))?;
            system(sys)?;
            if now >= closes(&sale.try_borrow_data()?) { return Err(WINDOW); }
            allocate(id, admin, bid, BID, sale.key(), buyer.key(), BID_SPACE)?;
        }
        ([2, args @ ..], [buyer, sale, bid, sys]) if args.len() == 16 => {
            system(sys)?;
            change(id, now, buyer, sale, bid, args, true)?;
        }
        ([3, args @ ..], [buyer, sale, bid]) if args.len() == 16 => {
            change(id, now, buyer, sale, bid, args, false)?;
        }
        ([4], [admin, sale]) => {
            validate_sale(id, sale, Some(admin))?;
            let mut state = sale.try_borrow_mut_data()?;
            require_open(now, &state)?;
            if now < NOTICE || !clears(&state) { return Err(TERMS); }
            put(&mut state, CLOSE, now);
        }
        ([5], [buyer, sale, bid]) => {
            // No administrator, operator, server, receipt or claimant signature.
            // The caller can only trigger payment to this bid's original buyer.
            position(id, buyer, sale, bid)?;
            let mut state = sale.try_borrow_mut_data()?;
            let close = closes(&state);
            if now < close || (clears(&state) && now < add(close, GRACE)?) {
                return Err(LOCKED);
            }
            let mut entry = bid.try_borrow_mut_data()?;
            let amount = read(&entry, BALANCE);
            if amount == 0 { return Err(EMPTY); }
            let refunded = add(read(&state, REFUNDED), amount)?;
            let left = sub(read(&state, OWED), amount)?;
            pay(sale, buyer, amount)?;
            put(&mut entry, BALANCE, 0);
            put(&mut state, REFUNDED, refunded);
            put(&mut state, OWED, left);
            // Preserve the frozen coverage and count across refunds.
        }
        _ => return Err(Error::InvalidInstructionData),
    }
    Ok(())
}

fn position(id: &Pubkey, buyer: &Account, sale: &Account, bid: &Account) -> ProgramResult {
    validate_sale(id, sale, None)?;
    check_address(id, bid, BID, sale.key(), buyer.key())?;
    if !sale.is_writable() || !bid.is_writable() || !buyer.is_writable()
        || buyer.key() == sale.key() || buyer.key() == bid.key()
        || !bid.is_owned_by(id) || bid.data_len() != BID_SPACE
        || &bid.try_borrow_data()?[..8] != BID { return Err(INVALID); }
    Ok(())
}
fn pay(sale: &Account, buyer: &Account, amount: u64) -> ProgramResult {
    let after = sub(sale.lamports(), amount)?;
    let received = add(buyer.lamports(), amount)?;
    *sale.try_borrow_mut_lamports()? = after;
    *buyer.try_borrow_mut_lamports()? = received;
    Ok(())
}

fn change(id: &Pubkey, now: u64, buyer: &Account, sale: &Account, bid: &Account,
          args: &[u8], deposit: bool) -> ProgramResult {
    sign(buyer)?;
    position(id, buyer, sale, bid)?;
    let amount = read(args, 8);
    if amount == 0 { return Err(TERMS); }
    let (balance, sequence) = {
        let entry = bid.try_borrow_data()?;
        (read(&entry, BALANCE), read(&entry, SEQUENCE))
    };
    if sequence != read(args, 0) { return Err(STALE); }
    let (owed, cover, count) = {
        let state = sale.try_borrow_data()?;
        require_open(now, &state)?;
        (read(&state, OWED), read(&state, COVER), read(&state, COUNT))
    };
    let next = if deposit { add(balance, amount)? } else { sub(balance, amount)? };
    if next != 0 && !(MIN..=MAX).contains(&next) { return Err(TERMS); }
    let next_owed = add(sub(owed, balance)?, next)?;
    let next_cover = add(sub(cover, balance.min(SOL))?, next.min(SOL))?;
    let next_count = add(sub(count, u64::from(balance > 0))?, u64::from(next > 0))?;
    let before = sale.lamports();
    if before < owed { return Err(INVALID); }
    if deposit {
        if !buyer.is_owned_by(&pinocchio_system::ID) || !buyer.data_is_empty() {
            return Err(INVALID);
        }
        Transfer { from: buyer, to: sale, lamports: amount }.invoke()?;
        if sale.lamports() != add(before, amount)? { return Err(INVALID); }
    } else {
        pay(sale, buyer, amount)?;
    }
    let mut state = sale.try_borrow_mut_data()?;
    put(&mut state, COUNT, next_count);
    put(&mut state, COVER, next_cover);
    put(&mut state, OWED, next_owed);
    let mut entry = bid.try_borrow_mut_data()?;
    put(&mut entry, BALANCE, next);
    put(&mut entry, SEQUENCE, add(sequence, 1)?);
    Ok(())
}
