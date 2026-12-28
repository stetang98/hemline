#![no_std]

use soroban_sdk::{
    assert_with_error, contract, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, symbol_short, token::TokenClient, Address, Bytes, BytesN, Env, Vec,
};

const TESTNET_XLM: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TESTNET_USDC: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const MAX_LINES: u32 = 16;
const MAX_TOTAL: i128 = 1_000_000 * 10_000_000;
const MAX_WINDOW: u32 = 90 * 86_400;
const MANDATE_LIFETIME: u64 = 3_600;
// Aim for 120 days at three seconds per ledger, subject to the network cap.
const TARGET_TTL: u32 = 120 * 86_400 / 3;

#[contracttype]
enum Key {
    Pool(u64),
    Mandate(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mandate {
    pub creator: Address,
    pub store: Address,
    pub desk: Address,
    pub fees: Vec<i128>,
    pub windows: Vec<u32>,
    pub expires: u64,
    pub manifest: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pool {
    pub store: Address,
    pub desk: Address,
    pub creator: Address,
    pub fees: Vec<i128>,
    pub cutoffs: Vec<u64>,
    pub opened: u64,
    pub store_ok: u32,
    pub desk_ok: u32,
    pub voided: u32,
    pub paid: u32,
    pub manifest: BytesN<32>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    WrongAsset = 1,
    InvalidId = 2,
    Duplicate = 4,
    InvalidPool = 5,
    InvalidAmount = 6,
    DuplicateVote = 7,
    InvalidWindow = 8,
    InvalidParty = 9,
    MissingPool = 10,
    InvalidMask = 11,
    Closed = 12,
    TooLate = 13,
    TooEarly = 14,
    MissingMandate = 16,
    MandateMismatch = 17,
    Expired = 18,
    ManifestMismatch = 19,
}

#[contractevent]
pub struct Nominated {
    #[topic]
    pub id: u64,
    pub creator: Address,
    pub store: Address,
    pub desk: Address,
    pub expires: u64,
}

#[contractevent]
pub struct Reserved {
    #[topic]
    pub id: u64,
    pub store: Address,
    pub desk: Address,
    pub creator: Address,
    pub total: i128,
    pub opened: u64,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub id: u64,
    pub by: Address,
    pub mask: u32,
    pub voided: u32,
    pub amount: i128,
}

#[contractevent]
pub struct Released {
    #[topic]
    pub id: u64,
    pub mask: u32,
    pub amount: i128,
    pub creator: Address,
}

fn token(env: &Env) -> TokenClient<'_> {
    let token: Address = env
        .storage()
        .instance()
        .get(&symbol_short!("token"))
        .unwrap();
    TokenClient::new(env, &token)
}

fn renew(env: &Env, key: Option<Key>) {
    let storage = env.storage();
    let target = TARGET_TTL.min(storage.max_ttl());
    let threshold = target * 3 / 4;
    storage.instance().extend_ttl(threshold, target);
    if let Some(key) = key {
        storage.persistent().extend_ttl(&key, threshold, target);
    }
}

// Check the canonical StrKey type without requiring a live account or trustline.
fn classic(address: &Address) -> bool {
    address.to_string().to_bytes().first() == Some(b'G')
}

fn selected(mask: u32) -> impl Iterator<Item = u32> {
    (0..MAX_LINES).filter(move |i| mask & (1 << i) != 0)
}

impl Pool {
    fn check_open(&self, env: &Env, mask: u32) {
        assert_with_error!(
            env,
            mask != 0 && mask < (1 << self.fees.len()),
            Error::InvalidMask
        );
        assert_with_error!(env, mask & (self.voided | self.paid) == 0, Error::Closed);
    }

    fn amount(&self, mask: u32) -> i128 {
        selected(mask).map(|i| self.fees.get_unchecked(i)).sum()
    }
}

#[contract]
pub struct HemlineBound;

#[contractimpl]
impl HemlineBound {
    pub fn __constructor(env: Env, token: Address) {
        // Derive the native SAC locally to check the network independently
        // of the caller-supplied USDC address.
        let native = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &[0; 4]))
            .deployed_address();
        assert_with_error!(
            &env,
            native == Address::from_str(&env, TESTNET_XLM)
                && token == Address::from_str(&env, TESTNET_USDC),
            Error::WrongAsset
        );
        env.storage()
            .instance()
            .set(&symbol_short!("token"), &token);
        renew(&env, None);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn nominate(
        env: Env,
        id: u64,
        creator: Address,
        store: Address,
        desk: Address,
        fees: Vec<i128>,
        windows: Vec<u32>,
        manifest: BytesN<32>,
    ) {
        assert_with_error!(&env, id != 0, Error::InvalidId);
        assert_with_error!(
            &env,
            manifest != BytesN::from_array(&env, &[0; 32]),
            Error::ManifestMismatch
        );
        let key = Key::Mandate(id);
        assert_with_error!(
            &env,
            !env.storage().persistent().has(&key),
            Error::Duplicate
        );
        // All contract addresses, including this escrow, are excluded.
        assert_with_error!(
            &env,
            store != desk
                && store != creator
                && desk != creator
                && classic(&store)
                && classic(&desk)
                && classic(&creator),
            Error::InvalidParty
        );
        assert_with_error!(
            &env,
            !fees.is_empty() && fees.len() <= MAX_LINES && fees.len() == windows.len(),
            Error::InvalidPool
        );
        let now = env.ledger().timestamp();
        let expires = now
            .checked_add(MANDATE_LIFETIME)
            .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidWindow));
        let mut total = 0i128;
        for (fee, window) in fees.iter().zip(windows.iter()) {
            assert_with_error!(
                &env,
                fee > 0 && fee <= MAX_TOTAL - total,
                Error::InvalidAmount
            );
            assert_with_error!(
                &env,
                (1..=MAX_WINDOW).contains(&window) && now.checked_add(u64::from(window)).is_some(),
                Error::InvalidWindow
            );
            total += fee;
        }

        creator.require_auth();
        let mandate = Mandate {
            creator,
            store,
            desk,
            fees,
            windows,
            expires,
            manifest,
        };
        env.storage().persistent().set(&key, &mandate);
        renew(&env, Some(key));
        Nominated {
            id,
            creator: mandate.creator,
            store: mandate.store,
            desk: mandate.desk,
            expires,
        }
        .publish(&env);
    }

    // Keep the signed terms even after expiry or funding. The permanent pool
    // record marks a mandate as used without modifying the creator's terms.
    pub fn get_mandate(env: Env, id: u64) -> Mandate {
        assert_with_error!(&env, id != 0, Error::InvalidId);
        let key = Key::Mandate(id);
        let mandate = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MissingMandate));
        renew(&env, Some(key));
        mandate
    }

    #[allow(clippy::too_many_arguments)]
    pub fn reserve(
        env: Env,
        id: u64,
        store: Address,
        desk: Address,
        creator: Address,
        fees: Vec<i128>,
        windows: Vec<u32>,
        manifest: BytesN<32>,
    ) {
        let mandate = Self::get_mandate(env.clone(), id);
        assert_with_error!(&env, manifest == mandate.manifest, Error::ManifestMismatch);
        // A substituted desk must still fail with #17 on a funded pool.
        assert_with_error!(
            &env,
            mandate.creator == creator
                && mandate.store == store
                && mandate.desk == desk
                && mandate.fees == fees
                && mandate.windows == windows,
            Error::MandateMismatch
        );
        let key = Key::Pool(id);
        assert_with_error!(
            &env,
            !env.storage().persistent().has(&key),
            Error::Duplicate
        );
        let opened = env.ledger().timestamp();
        assert_with_error!(&env, opened < mandate.expires, Error::Expired);

        // Fees are bounded at nomination. Cutoffs start at funding.
        let total: i128 = mandate.fees.iter().sum();
        let mut cutoffs = Vec::new(&env);
        for window in mandate.windows.iter() {
            cutoffs.push_back(
                opened
                    .checked_add(u64::from(window))
                    .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidWindow)),
            );
        }

        mandate.store.require_auth();
        let pool = Pool {
            store: mandate.store,
            desk: mandate.desk,
            creator: mandate.creator,
            fees: mandate.fees,
            cutoffs,
            opened,
            store_ok: 0,
            desk_ok: 0,
            voided: 0,
            paid: 0,
            manifest: mandate.manifest,
        };
        env.storage().persistent().set(&key, &pool);
        renew(&env, Some(key));
        let token = token(&env);
        let escrow = env.current_contract_address();
        token.transfer(&pool.store, &escrow, &total);
        Reserved {
            id,
            store: pool.store,
            desk: pool.desk,
            creator: pool.creator,
            total,
            opened,
        }
        .publish(&env);
    }

    pub fn approve(env: Env, id: u64, by: Address, mask: u32, manifest: BytesN<32>) {
        let mut pool = Self::get(env.clone(), id);
        assert_with_error!(&env, manifest == pool.manifest, Error::ManifestMismatch);
        pool.check_open(&env, mask);
        let votes = if by == pool.store {
            &mut pool.store_ok
        } else if by == pool.desk {
            &mut pool.desk_ok
        } else {
            panic_with_error!(&env, Error::InvalidParty);
        };
        assert_with_error!(&env, *votes & mask == 0, Error::DuplicateVote);
        let now = env.ledger().timestamp();
        for i in selected(mask) {
            assert_with_error!(&env, now < pool.cutoffs.get_unchecked(i), Error::TooLate);
        }

        by.require_auth();
        *votes |= mask;
        // Every selected bit was open, so only this call's matches can move funds.
        let voided = mask & pool.store_ok & pool.desk_ok;
        let amount = pool.amount(voided);
        pool.voided |= voided;
        env.storage().persistent().set(&Key::Pool(id), &pool);
        if amount > 0 {
            token(&env).transfer(&env.current_contract_address(), &pool.store, &amount);
        }
        Approved {
            id,
            by,
            mask,
            voided,
            amount,
        }
        .publish(&env);
    }

    pub fn release(env: Env, id: u64, mask: u32) {
        let mut pool = Self::get(env.clone(), id);
        pool.check_open(&env, mask);
        let now = env.ledger().timestamp();
        for i in selected(mask) {
            assert_with_error!(&env, now >= pool.cutoffs.get_unchecked(i), Error::TooEarly);
        }

        let amount = pool.amount(mask);
        pool.paid |= mask;
        env.storage().persistent().set(&Key::Pool(id), &pool);
        token(&env).transfer(&env.current_contract_address(), &pool.creator, &amount);
        Released {
            id,
            mask,
            amount,
            creator: pool.creator,
        }
        .publish(&env);
    }

    // Retain closed pools permanently to prevent ID reuse. A submitted get
    // renews both the pool and instance. A simulation alone cannot do so.
    pub fn get(env: Env, id: u64) -> Pool {
        assert_with_error!(&env, id != 0, Error::InvalidId);
        let key = Key::Pool(id);
        let pool = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MissingPool));
        renew(&env, Some(key));
        pool
    }
}

#[cfg(test)]
mod test;
