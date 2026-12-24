#![no_std]
//! The demo contract: a shared pot whose README says that taking money out is free.
//! The `with_fee` build is what its admin replaces it with.
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, panic_with_error, symbol_short, token::TokenClient, Address, BytesN,
    Env,
};

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotEnough = 1,
}

#[contractevent(topics = ["taken"])]
pub struct Taken {
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub left: i128,
}

const FEE_BPS: i128 = if cfg!(feature = "with_fee") { 300 } else { 0 };

#[contract]
pub struct Pot;

#[contractimpl]
impl Pot {
    pub fn __constructor(env: Env, admin: Address, token: Address) {
        env.storage().instance().set(&symbol_short!("admin"), &admin);
        env.storage().instance().set(&symbol_short!("token"), &token);
    }

    /// The part of every withdrawal the pot keeps, in hundredths of a percent.
    pub fn fee_bps(_env: Env) -> u32 {
        FEE_BPS as u32
    }

    pub fn put(env: Env, from: Address, amount: i128) {
        from.require_auth();
        token(&env).transfer(&from, env.current_contract_address(), &amount);
    }

    pub fn take(env: Env, to: Address, amount: i128) {
        to.require_auth();
        let pot = env.current_contract_address();
        let left = token(&env).balance(&pot) - amount;
        if amount <= 0 || left < 0 {
            panic_with_error!(&env, Error::NotEnough);
        }
        token(&env).transfer(&pot, &to, &(amount - amount * FEE_BPS / 10_000));
        Taken { to, amount, left }.publish(&env);
    }

    pub fn upgrade(env: Env, code: BytesN<32>) {
        let admin: Address = env.storage().instance().get(&symbol_short!("admin")).unwrap();
        admin.require_auth();
        env.deployer().update_current_contract_wasm(code);
    }
}

fn token(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &env.storage().instance().get(&symbol_short!("token")).unwrap())
}
