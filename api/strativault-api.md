# Strativault Partner API

**Strativault, Inc.** · Version 2.4 · Updated 6 November 2026

REST API for partners, distributors and marketplaces to resell Strativault on a pay-per-use basis: meter catalog, customers, resellers, storage accounts, daily usage and rated charges per customer and billing period.

The Partner API lets you resell Strativault object storage from your own platform. Read the meter catalog with your partner cost and the suggested retail price, create customers and resellers, open storage accounts on pay-as-you-go or a commit plan, suspend, resume and close them, read daily usage per customer and, when a month closes, download the final rated charges per customer and meter to bill your customers.

All endpoints are JSON over HTTPS. Every request is authenticated with an OAuth 2.0 access token. Storage itself is used through the S3-compatible API at the endpoint returned for each storage account; this document covers only the Partner API.

| Environment | Base URL |
| --- | --- |
| Production | `https://api.strativault.example/partner/v2` |
| Sandbox | `https://sandbox.api.strativault.example/partner/v2` |

## Contents

1. Getting started
2. Authentication
3. Catalog and pricing
4. Customers
5. Resellers
6. Storage accounts
7. Usage
8. Billing periods and charges
9. Webhooks

## 1. Getting started

_Environments, conventions, pagination, idempotency and errors._

### Sandbox

Every registered partner receives sandbox credentials in the partner console (Settings → API clients → Sandbox). The sandbox behaves like production: storage accounts get a working S3 endpoint limited to 50 GB, usage is metered and rated every hour, and billing periods close daily so you can test the whole cycle. No charges are created.

### Conventions

- Requests and responses are JSON, UTF-8. Timestamps are ISO 8601 in UTC; days and billing periods are calendar days and months in UTC.
- Identifiers are opaque strings prefixed by type: `cus_`, `rsl_`, `sta_`, `evt_`, `whk_`.
- Quantities and amounts are decimal numbers. Amounts are rounded to 2 decimals per line; unit prices are given to 6 decimals.
- Lists are paginated with `limit` (max 500) and `cursor`; the response holds `next_cursor`, `null` on the last page.
- Send an `Idempotency-Key` header on every POST. Retries with the same key return the original result for 24 hours.
- Rate limit: 300 requests per minute per API client. Exceeding it returns `429` with a `Retry-After` header.

### Errors

Errors use HTTP status codes and a JSON body with a machine-readable `code`. There is no separate order validation step: a request that cannot be fulfilled is rejected with one of the errors below, and nothing is created.

```json
{
  "error": {
    "code": "region_not_available",
    "message": "Region ap-north is not available. Use one of: us-central, us-east, eu-central, eu-west, ap-southeast.",
    "field": "region"
  }
}
```

| Status | Meaning |
| --- | --- |
| 400 | Malformed request or invalid field; see `code` and `field` |
| 401 | Missing or expired access token |
| 403 | The client lacks the scope, or the resource belongs to another partner |
| 404 | Resource not found |
| 409 | Conflict with the current state (for example deleting a customer that still has active storage accounts) |
| 429 | Rate limit exceeded |
| 500, 503 | Temporary error; retry with exponential backoff |

## 2. Authentication

_OAuth 2.0 client credentials, scopes and the credential check._

The Partner API uses the OAuth 2.0 client credentials grant. Create an API client in the partner console to get a `client_id` and `client_secret`. Sandbox and production clients are separate, and each environment has its own token endpoint under its base URL.

### Get an access token

`POST /oauth/token`

Exchange the client credentials for a Bearer access token valid for 3,600 seconds. Send it as `Authorization: Bearer YOUR_ACCESS_TOKEN` on every request. Request only the scopes you need.

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| grant_type | string | yes | `client_credentials` |
| client_id | string | yes | API client ID |
| client_secret | string | yes | API client secret |
| scope | string | no | Space-separated scopes; default is all scopes of the client |

**Example request**

```json
{
  "grant_type": "client_credentials",
  "client_id": "YOUR_CLIENT_ID",
  "client_secret": "YOUR_CLIENT_SECRET",
  "scope": "catalog.read customers.write accounts.write usage.read billing.read"
}
```

**Example response**

```json
{
  "access_token": "YOUR_ACCESS_TOKEN",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "catalog.read customers.write accounts.write usage.read billing.read"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 401 | invalid_client | Unknown client or wrong secret |
| 400 | invalid_scope | A requested scope is not granted to the client |

| Scope | Grants |
| --- | --- |
| `catalog.read` | Meters, plans and price changes |
| `customers.write` | Customers and resellers (read and write) |
| `accounts.write` | Storage accounts (read and write) |
| `usage.read` | Daily usage per customer |
| `billing.read` | Billing periods and rated charges |
| `webhooks.write` | Webhook endpoints |

### Check credentials and read the partner profile

`GET /partner`

Call this when credentials are first configured. It confirms the token works and returns the partner account, its type, its billing currency and its price list.

**Example response**

```json
{
  "id": "ptn_4RW9",
  "name": "Northpeak Cloud Distribution",
  "type": "distributor",
  "currency": "USD",
  "price_list": "pl_partner_usd_2026",
  "environment": "production",
  "status": "active"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 401 | invalid_token | Token missing, expired or revoked |

## 3. Catalog and pricing

_Metered SKUs with partner cost and suggested retail price, plans and price change notices._

Strativault is sold by measured usage. The catalog lists every **meter**: the metered SKU that appears in usage and charges, with its unit, region, your partner cost and the suggested retail price per unit, and the volume tiers where they apply. Meters are listed once per region; rates are the same in every region except `ap-southeast`, which carries a 10% uplift.

There are no add-ons: Object Lock, versioning, lifecycle rules and the other features are included in every storage account, and everything chargeable is a meter.

### List meters

`GET /catalog/meters`

Returns every metered SKU you can resell. Prices are per unit in the requested currency. `tiers` lists the volume bands of tiered meters; `up_to` is `null` for the last band.

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| region | query | string | no | Meters of one region, for example `eu-central` |
| plan | query | string | no | `payg` (default), `commit-500` or `commit-2500`: rates for that plan |
| currency | query | string | no | `USD` or `EUR`; default is the partner currency |
| status | query | string | no | `active` (default) or `retired` |

**Example response**

```json
{
  "data": [
    {
      "meter_id": "SV-HOT-GBM",
      "name": "Hot storage",
      "unit": "GB-month",
      "region": "eu-central",
      "plan": "payg",
      "currency": "USD",
      "partner_cost": 0.0051,
      "suggested_retail_price": 0.0068,
      "tiers": [
        {
          "from": 0,
          "up_to": 500000,
          "partner_cost": 0.0051,
          "suggested_retail_price": 0.0068
        },
        {
          "from": 500000,
          "up_to": null,
          "partner_cost": 0.00465,
          "suggested_retail_price": 0.0062
        }
      ],
      "status": "active"
    },
    {
      "meter_id": "SV-ARC-GBM",
      "name": "Archive storage",
      "unit": "GB-month",
      "region": "eu-central",
      "plan": "payg",
      "currency": "USD",
      "partner_cost": 0.0016,
      "suggested_retail_price": 0.0021,
      "tiers": [],
      "status": "active"
    },
    {
      "meter_id": "SV-EGR-GB",
      "name": "Egress beyond the free allowance",
      "unit": "GB",
      "region": "eu-central",
      "plan": "payg",
      "currency": "USD",
      "partner_cost": 0.0075,
      "suggested_retail_price": 0.01,
      "tiers": [],
      "status": "active"
    },
    {
      "meter_id": "SV-REQ-A",
      "name": "Class A requests",
      "unit": "10,000 requests",
      "region": "eu-central",
      "plan": "payg",
      "currency": "USD",
      "partner_cost": 0.0034,
      "suggested_retail_price": 0.0045,
      "tiers": [],
      "status": "active"
    }
  ],
  "next_cursor": null
}
```

| Meter ID | Name | Unit | Measured as |
| --- | --- | --- | --- |
| `SV-HOT-GBM` | Hot storage | GB-month | Hourly samples of stored bytes in the `STANDARD` class, averaged over the month |
| `SV-ARC-GBM` | Archive storage | GB-month | Hourly samples of stored bytes in the `ARCHIVE` class, averaged over the month |
| `SV-EGR-GB` | Egress beyond the free allowance | GB | Bytes downloaded above the month's GB-months stored |
| `SV-REQ-A` | Class A requests | 10,000 requests | PUT, COPY, POST, LIST and restore requests |
| `SV-REQ-B` | Class B requests | 10,000 requests | GET, HEAD and all other requests except DELETE |
| `SV-PEP-HR` | Private endpoint | Endpoint-hour | Hours each private endpoint exists |
| `SV-COMMIT-MIN` | Commit plan shortfall | USD | Minimum monthly spend minus the month's charges, when positive |

### Get a meter

`GET /catalog/meters/{meter_id}`

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| meter_id | path | string | yes | Meter ID, for example `SV-ARC-GBM` |
| region | query | string | yes | Region code |
| plan | query | string | no | Plan code; default `payg` |

**Example response**

```json
{
  "meter_id": "SV-ARC-GBM",
  "name": "Archive storage",
  "unit": "GB-month",
  "region": "eu-central",
  "plan": "commit-500",
  "currency": "USD",
  "partner_cost": 0.00135,
  "suggested_retail_price": 0.0018,
  "tiers": [],
  "status": "active"
}
```

### List plans

`GET /catalog/plans`

Pay-as-you-go has no minimum. Commit plans set a minimum monthly spend per storage account, at suggested retail price and at partner cost; consumption above the minimum is billed at the committed rates.

**Example response**

```json
{
  "data": [
    {
      "plan": "payg",
      "name": "Pay-as-you-go",
      "minimum_monthly_spend": null
    },
    {
      "plan": "commit-500",
      "name": "Commit 500",
      "currency": "USD",
      "minimum_monthly_spend": {
        "suggested_retail_price": 500.0,
        "partner_cost": 375.0
      }
    },
    {
      "plan": "commit-2500",
      "name": "Commit 2,500",
      "currency": "USD",
      "minimum_monthly_spend": {
        "suggested_retail_price": 2500.0,
        "partner_cost": 1875.0
      }
    }
  ]
}
```

### List announced price changes

`GET /catalog/price-changes`

Price changes take effect on the first day of a month and are listed at least 30 days before. The `catalog.price_change_announced` webhook is sent when one is added.

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| effective_from | query | date | no | Changes effective on or after this date |

**Example response**

```json
{
  "data": [
    {
      "meter_id": "SV-EGR-GB",
      "region": "*",
      "plan": "payg",
      "currency": "USD",
      "effective_from": "2027-01-01",
      "suggested_retail_price": {
        "from": 0.01,
        "to": 0.009
      },
      "partner_cost": {
        "from": 0.0075,
        "to": 0.00675
      }
    }
  ]
}
```

## 4. Customers

_Create, find, read, update and delete end customers._

A customer is the organisation that owns storage accounts. Create it before its first storage account. Store your own account ID in `external_ref`: it is unique per partner and lets you check whether a customer already exists.

### List the required customer fields

`GET /customers/fields`

Returns the fields a customer needs besides company name, admin contact and address, with the conditions under which they are required, so your platform can collect them at checkout.

**Example response**

```json
{
  "data": [
    {
      "name": "region",
      "label": "Home region",
      "type": "enum",
      "values": [
        "us-central",
        "us-east",
        "eu-central",
        "eu-west",
        "ap-southeast"
      ],
      "required": true
    },
    {
      "name": "vat_number",
      "label": "VAT number",
      "type": "string",
      "required": true,
      "required_when": "address.country is in the European Union"
    },
    {
      "name": "industry",
      "label": "Industry",
      "type": "enum",
      "values": [
        "financial_services",
        "healthcare",
        "public_sector",
        "education",
        "media",
        "technology",
        "other"
      ],
      "required": true
    }
  ]
}
```

### Create a customer

`POST /customers`

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| external_ref | string | yes | Your account ID, unique per partner |
| company_name | string | yes | Legal name |
| region | string | yes | Home region; default region of new storage accounts and where account data is kept; cannot be changed later |
| admin_contact | object | yes | `first_name`, `last_name`, `email`, `phone`: receives the console invitation |
| address | object | yes | `line1`, `line2`, `city`, `postal_code`, `state`, `country` (ISO 3166-1 alpha-2) |
| vat_number | string | conditional | Required for customers in the European Union |
| industry | string | yes | See `GET /customers/fields` |
| reseller_id | string | no | Reseller that owns the customer (distributors only) |

**Example request**

```json
{
  "external_ref": "ACC-58120",
  "company_name": "Kestrel Analytics GmbH",
  "region": "eu-central",
  "admin_contact": {
    "first_name": "Jonas",
    "last_name": "Feld",
    "email": "jonas.feld@kestrel-analytics.example",
    "phone": "+49 30 5550 1820"
  },
  "address": {
    "line1": "Torstrasse 140",
    "city": "Berlin",
    "postal_code": "10119",
    "country": "DE"
  },
  "vat_number": "DE999999999",
  "industry": "technology"
}
```

**Example response**

```json
{
  "id": "cus_6TQ0ZP",
  "external_ref": "ACC-58120",
  "company_name": "Kestrel Analytics GmbH",
  "region": "eu-central",
  "reseller_id": null,
  "status": "active",
  "created_at": "2026-11-02T10:41:07Z"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | missing_field | A required field is missing; see `field` |
| 409 | external_ref_exists | A customer with this `external_ref` exists; its `id` is returned in the error |
| 404 | reseller_not_found | Unknown `reseller_id` |

### Find customers

`GET /customers`

Look up a customer by your reference to check whether it exists before creating it. An empty `data` array means it does not exist.

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| external_ref | query | string | no | Your account ID |
| reseller_id | query | string | no | Customers of one reseller |
| status | query | string | no | `active` or `deleted` |

**Example response**

```json
{
  "data": [
    {
      "id": "cus_6TQ0ZP",
      "external_ref": "ACC-58120",
      "company_name": "Kestrel Analytics GmbH",
      "region": "eu-central",
      "status": "active"
    }
  ],
  "next_cursor": null
}
```

### Get a customer

`GET /customers/{id}`

Returns the customer with its contact, address and a summary of its storage accounts.

**Example response**

```json
{
  "id": "cus_6TQ0ZP",
  "external_ref": "ACC-58120",
  "company_name": "Kestrel Analytics GmbH",
  "region": "eu-central",
  "industry": "technology",
  "admin_contact": {
    "first_name": "Jonas",
    "last_name": "Feld",
    "email": "jonas.feld@kestrel-analytics.example"
  },
  "storage_accounts": {
    "active": 1,
    "suspended": 0,
    "closing": 0
  },
  "status": "active"
}
```

### Update a customer

`PATCH /customers/{id}`

Updates company name, admin contact, address, VAT number, industry or `external_ref`. `region` and `reseller_id` cannot be changed.

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| company_name | string | no | Legal name |
| admin_contact | object | no | Replaces the admin contact |
| address | object | no | Replaces the address |
| vat_number | string | no | VAT number |

**Example request**

```json
{
  "admin_contact": {
    "first_name": "Mira",
    "last_name": "Kohl",
    "email": "mira.kohl@kestrel-analytics.example",
    "phone": "+49 30 5550 1821"
  }
}
```

**Example response**

```json
{
  "id": "cus_6TQ0ZP",
  "status": "active",
  "updated_at": "2026-11-12T08:02:44Z"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | field_immutable | `region` or `reseller_id` cannot be changed |

### Delete a customer

`DELETE /customers/{id}`

Deletes a customer that has no storage accounts in `provisioning`, `active`, `suspended` or `closing` status. Close the storage accounts first and wait for the 30-day closing period to end. Charges of past billing periods remain available.

**Example response**

```json
{
  "id": "cus_6TQ0ZP",
  "status": "deleted"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | has_active_storage_accounts | The customer still has storage accounts that are not `closed` |

## 5. Resellers

_Two-tier distribution: distributors create resellers and customers under them._

Partners of type `distributor` can create resellers and then create customers on behalf of a reseller by passing `reseller_id` when creating the customer. Usage and charges can be filtered per reseller. Resellers can sign in to the partner console to see their own customers; they cannot see other resellers of the distributor.

### Create a reseller

`POST /resellers`

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| external_ref | string | yes | Your account ID for the reseller, unique per partner |
| company_name | string | yes | Legal name |
| admin_contact | object | yes | `first_name`, `last_name`, `email` |
| address | object | yes | Same structure as for customers |

**Example request**

```json
{
  "external_ref": "RES-2207",
  "company_name": "Monarch IT Services Ltd",
  "admin_contact": {
    "first_name": "Priya",
    "last_name": "Natarajan",
    "email": "priya@monarchit.example"
  },
  "address": {
    "line1": "22 Wharf Road",
    "city": "Manchester",
    "postal_code": "M3 4AP",
    "country": "GB"
  }
}
```

**Example response**

```json
{
  "id": "rsl_9KF3",
  "external_ref": "RES-2207",
  "status": "active",
  "created_at": "2026-11-02T10:12:55Z"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 403 | not_a_distributor | Only distributor partners can create resellers |
| 409 | external_ref_exists | A reseller with this `external_ref` exists |

### Find resellers

`GET /resellers`

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| external_ref | query | string | no | Your account ID for the reseller |

**Example response**

```json
{
  "data": [
    {
      "id": "rsl_9KF3",
      "external_ref": "RES-2207",
      "company_name": "Monarch IT Services Ltd",
      "customers": 14,
      "status": "active"
    }
  ],
  "next_cursor": null
}
```

### Get a reseller

`GET /resellers/{id}`

### Update a reseller

`PATCH /resellers/{id}`

Updates company name, admin contact or address.

### Delete a reseller

`DELETE /resellers/{id}`

Only a reseller with no customers can be deleted.

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | has_customers | Delete or move the reseller's customers first |

## 6. Storage accounts

_The subscription: create, read, list, change plan, suspend, resume and close._

A storage account is what a customer subscribes to: one S3 namespace in one region, with its own buckets, access keys and console, on one plan. A customer can have several storage accounts, for example one per region. There is no quantity to choose: a storage account is always quantity 1, and everything it uses is measured by the meters and charged in arrears.

Creating a storage account is asynchronous and usually completes within 30 seconds. It starts in `provisioning`, moves to `active` and the `storage_account.activated` webhook is sent. The response contains the S3 endpoint and the console URL; access keys are created by the customer in the console and are never returned by the API.

| Status | Meaning | Charged |
| --- | --- | --- |
| `provisioning` | Request accepted, account being created | No |
| `active` | S3 access enabled | Yes, by usage |
| `suspended` | S3 access blocked (requests return `403 AccountSuspended`), data kept | Storage only |
| `closing` | Closed; S3 access blocked; data permanently deleted 30 days after closing | No |
| `closed` | Data deleted | No |
| `failed` | Creation failed; see `failure_reason` | No |

### Create a storage account

`POST /storage-accounts`

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| customer_id | string | yes | Customer ID |
| name | string | yes | Display name, 3 to 63 characters |
| region | string | no | Region code; default is the customer's home region |
| plan | string | yes | `payg`, `commit-500` or `commit-2500` |
| external_ref | string | no | Your subscription ID, unique per partner |

**Example request**

```json
{
  "customer_id": "cus_6TQ0ZP",
  "name": "kestrel-backups",
  "region": "eu-central",
  "plan": "commit-500",
  "external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54"
}
```

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "status": "provisioning",
  "customer_id": "cus_6TQ0ZP",
  "name": "kestrel-backups",
  "region": "eu-central",
  "plan": "commit-500",
  "quantity": 1,
  "external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
  "s3_endpoint": "https://s3.eu-central.strativault.example",
  "console_url": "https://console.strativault.example/a/sta_2NV8WX",
  "created_at": "2026-11-02T10:45:31Z"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 404 | customer_not_found | Unknown or deleted customer |
| 400 | region_not_available | Unknown region code |
| 400 | plan_not_available | Unknown plan code |
| 409 | external_ref_exists | A storage account with this `external_ref` exists |
| 409 | name_taken | The customer already has a storage account with this name |

### Get a storage account

`GET /storage-accounts/{id}`

Returns the storage account with its status, plan, endpoint and the current month's stored volume.

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "status": "active",
  "customer_id": "cus_6TQ0ZP",
  "name": "kestrel-backups",
  "region": "eu-central",
  "plan": "commit-500",
  "pending_plan": null,
  "quantity": 1,
  "s3_endpoint": "https://s3.eu-central.strativault.example",
  "console_url": "https://console.strativault.example/a/sta_2NV8WX",
  "stored_gb": {
    "hot": 18120.4,
    "archive": 52004.9
  },
  "activated_at": "2026-11-02T10:45:58Z"
}
```

### List storage accounts

`GET /storage-accounts`

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| customer_id | query | string | no | Accounts of one customer |
| reseller_id | query | string | no | Accounts of one reseller's customers |
| external_ref | query | string | no | Your subscription ID |
| status | query | string | no | Filter by status |

**Example response**

```json
{
  "data": [
    {
      "id": "sta_2NV8WX",
      "customer_id": "cus_6TQ0ZP",
      "name": "kestrel-backups",
      "region": "eu-central",
      "plan": "commit-500",
      "status": "active"
    }
  ],
  "next_cursor": null
}
```

### Change the plan or name

`PATCH /storage-accounts/{id}`

A plan change takes effect on the first day of the next month and is shown in `pending_plan` until then. Sending the current plan removes a pending change.

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| plan | string | no | `payg`, `commit-500` or `commit-2500` |
| name | string | no | New display name |

**Example request**

```json
{
  "plan": "commit-2500"
}
```

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "plan": "commit-500",
  "pending_plan": {
    "plan": "commit-2500",
    "effective_from": "2026-12-01"
  }
}
```

### Suspend a storage account

`POST /storage-accounts/{id}/suspend`

Blocks S3 and console access, for example for non-payment. Data is kept and stored volume continues to be charged; requests and egress stop.

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| reason | string | no | `non_payment`, `customer_request`, `abuse` or `other` |

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "status": "suspended",
  "suspended_at": "2026-11-20T09:00:12Z"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | invalid_status | Only an `active` account can be suspended |

### Resume a storage account

`POST /storage-accounts/{id}/resume`

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "status": "active"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | invalid_status | Only a `suspended` account can be resumed |

### Close a storage account

`POST /storage-accounts/{id}/close`

Closes the account immediately: S3 access stops, metering stops and the account moves to `closing`. All data is permanently deleted 30 days later, when the account becomes `closed`. Objects under compliance-mode Object Lock are kept, and storage charged, until their retention ends. Usage up to the closing time is charged in the current billing period. To reopen an account during the closing period, contact partner support.

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| reason | string | no | Free text |

**Example response**

```json
{
  "id": "sta_2NV8WX",
  "status": "closing",
  "closed_at": "2026-11-28T16:20:03Z",
  "data_deletion_date": "2026-12-28"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | invalid_status | The account is already `closing` or `closed` |

## 7. Usage

_Metered quantities per customer, per meter and per day._

Usage is the raw measured quantity of each meter, before rating. Use it to show customers their consumption during the month or to alert on growth. To bill customers use the rated charges of a closed billing period (see Billing): they include tiers, the free egress allowance and commit plan shortfalls, which usage does not.

Storage meters are reported as the GB-months accrued that day (average GB stored that day divided by the number of days in the month), so daily quantities add up to the month's GB-months. Usage is available with a delay of up to 6 hours; the last day of a range can still change until the billing period closes.

### Get a customer's usage

`GET /customers/{id}/usage`

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| id | path | string | yes | Customer ID |
| from | query | date | yes | First day, `YYYY-MM-DD` |
| to | query | date | yes | Last day, inclusive; at most 92 days after `from` |
| granularity | query | string | no | `day` (default) or `month` |
| meter_id | query | string | no | One meter |
| storage_account_id | query | string | no | One storage account |

**Example response**

```json
{
  "customer_id": "cus_6TQ0ZP",
  "from": "2026-11-01",
  "to": "2026-11-02",
  "granularity": "day",
  "data": [
    {
      "date": "2026-11-01",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-HOT-GBM",
      "quantity": 601.33,
      "unit": "GB-month"
    },
    {
      "date": "2026-11-01",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-ARC-GBM",
      "quantity": 1733.47,
      "unit": "GB-month"
    },
    {
      "date": "2026-11-01",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-EGR-GB",
      "quantity": 38.2,
      "unit": "GB"
    },
    {
      "date": "2026-11-01",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-REQ-A",
      "quantity": 13.71,
      "unit": "10,000 requests"
    },
    {
      "date": "2026-11-01",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-REQ-B",
      "quantity": 99.04,
      "unit": "10,000 requests"
    },
    {
      "date": "2026-11-02",
      "storage_account_id": "sta_2NV8WX",
      "meter_id": "SV-HOT-GBM",
      "quantity": 604.01,
      "unit": "GB-month"
    }
  ],
  "next_cursor": "c_2026-11-02_5"
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | range_too_long | More than 92 days between `from` and `to` |
| 404 | customer_not_found | Unknown customer |

> **Note:** `SV-EGR-GB` in usage is the total egress of the day. The free allowance is applied when the month is rated, so the billable egress quantity appears only in the charges.

## 8. Billing periods and charges

_Monthly billing periods and the final rated charges per customer and meter._

Strativault bills in calendar-month periods, in arrears. A period is `open` while its month is running and until rating completes, then `closed`. Periods close by 06:00 UTC on the third day of the following month and the `billing.period_closed` webhook is sent. Charges of a closed period are final: they match the partner invoice line for line and never change.

| Period status | Charges |
| --- | --- |
| `open` | Running estimates rated with the current usage, flagged `estimated: true`; they change as usage arrives |
| `closed` | Final rated charges, `estimated: false`; the partner invoice is issued from them |

### List billing periods

`GET /billing/periods`

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| status | query | string | no | `open` or `closed` |
| limit | query | integer | no | Default 12 |

**Example response**

```json
{
  "data": [
    {
      "period": "2026-11",
      "status": "open",
      "starts_on": "2026-11-01",
      "ends_on": "2026-11-30",
      "closed_at": null,
      "currency": "USD"
    },
    {
      "period": "2026-10",
      "status": "closed",
      "starts_on": "2026-10-01",
      "ends_on": "2026-10-31",
      "closed_at": "2026-11-03T05:42:10Z",
      "currency": "USD",
      "invoice_number": "SV-INV-2026-104417"
    }
  ],
  "next_cursor": null
}
```

### Get rated charges

`GET /billing/periods/{period}/charges`

Returns one line per customer, storage account and meter, with the quantity, your unit cost, the suggested unit retail price and both amounts. Tiered meters return one line per tier. Filter by customer to bill one customer.

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| period | path | string | yes | Month as `YYYY-MM` |
| customer_id | query | string | no | Charges of one customer |
| reseller_id | query | string | no | Charges of one reseller's customers |
| storage_account_id | query | string | no | Charges of one storage account |

**Example response**

```json
{
  "period": "2026-10",
  "status": "closed",
  "estimated": false,
  "currency": "USD",
  "customer_id": "cus_6TQ0ZP",
  "lines": [
    {
      "customer_id": "cus_6TQ0ZP",
      "customer_external_ref": "ACC-58120",
      "storage_account_id": "sta_2NV8WX",
      "storage_account_external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
      "plan": "payg",
      "meter_id": "SV-HOT-GBM",
      "description": "Hot storage, eu-central, 0-500 TB",
      "quantity": 18240.5,
      "unit": "GB-month",
      "unit_cost": 0.0051,
      "unit_retail_price": 0.0068,
      "cost_amount": 93.03,
      "retail_amount": 124.04
    },
    {
      "customer_id": "cus_6TQ0ZP",
      "customer_external_ref": "ACC-58120",
      "storage_account_id": "sta_2NV8WX",
      "storage_account_external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
      "plan": "payg",
      "meter_id": "SV-ARC-GBM",
      "description": "Archive storage, eu-central",
      "quantity": 52000.0,
      "unit": "GB-month",
      "unit_cost": 0.0016,
      "unit_retail_price": 0.0021,
      "cost_amount": 83.2,
      "retail_amount": 109.2
    },
    {
      "customer_id": "cus_6TQ0ZP",
      "customer_external_ref": "ACC-58120",
      "storage_account_id": "sta_2NV8WX",
      "storage_account_external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
      "plan": "payg",
      "meter_id": "SV-EGR-GB",
      "description": "Egress beyond the free allowance, eu-central",
      "quantity": 1250.0,
      "unit": "GB",
      "unit_cost": 0.0075,
      "unit_retail_price": 0.01,
      "cost_amount": 9.38,
      "retail_amount": 12.5
    },
    {
      "customer_id": "cus_6TQ0ZP",
      "customer_external_ref": "ACC-58120",
      "storage_account_id": "sta_2NV8WX",
      "storage_account_external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
      "plan": "payg",
      "meter_id": "SV-REQ-A",
      "description": "Class A requests, eu-central",
      "quantity": 412.6,
      "unit": "10,000 requests",
      "unit_cost": 0.0034,
      "unit_retail_price": 0.0045,
      "cost_amount": 1.4,
      "retail_amount": 1.86
    },
    {
      "customer_id": "cus_6TQ0ZP",
      "customer_external_ref": "ACC-58120",
      "storage_account_id": "sta_2NV8WX",
      "storage_account_external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54",
      "plan": "payg",
      "meter_id": "SV-REQ-B",
      "description": "Class B requests, eu-central",
      "quantity": 2981.3,
      "unit": "10,000 requests",
      "unit_cost": 0.0003,
      "unit_retail_price": 0.0004,
      "cost_amount": 0.89,
      "retail_amount": 1.19
    }
  ],
  "totals": {
    "cost_amount": 187.9,
    "retail_amount": 248.79
  },
  "next_cursor": null
}
```

**Errors**

| Status | Code | Meaning |
| --- | --- | --- |
| 404 | period_not_found | No billing period for this month |

### Commit plan shortfall

When a storage account on a commit plan is charged less than its minimum monthly spend, the period holds one extra line with `meter_id` `SV-COMMIT-MIN`, `unit` `USD`, quantity 1 and the difference as the amount, at partner cost and at suggested retail price. Accounts that started or closed during the month have the minimum prorated by day.

```json
{
  "customer_id": "cus_3BM7RA",
  "storage_account_id": "sta_7HD1QE",
  "plan": "commit-500",
  "meter_id": "SV-COMMIT-MIN",
  "description": "Commit 500 minimum monthly spend, shortfall",
  "quantity": 1,
  "unit": "USD",
  "unit_cost": 62.18,
  "unit_retail_price": 82.91,
  "cost_amount": 62.18,
  "retail_amount": 82.91
}
```

While a period is `open` the same call returns `"status": "open"` and `"estimated": true`, with lines rated on the usage received so far.

## 9. Webhooks

_Storage account lifecycle, billing and catalog events pushed to your endpoint._

Register an HTTPS endpoint to receive events. Each delivery is signed with HMAC-SHA256 of the raw body in the `X-Strativault-Signature` header, using the endpoint's signing secret shown once in the partner console. Failed deliveries (any status other than 2xx within 10 seconds) are retried with exponential backoff for 48 hours. Events can arrive more than once and out of order: use `id` to de-duplicate.

### Register an endpoint

`POST /webhooks`

**Request body**

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| url | string | yes | HTTPS URL |
| events | array | yes | Event types, or `*` for all |
| description | string | no | Free text |

**Example request**

```json
{
  "url": "https://commerce.northpeak.example/hooks/strativault",
  "events": [
    "storage_account.*",
    "billing.period_closed"
  ]
}
```

**Example response**

```json
{
  "id": "whk_31QS",
  "url": "https://commerce.northpeak.example/hooks/strativault",
  "events": [
    "storage_account.*",
    "billing.period_closed"
  ],
  "status": "enabled"
}
```

### List endpoints

`GET /webhooks`

### Delete an endpoint

`DELETE /webhooks/{id}`

| Event | Sent when |
| --- | --- |
| `storage_account.activated` | Creation completed; endpoint ready |
| `storage_account.failed` | Creation failed |
| `storage_account.plan_changed` | A new plan took effect at the start of a month |
| `storage_account.suspended` / `storage_account.resumed` | Status changed |
| `storage_account.closing` | Account closed; data deletion scheduled |
| `storage_account.closed` | Data permanently deleted |
| `customer.deleted` | Customer deleted |
| `billing.period_closed` | A billing period closed and its final charges are available |
| `billing.threshold_reached` | A customer's estimated charges for the open period passed a threshold set in the console |
| `catalog.price_change_announced` | A price change was added to `/catalog/price-changes` |

```json
{
  "id": "evt_8XK2D0",
  "type": "billing.period_closed",
  "created_at": "2026-11-03T05:42:11Z",
  "data": {"period": "2026-10", "currency": "USD", "customers": 412, "cost_amount": 81344.07, "invoice_number": "SV-INV-2026-104417"}
}
```

```json
{
  "id": "evt_8XJ7P4",
  "type": "storage_account.activated",
  "created_at": "2026-11-02T10:45:58Z",
  "data": {"storage_account_id": "sta_2NV8WX", "customer_id": "cus_6TQ0ZP", "external_ref": "8C2E41D7-5B0A-4F6E-9D13-7A2B6E0C9F54", "s3_endpoint": "https://s3.eu-central.strativault.example"}
}
```

---

© 2026 Strativault, Inc.. Partner API support: partner-api@strativault.example. Status: status.strativault.example.
