#!/bin/sh
set -eu

host="${MYSQL_HOST:-mysql}"
db="${MYSQL_DATABASE:-openemr}"
root_pw="${MYSQL_ROOT_PASSWORD:?MYSQL_ROOT_PASSWORD is required}"
client="${OPENEMR_CLIENT_ID:?OPENEMR_CLIENT_ID is required}"
jwks_url="${EDOKITA_JWKS_URL:-http://host.docker.internal:8000/.well-known/jwks.json}"

required_scopes="openid api:fhir api:oemr system/Patient.read system/Observation.read system/Condition.read system/MedicationRequest.read system/AllergyIntolerance.read system/Immunization.read system/Procedure.read system/Encounter.read system/Practitioner.read system/Appointment.read system/ValueSet.read user/lab_order.crus user/lab_result.crus user/observation.cruds user/observation.rs patient/observation.rs user/provision-staff.c user/token-exchange.c"

query() { mysql -h "$host" -uroot -p"$root_pw" -N -B "$db" -e "$1"; }

echo "Waiting for OpenEMR tables to be ready in ${db}..."
i=0
until query "SELECT 1 FROM modules LIMIT 1" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "Timed out waiting for OpenEMR database initialization." >&2
    exit 1
  fi
  sleep 5
done

# 1. Auto-register and enable the custom OIDC broker module
query "INSERT INTO modules (mod_name, mod_directory, directory, mod_nick_name, mod_active, sql_run, type, date, sql_version, acl_version)
       VALUES ('OIDC Identity Broker', 'oe-module-oidc-broker', 'oe-module-oidc-broker', 'OIDC Identity Broker', 1, 1, 0, NOW(), '1.0.0', '1.0.0')
       ON DUPLICATE KEY UPDATE mod_active = 1, sql_run = 1;"
echo "Enabled custom module: oe-module-oidc-broker"

echo "Waiting for OpenEMR OAuth client ${client} in ${db}..."
i=0
until query "SELECT 1 FROM oauth_clients WHERE client_id='${client}' LIMIT 1" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "Timed out waiting for client ${client}; register it via POST /oauth2/default/registration first." >&2
    exit 1
  fi
  sleep 5
done

# 2. Enable the client for client_credentials and register its public key.
# OpenEMR only accepts an HTTPS jwks_uri (see JWTClientAuthenticationService),
# so local development uses the inline `jwks` column instead. The client
# assertion itself is signed with RS384 (not RS256) using this same key.
query "UPDATE oauth_clients
       SET is_enabled = 1,
           is_confidential = 1,
           grant_types = CASE
             WHEN grant_types IS NULL OR grant_types = '' THEN 'client_credentials'
             WHEN grant_types LIKE '%client_credentials%' THEN grant_types
             ELSE CONCAT(grant_types, '|client_credentials')
           END
       WHERE client_id='${client}';"

if [ -f /jwks/jwks.json ]; then
  jwks_json=$(tr -d '\n' < /jwks/jwks.json)
  jwks_json=$(printf '%s' "$jwks_json" | sed "s/'/''/g")
  query "UPDATE oauth_clients SET jwks='${jwks_json}', jwks_uri=NULL WHERE client_id='${client}';"
  echo "Registered inline JWKS for ${client}"
else
  query "UPDATE oauth_clients SET jwks_uri='${jwks_url}' WHERE client_id='${client}';"
  echo "Registered jwks_uri for ${client}: ${jwks_url}"
fi

# 3. Ensure all required system and user scopes are attached
for scope in $required_scopes; do
  query "UPDATE oauth_clients SET scope = CONCAT(TRIM(scope), ' ${scope}') \
         WHERE client_id='${client}' AND scope NOT LIKE '%${scope}%'"
  echo "Ensured scope ${scope}"
done

echo "OpenEMR custom module and OAuth client are up to date."
