# Talk to My Data — API Integration Specification

> **Version:** 1.0.0  
> **Base URL:** `http://<host>:8080/api/v1`  
> **Protocol:** REST (HTTP/JSON)  
> **Authentication:** Session-based (cookie) + DataRobot API token

---

## Table of Contents

1. [Overview](#1-overview)
2. [Authentication & Authorization](#2-authentication--authorization)
3. [Base API URL & Environment](#3-base-api-url--environment)
4. [Endpoint Reference](#4-endpoint-reference)
   - [Health](#41-health)
   - [Chats](#42-chats)
   - [Datasets](#43-datasets)
   - [SQL Query Execution](#44-sql-query-execution)
   - [Data Dictionaries](#45-data-dictionaries)
   - [Database Connections](#46-database-connections)
   - [External Data Stores](#47-external-data-stores)
   - [Registry](#48-registry)
   - [User](#49-user)
   - [Supported Data Source Types](#410-supported-data-source-types)
5. [File Upload API](#5-file-upload-api)
6. [Chat & LLM API](#6-chat--llm-api)
7. [Frontend Integration Guide](#7-frontend-integration-guide)
8. [Environment Configuration](#8-environment-configuration)
9. [Example End-to-End Flows](#9-example-end-to-end-flows)
10. [Developer Notes](#10-developer-notes)

---

## 1. Overview

**Talk to My Data** is an AI-powered data analysis application that lets users upload datasets, ask natural-language questions, and receive automated analysis — including SQL queries, charts, and business insights.

### High-Level Architecture

```
┌──────────────┐      ┌──────────────────┐      ┌─────────────────┐
│  React SPA   │ ───→ │  FastAPI Backend  │ ───→ │  AnalystDB      │
│  (Vite/TS)   │ ←─── │  (Python 3.10+)  │ ←──→ │  (DuckDB/SQL)   │
└──────────────┘      └──────────────────┘      └─────────────────┘
        │                       │                        │
        │                       │                        │
  Browser/Static           REST/JSON                Per-user DB
  served by backend       session-based           (datasets, chats,
                              auth               dictionaries, etc.)
```

### Key Concepts

| Concept | Description |
|---|---|
| **Session** | Per-user state, persisted via a `session_fastapi` cookie. Each session gets its own isolated DuckDB database. |
| **Dataset** | An uploaded CSV/Excel file registered into the user's DuckDB. Deduplicated by SHA-256 hash. |
| **Chat** | A conversation thread containing messages (user questions + assistant responses with analysis components). |
| **Analysis Component** | A typed result from the LLM pipeline: `analysis` (Python code), `sql_analysis` (SQL query), `charts` (Plotly figures), `business` (insights), `usage_info` (token usage). |
| **Data Dictionary** | Column-level metadata (name, type, description) generated during dataset cleansing. |

---

## 2. Authentication & Authorization

### Mechanism

The application uses **session-based identification** with **DataRobot API token** scoping. There is no traditional login/password flow.

### User Identification (priority order)

| Method | Mechanism | Header/Cookie |
|---|---|---|
| Session cookie | Base64-encoded user ID persisted in `session_fastapi` cookie | Cookie: `session_fastapi` |
| User email header | UUID5-hashed email address | Header: `x-user-email` |
| Development default | `TEST_USER_EMAIL` env var | (env) |

### DataRobot Token Resolution

Used when accessing DataRobot APIs (registry, external data stores). Resolved in priority order:

| Priority | Source |
|---|---|
| 1 | Builder API token (`DATAROBOT_API_TOKEN` env var) |
| 2 | Scoped token stored via `POST /user/datarobot-account` |
| 3 | `x-datarobot-api-key` request header |

### Required Headers

| Header | Required | Purpose |
|---|---|---|
| `x-user-email` | Recommended | Identifies the user (e.g., `user@example.com`) |
| `x-datarobot-api-key` | For DataRobot API calls | Scoped DataRobot API token |
| `Content-Type` | Yes for POST/PUT | `application/json` or `multipart/form-data` |

> **Note:** The `X-API-Key` header shown in OpenAPI docs (`/docs`) is declared for documentation only and is **not enforced** by the backend.

### Session Lifecycle

1. When a request arrives without a session cookie, the middleware creates a new session (generates a UUID user ID from the `x-user-email` header or `TEST_USER_EMAIL` env var).
2. The session is persisted via a `session_fastapi` cookie in the response.
3. Subsequent requests include this cookie automatically.
4. Each session has its own isolated DuckDB database file at `{DATA_DIR}/db/{user_id}.duckdb`.

---

## 3. Base API URL & Environment

### URL Structure

```
http://<host>:<port>/<script_name>/api/v1/<endpoint>
```

| Component | Default | Configurable |
|---|---|---|
| `host` | `0.0.0.0` | Via deployment |
| `port` | `8080` | `PORT` env var |
| `script_name` | (empty) | `SCRIPT_NAME` env var |
| `api/v1` | Fixed | — |

### Environment Profiles

| Profile | Base URL | Notes |
|---|---|---|
| Local dev | `http://localhost:5173` (Vite proxy to `http://localhost:8080`) | Frontend dev server proxies `/api` to backend |
| Production | `https://<app-domain>/api/v1` | Backend serves both API and static frontend |

### OpenAPI Documentation

Available at:
- Swagger UI: `http://<host>:<port>/docs`
- OpenAPI JSON: `http://<host>:<port>/openapi.json`

---

## 4. Endpoint Reference

### 4.1 Health

#### `GET /health`

Health check for Kubernetes probes.

**Response `200 OK`**
```json
{
  "status": "healthy",
  "version": "1.0.0"
}
```

---

### 4.2 Chats

All chat endpoints are under the `/api/v1/chats` prefix.

#### `POST /api/v1/chats` — Create Chat

**Request Body**
```json
{
  "name": "My Analysis",
  "data_source": "file"
}
```

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `name` | `string` | Yes | — | Chat display name |
| `data_source` | `string` | No | `""` | Data source type hint |

**Response `200 OK`**
```json
{
  "chat_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```

---

#### `GET /api/v1/chats` — List Chats

**Response `200 OK`**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "name": "My Analysis",
    "created_at": "2026-05-26T12:00:00Z",
    "data_source": "file"
  }
]
```

---

#### `GET /api/v1/chats/{chat_id}` — Get Chat

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `chat_id` | `string` | Chat UUID |

**Response `200 OK`**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "messages": [
    {
      "role": "user",
      "content": "Show me revenue by region",
      "components": [],
      "in_progress": false,
      "created_at": "2026-05-26T12:00:00Z",
      "id": "msg-001",
      "chat_id": "a1b2c3d4-...",
      "error": null
    }
  ]
}
```

---

#### `PUT /api/v1/chats/{chat_id}` — Update Chat

**Request Body**
```json
{
  "name": "Renamed Analysis",
  "data_source": "snowflake"
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `name` | `string` | No | New chat name |
| `data_source` | `string` | No | New data source |

**Response `200 OK`**
```json
{
  "chat_id": "a1b2c3d4-..."
}
```

---

#### `DELETE /api/v1/chats/{chat_id}` — Delete Chat

**Response `200 OK`**
```json
{
  "chat_id": "a1b2c3d4-..."
}
```

---

#### `GET /api/v1/chats/{chat_id}/messages` — Get Messages

**Response `200 OK`**
```json
[
  {
    "role": "user",
    "content": "Which city had the most bookings?",
    "components": [],
    "in_progress": false,
    "created_at": "2026-05-26T12:00:00Z",
    "id": "msg-001",
    "chat_id": "a1b2c3d4-..."
  },
  {
    "role": "assistant",
    "content": "",
    "components": [
      {
        "type": "sql_analysis",
        "status": "success",
        "code": "SELECT \"city\", COUNT(*) AS bookings\nFROM \"hotel_booking\"\nGROUP BY \"city\"\nORDER BY bookings DESC\nLIMIT 10",
        "columns": ["city", "bookings"],
        "dataset_id": "ds-001"
      },
      {
        "type": "charts",
        "status": "success",
        "fig1_json": "{\"data\":[...]}",
        "fig2_json": null,
        "code": null
      },
      {
        "type": "business",
        "status": "success",
        "bottom_line": "The top city by bookings is Portland with 2,450 bookings.",
        "additional_insights": "...",
        "follow_up_questions": ["What is the average stay duration per city?"]
      },
      {
        "type": "usage_info",
        "usage": {
          "prompt_tokens": 4500,
          "completion_tokens": 1200,
          "total_tokens": 5700,
          "call_count": 3,
          "model": "azure/gpt-5-2025-08-07"
        }
      }
    ],
    "in_progress": false,
    "created_at": "2026-05-26T12:00:05Z",
    "id": "msg-002",
    "chat_id": "a1b2c3d4-..."
  }
]
```

**Component Types**

| `type` | Description | Key Fields |
|---|---|---|
| `sql_analysis` | LLM-generated SQL query result | `code` (SQL), `columns`, `dataset_id` |
| `analysis` | Python code analysis result | `code` (Python), `dataset_id` |
| `charts` | Plotly chart data | `fig1_json`, `fig2_json` (Plotly JSON) |
| `business` | Natural-language business insights | `bottom_line`, `additional_insights`, `follow_up_questions` |
| `usage_info` | LLM token usage | `usage.prompt_tokens`, `usage.completion_tokens`, `usage.total_tokens` |
| `enhanced_user_message` | LLM-rephrased user question | `enhanced_user_message` |

---

#### `GET /api/v1/chats/{chat_id}/messages/{message_id}` — Get Single Message

**Response `200 OK`**
```json
{
  "role": "assistant",
  "content": "",
  "components": [
    {
      "type": "sql_analysis",
      "status": "success",
      "code": "SELECT ..."
    }
  ],
  "in_progress": false,
  "created_at": "2026-05-26T12:00:05Z",
  "id": "msg-002",
  "chat_id": "a1b2c3d4-..."
}
```

---

#### `DELETE /api/v1/chats/messages/{message_id}` — Delete Message

**Response `200 OK`** — Returns the updated message list for the affected chat.

---

#### `POST /api/v1/chats/messages/{message_id}/feedback` — Rate Message

**Request Body**
```json
{
  "user_rating": 1,
  "user_feedback": "Great analysis!"
}
```

| Field | Type | Required | Validation |
|---|---|---|---|
| `user_rating` | `number` | Yes | Must be exactly `1` (thumbs up) or `-1` (thumbs down) |
| `user_feedback` | `string` | No | Free-text feedback |

**Response `200 OK`** — Returns the updated `AnalystChatMessage`.

---

#### `POST /api/v1/chats/messages` — Create Chat & Post Message (One-Shot)

Creates a new chat, posts the user message, and triggers analysis in the background.

**Request Body**
```json
{
  "message": "Show me booking trends by month",
  "enable_chart_generation": true,
  "enable_business_insights": true,
  "data_source": "file",
  "chatName": "Booking Analysis"
}
```

| Field | Type | Required | Default | Max |
|---|---|---|---|---|
| `message` | `string` | Yes | `""` | 4096 chars |
| `enable_chart_generation` | `boolean` | No | `true` | — |
| `enable_business_insights` | `boolean` | No | `true` | — |
| `data_source` | `string` | No | `"file"` | — |
| `chatName` | `string` | No | `"New Chat"` | — |

**Response `200 OK`**
```json
{
  "chat_id": "a1b2c3d4-...",
  "user_message": { ... },
  "assistant_message": { ... }
}
```

> The `assistant_message` initially has `in_progress: true`. The frontend should poll `GET /chats/{chat_id}/messages` to see updates.

---

#### `POST /api/v1/chats/{chat_id}/messages` — Post Message to Existing Chat

Same request body as above. Response includes the updated message list.

---

#### `GET /api/v1/chats/{chat_id}/messages/download/` — Export Chat as Excel

**Query Parameters**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `message_id` | `string` | No | Export a single message; omit for all messages |

**Response `200 OK`** — `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (`.xlsx` file stream).

| Status | Meaning |
|---|---|
| `200` | Excel file stream |
| `404` | Chat or message not found |

---

### 4.3 Datasets

All dataset endpoints are under the `/api/v1/datasets` prefix.

#### `POST /api/v1/datasets/upload` — Upload Files

See [§5 File Upload API](#5-file-upload-api) for full documentation.

---

#### `GET /api/v1/datasets/{dataset_id}` — Get Dataset by ID

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `dataset_id` | `string` | Dataset UUID from the upload response |

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `skip` | `int` | `0` | Number of rows to skip |
| `limit` | `int` | `1000` | Max rows to return |

**Response `200 OK`**
```json
{
  "dataset_name": "hotel_booking",
  "cleaning_report": {
    "conversions": {
      "children": [
        {
          "new_column_name": "children",
          "original_column_name": "children",
          "errors": ["10 missing values filled with 0"],
          "warnings": [],
          "original_dtype": "Int64",
          "new_dtype": "Int64",
          "conversion_type": "fill_null"
        }
      ]
    },
    "unchanged_columns": ["hotel", "is_canceled", "lead_time", "adr"]
  },
  "dataset": {
    "name": "hotel_booking",
    "data_records": [
      { "hotel": "Resort Hotel", "is_canceled": 0, "lead_time": 342, "adr": 98.5 },
      { "hotel": "City Hotel", "is_canceled": 1, "lead_time": 180, "adr": 120.0 }
    ]
  }
}
```

---

#### `GET /api/v1/datasets/{dataset_id}/download` — Download Dataset

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `dataset_id` | `string` | Dataset UUID |

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `bom` | `boolean` | `false` | Include UTF-8 BOM in CSV output |

**Response `200 OK`** — `text/csv` file.

---

#### `GET /api/v1/datasets/{name}/metadata` — Get Dataset Metadata

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `name` | `string` | Dataset name (e.g., `hotel_booking`) |

**Response `200 OK`**
```json
{
  "name": "hotel_booking",
  "external_id": null,
  "dataset_type": "csv",
  "original_name": "hotel_bookings.csv",
  "created_at": "2026-05-26T12:00:00Z",
  "columns": ["hotel", "is_canceled", "lead_time", "adr", "country"],
  "original_column_types": {
    "hotel": "Utf8",
    "is_canceled": "Int64",
    "lead_time": "Int64",
    "adr": "Float64",
    "country": "Utf8"
  },
  "row_count": 1000,
  "data_source": "file",
  "file_size": 245000,
  "file_hash": "abc123def456...",
  "file_storage_path": "uploads/user_abc/ab/abc123def456.../hotel_bookings.csv"
}
```

---

#### `GET /api/v1/datasets/{name}/cleansed` — Get Cleansed Dataset

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `name` | `string` | Dataset name |

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `skip` | `int` | `0` | Pagination offset |
| `limit` | `int` | `10000` | Max rows |
| `search` | `string` | `null` | Full-text search filter |

**Response `200 OK`** — Same shape as `GET /datasets/{dataset_id}`.

---

#### `DELETE /api/v1/datasets` — Delete All Datasets

**Response `200 OK`** — All datasets removed.

---

### 4.4 SQL Query Execution

#### `POST /api/v1/datasets/query` — Execute SQL Query

Executes a read-only SQL SELECT query against the user's DuckDB tables.

**Request Body**
```json
{
  "query": "SELECT \"hotel\", COUNT(*) AS bookings, ROUND(AVG(\"adr\"), 2) AS avg_adr FROM \"hotel_booking\" GROUP BY \"hotel\" ORDER BY bookings DESC",
  "max_rows": 100000
}
```

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `query` | `string` | Yes | — | SQL SELECT (or WITH ... SELECT) statement. Table names must be double-quoted. |
| `max_rows` | `int` | No | `100000` | Maximum rows to return |

**Validation Rules**
- Query must start with `SELECT` or `WITH` (case-insensitive)
- Rejected unsafe keywords: `DROP`, `ALTER`, `DELETE`, `INSERT`, `UPDATE`, `CREATE`, `TRUNCATE`, `EXEC`, `CALL`, `ATTACH`, `DETACH`, `IMPORT`, `EXPORT`, `COPY`
- Trailing semicolons are automatically stripped

**Response `200 OK`**
```json
{
  "success": true,
  "data": [
    { "hotel": "Resort Hotel", "bookings": 450, "avg_adr": 115.3 },
    { "hotel": "City Hotel", "bookings": 320, "avg_adr": 98.7 }
  ],
  "columns": ["hotel", "bookings", "avg_adr"],
  "row_count": 2,
  "execution_time_ms": 12.34,
  "error": null
}
```

**Response — Validation Error**
```json
{
  "success": false,
  "data": null,
  "columns": null,
  "row_count": 0,
  "execution_time_ms": 0,
  "error": "Only SELECT queries are allowed."
}
```

| Status | Meaning |
|---|---|
| `200` | Query executed (check `success` field for validation errors) |
| `200` with `success: false` | Query rejected by validation |
| `422` | Malformed JSON request body |

---

#### `POST /api/v1/datasets/validate` — Validate SQL Query

Same request body as `/query`. Performs validation only — does **not** execute the query.

**Response `200 OK`**
```json
{
  "success": true,
  "data": null,
  "columns": null,
  "row_count": 0,
  "execution_time_ms": 0,
  "error": null
}
```

---

### 4.5 Data Dictionaries

All dictionary endpoints are under the `/api/v1/dictionaries` prefix.

#### `GET /api/v1/dictionaries` — List Dictionaries

**Response `200 OK`**
```json
[
  {
    "name": "hotel_booking_dict",
    "column_descriptions": [
      { "data_type": "string", "column": "hotel", "description": "Name of the hotel property" },
      { "data_type": "integer", "column": "is_canceled", "description": "Whether booking was canceled (0=No, 1=Yes)" },
      { "data_type": "number", "column": "adr", "description": "Average Daily Rate in USD" }
    ],
    "in_progress": false,
    "error": null
  }
]
```

| Field | Type | Description |
|---|---|---|
| `in_progress` | `boolean` | Dictionary generation still running |
| `error` | `string` or `null` | Error message if generation failed |

---

#### `PATCH /api/v1/dictionaries/{name}/cells` — Update Dictionary Cell

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `name` | `string` | Dictionary name |

**Request Body**
```json
{
  "rowIndex": 0,
  "field": "description",
  "value": "Updated description for this column"
}
```

| Field | Type | Description |
|---|---|---|
| `rowIndex` | `int` | Index of the column in the dictionary |
| `field` | `string` | Field to update (`"data_type"`, `"column"`, or `"description"`) |
| `value` | `string` | New value |

**Response `200 OK`** — Returns the updated `DataDictionary`.

---

#### `DELETE /api/v1/dictionaries/{name}` — Delete Dictionary

**Response `200 OK`**

---

#### `GET /api/v1/dictionaries/{name}/download` — Download Dictionary as CSV

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `bom` | `boolean` | `false` | Include UTF-8 BOM |

**Response `200 OK`** — `text/csv` file.

---

### 4.6 Database Connections

#### `GET /api/v1/database/tables` — List Available Tables

**Response `200 OK`**
```json
["customers", "orders", "products"]
```

---

#### `POST /api/v1/database/select` — Load Data from Database

**Request Body**
```json
{
  "table_names": ["customers", "orders"]
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `table_names` | `string[]` | Yes | Tables to load |

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `sample_size` | `int` | `1000` | Row sample size per table |

**Response `200 OK`**
```json
["customers", "orders"]
```

---

### 4.7 External Data Stores

#### `GET /api/v1/external-data-stores/available/` — List External Data Stores

Requires DataRobot authentication via `x-datarobot-api-key` header or session-stored token.

**Response `200 OK`**
```json
[
  {
    "id": "ds-001",
    "canonical_name": "Production Snowflake",
    "driver_class_type": "jdbc:snowflake",
    "defined_data_sources": [
      {
        "data_store_id": "ds-001",
        "database_catalog": "PROD_DB",
        "database_schema": "PUBLIC",
        "database_table": "SALES"
      }
    ]
  }
]
```

---

#### `PUT /api/v1/external-data-stores/{external_data_store_id}/external-data-sources/` — Register Data Sources

**Path Parameters**

| Parameter | Type | Description |
|---|---|---|
| `external_data_store_id` | `string` | Data store UUID |

**Request Body**
```json
{
  "selected_data_sources": [
    {
      "data_store_id": "ds-001",
      "database_catalog": "PROD_DB",
      "database_schema": "PUBLIC",
      "database_table": "SALES"
    }
  ]
}
```

**Response `200 OK`**
```json
{ "success": true }
```

---

### 4.8 Registry

#### `GET /api/v1/registry/datasets` — List Data Registry Datasets

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `remote` | `boolean` | `false` | Include remote registry datasets |
| `limit` | `int` | `100` | Max results |

**Response `200 OK`**
```json
[
  {
    "id": "reg-ds-001",
    "name": "retail_sales_2025",
    "created": "2026-01-15T00:00:00Z",
    "size": "245 MB"
  }
]
```

---

### 4.9 User

#### `GET /api/v1/user/datarobot-account` — Get Account Info

**Response `200 OK`**
```json
{
  "username": "user@example.com",
  "token_configured": true,
  "token_preview": "abc...xyz"
}
```

---

#### `POST /api/v1/user/datarobot-account` — Store DataRobot Token

**Request Body** — Raw JSON (no schema validation)
```json
{
  "datarobot_api_scoped_token": "abc123def456..."
}
```

**Response `200 OK`** — Returns the stored data (tokens truncated for security).

---

### 4.10 Supported Data Source Types

#### `GET /api/v1/supported-data-source-types`

**Response `200 OK`**
```json
{
  "supported_types": ["FILE", "REGISTRY", "DATABASE", "REMOTE_REGISTRY"]
}
```

---

## 5. File Upload API

### `POST /api/v1/datasets/upload`

Upload CSV/Excel files or load datasets from the Data Registry.

### Request Format

`multipart/form-data`

| Field | Type | Required | Description |
|---|---|---|---|
| `files` | `File[]` | No (yes if uploading files) | One or more CSV/Excel files |
| `registry_ids` | `string` | No (yes if loading from registry) | JSON array of Data Registry dataset IDs |
| `data_source` | `string` | No | `"FILE"`, `"REGISTRY"`, `"REMOTE_REGISTRY"`, etc. |

### Supported File Types

| Extension | Type | Notes |
|---|---|---|
| `.csv` | CSV | Auto-detects encoding (chardet), delimiter, line endings |
| `.xlsx` | Excel | All sheets loaded as separate datasets |
| `.xls` | Excel (legacy) | All sheets loaded as separate datasets |

### File Size Limits

| Limit | Value |
|---|---|
| Max per file | **500 MB** (`MAX_UPLOAD_SIZE_BYTES`) |
| Max registry dataset | **400 MB** (`MAX_REGISTRY_DATASET_SIZE`) |
| Registry warning threshold | **200 MB** (`REGISTRY_DATASET_SIZE_CUTOFF`) |

### Example: Uploading Files

```
POST /api/v1/datasets/upload
Content-Type: multipart/form-data
x-user-email: analyst@example.com

--boundary
Content-Disposition: form-data; name="files"; filename="hotel_bookings.csv"
Content-Type: text/csv

[file content]
--boundary--
```

### Example: Loading from Registry

```
POST /api/v1/datasets/upload
Content-Type: multipart/form-data
x-user-email: analyst@example.com
x-datarobot-api-key: <token>

--boundary
Content-Disposition: form-data; name="data_source"

REGISTRY
--boundary
Content-Disposition: form-data; name="registry_ids"

["reg-ds-001", "reg-ds-002"]
--boundary--
```

### Response `200 OK`

```json
[
  {
    "filename": "hotel_bookings.csv",
    "content_type": "text/csv",
    "size": 245000,
    "dataset_name": "hotel_booking",
    "error": null
  },
  {
    "filename": "reg-ds-001",
    "content_type": null,
    "size": null,
    "dataset_name": "retail_sales_2025",
    "error": null
  }
]
```

| Field | Type | Description |
|---|---|---|
| `filename` | `string` or `null` | Original filename |
| `content_type` | `string` or `null` | MIME type |
| `size` | `int` or `null` | File size in bytes |
| `dataset_name` | `string` or `null` | Registered dataset name in DuckDB |
| `error` | `string` or `null` | Error message if upload failed for this file |

### Upload Flow (Internal)

1. File extension validated (must be `.csv`, `.xlsx`, or `.xls`)
2. File size validated (must be ≤ 500 MB)
3. SHA-256 hash computed
4. File stored at `{DATA_DIR}/uploads/{user_id}/{hash[:2]}/{hash}/{filename}`
5. CSV: encoding detected (chardet), delimiter auto-detected, loaded with Polars
6. Excel: all sheets read with `pl.read_excel()`, each sheet becomes a separate dataset
7. Dataset registered in user's DuckDB via `AnalystDB`
8. Background task: data cleansing + data dictionary generation

---

## 6. Chat & LLM API

### Architecture

```
Frontend                    Backend                    LLM / DuckDB
   │                           │                           │
   │  POST /chats/{id}/messages│                           │
   │ ─────────────────────────→│                           │
   │                           │  Background task starts   │
   │                           │  (returns immediately)    │
   │                           │       │                   │
   │  GET /chats/{id}/messages │       │                   │
   │ ─────────────────────────→│       │                   │
   │ ←───── in_progress: true  │       │                   │
   │  (polling loop)           │       │                   │
   │                           │ ←──── Analysis ─────────→│
   │                           │       │                   │
   │  GET /chats/{id}/messages │       │                   │
   │ ←─── completed response   │       │                   │
   │  (polling loop ends)      │                           │
```

### Message Flow

1. **Frontend posts a message** via `POST /api/v1/chats/{chat_id}/messages` or `POST /api/v1/chats/messages`
2. **Backend stores the user message** and creates a placeholder assistant message with `in_progress: true`
3. **Background task** (`BackgroundTasks`) runs the analysis pipeline:
   - Enhances/rephrases the user question via LLM
   - Tests database connections (for external sources)
   - Generates analysis code (Python or DuckDB SQL depending on data source)
   - Executes the code against the user's DuckDB
   - Generates Plotly charts (if enabled)
   - Generates business insights (if enabled)
4. **Backend progressively updates** the assistant message's `components` and sets `in_progress: false` when done
5. **Frontend polls** `GET /chats/{chat_id}/messages` to detect changes

### Polling Strategy

The backend does **not** use WebSockets or Server-Sent Events. The frontend should:

1. After posting a message, immediately start polling `GET /chats/{chat_id}/messages`
2. Find the assistant message with `in_progress: true` (identified by `in_progress` flag or by finding the latest assistant message after the user's message)
3. Continue polling until `in_progress` becomes `false` or `error` is set
4. Use a reasonable interval (e.g., 500ms–1s initially, increasing to 2s for prolonged analysis)

### Analysis Component Lifecycle

| `in_progress` | Components | Meaning |
|---|---|---|
| `true` | `[]` (empty) | LLM is generating; no results yet |
| `true` | `[{ type: "enhanced_user_message" }]` | Question rephrasing done |
| `true` | `[{ type: "enhanced_user_message" }, { type: "sql_analysis", ... }]` | SQL generated |
| `true` | `[..., { type: "charts", ... }]` | Charts generated |
| `false` | All components present | Analysis complete |
| `false` | `error` field set | Analysis failed |

> **Note:** The background task appends components incrementally. A later poll response may have more components than an earlier one.

### Context Window Management

The backend monitors token usage. When the conversation exceeds **80%** of the model's context window (128K tokens), it:
1. Automatically summarizes the conversation
2. Replaces older messages with the summary
3. This is transparent to the frontend

---

## 7. Frontend Integration Guide

### 7.1 Recommended Integration Flow

1. **Session Initialization**
   - Set `x-user-email` header on all requests
   - Store the `session_fastapi` cookie (browser handles automatically)

2. **Data Ingestion**
   - Upload datasets via `POST /datasets/upload` (multipart)
   - Poll `GET /datasets/{name}/cleansed` to check cleansing status
   - Wait for `cleaning_report` to be non-null

3. **Create a Chat**
   - `POST /chats` to get a `chat_id`
   - Optionally use the one-shot `POST /chats/messages`

4. **Post Messages & Poll**
   - `POST /chats/{chat_id}/messages` with the user's question
   - Start polling `GET /chats/{chat_id}/messages`
   - Render components as they appear

5. **Display Components**

   | Component Type | Frontend Rendering |
   |---|---|
   | `sql_analysis` | Editable SQL editor + results table with pagination |
   | `analysis` | Python code viewer (for non-file datasources) |
   | `charts` | Plotly chart (use `Plotly.react` or `react-plotly.js`) |
   | `business` | Summary + expandable insights + follow-up question buttons |
   | `usage_info` | Token usage display (debug/developer UI) |

6. **User Feedback**
   - After displaying the response, show thumbs-up/thumbs-down
   - `POST /chats/messages/{message_id}/feedback` with rating

### 7.2 State Management Considerations

| State | Where to Store | Notes |
|---|---|---|
| Chat list | Global state (React context) | Refreshed after creating/deleting chats |
| Current chat messages | Local state (per-chat view) | Polled from API, updated incrementally |
| SQL editor state | Component local state | Preserved when tabbing (use `hidden` CSS, not conditional mount) |
| Upload status | Component local state | Track in-progress/pending/completed |

### 7.3 Error Handling

| HTTP Status | Meaning | Frontend Action |
|---|---|---|
| `200` with `success: false` | Validation error (SQL, etc.) | Show error message from response |
| `400` | Bad request (e.g., no session initialized) | Check headers/cookies |
| `401` | Unauthorized | Prompt for DataRobot token |
| `404` | Resource not found | Show "not found" UI |
| `422` | Request validation error | Check request body format |
| `5xx` | Server error | Show generic error, retry with backoff |

### 7.4 Retry & Timeout

| Scenario | Strategy |
|---|---|
| Chat message polling | Poll every 1–2s, timeout after 5 minutes |
| Dataset cleansing | Poll every 2–3s, timeout after 2 minutes |
| File upload | Single attempt, timeout after 60s |
| SQL query execution | Single attempt, timeout after 30s (backend-enforced) |
| All requests | Exponential backoff for 5xx: 1s, 2s, 4s, 8s, max 3 retries |

---

## 8. Environment Configuration

### Backend Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATAROBOT_ENDPOINT` | Yes | — | DataRobot API endpoint URL |
| `DATAROBOT_API_TOKEN` | Yes | — | Builder/application API token |
| `LLM_DEPLOYMENT_ID` | No | `null` | Specific LLM deployment ID |
| `LLM_DEFAULT_MODEL` | No | `azure/gpt-5-2025-08-07` | Default LLM model |
| `DATA_DIR` | No | `data` | Data storage directory |
| `DATABASE_CONNECTION_TYPE` | No | `no_database` | External DB type (`snowflake`, `bigquery`, `sap`) |
| `PORT` | No | `8080` | Application port |
| `SCRIPT_NAME` | No | `""` | URL path prefix |
| `LOG_LEVEL` | No | `INFO` | Logging level |
| `TEST_USER_EMAIL` | No | `""` | Dev/test user email |
| `CORS_ORIGINS` | No | `*` | Allowed CORS origins |

### CORS Configuration

Currently configured as wide open (`allow_origins=["*"]`). For production, restrict to specific origins:

```python
allow_origins=["https://app.example.com"]
```

### Development vs Production URLs

| | Development | Production |
|---|---|---|
| **API base** | `http://localhost:8080/api/v1` | `https://app.example.com/api/v1` |
| **Frontend (dev)** | `http://localhost:5173` (Vite dev server) | Served by backend at `/` |
| **CORS** | `*` | Restricted |
| **Data directory** | `./data` | Configurable via `DATA_DIR` |

---

## 9. Example End-to-End Flows

### 9.1 Upload File → Chat with Agent

```
1. Upload
   POST /api/v1/datasets/upload
   Content-Type: multipart/form-data
   x-user-email: analyst@example.com
   files: [hotel_bookings.csv]
   
   Response:
   [{ "dataset_name": "hotel_booking", "error": null }]

2. Create Chat (optional, or use one-shot)
   POST /api/v1/chats
   { "name": "Hotel Booking Analysis", "data_source": "file" }
   
   Response: { "chat_id": "chat-001" }

3. Post Message (select existing or use one-shot)
   POST /api/v1/chats/chat-001/messages
   { "message": "Show me cancellation rate by hotel type",
     "enable_chart_generation": true,
     "enable_business_insights": true }
   
   Response: { "assistant_message": { "id": "msg-002", "in_progress": true, ... } }

4. Poll for Results
   GET /api/v1/chats/chat-001/messages
   
   Poll until the assistant message's "in_progress" is false.
   The "components" array will contain:
     - sql_analysis (SQL + results)
     - charts (Plotly JSON)  
     - business (insights text)
     - usage_info (token tracking)
```

### 9.2 Execute SQL Query → Render Tabular Result

```
1. Execute SQL
   POST /api/v1/datasets/query
   x-user-email: analyst@example.com
   {
     "query": "SELECT \"hotel\", COUNT(*) AS bookings FROM \"hotel_booking\" GROUP BY \"hotel\"",
     "max_rows": 100000
   }
   
   Response:
   {
     "success": true,
     "data": [
       { "hotel": "Resort Hotel", "bookings": 450 },
       { "hotel": "City Hotel", "bookings": 320 }
     ],
     "columns": ["hotel", "bookings"],
     "row_count": 2,
     "execution_time_ms": 15.2
   }

2. Render in Frontend
   - Display columns as table headers
   - Display data as table rows
   - Implement client-side pagination (50 rows/page)
   - Show row_count and execution time
```

### 9.3 Generic Chat Flow (No Uploaded File)

The agent can still answer questions using its general knowledge or by asking the user to upload data:

```
POST /api/v1/chats/messages
{
  "message": "What analysis can you perform on sales data?",
  "enable_chart_generation": false,
  "enable_business_insights": true,
  "data_source": "file"
}

Response: { "assistant_message": { "id": "msg-001", "in_progress": true, ... } }

After polling:
- components will contain:
  - enhanced_user_message (rephrased question)
  - business (general guidance text)
  - usage_info
```

---

## 10. Developer Notes

### 10.1 Known Limitations

| Limitation | Description |
|---|---|
| **No streaming** | Chat responses are delivered via polling, not WebSocket or SSE. |
| **Single-user DuckDB** | Each session has its own DuckDB file; datasets are not shared across sessions. |
| **SQL validation** | Uses keyword-based validation, not a full SQL parser. Some edge cases may pass through. |
| **No server-side pagination for SQL results** | SQL queries return all matching rows (up to 100K). Client must paginate. |
| **No concurrent user deletion** | `DELETE /datasets` removes all datasets without user confirmation. |

### 10.2 Assumptions

- Frontend runs polling logic for chat message updates
- Frontend handles `in_progress` flag to show loading states
- CSV files use common delimiters (comma, tab, semicolon, pipe)
- Excel files have reasonable sheet counts (no explosion of datasets)

### 10.3 Security Considerations

| Area | Status |
|---|---|
| **CORS** | Wide open (`*`) — restrict for production |
| **API key auth** | Declared in OpenAPI but not enforced — not a real auth barrier |
| **SQL injection** | Keyword-based SELECT-only validation provides basic protection |
| **Data isolation** | Per-session DuckDB ensures user data isolation |
| **File upload** | Extension and size validated; SHA-256 deduplication prevents storage abuse |
| **LLM prompts** | User messages limited to 4096 characters |

### 10.4 Future Enhancements (Speculative)

- WebSocket or SSE streaming for real-time chat updates
- Server-side SQL pagination (offset/limit)
- Multi-user dataset sharing
- OAuth/SSO integration
- Download individual dataset API (by name, not just by ID)
- Dataset deletion by ID (currently only bulk delete)

### 10.5 Analytics & Telemetry

The backend uses OpenTelemetry for tracing. Spans are created for:
- API requests (auto-instrumented by FastAPI)
- LLM calls (client-side instrumentation)
- Database operations

Telemetry can be disabled with the `DISABLE_TELEMETRY` environment variable.
