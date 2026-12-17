"""Print the API's OpenAPI schema as JSON, without starting a server or a database.

`make api-types` feeds this to openapi-typescript to regenerate the frontend's
API types, and CI fails if the result differs from the committed file (plan
Section 21, A38).
"""

import asyncio
import json
import sys

from app.core.settings import Settings
from app.main import create_app


def openapi_json() -> str:
    # The schema does not depend on these settings, but they are required.
    # Placeholders are safe: creating the app opens no connections.
    # _env_file=None: the schema must not depend on a developer's `.env`.
    settings = Settings(
        _env_file=None,
        database_url="postgresql://unused@localhost/unused",
        supabase_url="http://localhost",
    )
    app = create_app(settings)
    schema = app.openapi()
    # The app creates an HTTP client for Auth; close it rather than leak it.
    asyncio.run(app.state.http_client.aclose())
    # Sorted keys and a trailing newline keep the output byte-for-byte stable.
    return json.dumps(schema, indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    sys.stdout.write(openapi_json())
