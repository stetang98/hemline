extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::{Instance, Persistent},
        AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events, Ledger, MuxedAddress as _,
    },
    vec, xdr, Event, IntoVal, Map, String, Symbol, TryFromVal, Val,
};
use std::rc::Rc;

// The 32 bytes 00..1f with and without a big-endian, full-width order ID.
const CONTRACT: &str = "CAAACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6N4O";
const W: &str = "WAAACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB73OLVGDWKQZBAHB4K";
const ID: u64 = 0xedcb_a987_6543_2101;
const START: u64 = 1_800_000_000;
const XLM: i128 = 10_000_000;
const INITIAL: i128 = 500 * XLM;
const TOTAL: i128 = 120 * XLM;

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

// Give synthetic G addresses classic ledger balances. Native XLM has no mint.
fn account(env: &Env, byte: u8) -> Address {
    let account_id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
        [byte; 32],
    )));
    let address = Address::try_from_val(env, &xdr::ScAddress::Account(account_id.clone())).unwrap();
    let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account_id.clone(),
    });
    let entry = xdr::LedgerEntry {
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id,
            balance: INITIAL as i64,
            seq_num: xdr::SequenceNumber(0),
            num_sub_entries: 0,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: xdr::Thresholds([1; 4]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
        last_modified_ledger_seq: 0,
        ext: xdr::LedgerEntryExt::V0,
    };
    env.host()
        .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
        .unwrap();
    address
}

// Run the same suite on a local release build with HEMLINE_WASM=<file>.
fn register(env: &Env, token: &Address) -> Address {
    let contract = Address::from_str(env, CONTRACT);
    if let Some(path) = std::env::var_os("HEMLINE_WASM") {
        let wasm = std::fs::read(path).unwrap();
        env.register_at(&contract, wasm.as_slice(), (token,))
    } else {
        env.register_at(&contract, Hemline, (token,))
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_substitute_asset() {
    let env = testnet();
    register(&env, &Address::from_str(&env, CONTRACT));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_testnet_address_on_another_network() {
    let env = testnet();
    env.ledger().set_network_id([42; 32]);
    register(&env, &Address::from_str(&env, TESTNET_XLM));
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
        let env = testnet();
        let token = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &[0; 4]))
            .deploy();
        assert_eq!(token, Address::from_str(&env, TESTNET_XLM));
        let contract = register(&env, &token);
        let dest = MuxedAddress::from_str(&env, W);
        assert_eq!(dest.address(), contract);
        assert_eq!(dest.id(), Some(ID));
        Self {
            buyer: account(&env, 1),
            seller: account(&env, 2),
            tote: account(&env, 3),
            cap: account(&env, 4),
            env,
            contract,
            dest,
            token,
        }
    }

    fn client(&self) -> HemlineClient<'_> {
        HemlineClient::new(&self.env, &self.contract)
    }

    fn terms(&self) -> Vec<Term> {
        vec![
            &self.env,
            Term {
                creator: self.tote.clone(),
                gross: 72 * XLM,
                bps: 1500,
                window: 300,
            },
            Term {
                creator: self.cap.clone(),
                gross: 48 * XLM,
                bps: 1000,
                window: 15,
            },
        ]
    }

    fn fund(&self) {
        self.client().mock_all_auths().fund(
            &ID,
            &self.dest,
            &self.buyer,
            &self.seller,
            &self.terms(),
        );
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
                    (ID, &c.dest, &c.buyer, &c.seller, c.terms()).into_val(env)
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
fn mixed_cart_has_independent_cutoffs_and_final_states() {
    let c = Cart::new();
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
    assert_eq!(c.balances(), [-TOTAL, 432_000_000, 0, 48_000_000, 72 * XLM]);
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
        gross: 72 * XLM,
    });
    rejects!(client.try_refund(&ID, &0), Closed);
    c.env.ledger().set_timestamp(START + 300);
    rejects!(client.try_settle(&ID, &0), Closed);
    rejects!(
        client.try_fund(&ID, &c.dest, &c.buyer, &c.seller, &c.terms()),
        Duplicate
    );
    let final_order = client.get(&ID);
    assert_eq!(final_order.lines.get(0).unwrap().status, REFUNDED);
    assert_eq!(final_order.lines.get(1), order.lines.get(1));
    assert_eq!(c.balances(), [-48 * XLM, 432_000_000, 0, 48_000_000, 0]);
}

#[test]
fn unauthorized_debit_and_refund_leave_balances_and_order_unchanged() {
    let c = Cart::new();
    let client = c.client();
    c.env.set_auths(&[]);
    assert!(client
        .try_fund(&ID, &c.dest, &c.buyer, &c.seller, &c.terms())
        .is_err());
    rejects!(client.try_get(&ID), MissingOrder);
    assert_eq!(c.balances(), [0; 5]);
    c.fund();
    c.env.set_auths(&[]);
    assert!(client.try_refund(&ID, &0).is_err());
    assert_eq!(client.get(&ID).lines.get(0).unwrap().status, HELD);
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn rejects_wrong_base_missing_or_wrong_mux_id_and_reuse() {
    let c = Cart::new();
    let client = c.client().mock_all_auths();
    let fund =
        |id, dest: &MuxedAddress| client.try_fund(&id, dest, &c.buyer, &c.seller, &c.terms());
    rejects!(fund(0, &MuxedAddress::new(&c.contract, 0)), InvalidId);
    rejects!(fund(ID, &MuxedAddress::from(&c.contract)), WrongDestination);
    rejects!(
        fund(ID, &MuxedAddress::new(&c.contract, ID - 1)),
        WrongDestination
    );
    rejects!(fund(ID, &MuxedAddress::new(&c.token, ID)), WrongDestination);
    rejects!(fund(ID, &MuxedAddress::new(&c.buyer, ID)), WrongDestination);
    assert_eq!(c.balances(), [0; 5]);
    c.fund();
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
    let fund = |terms: Vec<Term>| client.try_fund(&ID, &c.dest, &c.buyer, &c.seller, &terms);
    let term = c.terms().first().unwrap();
    rejects!(fund(Vec::new(&c.env)), InvalidCart);
    rejects!(
        fund(Vec::from_slice(
            &c.env,
            &std::vec![term.clone(); MAX_LINES as usize + 1]
        )),
        InvalidCart
    );
    for gross in [0, -1, i128::MIN, i128::MAX, MAX_TOTAL + 1] {
        rejects!(
            fund(vec![
                &c.env,
                Term {
                    gross,
                    ..term.clone()
                }
            ]),
            InvalidAmount
        );
    }
    rejects!(
        fund(vec![
            &c.env,
            term.clone(),
            Term {
                gross: MAX_TOTAL,
                ..term.clone()
            }
        ]),
        InvalidAmount
    );
    for bps in [0, 10_001, u32::MAX] {
        rejects!(
            fund(vec![
                &c.env,
                Term {
                    bps,
                    ..term.clone()
                }
            ]),
            InvalidBps
        );
    }
    for window in [0, MAX_WINDOW + 1, u32::MAX] {
        rejects!(
            fund(vec![
                &c.env,
                Term {
                    window,
                    ..term.clone()
                }
            ]),
            InvalidWindow
        );
    }
    rejects!(
        fund(vec![
            &c.env,
            Term {
                creator: c.contract.clone(),
                ..term
            }
        ]),
        InvalidParty
    );
    rejects!(
        client.try_fund(&ID, &c.dest, &c.contract, &c.seller, &c.terms()),
        InvalidParty
    );
    rejects!(
        client.try_fund(&ID, &c.dest, &c.buyer, &c.contract, &c.terms()),
        InvalidParty
    );
    c.env.ledger().set_timestamp(u64::MAX - 14);
    rejects!(fund(c.terms()), InvalidWindow);
    rejects!(client.try_get(&ID), MissingOrder);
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
    client
        .mock_all_auths()
        .fund(&ID, &c.dest, &c.buyer, &c.seller, &terms);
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
fn ttl_is_extended_and_renewable_on_get() {
    let c = Cart::new();
    let terms = vec![
        &c.env,
        Term {
            window: MAX_WINDOW,
            ..c.terms().first().unwrap()
        },
    ];
    let client = c.client();
    client
        .mock_all_auths()
        .fund(&ID, &c.dest, &c.buyer, &c.seller, &terms);
    let ttl = || {
        c.env.as_contract(&c.contract, || {
            (
                c.env.storage().persistent().get_ttl(&ID),
                c.env.storage().instance().get_ttl(),
            )
        })
    };
    assert_eq!(ttl(), (EXTEND_TO, EXTEND_TO));
    c.env
        .ledger()
        .set_sequence_number(EXTEND_TO - RENEW_BELOW + 1);
    c.env.ledger().set_timestamp(START + u64::from(EXTEND_TO));
    assert_eq!(ttl(), (RENEW_BELOW - 1, RENEW_BELOW - 1));
    assert_eq!(
        client.get(&ID).lines.get(0).unwrap().unlock,
        START + u64::from(MAX_WINDOW)
    );
    assert_eq!(ttl(), (EXTEND_TO, EXTEND_TO));
    client.settle(&ID, &0);
    assert_eq!(c.balances(), [-72 * XLM, 612_000_000, 108_000_000, 0, 0]);
}

#[test]
fn refuses_new_deposits_when_network_ttl_is_too_short() {
    let c = Cart::new();
    c.env.ledger().set_max_entry_ttl(RENEW_BELOW - 1);
    rejects!(
        c.client()
            .mock_all_auths()
            .try_fund(&ID, &c.dest, &c.buyer, &c.seller, &c.terms()),
        InsufficientTtl
    );
    rejects!(c.client().try_get(&ID), MissingOrder);
}

#[test]
fn rejected_sac_debit_does_not_reserve_the_id() {
    let c = Cart::new();
    let client = c.client();
    let too_much = vec![
        &c.env,
        Term {
            gross: INITIAL + 1,
            ..c.terms().first().unwrap()
        },
    ];
    assert!(client
        .mock_all_auths()
        .try_fund(&ID, &c.dest, &c.buyer, &c.seller, &too_much)
        .is_err());
    assert!(c.env.events().all().events().is_empty());
    rejects!(client.try_get(&ID), MissingOrder);
    assert_eq!(c.balances(), [0; 5]);
    c.fund();
    assert_eq!(c.balances(), [-TOTAL, 0, 0, 0, TOTAL]);
}

#[test]
fn unavailable_creator_rolls_back_seller_transfer_and_status_until_retry() {
    let c = Cart::new();
    let client = c.client();
    let absent_id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256([5; 32])));
    let creator = Address::try_from_val(&c.env, &xdr::ScAddress::Account(absent_id)).unwrap();
    let terms = vec![
        &c.env,
        Term {
            // The 0.5 XLM share is too small to create an absent account.
            gross: 5 * XLM,
            creator: creator.clone(),
            ..c.terms().last().unwrap()
        },
    ];
    client
        .mock_all_auths()
        .fund(&ID, &c.dest, &c.buyer, &c.seller, &terms);
    let before = client.get(&ID);
    c.env.ledger().set_timestamp(START + 15);
    assert!(client.try_settle(&ID, &0).is_err());
    assert!(c.env.events().all().events().is_empty());
    assert_eq!(client.get(&ID), before);
    assert_eq!(c.balances(), [-5 * XLM, 0, 0, 0, 5 * XLM]);
    assert_eq!(account(&c.env, 5), creator);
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
        .fund(&other_id, &other_dest, &c.buyer, &c.seller, &c.terms());
    assert_eq!(c.balances(), [-2 * TOTAL, 0, 0, 0, 2 * TOTAL]);
    c.env.ledger().set_timestamp(START + 15);
    client.settle(&ID, &1);
    rejects!(client.try_settle(&other_id, &1), TooEarly);
    client.mock_all_auths().refund(&other_id, &1);
    assert_eq!(client.get(&ID).lines.get(1).unwrap().status, PAID);
    assert_eq!(client.get(&other_id).lines.get(1).unwrap().status, REFUNDED);
    assert_eq!(
        c.balances(),
        [-192 * XLM, 432_000_000, 0, 48_000_000, 144 * XLM]
    );
}

#[test]
fn direct_w_payment_is_not_an_order_or_withdrawable_by_callers() {
    let c = Cart::new();
    // A SAC transfer carries an ID but does not invoke Hemline. Only fund
    // records terms. There is no sweep method for unsolicited deposits.
    TokenClient::new(&c.env, &c.token)
        .mock_all_auths()
        .transfer(&c.buyer, &c.dest, &1);
    let client = c.client();
    rejects!(client.try_get(&ID), MissingOrder);
    rejects!(client.try_refund(&ID, &0), MissingOrder);
    rejects!(client.try_settle(&ID, &0), MissingOrder);
    c.fund();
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
        gross: XLM,
        ..c.terms().first().unwrap()
    };
    let terms = Vec::from_slice(&c.env, &std::vec![term; MAX_LINES as usize]);
    client
        .mock_all_auths()
        .fund(&ID, &c.dest, &c.buyer, &c.seller, &terms);
    client.mock_all_auths().refund(&ID, &(MAX_LINES - 1));
    let lines = client.get(&ID).lines;
    assert_eq!(lines.len(), MAX_LINES);
    assert_eq!(lines.first().unwrap().status, HELD);
    assert_eq!(lines.last().unwrap().status, REFUNDED);
    let remaining = i128::from(MAX_LINES - 1) * XLM;
    assert_eq!(c.balances(), [-remaining, 0, 0, 0, remaining]);
}
