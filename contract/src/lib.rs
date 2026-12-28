#![no_std]

use soroban_sdk::{
    assert_with_error, contract, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, symbol_short, token::TokenClient, Address, Bytes, Env, MuxedAddress, Vec,
};

const TESTNET_XLM: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const MAX_LINES: u32 = 16;
const MAX_TOTAL: i128 = 1_000_000 * 10_000_000; // 1 million XLM in stroops
const MAX_WINDOW: u32 = 86_400; // Seconds, for this testnet demo only.
const DENOMINATOR: u32 = 10_000;
const HELD: u32 = 0;
const REFUNDED: u32 = 1;
const PAID: u32 = 2;

// TTL counts ledgers, not seconds. Leave a margin even at one close per second.
// Long-idle entries can still require restoration. Never delete closed orders.
const RENEW_BELOW: u32 = 3 * MAX_WINDOW;
const EXTEND_TO: u32 = 2 * RENEW_BELOW;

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
    InsufficientTtl = 15,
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

fn xlm(env: &Env) -> TokenClient<'_> {
    let token: Address = env
        .storage()
        .instance()
        .get(&symbol_short!("token"))
        .unwrap();
    TokenClient::new(env, &token)
}

fn renew(env: &Env, id: u64) {
    env.storage().instance().extend_ttl(RENEW_BELOW, EXTEND_TO);
    env.storage()
        .persistent()
        .extend_ttl(&id, RENEW_BELOW, EXTEND_TO);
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
pub struct Hemline;

#[contractimpl]
impl Hemline {
    pub fn __constructor(env: Env, token: Address) {
        // Asset::Native is the four-byte zero discriminant in XDR. Deriving its
        // address locally also checks the current network against testnet.
        let native = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &[0; 4]))
            .deployed_address();
        assert_with_error!(
            &env,
            token == native && token == Address::from_str(&env, TESTNET_XLM),
            Error::WrongAsset
        );
        env.storage()
            .instance()
            .set(&symbol_short!("token"), &token);
        env.storage().instance().extend_ttl(RENEW_BELOW, EXTEND_TO);
    }

    pub fn fund(
        env: Env,
        id: u64,
        dest: MuxedAddress,
        buyer: Address,
        seller: Address,
        terms: Vec<Term>,
    ) {
        let escrow = env.current_contract_address();
        assert_with_error!(&env, id != 0, Error::InvalidId);
        assert_with_error!(
            &env,
            dest.id() == Some(id) && dest.address() == escrow,
            Error::WrongDestination
        );
        assert_with_error!(&env, !env.storage().persistent().has(&id), Error::Duplicate);
        assert_with_error!(
            &env,
            buyer != escrow && seller != escrow,
            Error::InvalidParty
        );
        assert_with_error!(
            &env,
            !terms.is_empty() && terms.len() <= MAX_LINES,
            Error::InvalidCart
        );
        assert_with_error!(
            &env,
            env.storage().max_ttl() >= RENEW_BELOW,
            Error::InsufficientTtl
        );

        let opened = env.ledger().timestamp();
        let mut lines = Vec::new(&env);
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
        xlm(&env).transfer(&buyer, &dest, &total);
        let order = Order {
            buyer,
            seller,
            opened,
            lines,
        };
        env.storage().persistent().set(&id, &order);
        renew(&env, id);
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
        env.storage().persistent().set(&id, &order);
        xlm(&env).transfer(&env.current_contract_address(), &order.buyer, &gross);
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

        // Both factors are bounded at funding. Give all rounding dust to the seller.
        let creator_amount = line.gross * i128::from(line.bps) / i128::from(DENOMINATOR);
        let seller_amount = line.gross - creator_amount;
        line.status = PAID;
        order.lines.set(index, line.clone());
        env.storage().persistent().set(&id, &order);

        let token = xlm(&env);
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

    pub fn get(env: Env, id: u64) -> Order {
        let order = env
            .storage()
            .persistent()
            .get(&id)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MissingOrder));
        renew(&env, id);
        order
    }
}

#[cfg(test)]
mod test;
