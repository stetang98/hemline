extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::{Instance, Persistent},
        AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events, Ledger, MuxedAddress as _,
    },
    vec,
    xdr::{self, WriteXdr},
    Event, IntoVal, Map, String, Symbol, TryFromVal, Val,
};
use std::rc::Rc;

const ISSUER: &str = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const ID: u64 = 0xedcb_a987_6543_2101;
const START: u64 = 1_800_000_000;
const UNIT: i128 = 10_000_000;
const INITIAL: i128 = 500 * UNIT;
const TOTAL: i128 = 120 * UNIT;
const ELEVEN_DAYS: u32 = 11 * 86_400;

fn testnet() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let passphrase = Bytes::from_slice(&env, b"Test SDF Network ; September 2015");
    env.ledger()
        .set_network_id(env.crypto().sha256(&passphrase).to_array());
    env.ledger().set_timestamp(START);
    env.ledger().set_base_reserve(5_000_000);
    assert_eq!(env.ledger().get().protocol_version, 30);
    env
}

// Synthetic classic accounts and trustlines in the in-memory host. Use the
// actual SAC implementation for both assets, including failed transfers.
fn put(env: &Env, key: xdr::LedgerKey, data: xdr::LedgerEntryData) {
    let entry = xdr::LedgerEntry {
        data,
        ..Default::default()
    };
    env.host()
        .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
        .unwrap();
}

fn account(env: &Env, account_id: xdr::AccountId) -> Address {
    put(
        env,
        xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
            account_id: account_id.clone(),
        }),
        xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: account_id.clone(),
            balance: INITIAL as i64,
            thresholds: xdr::Thresholds([1; 4]),
            ..Default::default()
        }),
    );
    Address::try_from_val(env, &xdr::ScAddress::Account(account_id)).unwrap()
}

fn id(byte: u8) -> xdr::AccountId {
    xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
        [byte; 32],
    )))
}

fn trust(env: &Env, account_id: xdr::AccountId, usdc: &xdr::AlphaNum4) {
    let asset = xdr::TrustLineAsset::CreditAlphanum4(usdc.clone());
    put(
        env,
        xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine {
            account_id: account_id.clone(),
            asset: asset.clone(),
        }),
        xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry {
            account_id,
            asset,
            balance: INITIAL as i64,
            limit: i64::MAX,
            flags: xdr::TrustLineFlags::AuthorizedFlag as u32,
            ..Default::default()
        }),
    );
}

fn usdc() -> xdr::AlphaNum4 {
    xdr::AlphaNum4 {
        asset_code: xdr::AssetCode4(*b"USDC"),
        issuer: ISSUER.parse().unwrap(),
    }
}

// Run the same suite against the release with HEMLINE_WASM=<file>.
fn register(env: &Env, token: &Address) -> Address {
    if let Some(path) = std::env::var_os("HEMLINE_WASM") {
        let wasm = std::fs::read(path).unwrap();
        env.register(wasm.as_slice(), (token,))
    } else {
        env.register(HemlineOffers, (token,))
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_usdc_with_another_issuer() {
    let env = testnet();
    let asset = xdr::Asset::CreditAlphanum4(xdr::AlphaNum4 {
        issuer: id(9),
        ..usdc()
    });
    let bytes = asset.to_xdr(xdr::Limits::none()).unwrap();
    let impostor = env
        .deployer()
        .with_stellar_asset(Bytes::from_slice(&env, &bytes))
        .deployed_address();
    register(&env, &impostor);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_testnet_address_on_another_network() {
    let env = testnet();
    env.ledger().set_network_id([42; 32]);
    register(&env, &Address::from_str(&env, TESTNET_USDC));
}

struct Cart {
    env: Env,
    contract: Address,
    dest: MuxedAddress,
    token: Address,
    buyer: Address,
    seller: Address,
    tote: Address,
    cap: Address,
}

impl Cart {
    fn new() -> Self {
        Self::with_asset(testnet(), xdr::Asset::Native)
    }

    fn with_asset(env: Env, asset: xdr::Asset) -> Self {
        let expected = if let xdr::Asset::CreditAlphanum4(usdc) = &asset {
            account(&env, usdc.issuer.clone());
            for byte in 1..=4 {
                trust(&env, id(byte), usdc);
            }
            TESTNET_USDC
        } else {
            TESTNET_XLM
        };
        let bytes = asset.to_xdr(xdr::Limits::none()).unwrap();
        let token = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &bytes))
            .deploy();
        assert_eq!(token, Address::from_str(&env, expected));
        let contract = register(&env, &token);
        let w = MuxedAddress::new(&contract, ID).to_strkey();
        let dest = MuxedAddress::from_string(&w);
        assert_eq!(dest.address(), contract);
        assert_eq!(dest.id(), Some(ID));
        Self {
            buyer: account(&env, id(1)),
            seller: account(&env, id(2)),
            tote: account(&env, id(3)),
            cap: account(&env, id(4)),
            env,
            contract,
            dest,
            token,
        }
    }

    fn client(&self) -> HemlineOffersClient<'_> {
        HemlineOffersClient::new(&self.env, &self.contract)
    }

    fn terms(&self) -> Vec<Term> {
        vec![
            &self.env,
            Term {
                creator: self.tote.clone(),
                gross: 72 * UNIT,
                bps: 1500,
                window: 300,
            },
            Term {
                creator: self.cap.clone(),
                gross: 48 * UNIT,
                bps: 1000,
                window: 15,
            },
        ]
    }

    fn quote(&self, terms: &Vec<Term>) {
        self.client()
            .mock_all_auths()
            .quote(&ID, &self.seller, terms, &60);
    }

    fn pay(&self) {
        self.client()
            .mock_all_auths()
            .fund(&ID, &self.dest, &self.buyer);
    }

    fn fund(&self) {
        self.quote(&self.terms());
        self.pay();
    }

    fn balances(&self) -> [i128; 5] {
        let token = TokenClient::new(&self.env, &self.token);
        let deltas = [
            token.balance(&self.buyer) - INITIAL,
            token.balance(&self.seller) - INITIAL,
            token.balance(&self.tote) - INITIAL,
            token.balance(&self.cap) - INITIAL,
            token.balance(&self.contract),
        ];
        assert_eq!(deltas.iter().sum::<i128>(), 0);
        deltas
    }

    fn event(&self, expected: impl Event) {
        assert_eq!(
            self.env.events().all().filter_by_contract(&self.contract),
            [expected.to_xdr(&self.env, &self.contract)]
        );
    }
}

#[test]
fn one_native_transfer_preserves_w_id_and_buyer_auth_tree() {
    let c = Cart::new();
    let env = &c.env;
    c.fund();
    assert_eq!(
        env.auths(),
        std::vec![(
            c.buyer.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    c.contract.clone(),
                    symbol_short!("fund"),
                    (ID, &c.dest, &c.buyer).into_val(env)
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        c.token.clone(),
                        symbol_short!("transfer"),
                        (&c.buyer, &c.dest, TOTAL).into_val(env)
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    c.event(Funded {
        id: ID,
        buyer: c.buyer.clone(),
        seller: c.seller.clone(),
        total: TOTAL,
        opened: START,
    });
    let mut data = Map::<Symbol, Val>::new(env);
    data.set(symbol_short!("amount"), TOTAL.into_val(env));
    data.set(Symbol::new(env, "to_muxed_id"), ID.into_val(env));
    let topics: Vec<Val> = (
        symbol_short!("transfer"),
        &c.buyer,
        &c.contract,
        String::from_str(env, "native"),
    )
        .into_val(env);
    assert_eq!(
        env.events().all().filter_by_contract(&c.token),
        vec![env, (c.token.clone(), topics, data.into_val(env))]
    );
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
    let order = c.client().get(&ID);
    assert_eq!(order.buyer, c.buyer);
    assert_eq!(order.seller, c.seller);
    assert_eq!(order.opened, START);
    assert_eq!(order.lines.len(), 2);
    for (term, line) in c.terms().iter().zip(order.lines.iter()) {
        assert_eq!(
            line,
            Line {
                creator: term.creator,
                gross: term.gross,
                bps: term.bps,
                unlock: START + u64::from(term.window),
                status: HELD
            }
        );
    }
}

// Panic-based contract errors keep all return types identical to the wire API.
macro_rules! rejects {
    ($call:expr, $error:ident) => {
        assert_eq!(
            $call,
            Err(Ok(soroban_sdk::Error::from_contract_error(
                Error::$error as u32
            )))
        )
    };
}

#[test]
fn seller_authorizes_immutable_quote_and_windows_start_at_funding() {
    let c = Cart::new();
    let client = c.client();
    let terms = c.terms();
    c.quote(&terms);
    assert_eq!(
        c.env.auths(),
        std::vec![(
            c.seller.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    c.contract.clone(),
                    symbol_short!("quote"),
                    (ID, &c.seller, &terms, 60u32).into_val(&c.env)
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
    c.event(Quoted {
        id: ID,
        seller: c.seller.clone(),
        total: TOTAL,
        expires: START + 60,
    });
    let quote = Quote {
        seller: c.seller.clone(),
        terms: terms.clone(),
        expires: START + 60,
        funded: false,
    };
    assert_eq!(client.get_quote(&ID), quote);
    rejects!(client.try_get(&ID), MissingOrder);
    rejects!(
        client
            .mock_all_auths()
            .try_quote(&ID, &c.cap, &terms, &86_400),
        Duplicate
    );
    assert_eq!(c.balances(), [0; 5]);

    c.env.ledger().set_timestamp(quote.expires - 1);
    c.pay();
    let order = client.get(&ID);
    assert_eq!(order.opened, START + 59);
    assert_eq!(order.lines.last().unwrap().unlock, START + 74);
    c.env.ledger().set_timestamp(quote.expires);
    assert_eq!(
        client.get_quote(&ID),
        Quote {
            funded: true,
            ..quote
        }
    );
    rejects!(
        client
            .mock_all_auths()
            .try_quote(&ID, &c.seller, &terms, &60),
        Duplicate
    );
    rejects!(client.try_fund(&ID, &c.dest, &c.cap), Duplicate);
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn expired_quote_remains_readable_and_reserves_its_id() {
    let c = Cart::new();
    let client = c.client().mock_all_auths();
    rejects!(client.try_fund(&ID, &c.dest, &c.buyer), MissingQuote);
    rejects!(client.try_get_quote(&ID), MissingQuote);
    client.quote(&ID, &c.seller, &c.terms(), &86_400);
    let quote = client.get_quote(&ID);
    assert_eq!(quote.expires, START + 86_400);
    c.env.ledger().set_timestamp(quote.expires);
    rejects!(client.try_fund(&ID, &c.dest, &c.buyer), Expired);
    rejects!(client.try_quote(&ID, &c.seller, &c.terms(), &60), Duplicate);
    assert_eq!(client.get_quote(&ID), quote);
    rejects!(client.try_get(&ID), MissingOrder);
    assert_eq!(c.balances(), [0; 5]);
}

#[test]
fn xlm_refund_and_permissionless_settlement() {
    close_mixed_cart(Cart::new());
}

#[test]
fn usdc_refund_and_permissionless_settlement() {
    close_mixed_cart(Cart::with_asset(
        testnet(),
        xdr::Asset::CreditAlphanum4(usdc()),
    ));
}

fn close_mixed_cart(c: Cart) {
    assert_eq!((Error::TooLate as u32, Error::TooEarly as u32), (13, 14));
    let client = c.client();
    c.fund();
    c.env.ledger().set_timestamp(START + 14);
    rejects!(client.try_settle(&ID, &1), TooEarly);
    c.env.ledger().set_timestamp(START + 15);
    rejects!(client.try_refund(&ID, &1), TooLate);
    c.env.set_auths(&[]);
    client.settle(&ID, &1);
    assert!(c.env.auths().is_empty());
    c.event(Settled {
        id: ID,
        index: 1,
        seller: c.seller.clone(),
        seller_amount: 432_000_000,
        creator: c.cap.clone(),
        creator_amount: 48_000_000,
    });
    assert_eq!(
        c.balances(),
        [-TOTAL, 432_000_000, 0, 48_000_000, 72 * UNIT]
    );
    let order = client.get(&ID);
    assert_eq!(order.lines.get(0).unwrap().status, HELD);
    assert_eq!(order.lines.get(1).unwrap().status, PAID);
    rejects!(client.try_settle(&ID, &1), Closed);
    rejects!(client.try_refund(&ID, &1), Closed);

    c.env.ledger().set_timestamp(START + 299);
    rejects!(client.try_settle(&ID, &0), TooEarly);
    client.mock_all_auths().refund(&ID, &0);
    assert_eq!(
        c.env.auths(),
        std::vec![(
            c.seller.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    c.contract.clone(),
                    symbol_short!("refund"),
                    (ID, 0u32).into_val(&c.env)
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
    c.event(Refunded {
        id: ID,
        index: 0,
        buyer: c.buyer.clone(),
        gross: 72 * UNIT,
    });
    rejects!(client.try_refund(&ID, &0), Closed);
    c.env.ledger().set_timestamp(START + 300);
    rejects!(client.try_settle(&ID, &0), Closed);
    rejects!(client.try_fund(&ID, &c.dest, &c.buyer), Duplicate);
    let final_order = client.get(&ID);
    assert!(client.get_quote(&ID).funded);
    assert_eq!(final_order.lines.get(0).unwrap().status, REFUNDED);
    assert_eq!(final_order.lines.get(1), order.lines.get(1));
    assert_eq!(c.balances(), [-48 * UNIT, 432_000_000, 0, 48_000_000, 0]);
}

fn funded_tee() -> Cart {
    let c = Cart::with_asset(testnet(), xdr::Asset::CreditAlphanum4(usdc()));
    c.quote(&vec![
        &c.env,
        Term {
            creator: c.tote.clone(),
            gross: 40 * UNIT,
            bps: 1000,
            window: ELEVEN_DAYS,
        },
    ]);
    c.pay();
    assert_eq!(c.balances(), [-40 * UNIT, 0, 0, 0, 40 * UNIT]);
    c
}

#[test]
fn full_tee_refund_on_day_ten_and_through_the_last_second() {
    for elapsed in [10 * 86_400, 950_400 - 1] {
        let c = funded_tee();
        let client = c.client();
        c.env.ledger().set_timestamp(START + elapsed);
        rejects!(client.try_settle(&ID, &0), TooEarly);
        client.mock_all_auths().refund(&ID, &0);
        assert_eq!(client.get(&ID).lines.get(0).unwrap().status, REFUNDED);
        assert_eq!(c.balances(), [0; 5]);
    }
}

#[test]
fn exactly_eleven_days_after_funding_only_settlement_is_allowed() {
    let c = funded_tee();
    let client = c.client();
    let cutoff = START + 950_400;
    assert_eq!(client.get(&ID).lines.get(0).unwrap().unlock, cutoff);
    c.env.ledger().set_timestamp(cutoff);
    rejects!(client.mock_all_auths().try_refund(&ID, &0), TooLate);
    assert_eq!(c.balances(), [-40 * UNIT, 0, 0, 0, 40 * UNIT]);
    c.env.set_auths(&[]);
    client.settle(&ID, &0);
    assert_eq!(client.get(&ID).lines.get(0).unwrap().status, PAID);
    assert_eq!(c.balances(), [-40 * UNIT, 36 * UNIT, 4 * UNIT, 0, 0]);
}

#[test]
fn seller_funded_usdc_commissions_pay_only_the_creator_or_return_to_the_seller() {
    const TOTE: i128 = 108_000_000;
    const CAP: i128 = 48_000_000;
    const FEES: i128 = TOTE + CAP;
    let c = Cart::with_asset(testnet(), xdr::Asset::CreditAlphanum4(usdc()));
    let client = c.client();
    let fee = |creator: &Address, gross, window| Term {
        creator: creator.clone(),
        gross,
        bps: 10_000,
        window,
    };
    c.quote(&vec![
        &c.env,
        fee(&c.tote, TOTE, 30 * 86_400),
        fee(&c.cap, CAP, ELEVEN_DAYS),
    ]);
    client.mock_all_auths().fund(&ID, &c.dest, &c.seller);
    let order = client.get(&ID);
    assert_eq!(order.buyer, c.seller);
    assert_eq!(order.seller, c.seller);
    assert_eq!(c.balances(), [0, -FEES, 0, 0, FEES]);

    c.env.ledger().set_timestamp(START + 950_400);
    c.env.set_auths(&[]);
    client.settle(&ID, &1);
    c.event(Settled {
        id: ID,
        index: 1,
        seller: c.seller.clone(),
        seller_amount: 0,
        creator: c.cap.clone(),
        creator_amount: CAP,
    });
    assert_eq!(c.balances(), [0, -FEES, 0, CAP, TOTE]);
    rejects!(client.try_settle(&ID, &1), Closed);
    assert_eq!(c.balances(), [0, -FEES, 0, CAP, TOTE]);

    c.env.ledger().set_timestamp(START + 12 * 86_400);
    client.mock_all_auths().refund(&ID, &0);
    c.event(Refunded {
        id: ID,
        index: 0,
        buyer: c.seller.clone(),
        gross: TOTE,
    });
    assert_eq!(c.balances(), [0, -CAP, 0, CAP, 0]);
    rejects!(client.try_refund(&ID, &0), Closed);
    assert_eq!(c.balances(), [0, -CAP, 0, CAP, 0]);
    let lines = client.get(&ID).lines;
    assert_eq!(lines.get(0).unwrap().status, REFUNDED);
    assert_eq!(lines.get(1).unwrap().status, PAID);
}

#[test]
fn unauthorized_quote_debit_and_refund_leave_state_unchanged() {
    let c = Cart::new();
    let client = c.client();
    c.env.set_auths(&[]);
    assert!(client.try_quote(&ID, &c.seller, &c.terms(), &60).is_err());
    rejects!(client.try_get_quote(&ID), MissingQuote);
    c.quote(&c.terms());
    c.env.set_auths(&[]);
    assert!(client.try_fund(&ID, &c.dest, &c.buyer).is_err());
    assert!(!client.get_quote(&ID).funded);
    rejects!(client.try_get(&ID), MissingOrder);
    assert_eq!(c.balances(), [0; 5]);
    c.pay();
    c.env.set_auths(&[]);
    assert!(client.try_refund(&ID, &0).is_err());
    assert_eq!(client.get(&ID).lines.get(0).unwrap().status, HELD);
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn rejects_wrong_base_missing_or_wrong_mux_id_and_reuse() {
    let c = Cart::new();
    let client = c.client().mock_all_auths();
    c.quote(&c.terms());
    let fund = |id, dest: &MuxedAddress| client.try_fund(&id, dest, &c.buyer);
    rejects!(client.try_fund(&ID, &c.dest, &c.contract), InvalidParty);
    rejects!(fund(0, &MuxedAddress::new(&c.contract, 0)), InvalidId);
    rejects!(fund(ID, &MuxedAddress::from(&c.contract)), WrongDestination);
    rejects!(
        fund(ID, &MuxedAddress::new(&c.contract, ID - 1)),
        WrongDestination
    );
    rejects!(fund(ID, &MuxedAddress::new(&c.token, ID)), WrongDestination);
    rejects!(fund(ID, &MuxedAddress::new(&c.buyer, ID)), WrongDestination);
    assert_eq!(c.balances(), [0; 5]);
    c.pay();
    rejects!(fund(ID, &c.dest), Duplicate);
    rejects!(client.try_settle(&0, &0), MissingOrder);
    rejects!(client.try_refund(&(ID - 1), &0), MissingOrder);
    rejects!(client.try_refund(&ID, &2), MissingLine);
    rejects!(client.try_settle(&ID, &u32::MAX), MissingLine);
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn rejects_invalid_cart_terms_escrow_parties_and_arithmetic_overflow() {
    let c = Cart::new();
    let client = c.client().mock_all_auths();
    let quote = |terms: Vec<Term>| client.try_quote(&ID, &c.seller, &terms, &60);
    let single = |term| quote(vec![&c.env, term]);
    let term = c.terms().first().unwrap();
    rejects!(client.try_quote(&0, &c.seller, &c.terms(), &60), InvalidId);
    rejects!(
        client.try_quote(&ID, &c.contract, &c.terms(), &60),
        InvalidParty
    );
    for seconds in [0, 59, 86_401, u32::MAX] {
        rejects!(
            client.try_quote(&ID, &c.seller, &c.terms(), &seconds),
            InvalidValidity
        );
    }
    rejects!(quote(Vec::new(&c.env)), InvalidCart);
    let too_many = std::vec![term.clone(); MAX_LINES as usize + 1];
    rejects!(quote(Vec::from_slice(&c.env, &too_many)), InvalidCart);
    for gross in [0, -1, i128::MIN, i128::MAX, MAX_TOTAL + 1] {
        rejects!(
            single(Term {
                gross,
                ..term.clone()
            }),
            InvalidAmount
        );
    }
    let max = Term {
        gross: MAX_TOTAL,
        ..term.clone()
    };
    rejects!(quote(vec![&c.env, term.clone(), max]), InvalidAmount);
    for bps in [0, 10_001, u32::MAX] {
        rejects!(
            single(Term {
                bps,
                ..term.clone()
            }),
            InvalidBps
        );
    }
    for window in [0, 7_776_001, u32::MAX] {
        rejects!(
            single(Term {
                window,
                ..term.clone()
            }),
            InvalidWindow
        );
    }
    rejects!(
        single(Term {
            creator: c.contract.clone(),
            ..term
        }),
        InvalidParty
    );
    rejects!(client.try_get_quote(&ID), MissingQuote);
    c.env.ledger().set_timestamp(u64::MAX - 60);
    c.quote(&c.terms());
    rejects!(client.try_fund(&ID, &c.dest, &c.buyer), InvalidWindow);
    assert!(!client.get_quote(&ID).funded);
    c.env.ledger().set_timestamp(u64::MAX - 59);
    rejects!(
        client.try_quote(&1, &c.seller, &c.terms(), &60),
        InvalidValidity
    );
    assert_eq!(c.balances(), [0; 5]);
}

#[test]
fn splits_round_down_and_conserve_every_stroop() {
    let c = Cart::new();
    let client = c.client();
    let terms = vec![
        &c.env,
        Term {
            creator: c.tote.clone(),
            gross: 101,
            bps: 3333,
            window: 1,
        },
        Term {
            creator: c.cap.clone(),
            gross: 1,
            bps: 1,
            window: 1,
        },
        Term {
            creator: c.cap.clone(),
            gross: 7,
            bps: 10_000,
            window: 1,
        },
    ];
    c.quote(&terms);
    c.pay();
    c.env.ledger().set_timestamp(START + 1);
    c.env.set_auths(&[]);
    client.settle(&ID, &0);
    assert_eq!(c.balances(), [-109, 68, 33, 0, 8]);
    client.settle(&ID, &1);
    assert_eq!(c.balances(), [-109, 69, 33, 0, 7]);
    client.settle(&ID, &2);
    assert_eq!(c.balances(), [-109, 69, 33, 7, 0]);
}

#[test]
fn both_entries_and_instance_renew_even_with_a_short_network_cap() {
    for cap in [100_000, TARGET_TTL * 2] {
        let env = testnet();
        env.ledger().set_max_entry_ttl(cap);
        let c = Cart::with_asset(env, xdr::Asset::Native);
        let client = c.client();
        c.quote(&vec![
            &c.env,
            Term {
                window: 7_776_000,
                ..c.terms().first().unwrap()
            },
        ]);
        c.pay();
        let ttl = || {
            c.env.as_contract(&c.contract, || {
                let storage = c.env.storage();
                [
                    storage.persistent().get_ttl(&Key::Quote(ID)),
                    storage.persistent().get_ttl(&Key::Order(ID)),
                    storage.instance().get_ttl(),
                ]
            })
        };
        let target = cap.min(TARGET_TTL);
        assert_eq!(ttl(), [target; 3]);
        c.env.ledger().set_sequence_number(target / 2);
        assert_eq!(ttl(), [target / 2; 3]);
        c.env.set_auths(&[]);
        assert!(client.get_quote(&ID).funded);
        let unlock = client.get(&ID).lines.first().unwrap().unlock;
        assert_eq!(unlock, START + 7_776_000);
        assert_eq!(ttl(), [target; 3]);
        c.env.ledger().set_timestamp(unlock - 1);
        rejects!(client.try_settle(&ID, &0), TooEarly);
        c.env.ledger().set_timestamp(unlock);
        rejects!(client.try_refund(&ID, &0), TooLate);
        client.settle(&ID, &0);
        assert_eq!(c.balances(), [-72 * UNIT, 612_000_000, 108_000_000, 0, 0]);
    }
}

#[test]
fn rejected_sac_debit_preserves_quote_for_retry() {
    let c = Cart::new();
    let client = c.client().mock_all_auths();
    c.quote(&c.terms());
    let before = client.get_quote(&ID);
    let absent = Address::try_from_val(&c.env, &xdr::ScAddress::Account(id(5))).unwrap();
    assert!(client.try_fund(&ID, &c.dest, &absent).is_err());
    assert!(c.env.events().all().events().is_empty());
    assert_eq!(client.get_quote(&ID), before);
    rejects!(client.try_get(&ID), MissingOrder);
    assert_eq!(c.balances(), [0; 5]);
    c.pay();
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn unavailable_creator_rolls_back_seller_transfer_and_status_until_retry() {
    // The 0.5 XLM share is too small to create an absent account.
    let c = Cart::new();
    let creator = Address::try_from_val(&c.env, &xdr::ScAddress::Account(id(5))).unwrap();
    retry_payout(&c, creator, || {
        account(&c.env, id(5));
    });
}

#[test]
fn missing_usdc_trustline_rolls_back_both_payouts_until_retry() {
    let c = Cart::with_asset(testnet(), xdr::Asset::CreditAlphanum4(usdc()));
    let creator = account(&c.env, id(5));
    retry_payout(&c, creator, || trust(&c.env, id(5), &usdc()));
}

fn retry_payout(c: &Cart, creator: Address, make_available: impl FnOnce()) {
    let client = c.client();
    let terms = vec![
        &c.env,
        Term {
            gross: 5 * UNIT,
            creator: creator.clone(),
            ..c.terms().last().unwrap()
        },
    ];
    c.quote(&terms);
    c.pay();
    let before = client.get(&ID);
    c.env.ledger().set_timestamp(START + 15);
    assert!(client.try_settle(&ID, &0).is_err());
    assert!(c.env.events().all().events().is_empty());
    assert_eq!(client.get(&ID), before);
    assert_eq!(c.balances(), [-5 * UNIT, 0, 0, 0, 5 * UNIT]);
    make_available();
    client.settle(&ID, &0);
    let token = TokenClient::new(&c.env, &c.token);
    assert_eq!(token.balance(&creator) - INITIAL, 5_000_000);
    assert_eq!(token.balance(&c.seller) - INITIAL, 45_000_000);
    assert_eq!(token.balance(&c.contract), 0);
}

#[test]
fn independent_orders_do_not_share_line_state_or_release_each_others_funds() {
    let c = Cart::new();
    c.fund();
    let client = c.client();
    let other_id = u64::MAX;
    let other_dest = MuxedAddress::new(&c.contract, other_id);
    c.env.ledger().set_timestamp(START + 10);
    client
        .mock_all_auths()
        .quote(&other_id, &c.seller, &c.terms(), &86_400);
    client
        .mock_all_auths()
        .fund(&other_id, &other_dest, &c.buyer);
    assert_eq!(c.balances(), [-2 * TOTAL, 0, 0, 0, 2 * TOTAL]);
    c.env.ledger().set_timestamp(START + 15);
    client.settle(&ID, &1);
    rejects!(client.try_settle(&other_id, &1), TooEarly);
    client.mock_all_auths().refund(&other_id, &1);
    assert_eq!(client.get(&ID).lines.get(1).unwrap().status, PAID);
    assert_eq!(client.get(&other_id).lines.get(1).unwrap().status, REFUNDED);
    assert_eq!(
        c.balances(),
        [-192 * UNIT, 432_000_000, 0, 48_000_000, 144 * UNIT]
    );
}

#[test]
fn direct_w_payment_is_not_an_order_or_withdrawable_by_callers() {
    let c = Cart::new();
    c.quote(&c.terms());
    // A SAC transfer carries an ID but does not invoke Hemline. Only fund
    // marks a quote paid. There is no sweep method for unsolicited deposits.
    TokenClient::new(&c.env, &c.token)
        .mock_all_auths()
        .transfer(&c.buyer, &c.dest, &1);
    let client = c.client();
    assert!(!client.get_quote(&ID).funded);
    rejects!(client.try_get(&ID), MissingOrder);
    rejects!(client.try_refund(&ID, &0), MissingOrder);
    rejects!(client.try_settle(&ID, &0), MissingOrder);
    c.pay();
    c.env.ledger().set_timestamp(START + 300);
    client.settle(&ID, &0);
    client.settle(&ID, &1);
    assert_eq!(
        c.balances(),
        [-(TOTAL + 1), 1_044_000_000, 108_000_000, 48_000_000, 1]
    );
}

#[test]
fn maximum_cart_can_close_the_last_line_first() {
    let c = Cart::new();
    let client = c.client();
    let term = Term {
        gross: UNIT,
        ..c.terms().first().unwrap()
    };
    let terms = Vec::from_slice(&c.env, &std::vec![term; MAX_LINES as usize]);
    c.quote(&terms);
    c.pay();
    client.mock_all_auths().refund(&ID, &(MAX_LINES - 1));
    let lines = client.get(&ID).lines;
    assert_eq!(lines.len(), MAX_LINES);
    assert_eq!(lines.first().unwrap().status, HELD);
    assert_eq!(lines.last().unwrap().status, REFUNDED);
    let remaining = i128::from(MAX_LINES - 1) * UNIT;
    assert_eq!(c.balances(), [-remaining, 0, 0, 0, remaining]);
}
