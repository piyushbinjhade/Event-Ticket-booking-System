# One-time production admin bootstrap

Use this procedure from a trusted local PowerShell terminal after production migrations have been applied. It connects directly to the Render PostgreSQL **External Database URL**. The script accepts only a PostgreSQL URL whose hostname ends in `.render.com`, rejects `localhost` and `event_ticket_booking_test`, and requires an explicit confirmation. It refuses to modify an account whose normalized email already exists.

The bootstrap is a one-time operational script, not an HTTP endpoint. Public registration continues to create `USER` accounts only. Do not put the URL or credentials in a command, source file, `.env`, or shell history.

## Local URL diagnostics

To inspect the current process `DATABASE_URL` without opening a database connection, run this from `backend/`:

```powershell
npm.cmd run bootstrap:admin:diagnose-url
```

The diagnostic uses the same complete URL validator as the bootstrap. It prints only safe boolean checks for presence, whitespace, PostgreSQL protocol, Render hostname, database name, encoding, port, fragments, query parameters, and overall validation. It never prints URL content and does not open a database connection. The production script does not load a local `.env`; it validates only the `DATABASE_URL` explicitly supplied to its process.

From the repository root, run:

```powershell
Set-Location "C:\Event Ticket Booking System\backend"

function Set-ProcessSecretFromPrompt {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$Prompt
    )

    $secureValue = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
    try {
        $plainValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        [Environment]::SetEnvironmentVariable($Name, $plainValue, "Process")
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secureValue.Dispose()
        $plainValue = $null
    }
}

$env:NODE_ENV = "production"
$env:PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP"

try {
    Set-ProcessSecretFromPrompt -Name "DATABASE_URL" -Prompt "Paste the Render External Database URL"
    Set-ProcessSecretFromPrompt -Name "PRODUCTION_ADMIN_EMAIL" -Prompt "New production admin email"
    Set-ProcessSecretFromPrompt -Name "PRODUCTION_ADMIN_PASSWORD" -Prompt "New production admin password"
    npm.cmd run bootstrap:admin:diagnose-url
    if ($LASTEXITCODE -ne 0) {
        throw "Production database URL validation failed."
    }
    npm.cmd run bootstrap:admin:production
    if ($LASTEXITCODE -ne 0) {
        throw "Production admin bootstrap failed."
    }
}
finally {
    Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_EMAIL -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM -ErrorAction SilentlyContinue
    Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
}
```

Use the Render dashboard's **External Database URL**, not an internal URL or a local/test URL. The script requires `NODE_ENV=production`, the exact confirmation value above, a valid email, and a password of at least eight characters. It hashes the password with bcrypt work factor 12.

For diagnosis, a failed run temporarily emits the failing operation stage, error name, Prisma error code when available, and a sanitized/truncated error message. The generic failure message is still emitted. The diagnostic redacts the supplied URL, email, password, password hash, URL-like text, and credential assignments. Share only this redacted output; remove the temporary diagnostic logging once the failure has been identified.

After a successful run, the same email cannot be bootstrapped again: the script stops without changing the existing account. Clear the process environment in the `finally` block even if execution fails.

## Direct `pg` alternative

If the Prisma-based bootstrap fails while direct PostgreSQL connections work, the separate `bootstrap:admin:direct` command uses the installed `pg` package and does not instantiate Prisma Client or load `.env`. It requires the same `NODE_ENV`, confirmation, `DATABASE_URL`, `PRODUCTION_ADMIN_EMAIL`, and `PRODUCTION_ADMIN_PASSWORD` process variables.

Use the secure PowerShell prompt setup above, but run this command **instead of** `npm.cmd run bootstrap:admin:production`:

```powershell
npm.cmd run bootstrap:admin:direct
```

The direct script checks the normalized email, then inserts only if it is absent. It uses a transaction and parameterized SQL against `public."User"`, generates the UUID required by the current table definition, sets the `ADMIN` enum role, and leaves `createdAt` to its database default. It uses bcrypt work factor 12, rolls back database errors, and closes the client and pool. Errors are reported generically; raw database errors and credentials are not logged. Do not run the Prisma and direct bootstrap commands back-to-back.
