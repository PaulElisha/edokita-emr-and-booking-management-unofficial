<?php

namespace OpenEMR\Modules\OidcBroker;

use OpenEMR\Events\RestApiExtend\RestApiCreateEvent;
use OpenEMR\Events\RestApiExtend\RestApiScopeEvent;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;

require_once __DIR__ . '/src/OidcBrokerController.php';

/** @var EventDispatcherInterface $eventDispatcher */
$eventDispatcher->addListener(RestApiScopeEvent::EVENT_TYPE_GET_SUPPORTED_SCOPES, function (RestApiScopeEvent $event) {
    if ($event->getApiType() === RestApiScopeEvent::API_TYPE_STANDARD) {
        $event->addScope('user', 'provision-staff', 'c');
        $event->addScope('user', 'token-exchange', 'c');
    }
});

$eventDispatcher->addListener(RestApiCreateEvent::EVENT_HANDLE, function (RestApiCreateEvent $event) {
    $controller = new OidcBrokerController();

    $event->addToRouteMap('POST /api/oidc-broker/provision-staff', [$controller, 'provisionStaff']);
    $event->addToRouteMap('POST /api/oidc-broker/token-exchange', [$controller, 'exchangeToken']);
});
