extern crate std;

use super::*;
use soroban_sdk::{
    map,
    testutils::{
        storage::{Instance, Persistent},
        AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events, Ledger,
    },
    vec,
    xdr::{self, WriteXdr},
    IntoVal, Map, String, Symbol, TryFromVal, Val,
};
use std::rc::Rc;

const ISSUER: &str = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const ID: u64 = 0xedcb_a987_6543_2101;
const START: u64 = 1_800_000_000;
const UNIT: i128 = 10_000_000;
const INITIAL: i128 = 500 * UNIT;
const FEES: [i128; 3] = [7, 11, 19];
const WINDOWS: [u32; 3] = [10, 20, 10];
const TOTAL: i128 = 37;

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
// actual USDC SAC implementation for every transfer, including failures.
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

fn trust(env: &Env, account_id: xdr::AccountId, balance: i128, limit: i64) {
    let asset = xdr::TrustLineAsset::CreditAlphanum4(usdc());
    put(
        env,
        xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine {
            account_id: account_id.clone(),
            asset: asset.clone(),
        }),
        xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry {
            account_id,
            asset,
            balance: balance.try_into().unwrap(),
            limit,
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
        env.register(HemlineBound, (token,))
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

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn constructor_rejects_native_xlm_on_testnet() {
    let env = testnet();
    register(&env, &Address::from_str(&env, TESTNET_XLM));
}

struct Fixture {
    env: Env,
    contract: Address,
    token: Address,
    store: Address,
    desk: Address,
    creator: Address,
    manifest: BytesN<32>,
}

impl Fixture {
    fn new() -> Self {
        Self::with_env(testnet())
    }

    fn with_env(env: Env) -> Self {
        account(&env, usdc().issuer);
        let bytes = xdr::Asset::CreditAlphanum4(usdc())
            .to_xdr(xdr::Limits::none())
            .unwrap();
        let token = env
            .deployer()
            .with_stellar_asset(Bytes::from_slice(&env, &bytes))
            .deploy();
        assert_eq!(token, Address::from_str(&env, TESTNET_USDC));
        let contract = register(&env, &token);
        for byte in 1..=3 {
            trust(&env, id(byte), INITIAL, i64::MAX);
        }
        Self {
            store: account(&env, id(1)),
            desk: account(&env, id(2)),
            creator: account(&env, id(3)),
            manifest: BytesN::from_array(&env, &[0xa5; 32]),
            env,
            contract,
            token,
        }
    }

    fn client(&self) -> HemlineBoundClient<'_> {
        HemlineBoundClient::new(&self.env, &self.contract)
    }

    fn changed_manifest(&self) -> BytesN<32> {
        let mut bytes = self.manifest.to_array();
        bytes[31] ^= 1;
        BytesN::from_array(&self.env, &bytes)
    }

    fn nominate(&self, fees: &[i128], windows: &[u32]) {
        self.client().mock_all_auths().nominate(
            &ID,
            &self.creator,
            &self.store,
            &self.desk,
            &Vec::from_slice(&self.env, fees),
            &Vec::from_slice(&self.env, windows),
            &self.manifest,
        );
    }

    fn fund(&self, fees: &[i128], windows: &[u32]) {
        self.nominate(fees, windows);
        self.reserve(fees, windows);
    }

    fn reserve(&self, fees: &[i128], windows: &[u32]) {
        self.client().mock_all_auths().reserve(
            &ID,
            &self.store,
            &self.desk,
            &self.creator,
            &Vec::from_slice(&self.env, fees),
            &Vec::from_slice(&self.env, windows),
            &self.manifest,
        );
    }

    fn balances(&self) -> [i128; 4] {
        let token = TokenClient::new(&self.env, &self.token);
        let deltas = [
            token.balance(&self.store) - INITIAL,
            token.balance(&self.desk) - INITIAL,
            token.balance(&self.creator) - INITIAL,
            token.balance(&self.contract),
        ];
        assert_eq!(deltas.iter().sum::<i128>(), 0);
        deltas
    }

    // Assert the complete wire shape and ordering, independently of the event macros.
    fn events(
        &self,
        name: Symbol,
        data: Map<Symbol, Val>,
        transfer: Option<(&Address, &Address, i128)>,
    ) {
        let env = &self.env;
        let mut expected = Vec::<(Address, Vec<Val>, Val)>::new(env);
        if let Some((from, to, amount)) = transfer {
            let asset = String::from_str(env, &std::format!("USDC:{ISSUER}"));
            let topics = (symbol_short!("transfer"), from, to, asset).into_val(env);
            // A plain destination gives a scalar amount, with no muxed ID.
            expected.push_back((self.token.clone(), topics, amount.into_val(env)));
        }
        expected.push_back((
            self.contract.clone(),
            (name, ID).into_val(env),
            data.into_val(env),
        ));
        assert_eq!(env.events().all(), expected);
    }

    fn approve(&self, by: &Address, mask: u32, voided: u32, amount: i128) {
        let env = &self.env;
        self.client()
            .mock_all_auths()
            .approve(&ID, by, &mask, &self.manifest);
        assert_eq!(
            env.auths(),
            std::vec![(
                by.clone(),
                AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        self.contract.clone(),
                        symbol_short!("approve"),
                        (ID, by, mask, &self.manifest).into_val(env)
                    )),
                    sub_invocations: std::vec![],
                }
            )]
        );
        self.events(
            symbol_short!("approved"),
            map![
                env,
                (symbol_short!("by"), by.into_val(env)),
                (symbol_short!("mask"), mask.into_val(env)),
                (symbol_short!("voided"), voided.into_val(env)),
                (symbol_short!("amount"), amount.into_val(env)),
            ],
            (amount > 0).then_some((&self.contract, &self.store, amount)),
        );
    }

    fn release(&self, mask: u32, amount: i128) {
        let env = &self.env;
        env.set_auths(&[]);
        self.client().release(&ID, &mask);
        assert!(env.auths().is_empty());
        self.events(
            symbol_short!("released"),
            map![
                env,
                (symbol_short!("mask"), mask.into_val(env)),
                (symbol_short!("amount"), amount.into_val(env)),
                (symbol_short!("creator"), self.creator.into_val(env)),
            ],
            Some((&self.contract, &self.creator, amount)),
        );
    }
}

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
fn nominate_binds_only_creator_auth_to_the_terms_and_moves_no_funds() {
    let f = Fixture::new();
    let env = &f.env;
    let fees = Vec::from_slice(env, &FEES);
    let windows = Vec::from_slice(env, &WINDOWS);
    let expires = START + 3_600;
    f.nominate(&FEES, &WINDOWS);
    assert_eq!(
        env.auths(),
        std::vec![(
            f.creator.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    f.contract.clone(),
                    symbol_short!("nominate"),
                    (
                        ID,
                        &f.creator,
                        &f.store,
                        &f.desk,
                        &fees,
                        &windows,
                        &f.manifest
                    )
                        .into_val(env)
                )),
                sub_invocations: std::vec![],
            }
        )]
    );
    f.events(
        symbol_short!("nominated"),
        map![
            env,
            (symbol_short!("creator"), f.creator.into_val(env)),
            (symbol_short!("store"), f.store.into_val(env)),
            (symbol_short!("desk"), f.desk.into_val(env)),
            (symbol_short!("expires"), expires.into_val(env)),
        ],
        None,
    );
    env.set_auths(&[]);
    let mandate = Mandate {
        creator: f.creator.clone(),
        store: f.store.clone(),
        desk: f.desk.clone(),
        fees,
        windows,
        expires,
        manifest: f.manifest.clone(),
    };
    assert_eq!(f.client().get_mandate(&ID), mandate);
    assert!(env.auths().is_empty());
    assert!(env.events().all().events().is_empty());
    rejects!(f.client().try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);
    f.reserve(&FEES, &WINDOWS);
    assert_eq!(f.client().get_mandate(&ID), mandate);
}

#[test]
fn zero_manifest_cannot_claim_an_id_and_missing_records_take_precedence() {
    assert_eq!(Error::ManifestMismatch as u32, 19);
    let f = Fixture::new();
    let client = f.client();
    let zero = BytesN::from_array(&f.env, &[0; 32]);
    let fees = Vec::from_slice(&f.env, &FEES);
    let windows = Vec::from_slice(&f.env, &WINDOWS);
    rejects!(
        client
            .mock_all_auths()
            .try_nominate(&ID, &f.creator, &f.store, &f.desk, &fees, &windows, &zero),
        ManifestMismatch
    );
    assert!(f.env.events().all().events().is_empty());
    rejects!(client.try_get_mandate(&ID), MissingMandate);
    rejects!(
        client.try_reserve(&ID, &f.store, &f.desk, &f.creator, &fees, &windows, &zero),
        MissingMandate
    );
    f.nominate(&FEES, &WINDOWS);
    rejects!(client.try_approve(&ID, &f.store, &1, &zero), MissingPool);
    assert_eq!(client.get_mandate(&ID).manifest, f.manifest);
    assert_eq!(f.balances(), [0; 4]);
}

#[test]
fn wrong_manifest_blocks_funding_even_when_the_mandate_has_expired() {
    let f = Fixture::new();
    let client = f.client();
    f.nominate(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    f.env.set_auths(&[]);
    for now in [START, mandate.expires] {
        f.env.ledger().set_timestamp(now);
        rejects!(
            client.try_reserve(
                &ID,
                &f.store,
                &f.desk,
                &f.creator,
                &mandate.fees,
                &mandate.windows,
                &f.changed_manifest(),
            ),
            ManifestMismatch
        );
        assert!(f.env.events().all().events().is_empty());
        assert_eq!(client.get_mandate(&ID), mandate);
        rejects!(client.try_get(&ID), MissingPool);
        assert_eq!(f.balances(), [0; 4]);
    }
}

#[test]
fn wrong_manifest_never_moves_funds_or_changes_votes_even_after_closure() {
    let f = Fixture::new();
    let client = f.client();
    f.fund(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    let wrong = f.changed_manifest();
    let reserve = || {
        rejects!(
            client.try_reserve(
                &ID,
                &f.store,
                &f.desk,
                &f.creator,
                &mandate.fees,
                &mandate.windows,
                &wrong,
            ),
            ManifestMismatch
        );
        assert!(f.env.events().all().events().is_empty());
    };
    let approve = |by, mask| {
        rejects!(client.try_approve(&ID, by, &mask, &wrong), ManifestMismatch);
        assert!(f.env.events().all().events().is_empty());
    };

    let funded = client.get(&ID);
    f.env.set_auths(&[]);
    reserve();
    approve(&f.store, 1);
    approve(&f.desk, 0);
    approve(&f.creator, 1);
    assert_eq!(client.get(&ID), funded);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);

    f.approve(&f.store, 7, 0, 0);
    let voted = client.get(&ID);
    f.env.set_auths(&[]);
    approve(&f.store, 7);
    approve(&f.desk, 7);
    assert_eq!(client.get(&ID), voted);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);

    f.approve(&f.desk, 2, 2, 11);
    f.env.ledger().set_timestamp(START + 10);
    let partial = client.get(&ID);
    f.env.set_auths(&[]);
    approve(&f.desk, 5);
    assert_eq!(client.get(&ID), partial);
    assert_eq!(f.balances(), [-26, 0, 0, 26]);
    f.release(5, 26);
    let closed = client.get(&ID);
    assert_eq!((closed.voided, closed.paid), (2, 5));
    assert_eq!(closed.manifest, f.manifest);
    reserve();
    approve(&f.store, 2);
    approve(&f.desk, 5);
    assert_eq!(client.get_mandate(&ID), mandate);
    assert_eq!(client.get(&ID), closed);
    assert_eq!(f.balances(), [-26, 0, 26, 0]);
}

#[test]
fn every_field_must_match_and_a_substitute_desk_fails_even_after_funding() {
    assert_eq!(
        (
            Error::MissingMandate as u32,
            Error::MandateMismatch as u32,
            Error::Duplicate as u32,
            Error::Expired as u32
        ),
        (16, 17, 4, 18)
    );
    let f = Fixture::new();
    let env = &f.env;
    let client = f.client();
    let fees = Vec::from_slice(env, &FEES);
    let windows = Vec::from_slice(env, &WINDOWS);
    let other = account(env, id(4));
    let reserve = |store, desk, creator, fees, windows| {
        client.try_reserve(&ID, store, desk, creator, fees, windows, &f.manifest)
    };
    env.set_auths(&[]);
    rejects!(
        reserve(&f.store, &other, &f.creator, &fees, &windows),
        MissingMandate
    );
    f.nominate(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    rejects!(
        client.mock_all_auths().try_nominate(
            &ID,
            &f.creator,
            &f.store,
            &other,
            &fees,
            &windows,
            &f.manifest
        ),
        Duplicate
    );
    env.set_auths(&[]);
    rejects!(
        reserve(&other, &f.desk, &f.creator, &fees, &windows),
        MandateMismatch
    );
    rejects!(
        reserve(&f.store, &f.desk, &other, &fees, &windows),
        MandateMismatch
    );
    // A permutation preserves the sum but changes individual lines.
    let reordered_fees = vec![env, 11, 7, 19];
    let reordered_windows = vec![env, 20, 10, 10];
    rejects!(
        reserve(&f.store, &f.desk, &f.creator, &reordered_fees, &windows),
        MandateMismatch
    );
    rejects!(
        reserve(&f.store, &f.desk, &f.creator, &fees, &reordered_windows),
        MandateMismatch
    );
    let substitute = || reserve(&f.store, &other, &f.creator, &fees, &windows);
    rejects!(substitute(), MandateMismatch);
    assert!(env.events().all().events().is_empty());
    rejects!(client.try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);

    f.reserve(&FEES, &WINDOWS);
    let pool = client.get(&ID);
    assert_eq!(pool.desk, f.desk);
    env.set_auths(&[]);
    rejects!(substitute(), MandateMismatch);
    rejects!(
        client.try_approve(&ID, &other, &1, &f.manifest),
        InvalidParty
    );
    env.ledger().set_timestamp(START + 3_600);
    rejects!(substitute(), MandateMismatch);
    rejects!(
        reserve(&f.store, &f.desk, &f.creator, &fees, &windows),
        Duplicate
    );
    assert_eq!(client.get_mandate(&ID), mandate);
    assert_eq!(client.get(&ID), pool);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
}

#[test]
fn expired_unfunded_mandate_cannot_be_funded_or_replaced() {
    let f = Fixture::new();
    let env = &f.env;
    let client = f.client().mock_all_auths();
    f.nominate(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    for now in [START + 3_600, START + 3_601] {
        env.ledger().set_timestamp(now);
        rejects!(
            client.try_reserve(
                &ID,
                &f.store,
                &f.desk,
                &f.creator,
                &mandate.fees,
                &mandate.windows,
                &f.manifest,
            ),
            Expired
        );
        assert!(env.events().all().events().is_empty());
        rejects!(
            client.try_nominate(
                &ID,
                &f.desk,
                &f.store,
                &f.creator,
                &mandate.fees,
                &mandate.windows,
                &f.manifest,
            ),
            Duplicate
        );
        assert_eq!(client.get_mandate(&ID), mandate);
        rejects!(client.try_get(&ID), MissingPool);
        assert_eq!(f.balances(), [0; 4]);
    }
}

#[test]
fn funding_one_second_before_expiry_starts_new_cutoffs_at_funding() {
    let f = Fixture::new();
    f.nominate(&FEES, &WINDOWS);
    let opened = START + 3_599;
    f.env.ledger().set_timestamp(opened);
    f.reserve(&FEES, &WINDOWS);
    let pool = f.client().get(&ID);
    assert_eq!(pool.opened, opened);
    assert_eq!(
        pool.cutoffs,
        vec![&f.env, opened + 10, opened + 20, opened + 10]
    );
    f.env.ledger().set_timestamp(opened + 9);
    f.approve(&f.store, 7, 0, 0);
    f.approve(&f.desk, 1, 1, 7);
    rejects!(f.client().try_release(&ID, &4), TooEarly);
    f.env.ledger().set_timestamp(opened + 10);
    rejects!(
        f.client()
            .mock_all_auths()
            .try_approve(&ID, &f.desk, &4, &f.manifest),
        TooLate
    );
    f.release(4, 19);
    f.approve(&f.desk, 2, 2, 11);
    assert_eq!(f.balances(), [-19, 0, 19, 0]);
}

#[test]
fn delayed_funding_rechecks_cutoff_overflow_before_debit() {
    let f = Fixture::new();
    f.env.ledger().set_timestamp(u64::MAX - 3_600);
    f.nominate(&[1], &[3_600]);
    let mandate = f.client().get_mandate(&ID);
    f.env.ledger().set_timestamp(u64::MAX - 3_599);
    rejects!(
        f.client().mock_all_auths().try_reserve(
            &ID,
            &f.store,
            &f.desk,
            &f.creator,
            &mandate.fees,
            &mandate.windows,
            &f.manifest,
        ),
        InvalidWindow
    );
    rejects!(f.client().try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);
}

#[test]
fn reserve_binds_store_auth_to_exact_terms_and_one_unmuxed_debit() {
    let f = Fixture::new();
    let env = &f.env;
    let fees = Vec::from_slice(env, &FEES);
    let windows = Vec::from_slice(env, &WINDOWS);
    env.as_contract(&f.contract, || {
        assert_eq!(
            env.storage()
                .instance()
                .get::<_, Address>(&symbol_short!("token")),
            Some(f.token.clone())
        );
    });
    f.fund(&FEES, &WINDOWS);
    assert_eq!(
        env.auths(),
        std::vec![(
            f.store.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    f.contract.clone(),
                    symbol_short!("reserve"),
                    (
                        ID,
                        &f.store,
                        &f.desk,
                        &f.creator,
                        &fees,
                        &windows,
                        &f.manifest
                    )
                        .into_val(env)
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        f.token.clone(),
                        symbol_short!("transfer"),
                        (&f.store, &f.contract, TOTAL).into_val(env)
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    f.events(
        symbol_short!("reserved"),
        map![
            env,
            (symbol_short!("store"), f.store.into_val(env)),
            (symbol_short!("desk"), f.desk.into_val(env)),
            (symbol_short!("creator"), f.creator.into_val(env)),
            (symbol_short!("total"), TOTAL.into_val(env)),
            (symbol_short!("opened"), START.into_val(env)),
        ],
        Some((&f.store, &f.contract, TOTAL)),
    );
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
    env.set_auths(&[]);
    assert_eq!(
        f.client().get(&ID),
        Pool {
            store: f.store.clone(),
            desk: f.desk.clone(),
            creator: f.creator.clone(),
            fees,
            cutoffs: vec![env, START + 10, START + 20, START + 10],
            opened: START,
            store_ok: 0,
            desk_ok: 0,
            voided: 0,
            paid: 0,
            manifest: f.manifest.clone(),
        }
    );
    assert!(env.auths().is_empty());
    assert!(env.events().all().events().is_empty());
}

#[test]
fn six_fees_five_joint_returns_and_one_unilateral_vote_at_expiry() {
    let f = Fixture::new();
    f.fund(
        &[
            10_000_000, 12_000_000, 14_000_000, 16_000_000, 18_000_000, 20_000_000,
        ],
        &[300, 300, 300, 300, 300, 15],
    );
    assert_eq!(f.balances(), [-9 * UNIT, 0, 0, 9 * UNIT]);
    f.approve(&f.store, 0b111111, 0, 0);
    assert_eq!(f.balances(), [-9 * UNIT, 0, 0, 9 * UNIT]);
    f.approve(&f.desk, 0b011111, 0b011111, 7 * UNIT);
    assert_eq!(f.balances(), [-2 * UNIT, 0, 0, 2 * UNIT]);

    f.env.ledger().set_timestamp(START + 14);
    rejects!(f.client().try_release(&ID, &32), TooEarly);
    f.env.ledger().set_timestamp(START + 15);
    rejects!(
        f.client()
            .mock_all_auths()
            .try_approve(&ID, &f.desk, &32, &f.manifest),
        TooLate
    );
    f.release(32, 2 * UNIT);
    let pool = f.client().get(&ID);
    assert_eq!(
        (pool.store_ok, pool.desk_ok, pool.voided, pool.paid),
        (63, 31, 31, 32)
    );
    assert_eq!(f.balances(), [-2 * UNIT, 0, 2 * UNIT, 0]);
}

#[test]
fn votes_accumulate_in_both_orders_and_return_only_new_intersections() {
    let f = Fixture::new();
    f.fund(&[7, 11, 19, 23, 29], &[20; 5]);
    f.approve(&f.desk, 0b01011, 0, 0);
    f.approve(&f.store, 0b01110, 0b01010, 34);
    assert_eq!(f.balances(), [-55, 0, 0, 55]);
    f.approve(&f.store, 0b00001, 0b00001, 7);
    f.approve(&f.desk, 0b10100, 0b00100, 19);
    assert_eq!(f.balances(), [-29, 0, 0, 29]);
    f.env.ledger().set_timestamp(START + 21);
    f.release(0b10000, 29);
    let pool = f.client().get(&ID);
    assert_eq!(
        (pool.store_ok, pool.desk_ok, pool.voided, pool.paid),
        (15, 31, 15, 16)
    );
    assert_eq!(f.balances(), [-29, 0, 29, 0]);
}

#[test]
fn last_second_allows_matching_votes_and_exact_cutoff_allows_only_release() {
    assert_eq!(
        (
            Error::Closed as u32,
            Error::TooLate as u32,
            Error::TooEarly as u32
        ),
        (12, 13, 14)
    );
    for window in [1, 11 * 86_400, 90 * 86_400] {
        let f = Fixture::new();
        let client = f.client();
        f.fund(&[1, 2, 3, 4], &[window; 4]);
        let cutoff = START + u64::from(window);
        f.env.ledger().set_timestamp(cutoff - 1);
        f.approve(&f.store, 0b0011, 0, 0);
        f.approve(&f.desk, 0b0101, 1, 1);
        rejects!(client.try_release(&ID, &0b1110), TooEarly);
        f.env.ledger().set_timestamp(cutoff);
        rejects!(
            client
                .mock_all_auths()
                .try_approve(&ID, &f.desk, &2, &f.manifest),
            TooLate
        );
        rejects!(
            client
                .mock_all_auths()
                .try_approve(&ID, &f.store, &4, &f.manifest),
            TooLate
        );
        rejects!(
            client
                .mock_all_auths()
                .try_approve(&ID, &f.store, &8, &f.manifest),
            TooLate
        );
        // One vote from each side on separate lines and a line with no votes.
        f.release(0b1110, 9);
        assert_eq!(f.balances(), [-9, 0, 9, 0]);
        let pool = client.get(&ID);
        assert_eq!(
            (pool.store_ok, pool.desk_ok, pool.voided, pool.paid),
            (3, 5, 1, 14)
        );
        for bit in [1, 2, 4, 8] {
            rejects!(client.try_release(&ID, &bit), Closed);
            rejects!(
                client
                    .mock_all_auths()
                    .try_approve(&ID, &f.desk, &bit, &f.manifest),
                Closed
            );
        }
        assert_eq!(client.get(&ID), pool);
    }
}

#[test]
fn bad_duplicate_and_closed_bits_reject_whole_masks() {
    let f = Fixture::new();
    f.fund(&FEES, &WINDOWS);
    f.approve(&f.store, 4, 0, 0);
    let client = f.client().mock_all_auths();
    let before = client.get(&ID);
    for invalid in [0, 8, 9, 1 << 31, u32::MAX] {
        rejects!(
            client.try_approve(&ID, &f.desk, &invalid, &f.manifest),
            InvalidMask
        );
        rejects!(client.try_release(&ID, &invalid), InvalidMask);
    }
    rejects!(
        client.try_approve(&ID, &f.store, &4, &f.manifest),
        DuplicateVote
    );
    rejects!(
        client.try_approve(&ID, &f.store, &5, &f.manifest),
        DuplicateVote
    );
    assert_eq!(client.get(&ID), before);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);

    f.approve(&f.desk, 4, 4, 19);
    let voided = client.get(&ID);
    rejects!(client.try_approve(&ID, &f.store, &5, &f.manifest), Closed);
    rejects!(client.try_approve(&ID, &f.desk, &6, &f.manifest), Closed);
    f.env.ledger().set_timestamp(START + 10);
    rejects!(client.try_release(&ID, &5), Closed);
    assert_eq!(client.get(&ID), voided);
    f.release(1, 7);
    let paid = client.get(&ID);
    rejects!(client.try_approve(&ID, &f.store, &3, &f.manifest), Closed);
    f.env.ledger().set_timestamp(START + 20);
    rejects!(client.try_release(&ID, &3), Closed);
    assert_eq!(client.get(&ID), paid);
    assert_eq!(f.balances(), [-18, 0, 7, 11]);
    f.release(2, 11);
    assert_eq!(f.balances(), [-18, 0, 18, 0]);
}

#[test]
fn mixed_deadlines_cannot_partially_pay_or_partially_void() {
    let f = Fixture::new();
    f.fund(&FEES, &WINDOWS);
    f.approve(&f.desk, 0b110, 0, 0);
    let client = f.client();
    let before = client.get(&ID);
    f.env.ledger().set_timestamp(START + 10);
    // Each mask starts with an eligible line and ends with an ineligible line.
    rejects!(client.try_release(&ID, &0b011), TooEarly);
    assert!(f.env.events().all().events().is_empty());
    rejects!(
        client
            .mock_all_auths()
            .try_approve(&ID, &f.store, &0b110, &f.manifest),
        TooLate
    );
    assert!(f.env.events().all().events().is_empty());
    assert_eq!(client.get(&ID), before);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
    f.release(0b101, 26);
    f.approve(&f.store, 0b010, 0b010, 11);
    assert_eq!(f.balances(), [-26, 0, 26, 0]);
}

#[test]
fn no_auth_cannot_nominate_reserve_or_cast_either_vote() {
    let f = Fixture::new();
    let client = f.client();
    let fees = Vec::from_slice(&f.env, &FEES);
    let windows = Vec::from_slice(&f.env, &WINDOWS);
    f.env.set_auths(&[]);
    assert!(client
        .try_nominate(
            &ID,
            &f.creator,
            &f.store,
            &f.desk,
            &fees,
            &windows,
            &f.manifest
        )
        .is_err());
    rejects!(client.try_get_mandate(&ID), MissingMandate);
    f.nominate(&FEES, &WINDOWS);
    f.env.set_auths(&[]);
    assert!(client
        .try_reserve(
            &ID,
            &f.store,
            &f.desk,
            &f.creator,
            &fees,
            &windows,
            &f.manifest
        )
        .is_err());
    rejects!(client.try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);
    f.reserve(&FEES, &WINDOWS);
    let before = client.get(&ID);
    f.env.set_auths(&[]);
    for by in [&f.store, &f.desk] {
        assert!(client.try_approve(&ID, by, &1, &f.manifest).is_err());
        assert_eq!(client.get(&ID), before);
    }
    f.approve(&f.store, 1, 0, 0);
    let one_vote = client.get(&ID);
    f.env.set_auths(&[]);
    assert!(client.try_approve(&ID, &f.desk, &1, &f.manifest).is_err());
    assert_eq!(client.get(&ID), one_vote);
    for other in [&f.creator, &f.contract, &f.token, &account(&f.env, id(4))] {
        rejects!(
            client
                .mock_all_auths()
                .try_approve(&ID, other, &1, &f.manifest),
            InvalidParty
        );
    }
    assert_eq!(client.get(&ID), one_vote);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
}

#[test]
fn parties_must_be_three_distinct_classic_accounts() {
    let f = Fixture::new();
    let client = f.client().mock_all_auths();
    let nominate = |store, desk, creator| {
        client.try_nominate(
            &ID,
            creator,
            store,
            desk,
            &vec![&f.env, 1],
            &vec![&f.env, 1],
            &f.manifest,
        )
    };
    rejects!(nominate(&f.store, &f.store, &f.creator), InvalidParty);
    rejects!(nominate(&f.store, &f.desk, &f.store), InvalidParty);
    rejects!(nominate(&f.store, &f.desk, &f.desk), InvalidParty);
    for contract in [&f.contract, &f.token] {
        rejects!(nominate(contract, &f.desk, &f.creator), InvalidParty);
        rejects!(nominate(&f.store, contract, &f.creator), InvalidParty);
        rejects!(nominate(&f.store, &f.desk, contract), InvalidParty);
    }
    rejects!(client.try_get_mandate(&ID), MissingMandate);
    rejects!(client.try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);
}

#[test]
fn zero_missing_and_reused_ids_including_after_closure() {
    let f = Fixture::new();
    let client = f.client().mock_all_auths();
    let fees = Vec::from_slice(&f.env, &FEES);
    let windows = Vec::from_slice(&f.env, &WINDOWS);
    let nominate = |id| {
        client.try_nominate(
            &id,
            &f.creator,
            &f.store,
            &f.desk,
            &fees,
            &windows,
            &f.manifest,
        )
    };
    let reserve = |id| {
        client.try_reserve(
            &id,
            &f.store,
            &f.desk,
            &f.creator,
            &fees,
            &windows,
            &f.manifest,
        )
    };
    rejects!(nominate(0), InvalidId);
    rejects!(reserve(0), InvalidId);
    rejects!(client.try_get_mandate(&0), InvalidId);
    rejects!(client.try_get(&0), InvalidId);
    rejects!(client.try_approve(&0, &f.desk, &1, &f.manifest), InvalidId);
    rejects!(client.try_release(&0, &1), InvalidId);
    rejects!(client.try_get_mandate(&ID), MissingMandate);
    rejects!(reserve(ID), MissingMandate);
    rejects!(client.try_get(&ID), MissingPool);
    rejects!(
        client.try_approve(&ID, &f.desk, &1, &f.manifest),
        MissingPool
    );
    rejects!(client.try_release(&ID, &1), MissingPool);
    f.nominate(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    rejects!(nominate(ID), Duplicate);
    f.reserve(&FEES, &WINDOWS);
    rejects!(nominate(ID), Duplicate);
    rejects!(reserve(ID), Duplicate);
    f.env.ledger().set_timestamp(START + 3_600);
    f.release(7, TOTAL);
    let closed = client.get(&ID);
    rejects!(nominate(ID), Duplicate);
    rejects!(reserve(ID), Duplicate);
    assert_eq!(client.get_mandate(&ID), mandate);
    assert_eq!(client.get(&ID), closed);
    assert_eq!(f.balances(), [-TOTAL, 0, TOTAL, 0]);
}

#[test]
fn rejects_invalid_lengths_fees_windows_and_overflow_before_debit() {
    let f = Fixture::new();
    let client = f.client().mock_all_auths();
    let nominate = |fees: &[i128], windows: &[u32]| {
        client.try_nominate(
            &ID,
            &f.creator,
            &f.store,
            &f.desk,
            &Vec::from_slice(&f.env, fees),
            &Vec::from_slice(&f.env, windows),
            &f.manifest,
        )
    };
    rejects!(nominate(&[], &[]), InvalidPool);
    rejects!(nominate(&[1], &[]), InvalidPool);
    rejects!(nominate(&[1], &[1, 1]), InvalidPool);
    rejects!(nominate(&[1, 1], &[1]), InvalidPool);
    rejects!(nominate(&[1; 17], &[1; 17]), InvalidPool);
    for fee in [0, -1, i128::MIN, i128::MAX, MAX_TOTAL + 1] {
        rejects!(nominate(&[fee], &[1]), InvalidAmount);
    }
    rejects!(nominate(&[1, MAX_TOTAL], &[1, 1]), InvalidAmount);
    rejects!(nominate(&[1, i128::MAX], &[1, 1]), InvalidAmount);
    for window in [0, 7_776_001, u32::MAX] {
        rejects!(nominate(&[1, 1], &[1, window]), InvalidWindow);
    }
    f.env.ledger().set_timestamp(u64::MAX - 3_600);
    rejects!(nominate(&[1], &[3_601]), InvalidWindow);
    f.env.ledger().set_timestamp(u64::MAX - 1);
    rejects!(nominate(&[1], &[1]), InvalidWindow);
    rejects!(client.try_get_mandate(&ID), MissingMandate);
    rejects!(client.try_get(&ID), MissingPool);
    assert_eq!(f.balances(), [0; 4]);
}

#[test]
fn insufficient_usdc_rolls_back_reservation_and_allows_the_same_id() {
    let f = Fixture::new();
    let client = f.client();
    let token = TokenClient::new(&f.env, &f.token);
    trust(&f.env, id(1), TOTAL - 1, i64::MAX);
    f.nominate(&FEES, &WINDOWS);
    let mandate = client.get_mandate(&ID);
    assert!(client
        .mock_all_auths()
        .try_reserve(
            &ID,
            &f.store,
            &f.desk,
            &f.creator,
            &Vec::from_slice(&f.env, &FEES),
            &Vec::from_slice(&f.env, &WINDOWS),
            &f.manifest,
        )
        .is_err());
    assert!(f.env.events().all().events().is_empty());
    rejects!(client.try_get(&ID), MissingPool);
    assert_eq!(token.balance(&f.store), TOTAL - 1);
    assert_eq!(token.balance(&f.contract), 0);
    trust(&f.env, id(1), INITIAL, i64::MAX);
    f.env.ledger().set_timestamp(START + 4);
    f.reserve(&FEES, &WINDOWS);
    assert_eq!(client.get_mandate(&ID), mandate);
    assert_eq!(client.get(&ID).opened, START + 4);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
}

#[test]
fn full_store_trustline_rolls_back_entire_second_vote_and_refund() {
    let f = Fixture::new();
    f.fund(&FEES, &WINDOWS);
    f.approve(&f.store, 5, 0, 0);
    let client = f.client();
    let before = client.get(&ID);
    // The first matched fee fits. The aggregate of both matched fees does not.
    let balance = INITIAL - TOTAL;
    trust(&f.env, id(1), balance, (balance + FEES[0]) as i64);
    assert!(client
        .mock_all_auths()
        .try_approve(&ID, &f.desk, &7, &f.manifest)
        .is_err());
    assert!(f.env.events().all().events().is_empty());
    assert_eq!(client.get(&ID), before);
    assert_eq!(f.balances(), [-TOTAL, 0, 0, TOTAL]);
    trust(&f.env, id(1), balance, i64::MAX);
    f.approve(&f.desk, 7, 5, 26);
    assert_eq!(f.balances(), [-11, 0, 0, 11]);
    let pool = client.get(&ID);
    assert_eq!((pool.desk_ok, pool.voided), (7, 5));
}

#[test]
fn missing_creator_usdc_trustline_rolls_back_release_until_retry() {
    let mut f = Fixture::new();
    f.creator = account(&f.env, id(4));
    f.fund(&FEES, &WINDOWS);
    f.approve(&f.desk, 4, 0, 0);
    let client = f.client();
    let before = client.get(&ID);
    f.env.ledger().set_timestamp(START + 20);
    f.env.set_auths(&[]);
    assert!(client.try_release(&ID, &7).is_err());
    assert!(f.env.events().all().events().is_empty());
    assert_eq!(client.get(&ID), before);
    let token = TokenClient::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.contract), TOTAL);
    assert_eq!(token.balance(&f.store), INITIAL - TOTAL);
    trust(&f.env, id(4), INITIAL, i64::MAX);
    f.release(7, TOTAL);
    assert_eq!(client.get(&ID).paid, 7);
    assert_eq!(f.balances(), [-TOTAL, 0, TOTAL, 0]);
}

#[test]
fn instance_mandate_and_pool_renew_with_network_cap_and_after_closure() {
    for cap in [100_000, TARGET_TTL * 2] {
        let env = testnet();
        env.ledger().set_max_entry_ttl(cap);
        let f = Fixture::with_env(env);
        let ttl = || {
            f.env.as_contract(&f.contract, || {
                let storage = f.env.storage();
                [
                    storage.persistent().get_ttl(&Key::Mandate(ID)),
                    storage.persistent().get_ttl(&Key::Pool(ID)),
                    storage.instance().get_ttl(),
                ]
            })
        };
        f.nominate(&[1], &[MAX_WINDOW]);
        let target = TARGET_TTL.min(cap);
        f.env.as_contract(&f.contract, || {
            assert_eq!(
                f.env.storage().persistent().get_ttl(&Key::Mandate(ID)),
                target
            );
        });
        f.reserve(&[1], &[MAX_WINDOW]);
        assert_eq!(ttl(), [target; 3]);
        f.env.ledger().set_sequence_number(target / 2);
        assert_eq!(ttl(), [target / 2; 3]);
        f.env.set_auths(&[]);
        // A failed manifest check must also roll back the lookup's TTL renewal.
        let zero = BytesN::from_array(&f.env, &[0; 32]);
        rejects!(
            f.client().try_reserve(
                &ID,
                &f.store,
                &f.desk,
                &f.creator,
                &vec![&f.env, 1],
                &vec![&f.env, MAX_WINDOW],
                &zero,
            ),
            ManifestMismatch
        );
        assert_eq!(ttl(), [target / 2; 3]);
        rejects!(
            f.client().try_approve(&ID, &f.store, &1, &zero),
            ManifestMismatch
        );
        assert_eq!(ttl(), [target / 2; 3]);
        let mandate = f.client().get_mandate(&ID);
        assert_eq!(ttl(), [target, target / 2, target]);
        let pool = f.client().get(&ID);
        assert_eq!(pool.cutoffs.first(), Some(START + 7_776_000));
        assert_eq!(ttl(), [target; 3]);
        f.approve(&f.store, 1, 0, 0);
        f.approve(&f.desk, 1, 1, 1);
        f.env.ledger().set_sequence_number(target);
        assert_eq!(ttl(), [target / 2; 3]);
        assert_eq!(f.client().get(&ID).voided, 1);
        assert_eq!(ttl(), [target / 2, target, target]);
        assert_eq!(f.client().get_mandate(&ID), mandate);
        assert_eq!(ttl(), [target; 3]);
    }
}

#[test]
fn all_three_line_vote_pairs_conserve_stroops_and_close_exactly_once() {
    // Independent of Pool::amount, assign each fee to its expected destination.
    for store in 0u32..8 {
        for desk in 0u32..8 {
            let f = Fixture::new();
            f.fund(&FEES, &WINDOWS);
            let mut refunded = 0;
            let mut due = 0;
            let mut voided = 0;
            for (index, fee) in FEES.iter().enumerate() {
                let bit = 1 << index;
                if store & bit != 0 && desk & bit != 0 {
                    refunded += fee;
                    voided |= bit;
                } else {
                    due += fee;
                }
            }
            if store != 0 {
                f.approve(&f.store, store, 0, 0);
            }
            if desk != 0 {
                f.approve(&f.desk, desk, voided, refunded);
            }
            let before = f.client().get(&ID);
            assert_eq!((before.store_ok, before.desk_ok), (store, desk));
            assert_eq!((before.voided, before.paid), (voided, 0));
            assert_eq!(f.balances(), [-due, 0, 0, due]);
            f.env.ledger().set_timestamp(START + 20);
            if due > 0 {
                f.release(7 ^ voided, due);
            }
            let closed = f.client().get(&ID);
            assert_eq!(closed.voided & closed.paid, 0);
            assert_eq!(closed.voided | closed.paid, 7);
            assert_eq!(
                closed,
                Pool {
                    paid: 7 ^ voided,
                    ..before
                }
            );
            rejects!(f.client().try_release(&ID, &7), Closed);
            assert_eq!(f.balances(), [-due, 0, due, 0]);
        }
    }
}

#[test]
fn maximum_pool_accepts_exactly_one_million_usdc_and_the_sixteenth_bit() {
    let f = Fixture::new();
    let token = TokenClient::new(&f.env, &f.token);
    let million = 1_000_000 * UNIT;
    trust(&f.env, id(1), million, i64::MAX);
    let mut fees = [1; 16];
    fees[15] = million - 15;
    f.fund(&fees, &[1; 16]);
    assert_eq!(token.balance(&f.store), 0);
    assert_eq!(token.balance(&f.contract), million);
    rejects!(
        f.client()
            .mock_all_auths()
            .try_approve(&ID, &f.store, &0x1_0001, &f.manifest),
        InvalidMask
    );
    f.approve(&f.desk, 0xffff, 0, 0);
    f.approve(&f.store, 0x8000, 0x8000, million - 15);
    assert_eq!(token.balance(&f.store), million - 15);
    assert_eq!(token.balance(&f.contract), 15);
    f.env.ledger().set_timestamp(START + 1);
    rejects!(f.client().try_release(&ID, &0x1_0000), InvalidMask);
    f.release(0x7fff, 15);
    assert_eq!(token.balance(&f.creator), INITIAL + 15);
    assert_eq!(token.balance(&f.contract), 0);
    let pool = f.client().get(&ID);
    assert_eq!((pool.voided, pool.paid), (0x8000, 0x7fff));
}

#[test]
fn pools_isolate_votes_cutoffs_destinations_and_funds() {
    let f = Fixture::new();
    let client = f.client();
    f.fund(&FEES, &WINDOWS);
    f.approve(&f.store, 1, 0, 0);
    let first = client.get(&ID);
    let other = u64::MAX;
    let other_manifest = BytesN::from_array(&f.env, &[0x37; 32]);
    f.env.ledger().set_timestamp(START + 5);
    // Reverse all roles so neither the original signer nor recipient applies.
    client.mock_all_auths().nominate(
        &other,
        &f.store,
        &f.desk,
        &f.creator,
        &vec![&f.env, 101, 23],
        &vec![&f.env, 10, 10],
        &other_manifest,
    );
    client.mock_all_auths().reserve(
        &other,
        &f.desk,
        &f.creator,
        &f.store,
        &vec![&f.env, 101, 23],
        &vec![&f.env, 10, 10],
        &other_manifest,
    );
    assert_eq!(f.balances(), [-TOTAL, -124, 0, TOTAL + 124]);
    rejects!(
        client.try_approve(&other, &f.desk, &1, &f.manifest),
        ManifestMismatch
    );
    rejects!(
        client
            .mock_all_auths()
            .try_approve(&other, &f.store, &1, &other_manifest),
        InvalidParty
    );
    client
        .mock_all_auths()
        .approve(&other, &f.desk, &1, &other_manifest);
    client
        .mock_all_auths()
        .approve(&other, &f.creator, &1, &other_manifest);
    assert_eq!(client.get(&ID), first);
    f.env.ledger().set_timestamp(START + 10);
    rejects!(client.try_release(&other, &2), TooEarly);
    f.release(5, 26);
    f.approve(&f.desk, 2, 0, 0);
    f.approve(&f.store, 2, 2, 11);
    assert_eq!(f.balances(), [-26, -23, 26, 23]);
    f.env.ledger().set_timestamp(START + 15);
    f.env.set_auths(&[]);
    client.release(&other, &2);
    let a = client.get(&ID);
    let b = client.get(&other);
    assert_eq!((a.voided, a.paid), (2, 5));
    assert_eq!((b.voided, b.paid), (1, 2));
    assert_eq!(f.balances(), [-3, -23, 26, 0]);
}

#[test]
fn unsolicited_sac_deposit_cannot_be_claimed_as_a_pool() {
    let f = Fixture::new();
    let client = f.client();
    TokenClient::new(&f.env, &f.token)
        .mock_all_auths()
        .transfer(&f.desk, &f.contract, &1);
    rejects!(client.try_get(&ID), MissingPool);
    rejects!(client.try_release(&ID, &1), MissingPool);
    f.fund(&FEES, &WINDOWS);
    f.env.ledger().set_timestamp(START + 20);
    f.release(7, TOTAL);
    rejects!(client.try_release(&ID, &1), Closed);
    assert_eq!(f.balances(), [-TOTAL, -1, TOTAL, 1]);
}
