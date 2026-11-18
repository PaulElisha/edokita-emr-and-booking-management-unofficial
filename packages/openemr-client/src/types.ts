/** @format */

export type QueryValue = string | number | boolean | undefined | null;

export type AccessTokenProvider = (
 force?: boolean,
) => string | Promise<string>;

export interface OpenEMRClientSettings {
 baseUrl: string;
 tokenProvider: AccessTokenProvider;
 fetch?: typeof fetch;
}

export interface OpenEMRCreateResult {
 id?: number | string;
 uuid?: string;
 pid?: number;
}

export type FhirBundle = fhir4.Bundle;
export type FhirResource = fhir4.Resource;
