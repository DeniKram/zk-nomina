//! On-chain receipt log, paged. Leaf i lives in page i / PAGE_SIZE.
//! Paging keeps reads cheap: the whole 4096-leaf tree is 128 storage entries.
//! One `receipts` call returns at most MAX_PER_CALL receipts: 32 receipts are
//! ~7.7 KB of XDR, safely under txMaxContractEventsSizeBytes (16 KB on
//! testnet), which also bounds the return value.
use soroban_sdk::{Env, Vec};

use crate::storage::{get_p, set_p, DataKey};
use crate::types::Receipt;

pub const PAGE_SIZE: u32 = 32;
pub const MAX_PER_CALL: u32 = 32;

/// Appends the receipt for leaf `index` (must be the next index).
pub fn append(env: &Env, index: u32, receipt: Receipt) {
    let key = DataKey::ReceiptPage(index / PAGE_SIZE);
    let mut page: Vec<Receipt> = get_p(env, &key).unwrap_or_else(|| Vec::new(env));
    debug_assert_eq!(page.len(), index % PAGE_SIZE);
    page.push_back(receipt);
    set_p(env, &key, &page);
}

/// Receipts with indices [from, min(from + count, total, from + MAX_PER_CALL)).
pub fn range(env: &Env, total: u32, from: u32, count: u32) -> Vec<Receipt> {
    let mut out = Vec::new(env);
    if from >= total {
        return out;
    }
    let end = from
        .saturating_add(count.min(MAX_PER_CALL))
        .min(total);
    let mut page_no = u32::MAX;
    let mut page: Vec<Receipt> = Vec::new(env);
    for i in from..end {
        if i / PAGE_SIZE != page_no {
            page_no = i / PAGE_SIZE;
            page = get_p(env, &DataKey::ReceiptPage(page_no)).expect("receipt page missing");
        }
        out.push_back(page.get(i % PAGE_SIZE).unwrap());
    }
    out
}
