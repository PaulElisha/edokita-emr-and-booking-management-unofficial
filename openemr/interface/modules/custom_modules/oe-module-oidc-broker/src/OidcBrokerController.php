<?php

namespace OpenEMR\Modules\OidcBroker;

use DateInterval;
use DateTimeImmutable;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use League\OAuth2\Server\CryptKey;
use League\OAuth2\Server\ResponseTypes\BearerTokenResponse;
use OpenEMR\Common\Auth\OAuth2KeyConfig;
use OpenEMR\Common\Auth\OpenIDConnect\Entities\ScopeEntity;
use OpenEMR\Common\Auth\OpenIDConnect\Repositories\AccessTokenRepository;
use OpenEMR\Common\Auth\OpenIDConnect\Repositories\ClientRepository;
use OpenEMR\Common\Database\QueryUtils;
use OpenEMR\Common\Http\HttpRestRequest;
use OpenEMR\Common\Http\Psr17Factory;
use OpenEMR\Common\Uuid\UuidRegistry;
use OpenEMR\Core\OEGlobalsBag;
use OpenEMR\FHIR\Config\ServerConfig;
use OpenEMR\Services\TrustedUserService;
use OpenEMR\Services\UserService;
use Psr\Http\Message\ResponseInterface;
use Symfony\Component\HttpFoundation\Session\Session;
use Symfony\Component\HttpFoundation\Session\Storage\MockFileSessionStorage;

class OidcBrokerController
{
    private string $jwksUrl;
    private string $expectedIssuer = 'e-dokita';
    private string $expectedAudience = 'openemr-oidc-broker';

    public function __construct()
    {
        $this->jwksUrl = getenv('EDOKITA_JWKS_URL') ?: 'http://host.docker.internal:8000/.well-known/jwks.json';
    }

    public function provisionStaff(HttpRestRequest $request, mixed $globalsBag = null): ResponseInterface
    {
        $data = json_decode((string) $request->getBody(), true) ?? [];

        foreach (['email', 'firstName', 'lastName'] as $field) {
            if (empty($data[$field])) {
                return $this->json(400, ['error' => "{$field} is required"]);
            }
        }

        $username = strtolower(trim((string) $data['email']));
        $userService = new UserService();
        $existing = $userService->getUserByUsername($username);

        if (!empty($existing)) {
            $uuid = $this->resolveUserUuid($existing);
            if ($uuid === null) {
                return $this->json(500, ['error' => 'Existing OpenEMR user has no UUID']);
            }
            $this->ensureAuthGroup($username);
            return $this->json(200, ['openemr_user_uuid' => $uuid, 'existing' => true]);
        }

        $facilityId = (int) ($data['facilityId'] ?? 3);
        $userId = QueryUtils::sqlInsert(
            "INSERT INTO `users`
                (`username`, `fname`, `lname`, `email`, `npi`, `authorized`, `active`, `calendar`,
                 `facility_id`, `billing_facility_id`, `main_menu_role`, `patient_menu_role`)
             VALUES (?, ?, ?, ?, ?, 1, 1, 1, ?, ?, 'standard', 'standard')",
            [
                $username,
                trim((string) $data['firstName']),
                trim((string) $data['lastName']),
                $username,
                trim((string) ($data['npi'] ?? '')),
                $facilityId,
                $facilityId,
            ]
        );

        if (empty($userId)) {
            return $this->json(500, ['error' => 'Failed to create OpenEMR staff user']);
        }

        $uuidBytes = UuidRegistry::getRegistryForTable('users')->createUuid();
        QueryUtils::sqlStatementThrowException(
            "UPDATE `users` SET `uuid` = ? WHERE `id` = ?",
            [$uuidBytes, $userId]
        );

        $unusablePassword = password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT);
        QueryUtils::sqlStatementThrowException(
            "INSERT INTO `users_secure` (`id`, `username`, `password`) VALUES (?, ?, ?)",
            [$userId, $username, $unusablePassword]
        );

        $this->ensureAuthGroup($username);
        $aclGroup = match ($data['role'] ?? 'doctor') {
            'doctor' => 'Physicians',
            'admin'  => 'Administrators',
            default  => 'Clinicians',
        };
        try {
            \OpenEMR\Common\Acl\AclExtended::setUserAro(
                [$aclGroup],
                $username,
                trim((string) $data['firstName']),
                '',
                trim((string) $data['lastName'])
            );
        } catch (\Throwable $e) {
            error_log('OIDC broker: unable to assign ACL group ' . $aclGroup . ': ' . $e->getMessage());
        }

        return $this->json(201, [
            'openemr_user_uuid' => UuidRegistry::uuidToString($uuidBytes),
        ]);
    }

    public function exchangeToken(HttpRestRequest $request, mixed $globalsBag = null): ResponseInterface
    {
        $data = json_decode((string) $request->getBody(), true) ?? [];
        $subjectToken = (string) ($data['subject_token'] ?? '');

        if ($subjectToken === '') {
            return $this->json(400, ['error' => 'Missing subject_token']);
        }

        try {
            $jwksRaw = @file_get_contents($this->jwksUrl);
            if ($jwksRaw === false) {
                throw new \RuntimeException('Unable to fetch JWKS from e-dokita backend');
            }

            $jwks = json_decode($jwksRaw, true, 512, JSON_THROW_ON_ERROR);
            $decoded = JWT::decode($subjectToken, JWK::parseKeySet($jwks, 'RS256'));

            if (($decoded->iss ?? '') !== $this->expectedIssuer) {
                throw new \RuntimeException('Invalid token issuer');
            }
            if (($decoded->aud ?? '') !== $this->expectedAudience) {
                throw new \RuntimeException('Invalid token audience');
            }

            $email = strtolower(trim((string) ($decoded->email ?? '')));
            if ($email === '') {
                throw new \RuntimeException('Subject token is missing an email claim');
            }

            $emrUser = (new UserService())->getUserByUsername($email);
            if (empty($emrUser)) {
                return $this->json(404, ['error' => 'Mapped OpenEMR user not found']);
            }

            $userUuid = $this->resolveUserUuid($emrUser);
            if ($userUuid === null) {
                return $this->json(404, ['error' => 'Mapped OpenEMR user has no UUID']);
            }

            $this->ensureAuthGroup($email);

            return $this->issueNativeEmrToken(
                $userUuid,
                (string) ($data['scope'] ?? 'openid api:oemr api:fhir user/Patient.read'),
                (string) ($data['client_id'] ?? getenv('OPENEMR_SYSTEM_CLIENT_ID') ?: '')
            );
        } catch (\Throwable $e) {
            return $this->json(401, ['error' => 'Token exchange failed: ' . $e->getMessage()]);
        }
    }

    private function issueNativeEmrToken(string $userUuid, string $scopes, string $clientId): ResponseInterface
    {
        if ($clientId === '') {
            return $this->json(400, ['error' => 'Missing client_id']);
        }

        $client = (new ClientRepository())->getClientEntity($clientId);
        if (empty($client) || !$client->isEnabled()) {
            return $this->json(400, ['error' => 'OpenEMR OAuth client is missing or disabled']);
        }

        $requested = preg_split('/\s+/', trim($scopes)) ?: [];
        $scopeList = array_values(array_intersect($requested, $client->getScopes()));
        if ($scopeList === []) {
            return $this->json(400, ['error' => 'None of the requested scopes are registered on the client']);
        }
        $scopeEntities = array_map(static fn (string $scope): ScopeEntity => ScopeEntity::createFromString($scope), $scopeList);

        $session = new Session(new MockFileSessionStorage());
        $repository = new AccessTokenRepository(new ServerConfig(), $session);
        $token = $repository->getNewToken($client, $scopeEntities);
        $token->setExpiryDateTime((new DateTimeImmutable())->add(new DateInterval('PT1H')));

        $keyConfig = new OAuth2KeyConfig(OEGlobalsBag::getInstance()->get('OE_SITE_DIR'));
        $keyConfig->configKeyPairs();
        $privateKey = new CryptKey($keyConfig->getPrivateKeyLocation(), $keyConfig->getPassPhrase());
        $token->setPrivateKey($privateKey);
        $token->setUserIdentifier($userUuid);
        $token->setIdentifier(bin2hex(random_bytes(40)));

        $repository->persistNewAccessToken($token);
        (new TrustedUserService())->saveTrustedUser(
            $clientId,
            $userUuid,
            $scopeList,
            1,
            '',
            json_encode($session->all()),
            'password_grant'
        );

        $bearerResponse = new BearerTokenResponse();
        $bearerResponse->setEncryptionKey($keyConfig->getEncryptionKey());
        $bearerResponse->setAccessToken($token);
        $bearerResponse->setPrivateKey($privateKey);

        return $bearerResponse->generateHttpResponse((new Psr17Factory())->createResponse());
    }

    private function ensureAuthGroup(string $username): void
    {
        $row = QueryUtils::querySingleRow(
            "SELECT `name` FROM `groups` WHERE BINARY `user` = ?",
            [$username]
        );
        if (empty($row)) {
            QueryUtils::sqlStatementThrowException(
                "INSERT INTO `groups` (`name`, `user`) VALUES ('Default', ?)",
                [$username]
            );
        }
    }

    private function resolveUserUuid(array $user): ?string
    {
        if (empty($user['uuid'])) {
            if (!empty($user['id'])) {
                UuidRegistry::createMissingUuidForRow('users', 'id', $user['id']);
                $user = (new UserService())->getUser((int) $user['id']);
            }
            if (empty($user['uuid'])) {
                return null;
            }
        }

        $uuid = (string) $user['uuid'];
        return strlen($uuid) === 16 ? UuidRegistry::uuidToString($uuid) : $uuid;
    }

    private function json(int $status, array $payload): ResponseInterface
    {
        $response = (new Psr17Factory())->createResponse($status);
        $response->getBody()->write(json_encode($payload));
        return $response->withHeader('Content-Type', 'application/json');
    }
}
