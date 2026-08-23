#!/usr/bin/env bash
# Verify this source overlay with the toolchain and installed dependencies from
# a compatible DeepSeek Harness checkout.

set -euo pipefail
cd "$(dirname "$0")/.."

: "${DSH_CHECKOUT:?Set DSH_CHECKOUT to an absolute DeepSeek Harness checkout path}"
if [[ "$DSH_CHECKOUT" != /* ]]; then
  echo "DSH_CHECKOUT must be an absolute path" >&2
  exit 2
fi
CHECKOUT="$(cd "$DSH_CHECKOUT" && pwd -P)"
if [[ ! -x "$CHECKOUT/node_modules/.bin/tsc" || ! -x "$CHECKOUT/node_modules/.bin/vitest" ]]; then
  echo "Run pnpm install in $CHECKOUT before verification" >&2
  exit 2
fi

HOST_TS=packages/host/mcp-servers/tsconfig.json
CLIENT_TS=packages/client/ui-settings-mcp/tsconfig.json
HOST_BACKUP="$(mktemp)"
CLIENT_BACKUP="$(mktemp)"
VERIFY_TEMP="$(mktemp -d)"
CREATED_ROOT_NODE_MODULES=false
CREATED_HOST_NODE_MODULES=false
CREATED_CLIENT_NODE_MODULES=false
CREATED_SCHEMA_NODE_MODULES=false
CREATED_ROOT_VITEST=false
CREATED_ROOT_JSDOM=false

restore() {
  mv "$HOST_BACKUP" "$HOST_TS"
  mv "$CLIENT_BACKUP" "$CLIENT_TS"
  if [[ "$CREATED_ROOT_NODE_MODULES" == true ]]; then unlink node_modules; fi
  if [[ "$CREATED_HOST_NODE_MODULES" == true ]]; then unlink packages/host/mcp-servers/node_modules; fi
  if [[ "$CREATED_CLIENT_NODE_MODULES" == true ]]; then unlink packages/client/ui-settings-mcp/node_modules; fi
  if [[ "$CREATED_SCHEMA_NODE_MODULES" == true ]]; then rm -rf -- packages/host/mcp-servers/src/node_modules; fi
  if [[ "$CREATED_ROOT_VITEST" == true ]]; then unlink node_modules/vitest; fi
  if [[ "$CREATED_ROOT_JSDOM" == true ]]; then unlink node_modules/jsdom; fi
  rm -rf -- "$VERIFY_TEMP"
}
trap restore EXIT

cp "$HOST_TS" "$HOST_BACKUP"
cp "$CLIENT_TS" "$CLIENT_BACKUP"

if [[ ! -e node_modules && ! -L node_modules ]]; then
  ln -s "$CHECKOUT/node_modules" node_modules
  CREATED_ROOT_NODE_MODULES=true
fi
if [[ ! -e node_modules/vitest ]]; then
  ln -s "$CHECKOUT/node_modules/vitest" node_modules/vitest
  CREATED_ROOT_VITEST=true
fi
if [[ ! -e node_modules/jsdom ]]; then
  ln -s "$CHECKOUT/node_modules/jsdom" node_modules/jsdom
  CREATED_ROOT_JSDOM=true
fi
if [[ ! -e packages/host/mcp-servers/node_modules && ! -L packages/host/mcp-servers/node_modules ]]; then
  ln -s "$CHECKOUT/packages/host/mcp-servers/node_modules" packages/host/mcp-servers/node_modules
  CREATED_HOST_NODE_MODULES=true
fi
if [[ ! -e packages/client/ui-settings-mcp/node_modules && ! -L packages/client/ui-settings-mcp/node_modules ]]; then
  ln -s "$CHECKOUT/packages/client/ui-settings-mcp/node_modules" packages/client/ui-settings-mcp/node_modules
  CREATED_CLIENT_NODE_MODULES=true
fi
if [[ ! -e packages/host/mcp-servers/src/node_modules/@deepseek-ai/schemastery ]]; then
  mkdir -p packages/host/mcp-servers/src/node_modules/@deepseek-ai
  ln -s "$CHECKOUT/vendor/schemastery" packages/host/mcp-servers/src/node_modules/@deepseek-ai/schemastery
  CREATED_SCHEMA_NODE_MODULES=true
fi

cat > "$HOST_TS" <<'EOF'
{
  "extends": "../../../tsconfig.verify.json",
  "compilerOptions": { "noEmit": true, "composite": false, "incremental": false },
  "include": ["src", "tests"]
}
EOF
cat > "$CLIENT_TS" <<'EOF'
{
  "extends": "../../../tsconfig.verify.json",
  "compilerOptions": { "noEmit": true, "composite": false, "incremental": false },
  "include": ["src", "tests"]
}
EOF

export DSH_CHECKOUT="$CHECKOUT"
export TMPDIR="$VERIFY_TEMP"
"$CHECKOUT/node_modules/.bin/tsc" -p tsconfig.verify.json
"$CHECKOUT/node_modules/.bin/vitest" run --no-cache "$@"
