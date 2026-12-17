#!/usr/bin/env bash
# Compiles the circuit and runs a LOCAL DEVELOPMENT Groth16 setup.
# NOT a production trusted setup: the toxic waste is generated on this machine.
# For production, use a public Powers of Tau file and a multi-party phase-2 ceremony.
set -euo pipefail
cd "$(dirname "$0")/.."

BUILD=build
POWER=14            # 2^14 = 16384 >= circuit constraints (~11k)
CIRCUIT=income
mkdir -p "$BUILD"

echo "==> Compiling circuit"
npx circom2 "circuits/$CIRCUIT.circom" --r1cs --wasm --sym --O2 -o "$BUILD"
npx snarkjs r1cs info "$BUILD/$CIRCUIT.r1cs"

PTAU="$BUILD/pot${POWER}_final.ptau"
if [ ! -f "$PTAU" ]; then
  echo "==> Powers of Tau (phase 1, local dev)"
  npx snarkjs powersoftau new bn128 "$POWER" "$BUILD/pot${POWER}_0.ptau"
  npx snarkjs powersoftau contribute "$BUILD/pot${POWER}_0.ptau" "$BUILD/pot${POWER}_1.ptau" \
    --name="dev contribution" -e="$(head -c 64 /dev/urandom | base64)"
  echo "==> Preparing phase 2 (slowest step, a few minutes)"
  npx snarkjs powersoftau prepare phase2 "$BUILD/pot${POWER}_1.ptau" "$PTAU"
  rm -f "$BUILD/pot${POWER}_0.ptau" "$BUILD/pot${POWER}_1.ptau"
fi

echo "==> Groth16 setup (phase 2)"
npx snarkjs groth16 setup "$BUILD/$CIRCUIT.r1cs" "$PTAU" "$BUILD/${CIRCUIT}_0.zkey"
npx snarkjs zkey contribute "$BUILD/${CIRCUIT}_0.zkey" "$BUILD/$CIRCUIT.zkey" \
  --name="dev phase2" -e="$(head -c 64 /dev/urandom | base64)"
rm -f "$BUILD/${CIRCUIT}_0.zkey"
npx snarkjs zkey export verificationkey "$BUILD/$CIRCUIT.zkey" "$BUILD/verification_key.json"

echo "==> Done: $BUILD/$CIRCUIT.zkey, $BUILD/verification_key.json"
