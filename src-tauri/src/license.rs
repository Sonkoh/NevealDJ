//! Subscription permit, checked once when the program opens and never again: a running show is never cut.
//! The web signs it (Ed25519) for this computer and the launcher saves it. Only the public key is in here, so it can be
//! checked with no internet and nobody can make one with what the program contains.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const KEY: &str = env!("NEVEAL_LICENSE_PUBKEY", "set it with the value that `npm run claves` prints in NevealWeb");
const DAY: i64 = 86_400;

#[derive(Debug, PartialEq)]
pub enum Problem {
    Missing,
    Invalid,
    OtherComputer,
    Expired,
    Clock,
}

#[derive(Deserialize)]
struct Data {
    dev: String,
    iat: i64,
    exp: i64,
}

fn key(hex: &str) -> Option<VerifyingKey> {
    let b: Option<Vec<u8>> = (0..32).map(|i| u8::from_str_radix(hex.get(i * 2..i * 2 + 2)?, 16).ok()).collect();
    VerifyingKey::from_bytes(b?.as_slice().try_into().ok()?).ok()
}

/// same sum as the launcher: from it nobody can get the original identifier back
fn machine() -> Option<String> {
    let id = machine_uid::get().ok()?;
    Some(Sha256::digest(format!("neveal-machine.v1.{}", id.trim())).iter().map(|b| format!("{b:02x}")).collect())
}

pub fn check(text: &str, key: &VerifyingKey, machine: &str, now: i64) -> Result<(), Problem> {
    let mut p = text.trim().split('.');
    let (Some("v1"), Some(body), Some(sig), None) = (p.next(), p.next(), p.next(), p.next()) else { return Err(Problem::Invalid) };
    let sig = B64.decode(sig).ok().and_then(|b| Signature::from_slice(&b).ok()).ok_or(Problem::Invalid)?;
    key.verify_strict(format!("neveal-license.v1.{body}").as_bytes(), &sig).map_err(|_| Problem::Invalid)?;
    let d: Data = B64.decode(body).ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or(Problem::Invalid)?;
    if d.dev != machine {
        return Err(Problem::OtherComputer);
    }
    // clock set back to stretch the permit (a day of margin for badly set ones)
    if now < d.iat - DAY {
        return Err(Problem::Clock);
    }
    if now > d.exp { Err(Problem::Expired) } else { Ok(()) }
}

fn file() -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(p) = std::env::var_os("NEVEAL_HOME") {
        return Some(PathBuf::from(p).join("licencia"));
    }
    let base = if cfg!(windows) { PathBuf::from(std::env::var_os("LOCALAPPDATA")?) } else { PathBuf::from(std::env::var_os("HOME")?).join("Library/Application Support") };
    Some(base.join("Neveal").join("licencia"))
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// true = go on. Otherwise it explains what to do and the program closes
pub fn ready() -> bool {
    let r = match file().and_then(|f| std::fs::read_to_string(f).ok()) {
        None => Err(Problem::Missing),
        Some(t) => key(KEY).zip(machine()).ok_or(Problem::Invalid).and_then(|(k, m)| check(&t, &k, &m, now())),
    };
    let Err(e) = r else { return true };
    let text = match e {
        Problem::Clock => "El reloj de este ordenador va atrasado. Ponlo en hora y abre Neveal otra vez.\n\nThis computer's clock is behind. Set it right and open Neveal again.",
        _ => "Abre Neveal desde el launcher, con internet, para comprobar tu suscripción.\n\nOpen Neveal from the launcher, online, to check your subscription.",
    };
    rfd::MessageDialog::new().set_title("Neveal").set_description(text).set_level(rfd::MessageLevel::Info).show();
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    const T: i64 = 1_800_000_000;
    fn make(k: &SigningKey, dev: &str, iat: i64, exp: i64) -> String {
        let body = B64.encode(format!(r#"{{"sub":"x","dev":"{dev}","iat":{iat},"exp":{exp}}}"#));
        format!("v1.{body}.{}", B64.encode(k.sign(format!("neveal-license.v1.{body}").as_bytes()).to_bytes()))
    }

    #[test]
    fn only_a_signed_permit_for_this_computer_and_in_date() {
        let (k, bad) = (SigningKey::from_bytes(&[3; 32]), SigningKey::from_bytes(&[4; 32]));
        let v = k.verifying_key();
        let good = make(&k, "pc", T, T + 7 * DAY);
        assert_eq!(check(&good, &v, "pc", T + DAY), Ok(()));
        assert_eq!(check(&format!("{good}\n"), &v, "pc", T + DAY), Ok(()));
        assert_eq!(check(&good, &v, "other", T + DAY), Err(Problem::OtherComputer));
        assert_eq!(check(&good, &v, "pc", T + 8 * DAY), Err(Problem::Expired));
        assert_eq!(check(&good, &v, "pc", T - 3 * DAY), Err(Problem::Clock));
        assert_eq!(check(&make(&bad, "pc", T, T + DAY), &v, "pc", T), Err(Problem::Invalid));
        // someone stretches the date and keeps the signature
        let longer = make(&k, "pc", T, T + 900 * DAY);
        let mixed = format!("v1.{}.{}", longer.split('.').nth(1).unwrap(), good.split('.').nth(2).unwrap());
        assert_eq!(check(&mixed, &v, "pc", T), Err(Problem::Invalid));
        for x in ["", "v1", "v1..", "v2.a.b", "v1.a.b.c"] {
            assert_eq!(check(x, &v, "pc", T), Err(Problem::Invalid), "{x}");
        }
    }

    #[test]
    fn the_built_in_key_is_valid() {
        assert!(key(KEY).is_some());
        assert_eq!(machine().map(|m| m.len()), Some(64));
    }
}
