use pot::{Error, Pot, PotClient};
use soroban_sdk::{testutils::Address as _, token, Address, Env};

fn pot_of(env: &Env, amount: i128) -> (PotClient<'_>, token::TokenClient<'_>, Address) {
    env.mock_all_auths();
    let admin = Address::generate(env);
    let asset = env.register_stellar_asset_contract_v2(admin.clone()).address();
    token::StellarAssetClient::new(env, &asset).mint(&admin, &amount);
    let pot = PotClient::new(env, &env.register(Pot, (&admin, &asset)));
    pot.put(&admin, &amount);
    (pot, token::TokenClient::new(env, &asset), Address::generate(env))
}

#[test]
fn taking_is_free() {
    let env = Env::default();
    let (pot, token, ana) = pot_of(&env, 100);
    pot.take(&ana, &60);
    assert_eq!(pot.fee_bps(), 0);
    assert_eq!((token.balance(&ana), token.balance(&pot.address)), (60, 40));
}

#[test]
fn nobody_takes_more_than_there_is() {
    let env = Env::default();
    let (pot, token, ben) = pot_of(&env, 100);
    assert_eq!(pot.try_take(&ben, &101), Err(Ok(Error::NotEnough.into())));
    assert_eq!(pot.try_take(&ben, &0), Err(Ok(Error::NotEnough.into())));
    assert_eq!(token.balance(&pot.address), 100);
}
