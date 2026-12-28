#![no_std]

use soroban_sdk::{
    assert_with_error, contract, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, symbol_short, token::TokenClient, Address, Bytes, Env, MuxedAddress, Vec,
};

const TESTNET_XLM: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const TESTNET_USDC: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const MAX_LINES: u32 = 16;
const MAX_TOTAL: i128 = 1_000_000 * 10_000_000; // Both assets have seven decimals.
const MAX_WINDOW: u32 = 90 * 86_400;
const DENOMINATOR: u32 = 10_000;
const HELD: u32 = 0;
const REFUNDED: u32 = 1;
const PAID: u32 = 2;

// Target 120 days at three seconds per ledger, subject to the network cap.
// A submitted get_quote or get can renew its entry permissionlessly. Simulation
// alone doesn't renew it. Archived entries may need restoration. Never delete
// even expired quotes, since the quote reserves its ID permanently.
const TARGET_TTL: u32 = 120 * 86_400 / 3;

#[contracttype]
enum Key {
    Quote(u64),
    Order(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Term {
    pub creator: Address,
    pub gross: i128,
    pub bps: u32,
    pub window: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub seller: Address,
    pub terms: Vec<Term>,
    pub expires: u64,
    pub funded: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Line {
    pub creator: Address,
    pub gross: i128,
    pub bps: u32,
    pub unlock: u64,
    pub status: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub buyer: Address,
    pub seller: Address,
    pub opened: u64,
    pub lines: Vec<Line>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    WrongAsset = 1,
    InvalidId = 2,
    WrongDestination = 3,
    Duplicate = 4,
    InvalidCart = 5,
    InvalidAmount = 6,
    InvalidBps = 7,
    InvalidWindow = 8,
    InvalidParty = 9,
    MissingOrder = 10,
    MissingLine = 11,
    Closed = 12,
    TooLate = 13,
    TooEarly = 14,
    InsufficientTtl = 15, // Reserved from v1. TTL extension is now best effort.
    MissingQuote = 16,
    InvalidValidity = 17,
    Expired = 18,
}

#[contractevent]
pub struct Quoted {
    #[topic]
    pub id: u64,
    pub seller: Address,
    pub total: i128,
    pub expires: u64,
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub id: u64,
    pub buyer: Address,
    pub seller: Address,
    pub total: i128,
    pub opened: u64,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub id: u64,
    #[topic]
    pub index: u32,
    pub buyer: Address,
    pub gross: i128,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub id: u64,
    #[topic]
    pub index: u32,
    pub seller: Address,
    pub seller_amount: i128,
    pub creator: Address,
    pub creator_amount: i128,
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

fn held(env: &Env, order: &Order, index: u32) -> Line {
    let line = order
        .lines
        .get(index)
        .unwrap_or_else(|| panic_with_error!(env, Error::MissingLine));
    assert_with_error!(env, line.status == HELD, Error::Closed);
    line
}

#[contract]
pub struct HemlineOffers;

#[contractimpl]
impl HemlineOffers {
    pub fn __constructor(env: Env, token: Address) {
        // Asset::Native is the four-byte zero discriminant in XDR. Deriving its
        // address locally also checks the current network against testnet.
        let native = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &[0; 4]))
            .deployed_address();
        assert_with_error!(
            &env,
            native == Address::from_str(&env, TESTNET_XLM)
                && (token == native || token == Address::from_str(&env, TESTNET_USDC)),
            Error::WrongAsset
        );
        env.storage()
            .instance()
            .set(&symbol_short!("token"), &token);
        renew(&env, None);
    }

    pub fn quote(env: Env, id: u64, seller: Address, terms: Vec<Term>, valid_for: u32) {
        let escrow = env.current_contract_address();
        assert_with_error!(&env, id != 0, Error::InvalidId);
        let key = Key::Quote(id);
        assert_with_error!(
            &env,
            !env.storage().persistent().has(&key),
            Error::Duplicate
        );
        assert_with_error!(&env, seller != escrow, Error::InvalidParty);
        assert_with_error!(
            &env,
            !terms.is_empty() && terms.len() <= MAX_LINES,
            Error::InvalidCart
        );
        assert_with_error!(
            &env,
            (60..=86_400).contains(&valid_for),
            Error::InvalidValidity
        );
        let expires = env
            .ledger()
            .timestamp()
            .checked_add(u64::from(valid_for))
            .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidValidity));
        let mut total = 0i128;
        for term in terms.iter() {
            assert_with_error!(&env, term.creator != escrow, Error::InvalidParty);
            assert_with_error!(
                &env,
                term.gross > 0 && term.gross <= MAX_TOTAL - total,
                Error::InvalidAmount
            );
            assert_with_error!(
                &env,
                (1..=DENOMINATOR).contains(&term.bps),
                Error::InvalidBps
            );
            assert_with_error!(
                &env,
                (1..=MAX_WINDOW).contains(&term.window),
                Error::InvalidWindow
            );
            total += term.gross;
        }
        seller.require_auth();
        let quote = Quote {
            seller,
            terms,
            expires,
            funded: false,
        };
        env.storage().persistent().set(&key, &quote);
        renew(&env, Some(key));
        Quoted {
            id,
            seller: quote.seller,
            total,
            expires,
        }
        .publish(&env);
    }

    pub fn fund(env: Env, id: u64, dest: MuxedAddress, buyer: Address) {
        let escrow = env.current_contract_address();
        assert_with_error!(&env, id != 0, Error::InvalidId);
        assert_with_error!(
            &env,
            dest.id() == Some(id) && dest.address() == escrow,
            Error::WrongDestination
        );
        assert_with_error!(&env, buyer != escrow, Error::InvalidParty);
        let mut quote = Self::get_quote(env.clone(), id);
        assert_with_error!(&env, !quote.funded, Error::Duplicate);
        let opened = env.ledger().timestamp();
        assert_with_error!(&env, opened < quote.expires, Error::Expired);

        // Only the seller's stored, validated terms can determine the debit.
        let mut lines = Vec::new(&env);
        let mut total = 0i128;
        for term in quote.terms.iter() {
            let unlock = opened
                .checked_add(u64::from(term.window))
                .unwrap_or_else(|| panic_with_error!(&env, Error::InvalidWindow));
            lines.push_back(Line {
                creator: term.creator,
                gross: term.gross,
                bps: term.bps,
                unlock,
                status: HELD,
            });
            total += term.gross;
        }

        buyer.require_auth();
        quote.funded = true;
        env.storage().persistent().set(&Key::Quote(id), &quote);
        let order = Order {
            buyer,
            seller: quote.seller,
            opened,
            lines,
        };
        env.storage().persistent().set(&Key::Order(id), &order);
        renew(&env, Some(Key::Order(id)));
        token(&env).transfer(&order.buyer, &dest, &total);
        Funded {
            id,
            buyer: order.buyer,
            seller: order.seller,
            total,
            opened,
        }
        .publish(&env);
    }

    pub fn refund(env: Env, id: u64, index: u32) {
        let mut order = Self::get(env.clone(), id);
        let mut line = held(&env, &order, index);
        assert_with_error!(&env, env.ledger().timestamp() < line.unlock, Error::TooLate);
        order.seller.require_auth();

        let gross = line.gross;
        line.status = REFUNDED;
        order.lines.set(index, line);
        env.storage().persistent().set(&Key::Order(id), &order);
        token(&env).transfer(&env.current_contract_address(), &order.buyer, &gross);
        Refunded {
            id,
            index,
            buyer: order.buyer,
            gross,
        }
        .publish(&env);
    }

    pub fn settle(env: Env, id: u64, index: u32) {
        let mut order = Self::get(env.clone(), id);
        let mut line = held(&env, &order, index);
        assert_with_error!(
            &env,
            env.ledger().timestamp() >= line.unlock,
            Error::TooEarly
        );

        // Both factors are bounded at quoting. Give all rounding dust to the seller.
        let creator_amount = line.gross * i128::from(line.bps) / i128::from(DENOMINATOR);
        let seller_amount = line.gross - creator_amount;
        line.status = PAID;
        order.lines.set(index, line.clone());
        env.storage().persistent().set(&Key::Order(id), &order);

        let token = token(&env);
        let escrow = env.current_contract_address();
        if seller_amount > 0 {
            token.transfer(&escrow, &order.seller, &seller_amount);
        }
        if creator_amount > 0 {
            token.transfer(&escrow, &line.creator, &creator_amount);
        }
        Settled {
            id,
            index,
            seller: order.seller,
            seller_amount,
            creator: line.creator,
            creator_amount,
        }
        .publish(&env);
    }

    pub fn get_quote(env: Env, id: u64) -> Quote {
        let key = Key::Quote(id);
        let quote = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MissingQuote));
        renew(&env, Some(key));
        quote
    }

    pub fn get(env: Env, id: u64) -> Order {
        let key = Key::Order(id);
        let order = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MissingOrder));
        renew(&env, Some(key));
        order
    }
}

#[cfg(test)]
mod test;
