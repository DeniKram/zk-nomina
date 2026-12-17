use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    EmployerExists = 1,
    UnknownEmployer = 2,
    KeyAlreadyRegistered = 3,
    RecipientNotRegistered = 4,
    InvalidAmount = 5,
    InvalidFieldElement = 6,
    TreeFull = 7,
    PeriodOverflow = 8,
    InvalidPeriodRange = 9,
    InvalidThreshold = 10,
    ChallengeUsed = 11,
    RequestNotFound = 12,
    RequestExpired = 13,
    RequestNotPending = 14,
    UnknownRoot = 15,
    InvalidProof = 16,
    InvalidVerifyingKey = 17,
    KeyInUse = 18,
}
